import { body, oneOf, optNum, optStr, reqStr, route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";

const MEDICINE_LIST_SQL = `
  SELECT m.*,
         COALESCE(SUM(l.qty_remaining) FILTER (WHERE l.exp_date > CURRENT_DATE), 0)::int AS total_qty,
         COALESCE(SUM(l.qty_remaining) FILTER (WHERE l.exp_date <= CURRENT_DATE), 0)::int AS expired_qty,
         COUNT(l.lot_id) FILTER (WHERE l.qty_remaining > 0)::int AS active_lots,
         MIN(l.exp_date) FILTER (WHERE l.qty_remaining > 0 AND l.exp_date > CURRENT_DATE) AS nearest_exp
    FROM medicines m
    LEFT JOIN stock_lots l ON l.medicine_id = m.medicine_id`;

// GET /api/medicines?q=&category= — medicines, unit, total remaining (non-expired lots)
export const GET = route(["RECEPTIONIST", "VET", "MANAGER"], async ({ url }) => {
  const q = url.searchParams.get("q")?.trim() ?? "";
  const category = url.searchParams.get("category");
  const rows = await query(
    `${MEDICINE_LIST_SQL}
      WHERE ($1 = '' OR m.name ILIKE '%' || $1 || '%' OR m.code ILIKE '%' || $1 || '%')
        AND ($2::text IS NULL OR m.category = $2::text)
      GROUP BY m.medicine_id
      ORDER BY m.category, m.name`,
    [q, category],
  );
  return rows.map((r) => ({ ...r, is_low: r.total_qty <= r.reorder_level }));
});

// POST /api/medicines — Manager: create a medicine master record
export const POST = route(
  ["MANAGER"],
  async ({ req }) => {
    const b = await body(req);
    return queryOne(
      `INSERT INTO medicines (code, name, category, unit, indications, unit_price, reorder_level)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [
        reqStr(b.code, "รหัสยา").toUpperCase(),
        reqStr(b.name, "ชื่อยา"),
        oneOf(b.category, ["medicine", "vaccine", "supply"] as const, "ประเภท"),
        reqStr(b.unit, "หน่วยนับ"),
        optStr(b.indications),
        optNum(b.unit_price) ?? 0,
        optNum(b.reorder_level) ?? 0,
      ],
    );
  },
  { status: 201 },
);
