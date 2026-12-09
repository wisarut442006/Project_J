import { body, isStaff, notFound, reqInt, route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";
import { assertPetAccess, petFields } from "@/lib/services/pets";

type P = { id: string };

// GET /api/pets/:id — every role (owners: own pets only): profile, allergies, medical history, vaccines
export const GET = route<P>("any", async ({ user, params }) => {
  const id = reqInt(params.id, "pet_id");
  await assertPetAccess(user, id);
  const pet = await queryOne(
    `SELECT p.*, o.full_name AS owner_name, o.phone AS owner_phone, o.hn, o.email AS owner_email, o.address AS owner_address,
            date_part('year', age(p.birth_date))::int AS age_years, date_part('month', age(p.birth_date))::int AS age_months
       FROM pets p JOIN owners o ON o.owner_id = p.owner_id WHERE p.pet_id = $1`,
    [id],
  );
  if (!pet) throw notFound();
  // clinical working notes (HPI, differentials, internal note…) are for staff only — never in the owner view
  const staffCols = isStaff(user)
    ? `t.respiratory_rate, t.hpi, t.differential_diagnoses, t.advice, t.internal_note, v.triaged_at,
       (SELECT count(*)::int FROM medical_files mf WHERE mf.visit_id = v.visit_id AND mf.deleted_at IS NULL) AS file_count,`
    : "";
  // structured prescription fields for "repeat last prescription" in the OPD (staff only)
  const rxStaff = isStaff(user) ? `, 'medicine_id', pr.medicine_id, 'dose_amount', pr.dose_amount, 'dose_unit', pr.dose_unit, 'timing', pr.timing` : "";
  const [history, vaccinations, appointments, boardings] = await Promise.all([
    query(
      `SELECT v.visit_id, v.visit_date, v.status, v.chief_complaint, d.full_name AS doctor_name,
              t.treatment_id, t.symptoms, t.examination, t.diagnosis, t.procedures, t.plan, t.weight_kg, t.temperature_c, t.heart_rate, ${staffCols}
              COALESCE((SELECT json_agg(json_build_object('name', m.name, 'quantity', pr.quantity, 'unit', m.unit, 'dosage', pr.dosage, 'route', pr.route, 'frequency', pr.frequency, 'duration_days', pr.duration_days${rxStaff}) ORDER BY pr.prescription_id)
                          FROM prescriptions pr JOIN medicines m ON m.medicine_id = pr.medicine_id
                         WHERE pr.treatment_id = t.treatment_id), '[]') AS prescriptions
         FROM visits v
         LEFT JOIN treatments t ON t.visit_id = v.visit_id
         LEFT JOIN users d ON d.user_id = COALESCE(t.vet_id, v.doctor_id)
        WHERE v.pet_id = $1 AND v.status <> 'CANCELLED'
        ORDER BY v.visit_date DESC, v.visit_id DESC`,
      [id],
    ),
    query(
      `SELECT va.*, u.full_name AS vet_name FROM vaccinations va LEFT JOIN users u ON u.user_id = va.vet_id
        WHERE va.pet_id = $1 ORDER BY va.vaccinated_at DESC`,
      [id],
    ),
    query(
      `SELECT a.*, u.full_name AS doctor_name FROM appointments a LEFT JOIN users u ON u.user_id = a.doctor_id
        WHERE a.pet_id = $1 ORDER BY a.appointment_at DESC LIMIT 30`,
      [id],
    ),
    query(
      `SELECT b.*, c.code AS cage_code FROM boardings b JOIN cages c ON c.cage_id = b.cage_id
        WHERE b.pet_id = $1 ORDER BY b.check_in_date DESC LIMIT 20`,
      [id],
    ),
  ]);
  return { ...pet, history, vaccinations, appointments, boardings };
});

export const PATCH = route<P>(["RECEPTIONIST", "VET", "NURSE", "MANAGER"], async ({ req, params }) => {
  const id = reqInt(params.id, "pet_id");
  const f = petFields(await body(req));
  const row = await queryOne(
    `UPDATE pets SET name=$2, species=$3, breed=$4, sex=$5, neutered=$6, birth_date=$7, weight_kg=$8, color=$9,
            microchip=$10, allergies=$11, notes=$12 WHERE pet_id=$1 RETURNING *`,
    [id, f.name, f.species, f.breed, f.sex, f.neutered, f.birth_date, f.weight_kg, f.color, f.microchip, f.allergies, f.notes],
  );
  if (!row) throw notFound();
  return row;
});
