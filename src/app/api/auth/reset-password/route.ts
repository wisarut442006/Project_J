import bcrypt from "bcryptjs";
import { ApiError, body, publicRoute, reqPassword } from "@/lib/api";
import { passwordFingerprint, readCookie, RESET_TICKET_COOKIE, verifyResetTicket } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { clearFailures } from "@/lib/services/loginThrottle";
import { issueSession, loadAuthUser } from "@/lib/services/session";

const EXPIRED = "การยืนยันรหัส OTP หมดอายุหรือถูกใช้ไปแล้ว กรุณาขอรหัสใหม่";

// POST /api/auth/reset-password — Public: { new_password } + ticket from /forgot-password/verify-otp.
// Updates the bcrypt hash, revokes every refresh token (signs out other devices), clears a login
// lockout and signs in. The ticket is single use: it is bound to the old password hash.
export const POST = publicRoute(async ({ req }) => {
  const b = await body(req);
  const token = typeof b.reset_token === "string" ? b.reset_token : readCookie(req, RESET_TICKET_COOKIE);
  const ticket = await verifyResetTicket(token);
  if (!ticket) throw new ApiError(401, EXPIRED);
  const hash = await bcrypt.hash(reqPassword(b.new_password, "รหัสผ่านใหม่"), 10);

  const userId = await withTransaction(async (c) => {
    const u = await c.query<{ user_id: number; password_hash: string | null }>(
      `SELECT user_id, password_hash FROM users WHERE lower(email) = $1 AND is_active FOR UPDATE`,
      [ticket.email],
    );
    const row = u.rows[0];
    if (!row || passwordFingerprint(row.password_hash) !== ticket.fingerprint) throw new ApiError(401, EXPIRED);
    await c.query(
      `UPDATE users SET password_hash = $2, email_verified_at = COALESCE(email_verified_at, now()), last_login_at = now() WHERE user_id = $1`,
      [row.user_id, hash],
    );
    await c.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [row.user_id]);
    await clearFailures(c, ticket.email); // a reset unlocks a locked-out account
    return row.user_id;
  });

  const res = await issueSession((await loadAuthUser(userId))!);
  res.cookies.set(RESET_TICKET_COOKIE, "", { path: "/api/auth/reset-password", maxAge: 0 });
  return res;
});
