import bcrypt from "bcryptjs";
import { ApiError, badRequest, body, conflict, oneOf, optStr, publicRoute, reqPassword, reqPhone, reqStr } from "@/lib/api";
import { EMAIL_TICKET_COOKIE, readCookie, verifyEmailTicket } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { issueSession, loadAuthUser } from "@/lib/services/session";

/**
 * POST /api/auth/register/clinic — Public: a clinic signs up for the system.
 * Needs the e-mail ticket from /register/verify-otp (same OTP flow as owner sign-up).
 * Creates the clinic in status pending_license and its first MANAGER account, then signs in.
 * Nothing else works for the clinic until its licences pass verification (/onboarding).
 * body: { clinic: { name, clinic_type, phone, address, province }, full_name, phone, password }
 */
export const POST = publicRoute(async ({ req }) => {
  const b = await body<{ clinic?: Record<string, unknown>; full_name?: unknown; phone?: unknown; password?: unknown; verification_token?: unknown }>(req);
  const token = typeof b.verification_token === "string" ? b.verification_token : readCookie(req, EMAIL_TICKET_COOKIE);
  const email = await verifyEmailTicket(token);
  if (!email) throw new ApiError(401, "กรุณายืนยันอีเมลด้วยรหัส OTP ก่อน (หรือการยืนยันหมดอายุแล้ว)");

  const c = b.clinic ?? {};
  const clinicName = reqStr(c.name, "ชื่อสถานพยาบาลสัตว์");
  if (clinicName.length > 200) throw badRequest("ชื่อคลินิกยาวเกินไป");
  const clinicType = oneOf(c.clinic_type, ["overnight", "no_overnight"] as const, "ประเภทสถานพยาบาล");
  const clinicPhone = reqPhone(c.phone);
  const address = reqStr(c.address, "ที่อยู่คลินิก");
  const province = reqStr(c.province, "จังหวัด");
  const fullName = reqStr(b.full_name, "ชื่อ-นามสกุลผู้จัดการ");
  const phone = reqPhone(b.phone);
  const passwordHash = await bcrypt.hash(reqPassword(b.password), 10);

  // runs outside any clinic context (public): clinic_id is set explicitly
  const userId = await withTransaction(async (t) => {
    const taken = await t.query(`SELECT 1 FROM users WHERE lower(email) = $1`, [email]);
    if (taken.rowCount) throw conflict("อีเมลนี้มีบัญชีอยู่แล้ว กรุณาเข้าสู่ระบบ");
    const clinic = await t.query<{ clinic_id: number }>(
      `INSERT INTO clinics (name, clinic_type, phone, email, address, province, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending_license') RETURNING clinic_id`,
      [clinicName, clinicType, clinicPhone, email, address, province],
    );
    const clinicId = clinic.rows[0].clinic_id;
    const u = await t.query<{ user_id: number }>(
      `INSERT INTO users (clinic_id, email, password_hash, full_name, phone, email_verified_at, last_login_at)
       VALUES ($1, $2, $3, $4, $5, now(), now()) RETURNING user_id`,
      [clinicId, email, passwordHash, fullName, optStr(phone)],
    );
    await t.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, role_id FROM roles WHERE code = 'MANAGER'`, [u.rows[0].user_id]);
    return u.rows[0].user_id;
  });

  const res = await issueSession((await loadAuthUser(userId))!);
  res.cookies.set(EMAIL_TICKET_COOKIE, "", { path: "/api/auth/register", maxAge: 0 });
  return res;
});
