import { body, notFound, oneOf, optNum, reqInt, route } from "@/lib/api";
import { queryOne } from "@/lib/db";

// PATCH /api/cages/:id — Manager: change rate / put under maintenance
export const PATCH = route<{ id: string }>(["MANAGER"], async ({ req, params }) => {
  const b = await body(req);
  const row = await queryOne(`UPDATE cages SET daily_rate = $2, status = $3 WHERE cage_id = $1 RETURNING *`, [
    reqInt(params.id, "cage_id"),
    optNum(b.daily_rate) ?? 0,
    oneOf(b.status, ["active", "maintenance"] as const, "สถานะ"),
  ]);
  if (!row) throw notFound();
  return row;
});
