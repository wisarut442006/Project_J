import { badRequest, body, conflict, notFound, optStr, reqInt, route } from "@/lib/api";
import { queryOne } from "@/lib/db";

// POST /api/boardings/:id/logs — daily care record (feeding / medication / behavior)
export const POST = route<{ id: string }>(
  ["RECEPTIONIST", "MANAGER"],
  async ({ req, params, user }) => {
    const id = reqInt(params.id, "boarding_id");
    const b = await body(req);
    const stay = await queryOne(`SELECT status FROM boardings WHERE boarding_id = $1`, [id]);
    if (!stay) throw notFound();
    if (stay.status !== "checked_in") throw conflict("บันทึกการดูแลได้เฉพาะสัตว์ที่อยู่ระหว่างเข้าพัก");
    const feeding = optStr(b.feeding), medication = optStr(b.medication), behavior = optStr(b.behavior), notes = optStr(b.notes);
    if (!feeding && !medication && !behavior && !notes) throw badRequest("กรุณากรอกอย่างน้อย 1 ช่อง");
    return queryOne(
      `INSERT INTO boarding_logs (boarding_id, feeding, medication, behavior, notes, staff_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [id, feeding, medication, behavior, notes, user.userId],
    );
  },
  { status: 201 },
);
