import { body, notFound, optStr, reqInt, reqStr, route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";

type P = { id: string };

export const GET = route<P>(["RECEPTIONIST", "VET", "NURSE", "MANAGER"], async ({ params }) => {
  const id = reqInt(params.id, "owner_id");
  const owner = await queryOne(`SELECT o.*, (o.user_id IS NOT NULL) AS has_portal FROM owners o WHERE owner_id = $1`, [id]);
  if (!owner) throw notFound("ไม่พบเจ้าของสัตว์");
  const [pets, stats] = await Promise.all([
    query(
      `SELECT p.*, date_part('year', age(p.birth_date))::int AS age_years,
              (SELECT max(v.visit_date) FROM visits v WHERE v.pet_id = p.pet_id) AS last_visit,
              (SELECT count(*)::int FROM visits v WHERE v.pet_id = p.pet_id AND v.status <> 'CANCELLED') AS visit_count,
              (SELECT min(d.next_due_date) FROM (
                 SELECT DISTINCT ON (va.vaccine_name) va.next_due_date FROM vaccinations va
                  WHERE va.pet_id = p.pet_id ORDER BY va.vaccine_name, va.vaccinated_at DESC) d) AS next_vaccine_due,
              (SELECT a.appointment_at FROM appointments a WHERE a.pet_id = p.pet_id
                  AND a.status IN ('pending','confirmed') AND a.appointment_at >= now()
                ORDER BY a.appointment_at LIMIT 1) AS next_appointment,
              EXISTS (SELECT 1 FROM boardings b WHERE b.pet_id = p.pet_id AND b.status = 'checked_in') AS is_boarding
         FROM pets p WHERE p.owner_id = $1 ORDER BY p.is_deceased, p.pet_id`,
      [id],
    ),
    queryOne(
      `SELECT (SELECT total FROM invoices WHERE owner_id = $1 AND status = 'pending') AS pending_total,
              (SELECT invoice_id FROM invoices WHERE owner_id = $1 AND status = 'pending') AS pending_invoice_id,
              (SELECT COALESCE(sum(total), 0) FROM invoices WHERE owner_id = $1 AND status = 'paid') AS lifetime_paid,
              (SELECT count(*)::int FROM invoices WHERE owner_id = $1 AND status = 'paid') AS paid_count`,
      [id],
    ),
  ]);
  return { ...owner, pets, stats };
});

export const PATCH = route<P>(["RECEPTIONIST", "MANAGER"], async ({ req, params }) => {
  const id = reqInt(params.id, "owner_id");
  const b = await body(req);
  const row = await queryOne(
    `UPDATE owners SET full_name = $2, phone = $3, email = $4, address = $5, line_id = $6 WHERE owner_id = $1 RETURNING *`,
    [id, reqStr(b.full_name, "ชื่อ-นามสกุล"), reqStr(b.phone, "เบอร์โทรศัพท์"), optStr(b.email), optStr(b.address), optStr(b.line_id)],
  );
  if (!row) throw notFound();
  return row;
});
