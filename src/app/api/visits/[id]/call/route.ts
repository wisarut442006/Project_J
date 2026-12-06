import { conflict, notFound, reqInt, route } from "@/lib/api";
import { withTransaction } from "@/lib/db";

// PATCH /api/visits/:id/call — vet calls the queue into the exam room: WAITING → IN_PROGRESS
export const PATCH = route<{ id: string }>(["VET"], async ({ params, user }) =>
  withTransaction(async (c) => {
    const id = reqInt(params.id, "visit_id");
    const v = (await c.query(`SELECT status FROM visits WHERE visit_id = $1 FOR UPDATE`, [id])).rows[0];
    if (!v) throw notFound("ไม่พบคิว");
    if (v.status !== "WAITING") throw conflict(`คิวนี้อยู่ในสถานะ ${v.status} ไม่สามารถเรียกได้`);
    const r = await c.query(
      `UPDATE visits SET status = 'IN_PROGRESS', doctor_id = $2, called_at = now() WHERE visit_id = $1 RETURNING *`,
      [id, user.userId],
    );
    return r.rows[0];
  }),
);
