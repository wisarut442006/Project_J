import { badRequest, body, conflict, isStaff, oneOf, optStr, reqInt, reqStr, route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";
import { assertPetAccess } from "@/lib/services/pets";

const TYPES = ["checkup", "vaccine", "followup", "surgery", "grooming"] as const;

// GET /api/appointments?from=YYYY-MM-DD&to=YYYY-MM-DD&doctor_id=&status= — every role (owners: own pets)
export const GET = route("any", async ({ user, url }) => {
  const sp = url.searchParams;
  const from = sp.get("from");
  const to = sp.get("to");
  const doctorId = sp.get("doctor_id");
  const status = sp.get("status");
  return query(
    `SELECT a.*, p.name AS pet_name, p.species, o.owner_id, o.full_name AS owner_name, o.phone AS owner_phone,
            u.full_name AS doctor_name
       FROM appointments a
       JOIN pets p ON p.pet_id = a.pet_id
       JOIN owners o ON o.owner_id = p.owner_id
       LEFT JOIN users u ON u.user_id = a.doctor_id
      WHERE ($1::date IS NULL OR a.appointment_at >= $1::date)
        AND ($2::date IS NULL OR a.appointment_at < $2::date + 1)
        AND ($3::int IS NULL OR a.doctor_id = $3::int)
        AND ($4::text IS NULL OR a.status = $4::text)
        AND ($5::int IS NULL OR o.owner_id = $5::int)
      ORDER BY a.appointment_at`,
    [from, to, doctorId ? Number(doctorId) : null, status, isStaff(user) ? null : (user.ownerId ?? -1)],
  );
});

// POST /api/appointments — every role: create a booking (owner → pending, staff → confirmed)
export const POST = route(
  "any",
  async ({ user, req }) => {
    const b = await body(req);
    const petId = reqInt(b.pet_id, "pet_id");
    await assertPetAccess(user, petId);
    const at = reqStr(b.appointment_at, "วันเวลานัด");
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(at)) throw badRequest("วันเวลานัดต้องอยู่ในรูปแบบ YYYY-MM-DDTHH:mm");
    const type = oneOf(b.type ?? "checkup", TYPES, "ประเภทนัด");
    const doctorId = b.doctor_id ? reqInt(b.doctor_id, "doctor_id") : null;
    const duration = b.duration_min ? reqInt(b.duration_min, "duration_min", 10) : 30;

    const past = await queryOne(`SELECT ($1::timestamp AT TIME ZONE 'Asia/Bangkok') < now() AS past`, [at]);
    if (past?.past) throw badRequest("ไม่สามารถนัดหมายย้อนหลังได้");

    if (doctorId) {
      const clash = await queryOne(
        `SELECT appointment_id FROM appointments
          WHERE doctor_id = $1 AND status IN ('pending','confirmed','checked_in')
            AND tstzrange(appointment_at, appointment_at + make_interval(mins => duration_min))
                && tstzrange($2::timestamp AT TIME ZONE 'Asia/Bangkok', ($2::timestamp AT TIME ZONE 'Asia/Bangkok') + make_interval(mins => $3))`,
        [doctorId, at, duration],
      );
      if (clash) throw conflict("แพทย์มีนัดหมายอื่นในช่วงเวลานี้แล้ว");
    }

    return queryOne(
      `INSERT INTO appointments (pet_id, doctor_id, appointment_at, duration_min, type, reason, status, created_by)
       VALUES ($1, $2, $3::timestamp AT TIME ZONE 'Asia/Bangkok', $4, $5, $6, $7, $8) RETURNING *`,
      [petId, doctorId, at, duration, type, optStr(b.reason), isStaff(user) ? "confirmed" : "pending", user.userId],
    );
  },
  { status: 201 },
);
