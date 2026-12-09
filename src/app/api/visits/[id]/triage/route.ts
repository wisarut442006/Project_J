import { badRequest, body, conflict, notFound, optNum, optStr, reqInt, route } from "@/lib/api";
import { withTransaction } from "@/lib/db";
import { vitalFlags } from "@/lib/medical";

const inRange = (v: number | null, lo: number, hi: number, label: string) => {
  if (v != null && (v < lo || v > hi)) throw badRequest(`${label} ไม่สมเหตุสมผล (${lo}–${hi})`);
  return v;
};

/**
 * PUT /api/visits/:id/triage — nurse / assistant / vet: weigh + vital signs + chief complaint + HPI
 * while the pet waits (WAITING) or during the exam (IN_PROGRESS). Can be saved again to correct it.
 * The latest weight also becomes the pet's current weight (used for dose calculation).
 * Returns the saved values and any out-of-range vital signs for the species.
 */
export const PUT = route<{ id: string }>(["NURSE", "VET", "RECEPTIONIST", "MANAGER"], async ({ req, params, user }) => {
  const visitId = reqInt(params.id, "visit_id");
  const b = await body(req);
  const weight = inRange(optNum(b.weight_kg), 0.01, 999, "น้ำหนัก");
  const temp = inRange(optNum(b.temperature_c), 25, 45, "อุณหภูมิ");
  const hr = inRange(optNum(b.heart_rate), 10, 400, "ชีพจร");
  const rr = inRange(optNum(b.respiratory_rate), 2, 200, "อัตราการหายใจ");
  if (hr != null && !Number.isInteger(hr)) throw badRequest("ชีพจรต้องเป็นจำนวนเต็ม");
  if (rr != null && !Number.isInteger(rr)) throw badRequest("อัตราการหายใจต้องเป็นจำนวนเต็ม");

  return withTransaction(async (c) => {
    const v = (await c.query(
      `SELECT v.status, v.pet_id, p.species FROM visits v JOIN pets p ON p.pet_id = v.pet_id WHERE v.visit_id = $1 FOR UPDATE OF v`,
      [visitId],
    )).rows[0];
    if (!v) throw notFound("ไม่พบคิว");
    if (!["WAITING", "IN_PROGRESS"].includes(v.status)) throw conflict("คัดกรองได้เฉพาะคิวที่รอตรวจหรือกำลังตรวจ");
    const row = (await c.query(
      `UPDATE visits SET weight_kg = $2, temperature_c = $3, heart_rate = $4, respiratory_rate = $5,
              chief_complaint = COALESCE($6, chief_complaint), hpi = $7, triage_note = $8, triaged_at = now(), triaged_by = $9
        WHERE visit_id = $1
        RETURNING visit_id, weight_kg, temperature_c, heart_rate, respiratory_rate, chief_complaint, hpi, triage_note, triaged_at`,
      [visitId, weight, temp, hr, rr, optStr(b.chief_complaint), optStr(b.hpi), optStr(b.triage_note), user.userId],
    )).rows[0];
    if (weight) await c.query(`UPDATE pets SET weight_kg = $1 WHERE pet_id = $2`, [weight, v.pet_id]);
    return { ...row, flags: vitalFlags(v.species, { temperature_c: temp, heart_rate: hr, respiratory_rate: rr }) };
  });
});
