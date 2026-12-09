import bcrypt from "bcryptjs";
import { badRequest, body, optStr, reqStr, route } from "@/lib/api";
import { query, withTransaction } from "@/lib/db";

// GET /api/owners?q= — search owner by name / phone / HN
export const GET = route(["RECEPTIONIST", "VET", "NURSE", "MANAGER"], async ({ url }) => {
  const q = url.searchParams.get("q")?.trim() ?? "";
  // List view stays light for owners with many pets: a count + per-species breakdown, not every pet
  return query(
    `SELECT o.*, (o.user_id IS NOT NULL) AS has_portal,
            count(p.pet_id)::int AS pet_count,
            count(p.pet_id) FILTER (WHERE NOT p.is_deceased)::int AS active_pet_count,
            COALESCE((SELECT json_object_agg(s.species, s.n) FROM
                       (SELECT species, count(*)::int AS n FROM pets WHERE owner_id = o.owner_id GROUP BY species) s), '{}') AS species_count,
            (SELECT string_agg(name, ', ' ORDER BY pet_id) FROM
                       (SELECT name, pet_id FROM pets WHERE owner_id = o.owner_id ORDER BY pet_id LIMIT 3) t) AS pet_preview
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
