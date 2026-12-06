import { route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";

const TODAY = `(now() AT TIME ZONE 'Asia/Bangkok')::date`;

// GET /api/reports/dashboard — Manager: today's overview (cases, revenue, boarding, alerts)
export const GET = route(["MANAGER"], async () => {
  const [summary, hourly, revenue7d] = await Promise.all([
    queryOne(
      `SELECT
         (SELECT count(*)::int FROM visits WHERE visit_date = ${TODAY} AND status <> 'CANCELLED') AS cases_today,
         (SELECT count(*)::int FROM visits WHERE visit_date = ${TODAY} AND status = 'WAITING') AS waiting,
         (SELECT count(*)::int FROM visits WHERE visit_date = ${TODAY} AND status = 'IN_PROGRESS') AS in_progress,
         (SELECT count(*)::int FROM visits WHERE visit_date = ${TODAY} AND status = 'DISPENSING') AS dispensing,
         (SELECT count(*)::int FROM visits WHERE visit_date = ${TODAY} AND status = 'COMPLETED') AS completed,
         (SELECT COALESCE(sum(total), 0) FROM invoices WHERE status = 'paid' AND (paid_at AT TIME ZONE 'Asia/Bangkok')::date = ${TODAY}) AS revenue_today,
         (SELECT COALESCE(sum(total), 0) FROM invoices WHERE status = 'paid' AND (paid_at AT TIME ZONE 'Asia/Bangkok')::date = ${TODAY} - 1) AS revenue_yesterday,
         (SELECT COALESCE(sum(total), 0) FROM invoices WHERE status = 'paid'
            AND date_trunc('month', paid_at AT TIME ZONE 'Asia/Bangkok') = date_trunc('month', now() AT TIME ZONE 'Asia/Bangkok')) AS revenue_month,
         (SELECT count(*)::int FROM invoices WHERE status = 'pending') AS pending_invoices,
         (SELECT COALESCE(sum(total), 0) FROM invoices WHERE status = 'pending') AS pending_amount,
         (SELECT count(*)::int FROM boardings WHERE status = 'checked_in') AS boarding_occupied,
         (SELECT count(*)::int FROM cages WHERE status = 'active') AS cages_total,
         (SELECT count(*)::int FROM appointments WHERE (appointment_at AT TIME ZONE 'Asia/Bangkok')::date = ${TODAY}
             AND status IN ('pending','confirmed')) AS appointments_remaining,
         (SELECT count(*)::int FROM appointments WHERE status = 'pending' AND appointment_at >= now()) AS appointments_unconfirmed,
         (SELECT count(*)::int FROM (
             SELECT m.medicine_id FROM medicines m LEFT JOIN stock_lots l ON l.medicine_id = m.medicine_id AND l.exp_date > CURRENT_DATE
              WHERE m.is_active GROUP BY m.medicine_id HAVING COALESCE(sum(l.qty_remaining), 0) <= max(m.reorder_level)) s) AS low_stock,
         (SELECT count(*)::int FROM stock_lots WHERE qty_remaining > 0 AND exp_date <= CURRENT_DATE + 60) AS expiring_lots,
         (SELECT count(*)::int FROM (
             SELECT DISTINCT ON (pet_id, vaccine_name) next_due_date FROM vaccinations ORDER BY pet_id, vaccine_name, vaccinated_at DESC) v
           WHERE next_due_date <= CURRENT_DATE + 7) AS vaccines_due`,
    ),
    query(
      `SELECT extract(hour FROM check_in_at AT TIME ZONE 'Asia/Bangkok')::int AS hour, count(*)::int AS n
         FROM visits WHERE visit_date = ${TODAY} GROUP BY 1 ORDER BY 1`,
    ),
    query(
      `SELECT d::date::text AS date, COALESCE(sum(i.total), 0) AS revenue
         FROM generate_series(${TODAY} - 6, ${TODAY}, interval '1 day') d
         LEFT JOIN invoices i ON i.status = 'paid' AND (i.paid_at AT TIME ZONE 'Asia/Bangkok')::date = d::date
        GROUP BY d ORDER BY d`,
    ),
  ]);
  return { ...summary, hourly, revenue7d };
});
