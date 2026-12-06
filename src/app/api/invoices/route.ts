import { isStaff, route } from "@/lib/api";
import { query } from "@/lib/db";

// GET /api/invoices?status=&from=&to=&q= — bill history (owners: own bills)
export const GET = route(["RECEPTIONIST", "MANAGER", "OWNER"], async ({ user, url }) => {
  const sp = url.searchParams;
  return query(
    `SELECT i.invoice_id, i.invoice_no, i.status, i.subtotal, i.discount, i.total, i.payment_method, i.paid_amount,
            i.paid_at, i.created_at, o.owner_id, o.full_name AS owner_name, o.hn, u.full_name AS received_by_name
       FROM invoices i JOIN owners o ON o.owner_id = i.owner_id LEFT JOIN users u ON u.user_id = i.received_by
      WHERE ($1::text IS NULL OR i.status = $1::text)
        AND ($2::date IS NULL OR COALESCE(i.paid_at, i.created_at) >= $2::date)
        AND ($3::date IS NULL OR COALESCE(i.paid_at, i.created_at) < $3::date + 1)
        AND ($4::text IS NULL OR i.invoice_no ILIKE '%' || $4 || '%' OR o.full_name ILIKE '%' || $4 || '%' OR o.hn ILIKE '%' || $4 || '%')
        AND ($5::int IS NULL OR i.owner_id = $5::int)
      ORDER BY COALESCE(i.paid_at, i.created_at) DESC
      LIMIT 200`,
    [sp.get("status"), sp.get("from"), sp.get("to"), sp.get("q")?.trim() || null, isStaff(user) ? null : (user.ownerId ?? -1)],
  );
});
