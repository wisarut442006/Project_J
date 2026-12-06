import { body, publicRoute, reqEmail } from "@/lib/api";
import { queryOne } from "@/lib/db";
import { otpSentInfo, sendOtpMail } from "@/lib/services/mail";
import { issueOtp } from "@/lib/services/otp";

// POST /api/auth/forgot-password — Public: e-mails a reset OTP.
// Same response whether or not the e-mail has an account (no account enumeration).
export const POST = publicRoute(async ({ req }) => {
  const b = await body(req);
  const email = reqEmail(b.email);

  const user = await queryOne<{ user_id: number }>(`SELECT user_id FROM users WHERE lower(email) = $1 AND is_active`, [email]);
  const code = await issueOtp(email, "RESET_PASSWORD"); // rate-limited the same way for every address
  const delivered = user ? await sendOtpMail(email, code, "RESET_PASSWORD") : false;
  return {
    ok: true,
    message: "หากอีเมลนี้มีบัญชีอยู่ ระบบได้ส่งรหัส OTP ไปแล้ว",
    ...otpSentInfo(user ? code : null, delivered),
  };
});
