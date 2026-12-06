import { route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";

// GET /api/reports/revenue?from=&to= — revenue & statistics for the Reports screen (default: last 30 days)
export const GET = route(["MANAGER"], async ({ url }) => {
  const from = url.searchParams.get("from") ?? null;
  const to = url.searchParams.get("to") ?? null;
  const range = [from, to];
  const F = `COALESCE($1::date, (now() AT TIME ZONE 'Asia/Bangkok')::date - 29)`;
  const T = `COALESCE($2::date, (now() AT TIME ZONE 'Asia/Bangkok')::date)`;
  const PAID = `i.status = 'paid' AND (i.paid_at AT TIME ZONE 'Asia/Bangkok')::date BETWEEN ${F} AND ${T}`;

  const [totals, daily, byType, byMethod, topMeds, species, vets] = await Promise.all([
    queryOne(
      `SELECT ${F}::text AS from, ${T}::text AS to, COALESCE(sum(i.total), 0) AS revenue, count(*)::int AS bills,
              COALESCE(avg(i.total), 0) AS avg_bill, COALESCE(sum(i.discount), 0) AS discounts
         FROM invoices i WHERE ${PAID}`,
      range,
    ),
    query(
      `SELECT d::date::text AS date, COALESCE(sum(i.total), 0) AS revenue, count(i.invoice_id)::int AS bills
         FROM generate_series(${F}, ${T}, interval '1 day') d
         LEFT JOIN invoices i ON i.status = 'paid' AND (i.paid_at AT TIME ZONE 'Asia/Bangkok')::date = d::date
        GROUP BY d ORDER BY d`,
      range,
    ),
    query(
      `SELECT it.item_type, sum(it.amount) AS amount FROM invoice_items it JOIN invoices i ON i.invoice_id = it.invoice_id
        WHERE ${PAID} GROUP BY 1 ORDER BY 2 DESC`,
      range,
    ),
    query(
      `SELECT i.payment_method, count(*)::int AS bills, sum(i.total) AS amount FROM invoices i WHERE ${PAID} GROUP BY 1 ORDER BY 3 DESC`,
      range,
    ),
    query(
      `SELECT it.description AS name, sum(it.quantity)::int AS qty, sum(it.amount) AS amount
         FROM invoice_items it JOIN invoices i ON i.invoice_id = it.invoice_id
        WHERE ${PAID} AND it.medicine_id IS NOT NULL GROUP BY 1 ORDER BY 3 DESC LIMIT 8`,
      range,
    ),
    query(
      `SELECT p.species, count(*)::int AS visits FROM visits v JOIN pets p ON p.pet_id = v.pet_id
        WHERE v.status <> 'CANCELLED' AND v.visit_date BETWEEN ${F} AND ${T} GROUP BY 1 ORDER BY 2 DESC`,
      range,
    ),
    query(
      `SELECT u.full_name, count(*)::int AS cases FROM treatments t JOIN visits v ON v.visit_id = t.visit_id
         JOIN users u ON u.user_id = t.vet_id
        WHERE v.visit_date BETWEEN ${F} AND ${T} GROUP BY 1 ORDER BY 2 DESC`,
      range,
    ),
  ]);
  return { ...totals, daily, by_type: byType, by_method: byMethod, top_medicines: topMeds, species, vets };
});
