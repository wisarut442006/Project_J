/**
 * Backend integration tests (ตารางที่ 6.2 TC-BE-01 … TC-BE-06 + extra RBAC/concurrency cases)
 * Runs against a live server + seeded DB:
 *   npm run db:reset && npm run dev   (another terminal)   then   npm run test:api
 * BASE_URL defaults to http://localhost:3000
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { Client } from "pg";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const BASE = (process.env.BASE_URL ?? process.env.APP_URL ?? "http://localhost:3000") + "/api";

type Res = { status: number; body: any };
async function call(method: string, path: string, token?: string, payload?: unknown): Promise<Res> {
  const r = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const text = await r.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* non-json */
  }
  return { status: r.status, body };
}
const login = async (email: string) => (await call("POST", "/auth/login", undefined, { email, password: "password123" })).body.access_token as string;

const db = new Client({ connectionString: process.env.DATABASE_URL });
let recep: string, vet: string, owner: string;
let amoxId: number;

before(async () => {
  await db.connect();
  [recep, vet, owner] = await Promise.all([
    login("reception@vet.local"),
    login("vet@vet.local"),
    login("owner@vet.local"),
  ]);
  amoxId = (await db.query(`SELECT medicine_id FROM medicines WHERE code = 'MED-AMX250'`)).rows[0].medicine_id;
});

/** Opens a queue ticket for a fresh pet and calls it in → IN_PROGRESS visit id */
async function inProgressVisit(): Promise<number> {
  const o = await call("POST", "/owners", recep, { full_name: "ทดสอบ ระบบ", phone: "080-000-" + Math.floor(Math.random() * 9000 + 1000) });
  const p = await call("POST", "/pets", recep, { owner_id: o.body.owner_id, name: "TestPet", species: "dog" });
  const v = await call("POST", "/visits", recep, { pet_id: p.body.pet_id, chief_complaint: "ทดสอบ" });
  assert.equal(v.status, 201, JSON.stringify(v.body));
  const c = await call("PATCH", `/visits/${v.body.visit_id}/call`, vet);
  assert.equal(c.status, 200, JSON.stringify(c.body));
  return v.body.visit_id;
}

