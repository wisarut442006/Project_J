import { route } from "@/lib/api";
import { query } from "@/lib/db";

// GET /api/reports/low-stock?days=60 — medicines below reorder level + lots expiring soon / expired
export const GET = route(["MANAGER"], async ({ url }) => {
  const days = Number(url.searchParams.get("days") ?? 60);
  const [lowStock, expiring] = await Promise.all([
    query(
      `SELECT m.medicine_id, m.code, m.name, m.unit, m.category, m.reorder_level,
              COALESCE(sum(l.qty_remaining) FILTER (WHERE l.exp_date > CURRENT_DATE), 0)::int AS total_qty
         FROM medicines m LEFT JOIN stock_lots l ON l.medicine_id = m.medicine_id
        WHERE m.is_active
        GROUP BY m.medicine_id
       HAVING COALESCE(sum(l.qty_remaining) FILTER (WHERE l.exp_date > CURRENT_DATE), 0) <= m.reorder_level
        ORDER BY (COALESCE(sum(l.qty_remaining) FILTER (WHERE l.exp_date > CURRENT_DATE), 0)::float / NULLIF(m.reorder_level, 0)) NULLS FIRST`,
    ),
    query(
      `SELECT l.lot_id, l.lot_number, l.exp_date, l.qty_remaining, l.cost_per_unit, m.name, m.unit, m.code,
              (l.exp_date - CURRENT_DATE) AS days_left,
              (l.qty_remaining * l.cost_per_unit) AS value_at_risk
         FROM stock_lots l JOIN medicines m ON m.medicine_id = l.medicine_id
        WHERE l.qty_remaining > 0 AND l.exp_date <= CURRENT_DATE + $1::int
        ORDER BY l.exp_date`,
      [days],
    ),
  ]);
  return { low_stock: lowStock, expiring };
});
