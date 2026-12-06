import bcrypt from "bcryptjs";
import { badRequest, body, notFound, optStr, reqInt, reqStr, route } from "@/lib/api";
import { withTransaction } from "@/lib/db";
import { ALL_ROLES, type Role } from "@/lib/roles";
import { clearFailures } from "@/lib/services/loginThrottle";

function parseRoles(v: unknown): Role[] {
  if (!Array.isArray(v) || !v.length) throw badRequest("กรุณาเลือกบทบาทอย่างน้อย 1 บทบาท");
  for (const r of v) if (!ALL_ROLES.includes(r)) throw badRequest(`บทบาทไม่ถูกต้อง: ${r}`);
  return [...new Set(v as Role[])];
}

// PATCH /api/users/:id — Manager: update profile, roles, active flag, reset password
export const PATCH = route<{ id: string }>(["MANAGER"], async ({ req, params, user }) => {
  const id = reqInt(params.id, "user_id");
  const b = await body(req);
  const roles = parseRoles(b.roles);
  const active = b.is_active !== false;
  if (id === user.userId && (!active || !roles.includes("MANAGER"))) {
    throw badRequest("ไม่สามารถลดสิทธิ์หรือระงับบัญชีของตนเองได้");
  }
  const newPassword = optStr(b.password);
  if (newPassword && newPassword.length < 8) throw badRequest("รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร");

  return withTransaction(async (c) => {
    const u = (
      await c.query(
        `UPDATE users SET full_name = $2, phone = $3, is_active = $4 WHERE user_id = $1
         RETURNING user_id, email, full_name, phone, is_active`,
        [id, reqStr(b.full_name, "ชื่อ-นามสกุล"), optStr(b.phone), active],
      )
    ).rows[0];
    if (!u) throw notFound("ไม่พบผู้ใช้");
    if (newPassword) {
      await c.query(`UPDATE users SET password_hash = $2 WHERE user_id = $1`, [id, await bcrypt.hash(newPassword, 10)]);
      await clearFailures(c, u.email); // manager-set password also unlocks the account
    }
    await c.query(`DELETE FROM user_roles WHERE user_id = $1`, [id]);
    await c.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, role_id FROM roles WHERE code = ANY($2::text[])`, [id, roles]);
    // force re-login when deactivated or password changed
    if (!active || newPassword) await c.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [id]);
    return { ...u, roles };
  });
});
