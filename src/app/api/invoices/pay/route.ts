import { badRequest, body, conflict, notFound, oneOf, optNum, reqInt, route } from "@/lib/api";
import { withTransaction } from "@/lib/db";

/**
 * POST /api/invoices/pay — record payment & close the bill (single transaction)
 * body: { invoice_id, payment_method: cash|card|transfer|qr, paid_amount?, discount? }
 * Side effects: every visit on the bill in DISPENSING → COMPLETED.
 */
export const POST = route(["RECEPTIONIST", "MANAGER"], async ({ req, user }) => {
  const b = await body(req);
  const invoiceId = reqInt(b.invoice_id, "invoice_id");
  const method = oneOf(b.payment_method, ["cash", "card", "transfer", "qr"] as const, "วิธีชำระเงิน");
  const discount = optNum(b.discount) ?? 0;
  if (discount < 0) throw badRequest("ส่วนลดไม่ถูกต้อง");

  return withTransaction(async (c) => {
    const inv = (await c.query(`SELECT * FROM invoices WHERE invoice_id = $1 FOR UPDATE`, [invoiceId])).rows[0];
    if (!inv) throw notFound("ไม่พบใบแจ้งหนี้");
    if (inv.status !== "pending") throw conflict("บิลนี้ชำระแล้วหรือถูกยกเลิก");
    const count = (await c.query(`SELECT count(*)::int AS n FROM invoice_items WHERE invoice_id = $1`, [invoiceId])).rows[0].n;
    if (!count) throw badRequest("บิลไม่มีรายการ");
    if (discount > Number(inv.subtotal)) throw badRequest("ส่วนลดมากกว่ายอดรวม");

    const total = Math.round((Number(inv.subtotal) - discount) * 100) / 100;
    const paid = method === "cash" ? (optNum(b.paid_amount) ?? total) : total;
    if (paid < total) throw badRequest(`ยอดรับเงินไม่พอ (ต้องชำระ ${total.toFixed(2)} บาท)`);

    const r = await c.query(
      `UPDATE invoices SET status = 'paid', discount = $2, total = $3, payment_method = $4, paid_amount = $5,
              paid_at = now(), received_by = $6
        WHERE invoice_id = $1 RETURNING *`,
      [invoiceId, discount, total, method, paid, user.userId],
    );
    const visits = await c.query(
      `UPDATE visits SET status = 'COMPLETED', completed_at = now()
        WHERE status = 'DISPENSING' AND visit_id IN (SELECT visit_id FROM invoice_items WHERE invoice_id = $1 AND visit_id IS NOT NULL)
        RETURNING visit_id`,
      [invoiceId],
    );
    return { ...r.rows[0], change: Math.round((paid - total) * 100) / 100, completed_visits: visits.rows.map((v) => v.visit_id) };
  });
});
