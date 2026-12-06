import { conflict, notFound, reqInt, route } from "@/lib/api";
import { withTransaction } from "@/lib/db";

// PATCH /api/visits/:id/cancel — cancel a ticket that has not been examined yet
export const PATCH = route<{ id: string }>(["RECEPTIONIST", "MANAGER"], async ({ params }) =>
  withTransaction(async (c) => {
    const id = reqInt(params.id, "visit_id");
    const v = (await c.query(`SELECT status, appointment_id FROM visits WHERE visit_id = $1 FOR UPDATE`, [id])).rows[0];
    if (!v) throw notFound("ไม่พบคิว");
    if (v.status !== "WAITING") throw conflict("ยกเลิกได้เฉพาะคิวที่ยังรอตรวจ");
    if (v.appointment_id) await c.query(`UPDATE appointments SET status = 'confirmed' WHERE appointment_id = $1`, [v.appointment_id]);
    return (await c.query(`UPDATE visits SET status = 'CANCELLED' WHERE visit_id = $1 RETURNING *`, [id])).rows[0];
  }),
);
