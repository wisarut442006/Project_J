import { badRequest, body, reqInt, route } from "@/lib/api";
import { withTransaction } from "@/lib/db";
import { addInvoiceItems, getOrCreatePendingInvoice } from "@/lib/services/billing";
import { dispenseFEFO, type DispenseResult } from "@/lib/services/stock";

/**
 * POST /api/stock-lots/dispense — FEFO stock deduction with full rollback.
 * body: { items: [{ medicine_id, quantity }], owner_id?: number }
 * When owner_id is given (counter sale) the items are added to the owner's pending bill in the same transaction.
 * If any item lacks stock → HTTP 400 and NOTHING is deducted (all-or-nothing).
 */
export const POST = route(["RECEPTIONIST", "VET", "MANAGER"], async ({ req, user }) => {
  const b = await body(req);
  const raw = Array.isArray(b.items) ? b.items : b.medicine_id ? [{ medicine_id: b.medicine_id, quantity: b.quantity }] : [];
  if (!raw.length) throw badRequest("กรุณาระบุรายการยา");
  const items = raw.map((i: { medicine_id: unknown; quantity: unknown }) => ({
    medicine_id: reqInt(i.medicine_id, "medicine_id"),
    quantity: reqInt(i.quantity, "จำนวน"),
  }));
  const ownerId = b.owner_id ? reqInt(b.owner_id, "owner_id") : null;

  return withTransaction(async (c) => {
    let invoice: { invoice_id: number; invoice_no: string } | null = null;
    if (ownerId) invoice = await getOrCreatePendingInvoice(c, ownerId);
    const results: DispenseResult[] = [];
    for (const it of items) {
      results.push(
        await dispenseFEFO(c, it.medicine_id, it.quantity, { type: invoice ? "invoice" : "manual", id: invoice?.invoice_id ?? null }, user.userId),
      );
    }
    if (invoice) {
      await addInvoiceItems(
        c,
        invoice.invoice_id,
        results.map((r) => ({
          item_type: r.category === "vaccine" ? "vaccine" : "medicine",
          description: r.name,
          quantity: r.quantity,
          unit_price: r.unit_price,
          medicine_id: r.medicine_id,
        })),
      );
    }
    return { dispensed: results, invoice_id: invoice?.invoice_id ?? null };
  });
});