test("TC-BE-01 login with valid credentials → 200 + JWT access token", async () => {
  const r = await call("POST", "/auth/login", undefined, { email: "manager@vet.local", password: "password123" });
  assert.equal(r.status, 200);
  assert.match(r.body.access_token, /^[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.ok(r.body.refresh_token);
  assert.equal(r.body.expires_in, 1800);
  const me = await call("GET", "/auth/me", r.body.access_token);
  assert.equal(me.status, 200);
  assert.deepEqual(me.body.roles, ["MANAGER"]);

  const bad = await call("POST", "/auth/login", undefined, { email: "manager@vet.local", password: "wrong" });
  assert.equal(bad.status, 401);
});

test("TC-BE-02 Owner calling the sales/dashboard endpoint → 403", async () => {
  const r = await call("GET", "/reports/dashboard", owner);
  assert.equal(r.status, 403);
  assert.equal((await call("GET", "/reports/dashboard")).status, 401, "no token → 401");
  assert.equal((await call("POST", "/stock-lots", recep, {})).status, 403, "receptionist cannot receive stock");
  assert.equal((await call("PATCH", "/visits/1/call", recep)).status, 403, "only vets call the queue");
});

test("TC-BE-03 open a new queue ticket → visits row with status WAITING", async () => {
  const pet = (await db.query(`SELECT pet_id FROM pets p WHERE NOT EXISTS (
     SELECT 1 FROM visits v WHERE v.pet_id = p.pet_id AND v.visit_date = (now() AT TIME ZONE 'Asia/Bangkok')::date
       AND v.status IN ('WAITING','IN_PROGRESS','DISPENSING')) LIMIT 1`)).rows[0];
  const r = await call("POST", "/visits", recep, { pet_id: pet.pet_id, chief_complaint: "ไอ จาม" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, "WAITING");
  assert.ok(r.body.queue_no > 0);
  const dup = await call("POST", "/visits", recep, { pet_id: pet.pet_id });
  assert.equal(dup.status, 409, "same pet cannot be queued twice in a day");
  const call1 = await call("PATCH", `/visits/${r.body.visit_id}/call`, vet);
  assert.equal(call1.body.status, "IN_PROGRESS");
});

test("TC-BE-04 FEFO: Amoxicillin x10 is taken from the lot that expires first", async () => {
  const lotsBefore = (await db.query(
    `SELECT lot_id, lot_number, qty_remaining FROM stock_lots WHERE medicine_id = $1 AND qty_remaining > 0 AND exp_date > CURRENT_DATE
      ORDER BY exp_date`, [amoxId])).rows;
  const r = await call("POST", "/stock-lots/dispense", vet, { items: [{ medicine_id: amoxId, quantity: 10 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const alloc = r.body.dispensed[0].allocations;
  assert.equal(alloc[0].lot_id, lotsBefore[0].lot_id, "first allocation must be the earliest-expiring lot");
  const firstTake = Math.min(10, lotsBefore[0].qty_remaining);
  assert.equal(alloc[0].quantity, firstTake);
  if (firstTake < 10) assert.equal(alloc[1].lot_id, lotsBefore[1].lot_id, "remainder split into the next lot");
  assert.equal(alloc.reduce((s: number, a: any) => s + a.quantity, 0), 10);
});

test("TC-BE-05 insufficient stock → 400 and nothing is deducted (rollback)", async () => {
  const sum = async () => (await db.query(`SELECT sum(qty_remaining)::int AS s FROM stock_lots`)).rows[0].s;
  const before = await sum();
  const avail = (await db.query(
    `SELECT sum(qty_remaining)::int AS s FROM stock_lots WHERE medicine_id = $1 AND exp_date > CURRENT_DATE`, [amoxId])).rows[0].s;
  // first item is valid, second exceeds stock → whole request must roll back
  const r = await call("POST", "/stock-lots/dispense", vet, {
    items: [{ medicine_id: amoxId, quantity: 1 }, { medicine_id: amoxId, quantity: avail + 1 }],
  });
  assert.equal(r.status, 400);
  assert.equal(await sum(), before, "stock unchanged after rollback");

  // same guarantee inside the treatment transaction
  const visitId = await inProgressVisit();
  const t = await call("POST", `/visits/${visitId}/treatment`, vet, {
    symptoms: "x", diagnosis: "y", prescriptions: [{ medicine_id: amoxId, quantity: 999999 }],
  });
  assert.equal(t.status, 400);
  assert.equal(await sum(), before);
  const left = (await db.query(`SELECT count(*)::int AS n FROM treatments WHERE visit_id = $1`, [visitId])).rows[0].n;
  assert.equal(left, 0, "no treatment row persisted");
  const v = (await db.query(`SELECT status FROM visits WHERE visit_id = $1`, [visitId])).rows[0];
  assert.equal(v.status, "IN_PROGRESS");
});

test("TC-BE-06 confirm treatment and pay → invoices + invoice_items complete, visit COMPLETED", async () => {
  const visitId = await inProgressVisit();
  const vaccine = (await db.query(`SELECT medicine_id FROM medicines WHERE code = 'VAC-RAB'`)).rows[0].medicine_id;
  const t = await call("POST", `/visits/${visitId}/treatment`, vet, {
    symptoms: "ซึม", diagnosis: "Mild fever", temperature_c: 39.4,
    prescriptions: [{ medicine_id: amoxId, quantity: 14, dosage: "1 เม็ด เช้า-เย็น" }],
    vaccinations: [{ medicine_id: vaccine, next_due_date: "2099-01-01" }],
  });
  assert.equal(t.status, 201, JSON.stringify(t.body));
  assert.equal(t.body.visit_status, "DISPENSING");

  const items = (await db.query(`SELECT item_type, quantity, amount FROM invoice_items WHERE invoice_id = $1 ORDER BY item_id`, [t.body.invoice_id])).rows;
  assert.deepEqual(items.map((i) => i.item_type), ["exam", "medicine", "vaccine"]);
  const inv = (await db.query(`SELECT subtotal, total FROM invoices WHERE invoice_id = $1`, [t.body.invoice_id])).rows[0];
  const sumItems = items.reduce((s, i) => s + Number(i.amount), 0);
  assert.equal(Number(inv.subtotal), sumItems);

  const pay = await call("POST", "/invoices/pay", recep, { invoice_id: t.body.invoice_id, payment_method: "cash", paid_amount: sumItems + 100 });
  assert.equal(pay.status, 200, JSON.stringify(pay.body));
  assert.equal(pay.body.status, "paid");
  assert.equal(pay.body.change, 100);
  const v = (await db.query(`SELECT status FROM visits WHERE visit_id = $1`, [visitId])).rows[0];
  assert.equal(v.status, "COMPLETED");
  assert.equal((await call("POST", "/invoices/pay", recep, { invoice_id: t.body.invoice_id, payment_method: "cash" })).status, 409);

  const pdf = await fetch(`${BASE}/invoices/${t.body.invoice_id}/pdf`, { headers: { Authorization: `Bearer ${recep}` } });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
});

test("EXTRA boarding double-booking is rejected under concurrency", async () => {
  const cage = (await db.query(`SELECT cage_id FROM cages WHERE code = 'C-03'`)).rows[0].cage_id;
  const pets = (await db.query(`SELECT pet_id FROM pets ORDER BY pet_id LIMIT 2`)).rows;
  const d = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const off = 40 + Math.floor(Math.random() * 900) * 4;
  const [a, b] = await Promise.all(
    pets.map((p) => call("POST", "/boardings/check-in", recep, { pet_id: p.pet_id, cage_id: cage, check_in_date: d(off), check_out_date: d(off + 3) })),
  );
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [201, 409], JSON.stringify([a.body, b.body]));
});

test("EXTRA refresh token rotation: old refresh token cannot be reused", async () => {
  const l = await call("POST", "/auth/login", undefined, { email: "vet@vet.local", password: "password123" });
  const r1 = await call("POST", "/auth/refresh", undefined, { refresh_token: l.body.refresh_token });
  assert.equal(r1.status, 200);
  assert.ok(r1.body.access_token);
  const r2 = await call("POST", "/auth/refresh", undefined, { refresh_token: l.body.refresh_token });
  assert.equal(r2.status, 401);
});

test("EXTRA owner can only read their own pets", async () => {
  const mine = (await db.query(`SELECT p.pet_id FROM pets p JOIN owners o ON o.owner_id = p.owner_id JOIN users u ON u.user_id = o.user_id
                                  WHERE u.email = 'owner@vet.local' LIMIT 1`)).rows[0].pet_id;
  const other = (await db.query(`SELECT p.pet_id FROM pets p JOIN owners o ON o.owner_id = p.owner_id WHERE o.user_id IS NULL LIMIT 1`)).rows[0].pet_id;
  assert.equal((await call("GET", `/pets/${mine}`, owner)).status, 200);
  assert.equal((await call("GET", `/pets/${other}`, owner)).status, 403);
});

test("AUTH register: send OTP → verify OTP (wrong code counted) → register with the ticket → OWNER account", async () => {
  const email = `reg${Date.now()}@example.com`;
  const profile = { full_name: "สมัคร ใหม่", phone: "081-234-5678", password: "Secret123" };

  const sent = await call("POST", "/auth/register/send-otp", undefined, { email });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.match(sent.body.dev_otp, /^\d{6}$/, "dev OTP returned when SMTP is not configured");
  assert.equal((await call("POST", "/auth/register/send-otp", undefined, { email })).status, 429, "resend inside the cooldown");

  // cannot register before the e-mail is verified, nor with a forged ticket
  assert.equal((await call("POST", "/auth/register", undefined, profile)).status, 401);
  assert.equal((await call("POST", "/auth/register", undefined, { ...profile, verification_token: "forged.token.x" })).status, 401);

  const wrong = sent.body.dev_otp === "000000" ? "111111" : "000000";
  const bad = await call("POST", "/auth/register/verify-otp", undefined, { email, otp: wrong });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /เหลือ 4 ครั้ง/);
  const attempts = await db.query(`SELECT attempts FROM otp_codes WHERE email = $1`, [email]);
  assert.equal(attempts.rows[0].attempts, 1, "wrong attempt is persisted (not rolled back)");

  const ok = await call("POST", "/auth/register/verify-otp", undefined, { email, otp: sent.body.dev_otp });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.verified, true);
  assert.equal((await db.query(`SELECT 1 FROM users WHERE email = $1`, [email])).rowCount, 0, "verifying does not create the account");
  assert.equal((await call("POST", "/auth/register/verify-otp", undefined, { email, otp: sent.body.dev_otp })).status, 400, "OTP is single-use");

  const ticket = ok.body.verification_token as string;
  assert.equal((await call("POST", "/auth/register", undefined, { ...profile, password: "short", verification_token: ticket })).status, 400);
  const reg = await call("POST", "/auth/register", undefined, { ...profile, verification_token: ticket });
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
  assert.deepEqual(reg.body.user.roles, ["OWNER"]);
  assert.equal(reg.body.user.email, email, "e-mail comes from the verified ticket");
  assert.ok(reg.body.user.owner_id, "owners record created and linked");
  assert.equal((await call("POST", "/auth/register", undefined, { ...profile, verification_token: ticket })).status, 409, "ticket reuse");
  assert.equal((await call("POST", "/auth/register/send-otp", undefined, { email })).status, 409, "registered e-mail");

  const li = await call("POST", "/auth/login", undefined, { email, password: profile.password });
  assert.equal(li.status, 200);
  assert.equal((await call("GET", "/reports/dashboard", li.body.access_token)).status, 403);
});

/** Registers a fresh owner account through the OTP flow; returns its e-mail and session. */
async function newAccount(prefix: string, password = "Secret123") {
  const email = `${prefix}${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`;
  const s = await call("POST", "/auth/register/send-otp", undefined, { email });
  const v = await call("POST", "/auth/register/verify-otp", undefined, { email, otp: s.body.dev_otp });
  const r = await call("POST", "/auth/register", undefined, {
    full_name: "ทดสอบ บัญชี",
    phone: "084-444-5555",
    password,
    verification_token: v.body.verification_token,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { email, session: r.body };
}

test("AUTH forgot password → OTP → reset revokes old refresh tokens and sets the new password", async () => {
  const { email, session } = await newAccount("fp", "Oldpass123");
  const oldRefresh = session.refresh_token as string;

  // unknown e-mail gets the same 200 response (no account enumeration) and no code
  const unknown = await call("POST", "/auth/forgot-password", undefined, { email: `nobody${Date.now()}@example.com` });
  assert.equal(unknown.status, 200);
  assert.equal(unknown.body.dev_otp, undefined);

  const f = await call("POST", "/auth/forgot-password", undefined, { email });
  assert.equal(f.status, 200);
  assert.match(f.body.dev_otp, /^\d{6}$/);

  // the password can only be changed with a ticket from verify-otp
  assert.equal((await call("POST", "/auth/reset-password", undefined, { new_password: "Newpass456" })).status, 401);
  const wrong = f.body.dev_otp === "000000" ? "111111" : "000000";
  const bad = await call("POST", "/auth/forgot-password/verify-otp", undefined, { email, otp: wrong });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /เหลือ 4 ครั้ง/);
  const v = await call("POST", "/auth/forgot-password/verify-otp", undefined, { email, otp: f.body.dev_otp });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.equal((await call("POST", "/auth/login", undefined, { email, password: "Oldpass123" })).status, 200, "verifying alone changes nothing");

  const reset = await call("POST", "/auth/reset-password", undefined, { reset_token: v.body.reset_token, new_password: "Newpass456" });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  const again = await call("POST", "/auth/reset-password", undefined, { reset_token: v.body.reset_token, new_password: "Hijack999" });
  assert.equal(again.status, 401, "reset ticket is single use");
  assert.equal((await call("POST", "/auth/refresh", undefined, { refresh_token: oldRefresh })).status, 401, "old sessions revoked");
  assert.equal((await call("POST", "/auth/login", undefined, { email, password: "Oldpass123" })).status, 401);
  assert.equal((await call("POST", "/auth/login", undefined, { email, password: "Newpass456" })).status, 200);
});

test("AUTH OTP is burned after 5 wrong attempts", async () => {
  const email = `brute${Date.now()}@example.com`;
  const r = await call("POST", "/auth/register/send-otp", undefined, { email });
  const wrong = r.body.dev_otp === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) await call("POST", "/auth/register/verify-otp", undefined, { email, otp: wrong });
  const late = await call("POST", "/auth/register/verify-otp", undefined, { email, otp: r.body.dev_otp });
  assert.equal(late.status, 400, "correct code no longer accepted");
});

test("AUTH Google endpoints: providers flag, redirect when not configured, pending/complete need a ticket", async () => {
  const p = await call("GET", "/auth/providers");
  assert.equal(p.status, 200);
  assert.equal(typeof p.body.google, "boolean");
  const g = await fetch(BASE + "/auth/google", { redirect: "manual" });
  assert.equal(g.status, 307);
  const loc = g.headers.get("location") ?? "";
  if (p.body.google) assert.match(loc, /^https:\/\/accounts\.google\.com\//);
  else assert.match(loc, /\/login\?error=google_not_configured$/);
  assert.equal((await call("GET", "/auth/google/pending")).status, 404);
  assert.equal((await call("POST", "/auth/google/complete", undefined, { full_name: "x", phone: "0812345678" })).status, 401);
  const cb = await fetch(BASE + "/auth/google/callback?code=x&state=forged", { redirect: "manual" });
  assert.match(cb.headers.get("location") ?? "", /error=google_state/, "callback without matching state cookie is rejected");
});

test("AUTH 5 wrong passwords lock the account (429, even with the right password); reset password unlocks", async () => {
  const { email } = await newAccount("lock");
  for (let i = 1; i <= 4; i++) {
    const r = await call("POST", "/auth/login", undefined, { email, password: "WrongPass1" });
    assert.equal(r.status, 401);
    assert.match(r.body.error, new RegExp(`เหลือ ${5 - i} ครั้ง`));
  }
  const fifth = await call("POST", "/auth/login", undefined, { email, password: "WrongPass1" });
  assert.equal(fifth.status, 429, "5th wrong password locks");
  assert.equal((await call("POST", "/auth/login", undefined, { email, password: "Secret123" })).status, 429, "locked even with correct password");

  const f = await call("POST", "/auth/forgot-password", undefined, { email });
  const v = await call("POST", "/auth/forgot-password/verify-otp", undefined, { email, otp: f.body.dev_otp });
  const reset = await call("POST", "/auth/reset-password", undefined, { reset_token: v.body.reset_token, new_password: "Unlock789" });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  assert.equal((await call("POST", "/auth/login", undefined, { email, password: "Unlock789" })).status, 200, "reset unlocks");
  assert.equal((await db.query(`SELECT 1 FROM login_throttle WHERE email = $1`, [email])).rowCount, 0);
});

test("AUTH lockout behaves the same for unknown e-mails; concurrent guesses cannot exceed the limit", async () => {
  const ghost = `ghost${Date.now()}@example.com`;
  const results = await Promise.all(Array.from({ length: 8 }, () => call("POST", "/auth/login", undefined, { email: ghost, password: "Guess1234" })));
  const codes = results.map((r) => r.status).sort();
  assert.equal(codes.filter((c) => c === 401).length, 4, "exactly 4 plain failures");
  assert.equal(codes.filter((c) => c === 429).length, 4, "5th failure locks, the rest are rejected as locked");
});

test("AUTH a new OTP request deletes the previous code; expired codes are purged", async () => {
  const email = `otp${Date.now()}@example.com`;
  const first = await call("POST", "/auth/register/send-otp", undefined, { email });
  await db.query(`UPDATE otp_rate SET last_sent_at = now() - interval '2 minutes' WHERE email = $1`, [email]); // skip the 60 s cooldown
  const second = await call("POST", "/auth/register/send-otp", undefined, { email });
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.equal((await db.query(`SELECT 1 FROM otp_codes WHERE email = $1`, [email])).rowCount, 1, "only the newest code is stored");
  if (first.body.dev_otp !== second.body.dev_otp) {
    assert.equal((await call("POST", "/auth/register/verify-otp", undefined, { email, otp: first.body.dev_otp })).status, 400, "old code invalid");
  }

  // expire the live code, then any OTP request runs the purge
  await db.query(`UPDATE otp_codes SET expires_at = now() - interval '1 second' WHERE email = $1`, [email]);
  await call("POST", "/auth/forgot-password", undefined, { email: `sweep${Date.now()}@example.com` });
  assert.equal((await db.query(`SELECT 1 FROM otp_codes WHERE email = $1`, [email])).rowCount, 0, "expired code deleted");
  assert.equal((await call("POST", "/auth/register/verify-otp", undefined, { email, otp: second.body.dev_otp })).status, 400);
});

test.after(async () => {
  await db.end();
});
