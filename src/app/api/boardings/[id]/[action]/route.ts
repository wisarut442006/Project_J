import { badRequest, conflict, notFound, reqInt, route } from "@/lib/api";
import { withTransaction } from "@/lib/db";

// POST /api/boardings/:id/arrive  — reserved → checked_in
// POST /api/boardings/:id/cancel  — reserved → cancelled (frees the cage)
export const POST = route<{ id: string; action: string }>(["RECEPTIONIST", "MANAGER"], async ({ params }) =>
  withTransaction(async (c) => {
    const id = reqInt(params.id, "boarding_id");
    const b = (await c.query(`SELECT * FROM boardings WHERE boarding_id = $1 FOR UPDATE`, [id])).rows[0];
    if (!b) throw notFound();
    if (params.action === "arrive") {
      if (b.status !== "reserved") throw conflict("รายการนี้ไม่ได้อยู่ในสถานะจองไว้");
      const r = await c.query(
        `UPDATE boardings SET status = 'checked_in', actual_check_in_at = now() WHERE boarding_id = $1 RETURNING *`,
        [id],
      );
      return r.rows[0];
    }
    if (params.action === "cancel") {
      if (b.status !== "reserved") throw conflict("ยกเลิกได้เฉพาะรายการที่ยังไม่เข้าพัก");
      return (await c.query(`UPDATE boardings SET status = 'cancelled' WHERE boarding_id = $1 RETURNING *`, [id])).rows[0];
    }
    throw badRequest("action ไม่ถูกต้อง");
  }),
);
