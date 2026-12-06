import { body, notFound, optNum, reqInt, reqStr, route } from "@/lib/api";
import { queryOne } from "@/lib/db";

export const PATCH = route<{ id: string }>(["MANAGER"], async ({ req, params }) => {
  const b = await body(req);
  const row = await queryOne(`UPDATE services SET name = $2, price = $3, is_active = $4 WHERE service_id = $1 RETURNING *`, [
    reqInt(params.id, "service_id"),
    reqStr(b.name, "ชื่อบริการ"),
    optNum(b.price) ?? 0,
    b.is_active !== false,
  ]);
  if (!row) throw notFound();
  return row;
});
