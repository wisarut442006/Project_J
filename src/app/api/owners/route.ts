import bcrypt from "bcryptjs";
import { badRequest, body, optStr, reqStr, route } from "@/lib/api";
import { query, withTransaction } from "@/lib/db";

// GET /api/owners?q= — search owner by name / phone / HN
export const GET = route(["RECEPTIONIST", "VET", "MANAGER"], async ({ url }) => {
  const q = url.searchParams.get("q")?.trim() ?? "";
  return query(
    `SELECT o.*, (o.user_id IS NOT NULL) AS has_portal,
            COALESCE(json_agg(json_build_object('pet_id', p.pet_id, 'name', p.name, 'species', p.species, 'breed', p.breed)
                     ORDER BY p.pet_id) FILTER (WHERE p.pet_id IS NOT NULL), '[]') AS pets
       FROM owners o
       LEFT JOIN pets p ON p.owner_id = o.owner_id
      WHERE $1 = '' OR o.full_name ILIKE '%' || $1 || '%' OR o.phone ILIKE '%' || $1 || '%'
            OR o.hn ILIKE '%' || $1 || '%'
            OR EXISTS (SELECT 1 FROM pets p2 WHERE p2.owner_id = o.owner_id AND p2.name ILIKE '%' || $1 || '%')
      GROUP BY o.owner_id
      ORDER BY o.owner_id DESC
      LIMIT 100`,
    [q],
  );
});

// POST /api/owners — register a new owner (optionally create a portal account)
export const POST = route(
  ["RECEPTIONIST", "MANAGER"],
  async ({ req }) => {
    const b = await body(req);
    const fullName = reqStr(b.full_name, "ชื่อ-นามสกุล");
    const phone = reqStr(b.phone, "เบอร์โทรศัพท์");
    const email = optStr(b.email)?.toLowerCase() ?? null;
    const portalPassword = optStr(b.portal_password);

    return withTransaction(async (c) => {
      let userId: number | null = null;
      if (portalPassword) {
        if (!email) throw badRequest("ต้องระบุอีเมลเพื่อเปิดบัญชีพอร์ทัล");
        const u = await c.query(
          `INSERT INTO users (email, password_hash, full_name, phone) VALUES ($1,$2,$3,$4) RETURNING user_id`,
          [email, await bcrypt.hash(portalPassword, 10), fullName, phone],
        );
        userId = u.rows[0].user_id;
        await c.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, role_id FROM roles WHERE code = 'OWNER'`, [userId]);
      }
      const r = await c.query(
        `INSERT INTO owners (full_name, phone, email, address, line_id, user_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [fullName, phone, email, optStr(b.address), optStr(b.line_id), userId],
      );
      return r.rows[0];
    });
  },
  { status: 201 },
);
