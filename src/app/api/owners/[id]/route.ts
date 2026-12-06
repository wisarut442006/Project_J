import { body, notFound, optStr, reqInt, reqStr, route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";

type P = { id: string };

export const GET = route<P>(["RECEPTIONIST", "VET", "MANAGER"], async ({ params }) => {
  const id = reqInt(params.id, "owner_id");
  const owner = await queryOne(`SELECT o.*, (o.user_id IS NOT NULL) AS has_portal FROM owners o WHERE owner_id = $1`, [id]);
  if (!owner) throw notFound("ไม่พบเจ้าของสัตว์");
  const pets = await query(`SELECT * FROM pets WHERE owner_id = $1 ORDER BY pet_id`, [id]);
  return { ...owner, pets };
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
