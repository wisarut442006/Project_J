import { route } from "@/lib/api";
import { queryOne } from "@/lib/db";

const TODAY = `(now() AT TIME ZONE 'Asia/Bangkok')::date`;

// GET /api/reports/operations — staff dashboard without financial figures
export const GET = route(["RECEPTIONIST", "VET", "NURSE", "MANAGER"], async () =>
  queryOne(
    `SELECT
       (SELECT count(*)::int FROM visits WHERE visit_date = ${TODAY} AND status <> 'CANCELLED') AS cases_today,
       (SELECT count(*)::int FROM visits WHERE visit_date = ${TODAY} AND status = 'WAITING') AS waiting,
       (SELECT count(*)::int FROM visits WHERE visit_date = ${TODAY} AND status = 'IN_PROGRESS') AS in_progress,
       (SELECT count(*)::int FROM visits WHERE visit_date = ${TODAY} AND status = 'DISPENSING') AS dispensing,
       (SELECT count(*)::int FROM visits WHERE visit_date = ${TODAY} AND status = 'COMPLETED') AS completed,
       (SELECT count(*)::int FROM invoices WHERE status = 'pending') AS pending_invoices,
       (SELECT count(*)::int FROM boardings WHERE status = 'checked_in') AS boarding_occupied,
       (SELECT count(*)::int FROM cages WHERE status = 'active') AS cages_total,
       (SELECT count(*)::int FROM appointments WHERE (appointment_at AT TIME ZONE 'Asia/Bangkok')::date = ${TODAY}
           AND status IN ('pending','confirmed')) AS appointments_remaining,
       (SELECT count(*)::int FROM appointments WHERE status = 'pending' AND appointment_at >= now()) AS appointments_unconfirmed,
       (SELECT count(*)::int FROM (
           SELECT DISTINCT ON (pet_id, vaccine_name) next_due_date FROM vaccinations ORDER BY pet_id, vaccine_name, vaccinated_at DESC) v
         WHERE next_due_date <= CURRENT_DATE + 7) AS vaccines_due`,
  ),
);
