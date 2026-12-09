import { notFound, reqInt, route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";

// GET /api/visits/:id — visit detail for the OPD screen
export const GET = route<{ id: string }>(["RECEPTIONIST", "VET", "NURSE", "MANAGER"], async ({ params }) => {
  const id = reqInt(params.id, "visit_id");
  const visit = await queryOne(
    `SELECT v.*, p.name AS pet_name, p.species, p.breed, p.sex, p.birth_date, p.weight_kg AS pet_weight, p.allergies, p.notes AS pet_notes,
            date_part('year', age(p.birth_date))::int AS age_years, date_part('month', age(p.birth_date))::int AS age_months,
            o.full_name AS owner_name, o.phone AS owner_phone, o.hn, u.full_name AS doctor_name, tr.full_name AS triaged_by_name,
            row_to_json(t) AS treatment
       FROM visits v
       JOIN pets p ON p.pet_id = v.pet_id
       JOIN owners o ON o.owner_id = p.owner_id
       LEFT JOIN users u ON u.user_id = v.doctor_id
       LEFT JOIN users tr ON tr.user_id = v.triaged_by
       LEFT JOIN treatments t ON t.visit_id = v.visit_id
      WHERE v.visit_id = $1`,
    [id],
  );
  if (!visit) throw notFound("ไม่พบคิว");
  const prescriptions = visit.treatment
    ? await query(
        `SELECT pr.*, m.name, m.unit FROM prescriptions pr JOIN medicines m ON m.medicine_id = pr.medicine_id WHERE pr.treatment_id = $1`,
        [visit.treatment.treatment_id],
      )
    : [];
  return { ...visit, prescriptions };
});
