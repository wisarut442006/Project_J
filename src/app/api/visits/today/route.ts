import { route } from "@/lib/api";
import { query } from "@/lib/db";

// GET /api/visits/today — daily queue with status
export const GET = route(["RECEPTIONIST", "VET", "NURSE", "MANAGER"], async ({ url }) => {
  const date = url.searchParams.get("date");
  return query(
    `SELECT v.*, p.name AS pet_name, p.species, p.breed, p.allergies, p.weight_kg AS pet_weight,
            tr.full_name AS triaged_by_name,
            o.owner_id, o.full_name AS owner_name, o.phone AS owner_phone, o.hn,
            u.full_name AS doctor_name, a.appointment_at, a.type AS appointment_type,
            (SELECT i.invoice_id FROM invoice_items it JOIN invoices i ON i.invoice_id = it.invoice_id
              WHERE it.visit_id = v.visit_id ORDER BY i.invoice_id DESC LIMIT 1) AS invoice_id,
            (EXTRACT(EPOCH FROM (COALESCE(v.called_at, now()) - v.check_in_at)) / 60)::int AS wait_minutes
       FROM visits v
       JOIN pets p ON p.pet_id = v.pet_id
       JOIN owners o ON o.owner_id = p.owner_id
       LEFT JOIN users u ON u.user_id = v.doctor_id
       LEFT JOIN users tr ON tr.user_id = v.triaged_by
       LEFT JOIN appointments a ON a.appointment_id = v.appointment_id
      WHERE v.visit_date = COALESCE($1::date, (now() AT TIME ZONE 'Asia/Bangkok')::date)
      ORDER BY (v.priority = 'urgent') DESC, v.queue_no`,
    [date],
  );
});
