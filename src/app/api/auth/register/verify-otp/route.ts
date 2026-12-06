import { NextResponse } from "next/server";
import { badRequest, body, publicRoute, reqEmail, reqStr } from "@/lib/api";
import { EMAIL_TICKET_COOKIE, EMAIL_TICKET_TTL_SEC, signEmailTicket } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { checkOtp } from "@/lib/services/otp";

// POST /api/auth/register/verify-otp — Public: sign-up step 2, check the code → e-mail verification ticket
// (httpOnly cookie, also returned as verification_token for API clients). No account is created yet.
export const POST = publicRoute(async ({ req }) => {
  const b = await body(req);
  const email = reqEmail(b.email);
  const otp = reqStr(b.otp, "รหัส OTP");

  const check = await withTransaction((c) => checkOtp(c, email, "REGISTER", otp)); // commits the attempt counter
  if (!check.ok) throw badRequest(check.error);

  const token = await signEmailTicket(email);
  const res = NextResponse.json({ ok: true, email, verified: true, verification_token: token, expires_in: EMAIL_TICKET_TTL_SEC });
  res.cookies.set(EMAIL_TICKET_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/register",
    maxAge: EMAIL_TICKET_TTL_SEC,
  });
  return res;
});
