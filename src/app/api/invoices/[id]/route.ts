import { reqInt, route } from "@/lib/api";
import { getInvoiceFor } from "@/lib/services/invoices";

export const GET = route<{ id: string }>(["RECEPTIONIST", "MANAGER", "OWNER"], async ({ user, params }) =>
  getInvoiceFor(user, reqInt(params.id, "invoice_id")),
);
