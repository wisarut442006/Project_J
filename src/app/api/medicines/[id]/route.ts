import { body, notFound, optNum, optStr, posOrNull, reqInt, reqStr, route } from "@/lib/api";
import { queryOne } from "@/lib/db";

// PATCH /api/medicines/:id — Manager: update price, reorder level, active flag, strength & mg/kg dose
export const PATCH = route<{ id: string }>(["MANAGER"], async ({ req, params }) => {
  const id = reqInt(params.id, "medicine_id");
  const b = await body(req);
  const row = await queryOne(
    `UPDATE medicines SET name = $2, unit = $3, indications = $4, unit_price = $5, reorder_level = $6, is_active = $7,
                         strength_mg = $8, dose_mg_per_kg = $9
      WHERE medicine_id = $1 RETURNING *`,
    [id, reqStr(b.name, "ชื่อยา"), reqStr(b.unit, "หน่วยนับ"), optStr(b.indications), optNum(b.unit_price) ?? 0,
     optNum(b.reorder_level) ?? 0, b.is_active !== false,
     posOrNull(b.strength_mg, "ความแรงยา"), posOrNull(b.dose_mg_per_kg, "ขนาดยา mg/kg")],
  );
  if (!row) throw notFound();
  return row;
});
