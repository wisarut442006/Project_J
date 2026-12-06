import "server-only";
import type { PoolClient } from "pg";

export type NewItem = {
  item_type: "exam" | "procedure" | "medicine" | "vaccine" | "boarding" | "other";
  description: string;
  quantity: number;
  unit_price: number;
  medicine_id?: number | null;
  service_id?: number | null;
  visit_id?: number | null;
  boarding_id?: number | null;
};

/**
 * Returns the owner's open (pending) bill, creating it when there is none.
 * Exam fees, procedures, medicines and boarding charges all merge into this single bill.
 * Row is locked FOR UPDATE for the rest of the transaction.
 */
export async function getOrCreatePendingInvoice(client: PoolClient, ownerId: number, visitId: number | null = null) {
  await client.query(
    `INSERT INTO invoices (owner_id, visit_id) VALUES ($1, $2)
     ON CONFLICT (owner_id) WHERE status = 'pending' DO NOTHING`,
    [ownerId, visitId],
  );
  const inv = (
    await client.query(`SELECT * FROM invoices WHERE owner_id = $1 AND status = 'pending' FOR UPDATE`, [ownerId])
  ).rows[0];
  if (visitId && !inv.visit_id) {
    await client.query(`UPDATE invoices SET visit_id = $1 WHERE invoice_id = $2`, [visitId, inv.invoice_id]);
  }
  return inv as { invoice_id: number; invoice_no: string };
}

export async function addInvoiceItems(client: PoolClient, invoiceId: number, items: NewItem[]) {
  for (const it of items) {
    await client.query(
      `INSERT INTO invoice_items (invoice_id, item_type, description, medicine_id, service_id, visit_id, boarding_id, quantity, unit_price, amount)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, round(($8::numeric * $9::numeric), 2))`,
      [
        invoiceId,
        it.item_type,
        it.description.slice(0, 200),
        it.medicine_id ?? null,
        it.service_id ?? null,
        it.visit_id ?? null,
        it.boarding_id ?? null,
        it.quantity,
        it.unit_price,
      ],
    );
  }
  await recalcInvoice(client, invoiceId);
}

export async function recalcInvoice(client: PoolClient, invoiceId: number) {
  await client.query(
    `UPDATE invoices i
        SET subtotal = s.sub,
            total = GREATEST(s.sub - i.discount, 0)
       FROM (SELECT COALESCE(SUM(amount), 0) AS sub FROM invoice_items WHERE invoice_id = $1) s
      WHERE i.invoice_id = $1`,
    [invoiceId],
  );
}

export const INVOICE_DETAIL_SQL = `
  SELECT i.*, o.full_name AS owner_name, o.phone AS owner_phone, o.hn, o.address AS owner_address,
         u.full_name AS received_by_name,
         COALESCE((SELECT json_agg(it ORDER BY it.item_id) FROM invoice_items it WHERE it.invoice_id = i.invoice_id), '[]') AS items,
         COALESCE((SELECT json_agg(DISTINCT p.name) FROM invoice_items it
                     LEFT JOIN visits v ON v.visit_id = it.visit_id
                     LEFT JOIN boardings b ON b.boarding_id = it.boarding_id
                     JOIN pets p ON p.pet_id = COALESCE(v.pet_id, b.pet_id)
                    WHERE it.invoice_id = i.invoice_id), '[]') AS pet_names
    FROM invoices i
    JOIN owners o ON o.owner_id = i.owner_id
    LEFT JOIN users u ON u.user_id = i.received_by`;
