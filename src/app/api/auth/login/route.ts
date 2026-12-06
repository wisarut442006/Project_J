import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { body, publicRoute, reqStr } from "@/lib/api";
import { withTransaction } from "@/lib/db";
import { clearFailures, LOGIN_LOCK_MIN, lockedMessage, lockThrottleRow, recordFailure } from "@/lib/services/loginThrottle";
import { issueSession, loadAuthUser } from "@/lib/services/session";

const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

type Outcome =
  | { kind: "locked"; minutes: number }
  | { kind: "wrong"; left: number }
  | { kind: "inactive" }
  | { kind: "ok"; userId: number };

// POST /api/auth/login — Public: verify credentials, issue Access + Refresh tokens.
// 5 wrong passwords in a row lock the e-mail for 15 minutes (429), even for the right password.
export const POST = publicRoute(async ({ req }) => {
  const b = await body(req);
  const email = reqStr(b.email, "อีเมล").toLowerCase();
  const password = reqStr(b.password, "รหัสผ่าน");

  const outcome = await withTransaction<Outcome>(async (c) => {
    const state = await lockThrottleRow(c, email); // same handling for unknown e-mails (no enumeration)
    if (state.locked) return { kind: "locked", minutes: state.minutesLeft };

    const r = await c.query<{ user_id: number; password_hash: string | null; is_active: boolean }>(
      `SELECT user_id, password_hash, is_active FROM users WHERE lower(email) = $1`,
      [email],
    );
    const row = r.rows[0];
    // compare even when the user is missing to keep timing similar
    const ok = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
    if (!row || !row.password_hash || !ok) {
      const left = await recordFailure(c, email);
      return left === 0 ? { kind: "locked", minutes: LOGIN_LOCK_MIN } : { kind: "wrong", left };
    }
    if (!row.is_active) return { kind: "inactive" };
    await clearFailures(c, email);
    await c.query(`UPDATE users SET last_login_at = now() WHERE user_id = $1`, [row.user_id]);
    return { kind: "ok", userId: row.user_id };
  });

  switch (outcome.kind) {
    case "locked":
      return NextResponse.json({ error: lockedMessage(outcome.minutes) }, { status: 429 });
    case "wrong":
      return NextResponse.json({ error: `อีเมลหรือรหัสผ่านไม่ถูกต้อง (เหลือ ${outcome.left} ครั้ง)` }, { status: 401 });
    case "inactive":
      return NextResponse.json({ error: "บัญชีนี้ถูกระงับการใช้งาน" }, { status: 403 });
    case "ok":
      return issueSession((await loadAuthUser(outcome.userId))!);
  }
});
