import { ApiError, body, publicRoute, reqPhone, reqStr } from "@/lib/api";
import { readCookie, SIGNUP_COOKIE, verifySignupTicket } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { createOwnerAccount, reqActiveClinic, issueSession, loadAuthUser } from "@/lib/services/session";

// POST /api/auth/google/complete — Public: finish a Google sign-up (name + phone) → OWNER account, signed in
export const POST = publicRoute(async ({ req }) => {
  const t = await verifySignupTicket(readCookie(req, SIGNUP_COOKIE));
  if (!t) throw new ApiError(401, "หมดเวลาการสมัครด้วย Google กรุณาเริ่มใหม่");
  const b = await body(req);
  const fullName = reqStr(b.full_name, "ชื่อ-นามสกุล");
  const phone = reqPhone(b.phone);

  const userId = await withTransaction(async (c) => {
    const existing = await c.query<{ user_id: number }>(`SELECT user_id FROM users WHERE google_sub = $1 OR lower(email) = $2`, [t.sub, t.email]);
    if (existing.rowCount) throw new ApiError(409, "อีเมลนี้มีบัญชีอยู่แล้ว กรุณาเข้าสู่ระบบด้วย Google อีกครั้ง");
    const clinicId = await reqActiveClinic(c, b.clinic_id);
    return createOwnerAccount(c, { clinicId, email: t.email, fullName, phone, passwordHash: null, googleSub: t.sub });
  });

  const res = await issueSession((await loadAuthUser(userId))!);
  res.cookies.set(SIGNUP_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
});
