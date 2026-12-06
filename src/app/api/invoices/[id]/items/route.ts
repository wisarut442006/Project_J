import { badRequest, body, conflict, notFound, optNum, reqInt, reqStr, route } from "@/lib/api";
import { withTransaction } from "@/lib/db";
import { addInvoiceItems, recalcInvoice, type NewItem } from "@/lib/services/billing";
import { dispenseFEFO } from "@/lib/services/stock";

/**
 * POST /api/invoices/:id/items — POS: add a service, a medicine (FEFO-dispensed) or a custom line
 * body: { service_id } | { medicine_id, quantity } | { description, unit_price, quantity }
 */
export const POST = route<{ id: string }>(
  ["RECEPTIONIST", "MANAGER"],
  async ({ req, params, user }) => {
    const invoiceId = reqInt(params.id, "invoice_id");
    const b = await body(req);
    return withTransaction(async (c) => {
      const inv = (await c.query(`SELECT status FROM invoices WHERE invoice_id = $1 FOR UPDATE`, [invoiceId])).rows[0];
      if (!inv) throw notFound();
      if (inv.status !== "pending") throw conflict("แก้ไขได้เฉพาะบิลที่รอชำระ");
      let item: NewItem;
      if (b.service_id) {
        const s = (await c.query(`SELECT * FROM services WHERE service_id = $1 AND is_active`, [reqInt(b.service_id, "service_id")])).rows[0];
        if (!s) throw badRequest("ไม่พบรายการบริการ");
        item = { item_type: s.category === "exam" ? "exam" : "procedure", description: s.name, quantity: b.quantity ? reqInt(b.quantity, "จำนวน") : 1,
          unit_price: Number(s.price), service_id: s.service_id };
      } else if (b.medicine_id) {
        const qty = reqInt(b.quantity, "จำนวน");
        const d = await dispenseFEFO(c, reqInt(b.medicine_id, "medicine_id"), qty, { type: "invoice", id: invoiceId }, user.userId);
        item = { item_type: d.category === "vaccine" ? "vaccine" : "medicine", description: d.name, quantity: qty, unit_price: d.unit_price, medicine_id: d.medicine_id };
      } else {
        const price = optNum(b.unit_price);
        if (price === null || price < 0) throw badRequest("ราคาไม่ถูกต้อง");
        item = { item_type: "other", description: reqStr(b.description, "รายละเอียด"), quantity: optNum(b.quantity) ?? 1, unit_price: price };
      }
      await addInvoiceItems(c, invoiceId, [item]);
      return { ok: true };
    });
  },
  { status: 201 },
);

// DELETE /api/invoices/:id/items?item_id= — remove a non-stock line from a pending bill
export const DELETE = route<{ id: string }>(["RECEPTIONIST", "MANAGER"], async ({ params, url }) => {
  const invoiceId = reqInt(params.id, "invoice_id");
  const itemId = reqInt(url.searchParams.get("item_id"), "item_id");
  return withTransaction(async (c) => {
    const inv = (await c.query(`SELECT status FROM invoices WHERE invoice_id = $1 FOR UPDATE`, [invoiceId])).rows[0];
    if (!inv) throw notFound();
    if (inv.status !== "pending") throw conflict("แก้ไขได้เฉพาะบิลที่รอชำระ");
    const it = (await c.query(`SELECT * FROM invoice_items WHERE item_id = $1 AND invoice_id = $2`, [itemId, invoiceId])).rows[0];
    if (!it) throw notFound("ไม่พบรายการ");
    if (it.medicine_id || it.boarding_id) throw badRequest("รายการยา/ฝากเลี้ยงถูกตัดสต็อกหรือผูกกับการเข้าพักแล้ว ไม่สามารถลบได้");
    await c.query(`DELETE FROM invoice_items WHERE item_id = $1`, [itemId]);
    await recalcInvoice(c, invoiceId);
    return { ok: true };
  });
});
