import { body, conflict, publicRoute, reqEmail } from "@/lib/api";
import { queryOne } from "@/lib/db";
import { otpSentInfo, sendOtpMail } from "@/lib/services/mail";
import { issueOtp } from "@/lib/services/otp";

// POST /api/auth/register/send-otp — Public: sign-up step 1, e-mail a 6-digit code to verify the address
export const POST = publicRoute(async ({ req }) => {
  const email = reqEmail((await body(req)).email);
  const exists = await queryOne(`SELECT 1 FROM users WHERE lower(email) = $1`, [email]);
  if (exists) throw conflict("อีเมลนี้มีบัญชีอยู่แล้ว กรุณาเข้าสู่ระบบ หรือใช้เมนูลืมรหัสผ่าน");

  const code = await issueOtp(email, "REGISTER");
  const delivered = await sendOtpMail(email, code, "REGISTER");
  return { ok: true, email, ...otpSentInfo(code, delivered) };
});
