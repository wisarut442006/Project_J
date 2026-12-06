import { body, isStaff, optStr, reqDate, reqInt, reqStr, route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";
import { assertPetAccess } from "@/lib/services/pets";

/**
 * GET /api/vaccinations?view=due|history&days=30&pet_id=
 *  - due: latest dose per (pet, vaccine) whose next_due_date is overdue or within `days`
 *  - history: all records
 */
export const GET = route("any", async ({ user, url }) => {
  const sp = url.searchParams;
  const view = sp.get("view") ?? "due";
  const days = Number(sp.get("days") ?? 30);
  const petId = sp.get("pet_id");
  const ownerFilter = isStaff(user) ? null : (user.ownerId ?? -1);
  if (view === "due") {
    return query(
      `SELECT * FROM (
         SELECT DISTINCT ON (va.pet_id, va.vaccine_name)
                va.*, p.name AS pet_name, p.species, o.owner_id, o.full_name AS owner_name, o.phone AS owner_phone,
                (va.next_due_date - CURRENT_DATE) AS days_left
           FROM vaccinations va JOIN pets p ON p.pet_id = va.pet_id JOIN owners o ON o.owner_id = p.owner_id
          WHERE ($2::int IS NULL OR o.owner_id = $2::int) AND ($3::int IS NULL OR va.pet_id = $3::int)
          ORDER BY va.pet_id, va.vaccine_name, va.vaccinated_at DESC
       ) latest
       WHERE next_due_date IS NOT NULL AND next_due_date <= CURRENT_DATE + $1::int
       ORDER BY next_due_date`,
      [days, ownerFilter, petId ? Number(petId) : null],
    );
  }
  return query(
    `SELECT va.*, p.name AS pet_name, p.species, o.full_name AS owner_name, u.full_name AS vet_name
       FROM vaccinations va JOIN pets p ON p.pet_id = va.pet_id JOIN owners o ON o.owner_id = p.owner_id
       LEFT JOIN users u ON u.user_id = va.vet_id
      WHERE ($1::int IS NULL OR o.owner_id = $1::int) AND ($2::int IS NULL OR va.pet_id = $2::int)
      ORDER BY va.vaccinated_at DESC, va.vaccine_record_id DESC LIMIT 300`,
    [ownerFilter, petId ? Number(petId) : null],
  );
});

// POST /api/vaccinations — Vet: record a vaccination (e.g. given elsewhere; no stock movement)
export const POST = route(
  ["VET"],
  async ({ req, user }) => {
    const b = await body(req);
    const petId = reqInt(b.pet_id, "pet_id");
    await assertPetAccess(user, petId);
    return queryOne(
      `INSERT INTO vaccinations (pet_id, medicine_id, vaccine_name, dose_no, vaccinated_at, next_due_date, vet_id, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [petId, b.medicine_id ? reqInt(b.medicine_id, "medicine_id") : null, reqStr(b.vaccine_name, "ชื่อวัคซีน"),
       b.dose_no ? reqInt(b.dose_no, "dose_no") : 1, reqDate(b.vaccinated_at, "วันที่ฉีด"), optStr(b.next_due_date),
       user.userId, optStr(b.notes)],
    );
  },
  { status: 201 },
);
