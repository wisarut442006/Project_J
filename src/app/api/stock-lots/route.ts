import { badRequest, body, optNum, optStr, reqDate, reqInt, reqStr, route } from "@/lib/api";
import { query, withTransaction } from "@/lib/db";

// GET /api/stock-lots?medicine_id= — lots ordered by FEFO
export const GET = route(["RECEPTIONIST", "VET", "NURSE", "MANAGER"], async ({ url }) => {
  const mid = url.searchParams.get("medicine_id");
  return query(
    `SELECT l.*, m.name AS medicine_name, m.unit, u.full_name AS received_by_name,
            (l.exp_date - CURRENT_DATE) AS days_to_expiry
       FROM stock_lots l JOIN medicines m ON m.medicine_id = l.medicine_id
       LEFT JOIN users u ON u.user_id = l.received_by
      WHERE ($1::int IS NULL OR l.medicine_id = $1::int)
      ORDER BY l.medicine_id, (l.qty_remaining = 0), l.exp_date, l.received_at`,
    [mid ? Number(mid) : null],
  );
});

// POST /api/stock-lots — Manager: receive a new lot (lot number + expiry)
export const POST = route(
  ["MANAGER"],
  async ({ req, user }) => {
    const b = await body(req);
    const medicineId = reqInt(b.medicine_id, "medicine_id");
    const qty = reqInt(b.quantity, "จำนวนรับเข้า");
    const exp = reqDate(b.exp_date, "วันหมดอายุ");
    const mfg = optStr(b.mfg_date);
    if (mfg && mfg > exp) throw badRequest("วันผลิตต้องอยู่ก่อนวันหมดอายุ");
    return withTransaction(async (c) => {
      const lot = (
        await c.query(
          `INSERT INTO stock_lots (medicine_id, lot_number, mfg_date, exp_date, cost_per_unit, qty_received, qty_remaining, received_by)
           VALUES ($1,$2,$3,$4,$5,$6,$6,$7) RETURNING *`,
          [medicineId, reqStr(b.lot_number, "Lot Number").toUpperCase(), mfg, exp, optNum(b.cost_per_unit) ?? 0, qty, user.userId],
        )
      ).rows[0];
      await c.query(
        `INSERT INTO stock_movements (lot_id, change_qty, reason, ref_type, created_by) VALUES ($1,$2,'receive','manual',$3)`,
        [lot.lot_id, qty, user.userId],
      );
      return lot;
    });
  },
  { status: 201 },
);
