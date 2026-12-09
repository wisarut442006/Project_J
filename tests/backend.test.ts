/**
 * Backend integration tests (ตารางที่ 6.2 TC-BE-01 … TC-BE-06 + extra RBAC/concurrency cases)
 * Runs against a live server + seeded DB:
 *   npm run db:reset && npm run dev   (another terminal)   then   npm run test:api
 * BASE_URL defaults to http://localhost:3000
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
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
  const profile = { clinic_id: 1, full_name: "สมัคร ใหม่", phone: "081-234-5678", password: "Secret123" };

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
    clinic_id: 1,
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


// ---------------------------------------------------------------------
// Multi-clinic (SaaS): sign-up → licence gate → activation, Row-Level Security isolation, PromptPay QR
// ---------------------------------------------------------------------
const TEST_CLINIC_PREFIX = "คลินิกทดสอบอัตโนมัติ";

function goodLicence(clinicName: string) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
  const y = Number(today.slice(0, 4));
  const issue = `${y - 1}-01-15`;
  const expiry = `${y + 2}-01-14`; // issue + 3 years − 1 day
  const loc = { house_no: "9/9", moo: "2", soi: null, road: "ทดสอบ", subdistrict: "สุเทพ", district: "เมืองเชียงใหม่", province: "เชียงใหม่" };
  const markers = { garuda: true, photo: true, signature: true, seal: true };
  const doc = { clinic_name: clinicName, clinic_type: "no_overnight", capacity: null, vet_class: "ชั้นหนึ่ง", vet_branch: "เวชกรรม",
    location: loc, issue_date: issue, expiry_date: expiry, issuer_name: "ปศุสัตว์จังหวัดเชียงใหม่", markers };
  return {
    ss3: { ...doc, license_no: `ชม ${Math.floor(Math.random() * 900) + 10}/${y + 542}`, licensee_name: "นาย ทดสอบ ระบบ" },
    ss4: { ...doc, license_no: `ชม ${Math.floor(Math.random() * 900) + 10}/${y + 542}`, licensee_name: "น.สพ. ทดสอบ ระบบ", vet_license_no: "1-5555/2560" },
    vet_license: { license_no: "1-5555/2560", vet_name: "ทดสอบ  ระบบ", vet_class: "ชั้นหนึ่ง", issue_date: `${y - 3}-04-01`, expiry_date: `${y + 2}-03-31` },
  };
}

async function upload(token: string, kind: string, bytes: Uint8Array<ArrayBuffer>, name: string) {
  const fd = new FormData();
  fd.set("kind", kind);
  fd.set("file", new Blob([bytes]), name);
  const r = await fetch(BASE + "/clinic/documents", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
  return { status: r.status, body: await r.json() };
}

test("CLINIC sign-up → locked until licences pass the Gatekeeper → active; data isolated from other clinics", async () => {
  // 1) verified e-mail + clinic details → pending clinic + MANAGER session
  const email = `clinic${Date.now()}@example.com`;
  const sent = await call("POST", "/auth/register/send-otp", undefined, { email });
  const ok = await call("POST", "/auth/register/verify-otp", undefined, { email, otp: sent.body.dev_otp });
  const name = `${TEST_CLINIC_PREFIX} ${Date.now()}`;
  const reg = await call("POST", "/auth/register/clinic", undefined, {
    verification_token: ok.body.verification_token,
    clinic: { name, clinic_type: "no_overnight", phone: "053-000-000", address: "9/9 ต.สุเทพ อ.เมือง", province: "เชียงใหม่" },
    full_name: "ผู้จัดการ ทดสอบ", phone: "081-111-2222", password: "Secret123",
  });
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
  assert.deepEqual(reg.body.user.roles, ["MANAGER"]);
  const mgr = reg.body.access_token as string;
  const clinicId = (await db.query(`SELECT clinic_id, status FROM users JOIN clinics USING (clinic_id) WHERE users.email = $1`, [email])).rows[0];
  assert.equal(clinicId.status, "pending_license");

  // 2) everything except onboarding is locked
  const locked = await call("GET", "/owners", mgr);
  assert.equal(locked.status, 403);
  assert.equal(locked.body.details.code, "CLINIC_NOT_ACTIVE");
  assert.equal((await call("GET", "/auth/me", mgr)).body.clinic.status, "pending_license");
  assert.equal((await call("GET", "/clinic", mgr)).status, 200);

  // 3) files: content-sniffed, all three required
  const pdf = new TextEncoder().encode("%PDF-1.4\n% test licence\n");
  assert.equal((await upload(mgr, "SS3", new TextEncoder().encode("not a pdf"), "x.pdf")).status, 400, "content, not extension");
  const licence = goodLicence(name);
  assert.equal((await call("POST", "/clinic/license", mgr, licence)).status, 400, "files missing");
  for (const k of ["SS3", "SS4", "VET_LICENSE"]) assert.equal((await upload(mgr, k, pdf, `${k}.pdf`)).status, 201);

  // 4) Gatekeeper failures are recorded and keep the clinic locked
  const bad = await call("POST", "/clinic/license", mgr, {
    ...licence,
    ss4: { ...licence.ss4, vet_license_no: "1-9999/2560", license_no: "กทม 1/2568" },
    vet_license: { ...licence.vet_license, expiry_date: "2020-01-01" },
  });
  assert.equal(bad.status, 200, JSON.stringify(bad.body));
  assert.equal(bad.body.result.passed, false);
  const gate = Object.fromEntries(bad.body.result.gate.map((g: any) => [g.id, g.ok]));
  assert.deepEqual(gate, { G1: false, G2: true, G3: false });
  assert.ok(bad.body.result.rules.some((r: any) => r.id === "R1b" && !r.ok), "Bangkok-style number for a Chiang Mai clinic");
  assert.equal(bad.body.clinic.status, "pending_license");

  // 5) correct data → activated, name taken from สส.๔
  const good = await call("POST", "/clinic/license", mgr, licence);
  assert.equal(good.body.result.passed, true, JSON.stringify(good.body.result.rules.filter((r: any) => !r.ok)));
  assert.equal(good.body.clinic.status, "active");
  assert.equal((await db.query(`SELECT count(*)::int n FROM clinic_license_checks WHERE clinic_id = $1`, [clinicId.clinic_id])).rows[0].n, 2);
  const open = await call("GET", "/owners", mgr);
  assert.equal(open.status, 200);
  assert.equal(open.body.length, 0, "a new clinic sees none of clinic #1's owners");

  // 6) isolation both ways (enforced by PostgreSQL RLS, not by the route code)
  const o = await call("POST", "/owners", mgr, { full_name: "เจ้าของ คลินิกสอง", phone: "089-999-0000" });
  assert.equal(o.status, 201);
  const mgr1 = await login("manager@vet.local");
  assert.equal((await call("GET", `/owners/${o.body.owner_id}`, mgr1)).status, 404, "clinic #1 cannot read clinic #2's owner");
  assert.equal((await call("GET", `/owners?q=${encodeURIComponent("คลินิกสอง")}`, recep)).body.length, 0);
  const pet1 = (await db.query(`SELECT pet_id FROM pets WHERE clinic_id = 1 LIMIT 1`)).rows[0].pet_id;
  assert.equal((await call("GET", `/pets/${pet1}`, mgr)).status, 404, "clinic #2 cannot read clinic #1's pet");
  const cross = await call("POST", "/pets", mgr, { owner_id: (await db.query(`SELECT owner_id FROM owners WHERE clinic_id = 1 LIMIT 1`)).rows[0].owner_id, name: "ข้ามคลินิก", species: "dog" });
  assert.ok(cross.status >= 400, `cannot attach a pet to another clinic's owner (got ${cross.status})`);
  assert.equal((await call("GET", "/users", mgr)).body.length, 1, "staff list shows only this clinic's accounts");
  assert.equal((await call("GET", "/users", mgr1)).body.some((u: any) => u.email === email), false);

  // 7) PromptPay QR for a pending bill
  const pet = await call("POST", "/pets", mgr, { owner_id: o.body.owner_id, name: "คิวอาร์", species: "cat" });
  assert.equal(pet.status, 201, JSON.stringify(pet.body));
  const inv = (await db.query(
    `INSERT INTO invoices (clinic_id, owner_id, subtotal, total) VALUES ($1, $2, 350, 350) RETURNING invoice_id`,
    [clinicId.clinic_id, o.body.owner_id],
  )).rows[0].invoice_id;
  await db.query(`INSERT INTO invoice_items (clinic_id, invoice_id, item_type, description, quantity, unit_price, amount) VALUES ($1,$2,'other','ค่าบริการ',1,350,350)`, [clinicId.clinic_id, inv]);
  const noPp = await call("GET", `/invoices/${inv}/qr`, mgr);
  assert.equal(noPp.status, 400);
  assert.equal(noPp.body.details.code, "NO_PROMPTPAY");
  assert.equal((await call("PATCH", "/clinic", mgr, { phone: "053-000-000", address: "x", province: "เชียงใหม่", promptpay_id: "12345" })).status, 400);
  assert.equal((await call("PATCH", "/clinic", mgr, { phone: "053-000-000", address: "x", province: "เชียงใหม่", promptpay_id: "081-234-5678" })).status, 200);
  const qr = await call("GET", `/invoices/${inv}/qr?discount=50`, mgr);
  assert.equal(qr.status, 200, JSON.stringify(qr.body));
  assert.equal(qr.body.amount, 300);
  assert.match(qr.body.payload, /^000201010212.*0016A00000067701011101130066812345678.*5303764.*5406300\.00.*5802TH6304[0-9A-F]{4}$/);
  assert.match(qr.body.svg, /^<svg/);
  assert.equal((await call("GET", `/invoices/${inv}/qr`, mgr1)).status, 404, "other clinic cannot build a QR for this bill");
});

test("CLINIC owner sign-up must choose an active clinic", async () => {
  const email = `pick${Date.now()}@example.com`;
  const s = await call("POST", "/auth/register/send-otp", undefined, { email });
  const v = await call("POST", "/auth/register/verify-otp", undefined, { email, otp: s.body.dev_otp });
  const pending = (await db.query(`INSERT INTO clinics (name, status) VALUES ($1, 'pending_license') RETURNING clinic_id`, [`${TEST_CLINIC_PREFIX} pending`])).rows[0].clinic_id;
  const base = { full_name: "เลือก คลินิก", phone: "084-000-1111", password: "Secret123", verification_token: v.body.verification_token };
  assert.equal((await call("POST", "/auth/register", undefined, base)).status, 400, "no clinic");
  assert.equal((await call("POST", "/auth/register", undefined, { ...base, clinic_id: pending })).status, 400, "clinic not active");
  const list = await call("GET", "/clinics/public");
  assert.ok(list.body.some((c: any) => c.clinic_id === 1) && !list.body.some((c: any) => c.clinic_id === pending));
  assert.equal((await call("POST", "/auth/register", undefined, { ...base, clinic_id: 1 })).status, 200);
});

test("PATIENTS owners list returns pet counts; owner detail returns every pet with stats", async () => {
  const list = await call("GET", "/owners", recep);
  assert.equal(list.status, 200);
  const o = list.body.find((x: any) => x.pet_count > 1) ?? list.body[0];
  assert.equal(typeof o.pet_count, "number");
  assert.equal(o.pets, undefined, "list no longer ships every pet");
  const d = await call("GET", `/owners/${o.owner_id}`, recep);
  assert.equal(d.status, 200);
  assert.equal(d.body.pets.length, o.pet_count);
  assert.ok("lifetime_paid" in d.body.stats && "next_vaccine_due" in (d.body.pets[0] ?? { next_vaccine_due: null }));
});


// ---------------------------------------------------------------------
// MEDICAL records phase 1: triage, SOAP, structured Rx, medical images
// ---------------------------------------------------------------------
const createdKeys: string[] = [];
const createdFileIds: number[] = [];

async function uploadMedical(token: string, fields: Record<string, string>, bytes: Uint8Array<ArrayBuffer>, name: string) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  fd.set("file", new Blob([bytes]), name);
  const r = await fetch(BASE + "/medical-files", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
  const body = await r.json();
  if (r.status === 201) {
    createdFileIds.push(body.file_id);
    const k = (await db.query(`SELECT storage_key, thumb_key FROM medical_files WHERE file_id = $1`, [body.file_id])).rows[0];
    createdKeys.push(k.storage_key, ...(k.thumb_key ? [k.thumb_key] : []));
  }
  return { status: r.status, body };
}

test("MEDICAL triage → vitals flagged by species, prefilled into the treatment; SOAP + structured Rx saved; internal note hidden from owners", async () => {
  const nurseTok = recep; // receptionist may also triage (front-desk assistant)
  const visitId = await inProgressVisit();
  const bad = await call("PUT", `/visits/${visitId}/triage`, nurseTok, { temperature_c: 60 });
  assert.equal(bad.status, 400, "impossible temperature rejected");
  const t = await call("PUT", `/visits/${visitId}/triage`, nurseTok, {
    weight_kg: 12.5, temperature_c: 40.1, heart_rate: 120, respiratory_rate: 24, chief_complaint: "อาเจียน", hpi: "อาเจียน 3 ครั้งตั้งแต่เมื่อคืน",
  });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  assert.deepEqual(t.body.flags.map((f: any) => [f.field, f.level]), [["temperature_c", "high"]], "dog 40.1°C is high; HR/RR normal");
  const petId = (await db.query(`SELECT pet_id FROM visits WHERE visit_id = $1`, [visitId])).rows[0].pet_id;
  assert.equal(Number((await db.query(`SELECT weight_kg FROM pets WHERE pet_id = $1`, [petId])).rows[0].weight_kg), 12.5, "pet weight updated");

  const tr = await call("POST", `/visits/${visitId}/treatment`, vet, {
    symptoms: "อาเจียน", diagnosis: "Acute gastroenteritis", differential_diagnoses: ["Dietary indiscretion", "Foreign body"],
    advice: "งดอาหาร 12 ชม.", internal_note: "เจ้าของงบจำกัด",
    prescriptions: [{ medicine_id: amoxId, quantity: 14, dose_amount: 0.5, dose_unit: "tab", route: "PO", frequency: "BID", timing: "AFTER_MEAL", duration_days: 7 }],
  });
  assert.equal(tr.status, 201, JSON.stringify(tr.body));
  const row = (await db.query(`SELECT * FROM treatments WHERE visit_id = $1`, [visitId])).rows[0];
  assert.equal(Number(row.temperature_c), 40.1, "vitals default to the triage values");
  assert.equal(row.respiratory_rate, 24);
  assert.equal(row.hpi, "อาเจียน 3 ครั้งตั้งแต่เมื่อคืน");
  assert.deepEqual(row.differential_diagnoses, ["Dietary indiscretion", "Foreign body"]);
  const rx = (await db.query(`SELECT * FROM prescriptions WHERE treatment_id = $1`, [row.treatment_id])).rows[0];
  assert.equal(rx.route, "PO");
  assert.equal(rx.frequency, "BID");
  assert.equal(rx.duration_days, 7);
  assert.match(rx.dosage, /ครั้งละ 0\.5 เม็ด/);

  const staffView = await call("GET", `/pets/${petId}`, vet);
  const h = staffView.body.history.find((x: any) => x.visit_id === visitId);
  assert.equal(h.internal_note, "เจ้าของงบจำกัด", "staff see the internal note");
  // "repeat last prescription" in the OPD rebuilds rows from these structured fields
  const prx = h.prescriptions[0];
  assert.equal(prx.medicine_id, amoxId);
  assert.equal(Number(prx.dose_amount), 0.5);
  assert.equal(prx.dose_unit, "tab");
  assert.equal(prx.timing, "AFTER_MEAL");
  assert.equal(prx.duration_days, 7);
  assert.equal(Number(h.weight_kg), 12.5, "weight of that visit, for the weight-changed warning");
  // owner view never carries clinical working notes (checked on the owner's own pet)
  const ownerId = (await call("GET", "/auth/me", owner)).body.owner_id;
  const ownPet = (await db.query(`SELECT pet_id FROM pets WHERE owner_id = $1 ORDER BY pet_id LIMIT 1`, [ownerId])).rows[0];
  const ownerView = await call("GET", `/pets/${ownPet.pet_id}`, owner);
  assert.equal(ownerView.status, 200);
  for (const hh of ownerView.body.history) {
    for (const k of ["internal_note", "hpi", "differential_diagnoses"]) assert.ok(!(k in hh), `owner history has no ${k}`);
    for (const p of hh.prescriptions) assert.ok(!("medicine_id" in p), "owner prescriptions have no staff-only fields");
  }

  const after = await call("PUT", `/visits/${visitId}/triage`, nurseTok, { weight_kg: 12 });
  assert.equal(after.status, 409, "triage is closed once the visit left the exam room");
});

test("MEDICAL files: upload strips EXIF, makes a thumbnail, rejects non-images; RLS isolates clinics; soft delete hides; owners cannot list", async () => {
  const sharp = (await import("sharp")).default;
  const visitId = await inProgressVisit();
  const petId = (await db.query(`SELECT pet_id FROM visits WHERE visit_id = $1`, [visitId])).rows[0].pet_id;
  const jpeg = new Uint8Array(
    await sharp({ create: { width: 900, height: 600, channels: 3, background: "#0d9488" } })
      .withExif({ IFD0: { Copyright: "SECRET-EXIF-MARKER" } })
      .jpeg()
      .toBuffer(),
  );
  assert.ok(Buffer.from(jpeg).includes("SECRET-EXIF-MARKER"), "fixture carries EXIF");

  const fake = await uploadMedical(vet, { pet_id: String(petId), category: "lab" }, new Uint8Array(Buffer.from("<script>alert(1)</script>")), "x.jpg");
  assert.equal(fake.status, 400, "content sniffing rejects non-image bytes");
  const badCat = await uploadMedical(vet, { pet_id: String(petId), category: "selfie" }, jpeg, "a.jpg");
  assert.equal(badCat.status, 400);
  assert.equal((await uploadMedical(owner, { pet_id: String(petId), category: "lab" }, jpeg, "a.jpg")).status, 403, "owners cannot upload");

  const up = await uploadMedical(vet, { pet_id: String(petId), visit_id: String(visitId), category: "imaging", label: "X-ray ช่องท้อง" }, jpeg, "xray.jpg");
  assert.equal(up.status, 201, JSON.stringify(up.body));
  assert.equal(up.body.width, 900);
  assert.equal(up.body.has_thumb, true);
  const key = (await db.query(`SELECT storage_key FROM medical_files WHERE file_id = $1`, [up.body.file_id])).rows[0].storage_key;
  assert.match(key, /^medical\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.jpg$/, "key has no clinic / pet / name in it");

  const get = await fetch(`${BASE}/medical-files/${up.body.file_id}`, { headers: { Authorization: `Bearer ${recep}` } });
  assert.equal(get.status, 200);
  assert.equal(get.headers.get("content-type"), "image/jpeg");
  assert.equal(get.headers.get("x-content-type-options"), "nosniff");
  const served = Buffer.from(await get.arrayBuffer());
  assert.ok(!served.includes("SECRET-EXIF-MARKER"), "EXIF removed");
  assert.equal((await sharp(served).metadata()).exif, undefined);
  const thumb = await fetch(`${BASE}/medical-files/${up.body.file_id}?variant=thumb`, { headers: { Authorization: `Bearer ${recep}` } });
  assert.equal(thumb.headers.get("content-type"), "image/webp");
  assert.ok((await sharp(Buffer.from(await thumb.arrayBuffer())).metadata()).width! <= 480);

  const list = await call("GET", `/medical-files?pet_id=${petId}&category=imaging`, recep);
  assert.deepEqual(list.body.map((f: any) => f.file_id), [up.body.file_id]);
  assert.equal((await call("GET", `/medical-files?pet_id=${petId}&category=lab`, recep)).body.length, 0);
  assert.equal((await call("GET", `/medical-files?pet_id=${petId}`, owner)).status, 403, "owner app comes in phase 4");

  // another clinic's staff cannot see or fetch it (RLS)
  const other = (await db.query(`INSERT INTO clinics (name, status) VALUES ($1, 'active') RETURNING clinic_id`, [`${TEST_CLINIC_PREFIX} media`])).rows[0].clinic_id;
  const email = `media-${Date.now()}@example.com`;
  const u = (await db.query(
    `INSERT INTO users (clinic_id, email, password_hash, full_name, email_verified_at)
     SELECT $1, $2, password_hash, 'ทดสอบ คลินิกอื่น', now() FROM users WHERE email = 'vet@vet.local' RETURNING user_id`, [other, email])).rows[0].user_id;
  await db.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, role_id FROM roles WHERE code = 'VET'`, [u]);
  const otherTok = await login(email);
  assert.ok(otherTok, "other clinic vet can log in");
  const peek = await fetch(`${BASE}/medical-files/${up.body.file_id}`, { headers: { Authorization: `Bearer ${otherTok}` } });
  assert.equal(peek.status, 404, "other clinic gets 404");
  assert.equal((await call("GET", `/medical-files?pet_id=${petId}`, otherTok)).body.length, 0);
  assert.equal((await uploadMedical(otherTok, { pet_id: String(petId), category: "lab" }, jpeg, "a.jpg")).status, 404, "cannot attach to another clinic's pet");

  // soft delete: reason required, vet/manager only, then hidden
  assert.equal((await call("DELETE", `/medical-files/${up.body.file_id}`, recep, { reason: "x" })).status, 403);
  assert.equal((await call("DELETE", `/medical-files/${up.body.file_id}`, vet, {})).status, 400);
  assert.equal((await call("DELETE", `/medical-files/${up.body.file_id}`, vet, { reason: "อัปโหลดผิดตัว" })).status, 200);
  assert.equal((await call("GET", `/medical-files?pet_id=${petId}`, recep)).body.length, 0);
  assert.equal((await fetch(`${BASE}/medical-files/${up.body.file_id}`, { headers: { Authorization: `Bearer ${recep}` } })).status, 404);
  const kept = (await db.query(`SELECT deleted_at, delete_reason FROM medical_files WHERE file_id = $1`, [up.body.file_id])).rows[0];
  assert.ok(kept.deleted_at, "row kept for the record");
  assert.equal(kept.delete_reason, "อัปโหลดผิดตัว");
});


test("DOSE presets: per-species rows saved/validated; dose = weight × mg/kg, capped and rounded to quarter tablets", async () => {
  const { presetDose, allergyHit } = await import("../src/lib/medical");
  const amox = { species: "dog", dose_mg_per_kg: 10, max_dose_mg: 500 };
  assert.deepEqual(presetDose(10.4, amox, 250, "tab"), { mg: 104, capped: false, amount: 0.5, unit: "tab", givenMg: 125, deviation: 125 / 104 - 1 });
  const big = presetDose(60, amox, 250, "tab")!;
  assert.equal(big.capped, true);
  assert.equal(big.amount, 2, "600 mg capped to 500 mg = 2 tablets");
  assert.equal(presetDose(null, amox, 250, "tab"), null, "no weight → no dose");
  assert.equal(presetDose(4, { species: "cat", dose_mg_per_kg: 0.05 }, 1, "tab")!.amount, 0.25, "never below the smallest step");
  assert.equal(presetDose(5, { species: "dog", dose_mg_per_kg: 10 }, null, "tab")!.amount, null, "tablets need the strength");
  assert.equal(allergyHit("แพ้ amoxicillin (ผื่น)", "Amoxicillin 250 mg"), true);
  assert.equal(allergyHit("แพ้ไก่", "Amoxicillin 250 mg"), false);

  const mgr = await login("manager@vet.local");
  const code = `TEST-DOSE-${Date.now()}`;
  const med = await call("POST", "/medicines", mgr, { code, name: "Testcillin 100 mg", category: "medicine", unit: "เม็ด", strength_mg: 100 });
  assert.equal(med.status, 201, JSON.stringify(med.body));
  try {
    const path = `/medicines/${med.body.medicine_id}/presets`;
    assert.equal((await call("PUT", path, recep, { presets: [] })).status, 403, "receptionist cannot set doses");
    assert.equal((await call("PUT", path, vet, { presets: [{ species: "fish", dose_mg_per_kg: 1 }] })).status, 400);
    assert.equal((await call("PUT", path, vet, { presets: [{ species: "dog", dose_mg_per_kg: 1 }, { species: "dog", dose_mg_per_kg: 2 }] })).status, 400, "duplicate species");
    assert.equal((await call("PUT", path, vet, { presets: [{ species: "dog" }] })).status, 400, "mg/kg required");
    assert.equal((await call("PUT", path, vet, { presets: [{ species: "dog", dose_mg_per_kg: 5, frequency: "HOURLY" }] })).status, 400);
    const ok = await call("PUT", path, vet, { presets: [
      { species: "dog", dose_mg_per_kg: 10, max_dose_mg: 400, route: "PO", frequency: "BID", timing: "AFTER_MEAL", duration_days: 7, note: "บดผสมอาหาร" },
      { species: "cat", dose_mg_per_kg: 5, frequency: "SID" },
    ] });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual(ok.body.map((p: any) => p.species), ["cat", "dog"]);
    // replacing drops species left out
    assert.equal((await call("PUT", path, vet, { presets: [{ species: "dog", dose_mg_per_kg: 12 }] })).status, 200);
    const listed = (await call("GET", `/medicines?q=${code}`, vet)).body[0];
    assert.deepEqual(listed.presets.map((p: any) => [p.species, Number(p.dose_mg_per_kg)]), [["dog", 12]]);
    const vac = (await db.query(`SELECT medicine_id FROM medicines WHERE category = 'vaccine' LIMIT 1`)).rows[0].medicine_id;
    assert.equal((await call("PUT", `/medicines/${vac}/presets`, vet, { presets: [{ species: "dog", dose_mg_per_kg: 1 }] })).status, 400, "vaccines have no mg/kg dose");
  } finally {
    await db.query(`DELETE FROM medicines WHERE medicine_id = $1`, [med.body.medicine_id]);
  }
});

test.after(async () => {
  // remove clinics created by these tests (and everything in them); clinic #1 / demo data stay
  // medical files uploaded by the tests: rows and stored objects
  if (createdFileIds.length) await db.query(`DELETE FROM medical_files WHERE file_id = ANY($1)`, [createdFileIds]);
  const mediaRoot = process.env.MEDIA_DIR ?? path.join(process.cwd(), ".media");
  for (const k of createdKeys) await rm(path.join(mediaRoot, k), { force: true });
  const ids = (await db.query(`SELECT clinic_id FROM clinics WHERE name LIKE $1`, [`${TEST_CLINIC_PREFIX}%`])).rows.map((r) => r.clinic_id);
  if (ids.length) {
    for (const t of ["medicine_dose_presets", "medical_files", "invoice_items", "invoices", "boarding_logs", "boardings", "stock_movements", "vaccinations", "prescriptions", "treatments",
                     "visits", "appointments", "pets", "owners", "stock_lots", "medicines", "services", "cages", "clinic_documents", "clinic_license_checks"])
      await db.query(`DELETE FROM ${t} WHERE clinic_id = ANY($1)`, [ids]);
    await db.query(`DELETE FROM users WHERE clinic_id = ANY($1)`, [ids]);
    await db.query(`DELETE FROM clinics WHERE clinic_id = ANY($1)`, [ids]);
  }
  await db.end();
});
