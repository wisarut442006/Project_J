import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import type { OtpPurpose } from "./otp";
import { OTP_RESEND_SEC, OTP_TTL_SEC } from "./otp";

const CLINIC = process.env.CLINIC_NAME || "PetCare Animal Hospital";

export const smtpConfigured = () => !!process.env.SMTP_HOST;

let transport: Transporter | null = null;
function getTransport() {
  transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  return transport;
}

const SUBJECT: Record<OtpPurpose, string> = {
  REGISTER: "รหัสยืนยันการสมัครสมาชิก",
  RESET_PASSWORD: "รหัสสำหรับตั้งรหัสผ่านใหม่",
};

function otpHtml(code: string, purpose: OtpPurpose) {
  const minutes = Math.round(OTP_TTL_SEC / 60);
  const intro =
    purpose === "REGISTER"
      ? "ขอบคุณที่สมัครสมาชิก กรุณาใช้รหัสด้านล่างเพื่อยืนยันอีเมลของคุณ"
      : "มีการขอตั้งรหัสผ่านใหม่สำหรับบัญชีของคุณ กรุณาใช้รหัสด้านล่าง";
  return `<!doctype html><html><body style="margin:0;background:#f8fafc;font-family:Tahoma,'Noto Sans Thai',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
    <table width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
      <tr><td style="background:#0d9488;color:#fff;padding:20px 28px;font-size:18px;font-weight:bold">${CLINIC}</td></tr>
      <tr><td style="padding:28px;color:#475569;font-size:15px;line-height:1.6">
        <p style="margin:0 0 8px;color:#0f172a;font-size:17px;font-weight:bold">${SUBJECT[purpose]}</p>
        <p style="margin:0 0 20px">${intro}</p>
        <p style="margin:0 0 20px;text-align:center"><span style="display:inline-block;letter-spacing:10px;font-size:32px;font-weight:bold;color:#0f172a;background:#fffbeb;border:1px solid #fcd34d;border-radius:12px;padding:12px 20px">${code}</span></p>
        <p style="margin:0">รหัสนี้ใช้ได้ครั้งเดียวภายใน ${minutes} นาที หากคุณไม่ได้ทำรายการนี้ โปรดเพิกเฉยต่ออีเมลฉบับนี้</p>
      </td></tr>
    </table>
  </td></tr></table></body></html>`;
}

/**
 * Sends the OTP e-mail. Without SMTP settings the code is printed to the server console
 * (development); returns whether a real e-mail was sent.
 */
export async function sendOtpMail(to: string, code: string, purpose: OtpPurpose): Promise<boolean> {
  if (!smtpConfigured()) {
    console.log(`[mail:dev] ${purpose} OTP for ${to}: ${code}`);
    return false;
  }
  await getTransport().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to,
    subject: `${SUBJECT[purpose]} — ${CLINIC}`,
    text: `${SUBJECT[purpose]}: ${code} (ใช้ได้ภายใน ${Math.round(OTP_TTL_SEC / 60)} นาที)`,
    html: otpHtml(code, purpose),
  });
  return true;
}

/** Response fields describing an OTP that was just sent. Exposes the code only in development without SMTP. */
export function otpSentInfo(code: string | null, delivered: boolean) {
  const showCode = !delivered && code && process.env.NODE_ENV !== "production";
  return { expires_in: OTP_TTL_SEC, resend_after: OTP_RESEND_SEC, ...(showCode ? { dev_otp: code } : {}) };
}
