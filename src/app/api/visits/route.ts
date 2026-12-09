import { ApiError, badRequest, body, conflict, oneOf, optStr, reqInt, route } from "@/lib/api";
import { withTransaction } from "@/lib/db";

// POST /api/visits — open a new queue ticket (check-in from appointment or walk-in) → WAITING
export const POST = route(
  ["RECEPTIONIST", "MANAGER"],
  async ({ req, user }) => {
    const b = await body(req);
    const petId = reqInt(b.pet_id, "pet_id");
    const appointmentId = b.appointment_id ? reqInt(b.appointment_id, "appointment_id") : null;
    const priority = oneOf(b.priority ?? "normal", ["normal", "urgent"] as const, "priority");
    let doctorId = b.doctor_id ? reqInt(b.doctor_id, "doctor_id") : null;
    let complaint = optStr(b.chief_complaint);

    return withTransaction(async (c) => {
      // serialize queue-number generation per day
      await c.query(`SELECT pg_advisory_xact_lock(hashtext('visit-queue:' || app_clinic_id() || ':' || (now() AT TIME ZONE 'Asia/Bangkok')::date))`);

      const pet = (await c.query(`SELECT pet_id, is_deceased FROM pets WHERE pet_id = $1`, [petId])).rows[0];
      if (!pet) throw new ApiError(404, "ไม่พบสัตว์เลี้ยง");

      const active = (
        await c.query(
          `SELECT visit_id, queue_no FROM visits
            WHERE pet_id = $1 AND visit_date = (now() AT TIME ZONE 'Asia/Bangkok')::date
              AND status IN ('WAITING','IN_PROGRESS','DISPENSING')`,
          [petId],
        )
      ).rows[0];
      if (active) throw conflict(`สัตว์เลี้ยงนี้มีคิววันนี้อยู่แล้ว (คิวที่ ${active.queue_no})`);

      if (appointmentId) {
        const appt = (await c.query(`SELECT * FROM appointments WHERE appointment_id = $1 FOR UPDATE`, [appointmentId])).rows[0];
        if (!appt || appt.pet_id !== petId) throw badRequest("นัดหมายไม่ตรงกับสัตว์เลี้ยง");
        if (!["pending", "confirmed"].includes(appt.status)) throw badRequest("นัดหมายนี้ไม่อยู่ในสถานะที่เช็กอินได้");
        await c.query(`UPDATE appointments SET status = 'checked_in' WHERE appointment_id = $1`, [appointmentId]);
        doctorId = doctorId ?? appt.doctor_id;
        complaint = complaint ?? appt.reason;
      }

      const r = await c.query(
        `INSERT INTO visits (pet_id, doctor_id, appointment_id, queue_no, priority, status, chief_complaint, created_by)
         VALUES ($1, $2, $3,
                 (SELECT COALESCE(MAX(queue_no), 0) + 1 FROM visits WHERE visit_date = (now() AT TIME ZONE 'Asia/Bangkok')::date),
                 $4, 'WAITING', $5, $6)
         RETURNING *`,
        [petId, doctorId, appointmentId, priority, complaint, user.userId],
      );
      return r.rows[0];
    });
  },
  { status: 201 },
);
