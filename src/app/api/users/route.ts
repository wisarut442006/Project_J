import bcrypt from "bcryptjs";
import { badRequest, body, optStr, reqStr, route } from "@/lib/api";
import { query, withTransaction } from "@/lib/db";
import { ALL_ROLES, type Role } from "@/lib/roles";

const USER_LIST_SQL = `
  SELECT u.user_id, u.email, u.full_name, u.phone, u.is_active, u.last_login_at, u.created_at,
         COALESCE(array_agg(r.code ORDER BY r.role_id) FILTER (WHERE r.code IS NOT NULL), '{}') AS roles
    FROM users u LEFT JOIN user_roles ur ON ur.user_id = u.user_id LEFT JOIN roles r ON r.role_id = ur.role_id`;

function parseRoles(v: unknown): Role[] {
  if (!Array.isArray(v) || !v.length) throw badRequest("กรุณาเลือกบทบาทอย่างน้อย 1 บทบาท");
  for (const r of v) if (!ALL_ROLES.includes(r)) throw badRequest(`บทบาทไม่ถูกต้อง: ${r}`);
  return [...new Set(v as Role[])];
}

// GET /api/users — Manager
export const GET = route(["MANAGER"], async () => query(`${USER_LIST_SQL} GROUP BY u.user_id ORDER BY u.user_id`));

// POST /api/users — Manager: create staff account
export const POST = route(
  ["MANAGER"],
  async ({ req }) => {
    const b = await body(req);
    const password = reqStr(b.password, "รหัสผ่าน");
    if (password.length < 8) throw badRequest("รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร");
    const roles = parseRoles(b.roles);
    return withTransaction(async (c) => {
      const u = (
        await c.query(
          `INSERT INTO users (email, password_hash, full_name, phone) VALUES ($1,$2,$3,$4)
           RETURNING user_id, email, full_name, phone, is_active`,
          [reqStr(b.email, "อีเมล").toLowerCase(), await bcrypt.hash(password, 10), reqStr(b.full_name, "ชื่อ-นามสกุล"), optStr(b.phone)],
        )
      ).rows[0];
      await c.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, role_id FROM roles WHERE code = ANY($2::text[])`, [u.user_id, roles]);
      return { ...u, roles };
    });
  },
  { status: 201 },
);
