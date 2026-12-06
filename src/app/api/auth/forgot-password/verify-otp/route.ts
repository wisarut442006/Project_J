import { NextResponse } from "next/server";
import { badRequest, body, publicRoute, reqEmail, reqStr } from "@/lib/api";
import { passwordFingerprint, RESET_TICKET_COOKIE, RESET_TICKET_TTL_SEC, signResetTicket } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { checkOtp } from "@/lib/services/otp";

const INVALID = "รหัส OTP หมดอายุหรือไม่ถูกต้อง กรุณาขอรหัสใหม่";

// POST /api/auth/forgot-password/verify-otp — Public: check the reset code → password-reset ticket
// (httpOnly cookie, also returned as reset_token). The password is changed by POST /api/auth/reset-password.
export const POST = publicRoute(async ({ req }) => {
  const b = await body(req);
  const email = reqEmail(b.email);
  const otp = reqStr(b.otp, "รหัส OTP");

  const result = await withTransaction(async (c) => {
    const check = await checkOtp(c, email, "RESET_PASSWORD", otp);
    if (!check.ok) return { error: check.error }; // commit the attempt counter
    const u = await c.query<{ password_hash: string | null }>(`SELECT password_hash FROM users WHERE lower(email) = $1 AND is_active`, [email]);
    if (!u.rowCount) return { error: INVALID };
    return { fingerprint: passwordFingerprint(u.rows[0].password_hash) };
  });
  if ("error" in result) throw badRequest(result.error!);

  const token = await signResetTicket(email, result.fingerprint!);
  const res = NextResponse.json({ ok: true, email, verified: true, reset_token: token, expires_in: RESET_TICKET_TTL_SEC });
  res.cookies.set(RESET_TICKET_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/reset-password",
    maxAge: RESET_TICKET_TTL_SEC,
  });
  return res;
});
