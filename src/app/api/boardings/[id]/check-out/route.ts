import { conflict, notFound, reqInt, route } from "@/lib/api";
import { withTransaction } from "@/lib/db";
import { addInvoiceItems, getOrCreatePendingInvoice } from "@/lib/services/billing";

// POST /api/boardings/:id/check-out — close the stay, count nights, push the charge to the owner's bill
export const POST = route<{ id: string }>(["RECEPTIONIST", "MANAGER"], async ({ params }) =>
  withTransaction(async (c) => {
    const id = reqInt(params.id, "boarding_id");
    const b = (
      await c.query(
        `SELECT b.*, p.owner_id, p.name AS pet_name, cg.code AS cage_code
           FROM boardings b JOIN pets p ON p.pet_id = b.pet_id JOIN cages cg ON cg.cage_id = b.cage_id
          WHERE b.boarding_id = $1 FOR UPDATE OF b`,
        [id],
      )
    ).rows[0];
    if (!b) throw notFound("ไม่พบรายการฝากเลี้ยง");
    if (b.status !== "checked_in") throw conflict("เช็กเอาต์ได้เฉพาะรายการที่อยู่ระหว่างเข้าพัก");

    const nights = (
      await c.query(
        `SELECT GREATEST(1, (now() AT TIME ZONE 'Asia/Bangkok')::date - $1::date)::int AS n`,
        [b.check_in_date],
      )
    ).rows[0].n as number;

    await c.query(
      `UPDATE boardings SET status = 'checked_out', actual_check_out_at = now(),
              check_out_date = GREATEST((now() AT TIME ZONE 'Asia/Bangkok')::date, check_in_date + 1)
        WHERE boarding_id = $1`,
      [id],
    );
    const invoice = await getOrCreatePendingInvoice(c, b.owner_id);
    await addInvoiceItems(c, invoice.invoice_id, [
      {
        item_type: "boarding",
        description: `ค่าฝากเลี้ยง ${b.pet_name} กรง ${b.cage_code} (${nights} คืน)`,
        quantity: nights,
        unit_price: Number(b.daily_rate),
        boarding_id: id,
      },
    ]);
    return { boarding_id: id, nights, amount: nights * Number(b.daily_rate), invoice_id: invoice.invoice_id, invoice_no: invoice.invoice_no };
  }),
);
