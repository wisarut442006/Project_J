import { badRequest, body, notFound, oneOf, optStr, posOrNull, reqInt, route } from "@/lib/api";
import { withTransaction } from "@/lib/db";
import { FREQUENCY_LABEL, PRESET_SPECIES, ROUTE_LABEL, TIMING_LABEL } from "@/lib/medical";

const ROUTES = Object.keys(ROUTE_LABEL) as [string, ...string[]];
const FREQS = Object.keys(FREQUENCY_LABEL) as [string, ...string[]];
const TIMINGS = Object.keys(TIMING_LABEL) as [string, ...string[]];
const opt = <T extends string>(v: unknown, list: readonly T[], label: string) => (v == null || v === "" ? null : oneOf(v, list, label));

/**
 * PUT /api/medicines/:id/presets — vet / manager: replace the medicine's per-species dosing presets.
 * body: { presets: [{ species, dose_mg_per_kg, max_dose_mg?, route?, frequency?, timing?, duration_days?, note? }] }
 * A species left out has no preset (the OPD will then not calculate a dose for it).
 */
export const PUT = route<{ id: string }>(["VET", "MANAGER"], async ({ req, params, user }) => {
  const id = reqInt(params.id, "medicine_id");
  const b = await body(req);
  if (!Array.isArray(b.presets) || b.presets.length > PRESET_SPECIES.length) throw badRequest("presets ต้องเป็นรายการ (สูงสุด 1 แถวต่อชนิดสัตว์)");
  const rows = (b.presets as Record<string, unknown>[]).map((p) => {
    const species = oneOf(p.species, PRESET_SPECIES, "ชนิดสัตว์");
    const perKg = posOrNull(p.dose_mg_per_kg, `ขนาดยา mg/kg (${species})`);
    if (perKg == null) throw badRequest(`กรุณาระบุขนาดยา mg/kg (${species})`);
    if (perKg > 500) throw badRequest(`ขนาดยา mg/kg (${species}) สูงผิดปกติ`);
    const days = p.duration_days == null || p.duration_days === "" ? null : reqInt(p.duration_days, `จำนวนวัน (${species})`);
    if (days != null && days > 365) throw badRequest(`จำนวนวัน (${species}) ต้องไม่เกิน 365`);
    return {
      species, perKg, max: posOrNull(p.max_dose_mg, `ขนาดสูงสุดต่อครั้ง (${species})`), days,
      route: opt(p.route, ROUTES, "วิธีให้ยา"), frequency: opt(p.frequency, FREQS, "ความถี่"), timing: opt(p.timing, TIMINGS, "มื้ออาหาร"),
      note: optStr(p.note)?.slice(0, 200) ?? null,
    };
  });
  if (new Set(rows.map((r) => r.species)).size !== rows.length) throw badRequest("ชนิดสัตว์ซ้ำกัน");

  return withTransaction(async (c) => {
    const med = await c.query(`SELECT category FROM medicines WHERE medicine_id = $1 FOR UPDATE`, [id]);
    if (!med.rowCount) throw notFound("ไม่พบยา");
    if (med.rows[0].category !== "medicine") throw badRequest("ตั้งขนาดยาได้เฉพาะหมวดยา");
    await c.query(`DELETE FROM medicine_dose_presets WHERE medicine_id = $1 AND NOT (species = ANY($2::text[]))`, [id, rows.map((r) => r.species)]);
    for (const r of rows)
      await c.query(
        `INSERT INTO medicine_dose_presets (medicine_id, species, dose_mg_per_kg, max_dose_mg, route, frequency, timing, duration_days, note, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (clinic_id, medicine_id, species) DO UPDATE SET dose_mg_per_kg = EXCLUDED.dose_mg_per_kg, max_dose_mg = EXCLUDED.max_dose_mg,
           route = EXCLUDED.route, frequency = EXCLUDED.frequency, timing = EXCLUDED.timing, duration_days = EXCLUDED.duration_days,
           note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [id, r.species, r.perKg, r.max, r.route, r.frequency, r.timing, r.days, r.note, user.userId],
      );
    return (await c.query(`SELECT species, dose_mg_per_kg, max_dose_mg, route, frequency, timing, duration_days, note
                             FROM medicine_dose_presets WHERE medicine_id = $1 ORDER BY species`, [id])).rows;
  });
});
