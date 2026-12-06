import { route } from "@/lib/api";
import { query } from "@/lib/db";
import { INVOICE_DETAIL_SQL } from "@/lib/services/billing";

// GET /api/invoices/pending — bills waiting for payment (exam, meds, boarding)
export const GET = route(["RECEPTIONIST", "MANAGER"], async () =>
  query(`${INVOICE_DETAIL_SQL} WHERE i.status = 'pending' ORDER BY i.created_at`),
);
