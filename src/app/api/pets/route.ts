import { body, reqInt, route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";
import { petFields } from "@/lib/services/pets";

// GET /api/pets?q=&owner_id= — search pets
export const GET = route(["RECEPTIONIST", "VET", "NURSE", "MANAGER"], async ({ url }) => {
  const q = url.searchParams.get("q")?.trim() ?? "";
  const ownerId = url.searchParams.get("owner_id");
  return query(
    `SELECT p.*, o.full_name AS owner_name, o.phone AS owner_phone, o.hn,
            date_part('year', age(p.birth_date))::int AS age_years,
            (SELECT max(v.visit_date) FROM visits v WHERE v.pet_id = p.pet_id) AS last_visit
       FROM pets p JOIN owners o ON o.owner_id = p.owner_id
      WHERE ($1 = '' OR p.name ILIKE '%' || $1 || '%' OR p.microchip ILIKE '%' || $1 || '%'
             OR o.full_name ILIKE '%' || $1 || '%' OR o.phone ILIKE '%' || $1 || '%' OR o.hn ILIKE '%' || $1 || '%')
        AND ($2::int IS NULL OR p.owner_id = $2::int)
      ORDER BY p.pet_id DESC
      LIMIT 200`,
    [q, ownerId ? Number(ownerId) : null],
  );
});

// POST /api/pets — add a pet and bind it to an owner
export const POST = route(
  ["RECEPTIONIST", "MANAGER"],
  async ({ req }) => {
    const b = await body(req);
    const ownerId = reqInt(b.owner_id, "owner_id");
    const f = petFields(b);
    return queryOne(
      `INSERT INTO pets (owner_id, name, species, breed, sex, neutered, birth_date, weight_kg, color, microchip, allergies, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [ownerId, f.name, f.species, f.breed, f.sex, f.neutered, f.birth_date, f.weight_kg, f.color, f.microchip, f.allergies, f.notes],
    );
  },
  { status: 201 },
);
