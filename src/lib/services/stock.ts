import "server-only";
import type { PoolClient } from "pg";
import { ApiError } from "../api";

export type Allocation = { lot_id: number; lot_number: string; exp_date: string; quantity: number };
export type DispenseResult = {
  medicine_id: number;
  name: string;
  unit: string;
  unit_price: number;
  category: string;
  quantity: number;
  allocations: Allocation[];
};

/**
 * FEFO stock deduction (First-Expired, First-Out). MUST run inside a transaction.
 * - Locks the medicine row + all usable lots (SELECT ... FOR UPDATE) → safe under concurrency
 * - Skips expired lots; takes the lot that expires first, splits across lots when needed
 * - Throws HTTP 400 when total stock is insufficient → caller's transaction rolls back everything
 */
export async function dispenseFEFO(
  client: PoolClient,
  medicineId: number,
  quantity: number,
  ref: { type: "treatment" | "invoice" | "manual"; id: number | null },
  userId: number,
): Promise<DispenseResult> {
  const med = (
    await client.query(
      `SELECT medicine_id, name, unit, unit_price, category, is_active FROM medicines WHERE medicine_id = $1 FOR UPDATE`,
      [medicineId],
    )
  ).rows[0];
  if (!med) throw new ApiError(400, `ไม่พบรายการยา (medicine_id=${medicineId})`);
  if (!med.is_active) throw new ApiError(400, `${med.name} ถูกปิดการใช้งาน`);

  const lots = (
    await client.query<{ lot_id: number; lot_number: string; exp_date: string; qty_remaining: number }>(
      `SELECT lot_id, lot_number, exp_date, qty_remaining
         FROM stock_lots
        WHERE medicine_id = $1 AND qty_remaining > 0 AND exp_date > CURRENT_DATE
        ORDER BY exp_date ASC, received_at ASC, lot_id ASC
        FOR UPDATE`,
      [medicineId],
    )
  ).rows;

  const available = lots.reduce((s, l) => s + l.qty_remaining, 0);
  if (available < quantity) {
    throw new ApiError(400, `สต็อก ${med.name} ไม่เพียงพอ (คงเหลือที่ใช้ได้ ${available} ${med.unit}, ต้องการ ${quantity})`, {
      medicine_id: medicineId,
      available,
      requested: quantity,
    });
  }

  let remaining = quantity;
  const allocations: Allocation[] = [];
  for (const lot of lots) {
    if (remaining === 0) break;
    const take = Math.min(remaining, lot.qty_remaining);
    await client.query(`UPDATE stock_lots SET qty_remaining = qty_remaining - $1 WHERE lot_id = $2`, [take, lot.lot_id]);
    await client.query(
      `INSERT INTO stock_movements (lot_id, change_qty, reason, ref_type, ref_id, created_by)
       VALUES ($1, $2, 'dispense', $3, $4, $5)`,
      [lot.lot_id, -take, ref.type, ref.id, userId],
    );
    allocations.push({ lot_id: lot.lot_id, lot_number: lot.lot_number, exp_date: lot.exp_date, quantity: take });
    remaining -= take;
  }

  return {
    medicine_id: med.medicine_id,
    name: med.name,
    unit: med.unit,
    unit_price: Number(med.unit_price),
    category: med.category,
    quantity,
    allocations,
  };
}
