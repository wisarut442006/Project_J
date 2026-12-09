import { badRequest, body, conflict, notFound, oneOf, optNum, optStr, reqInt, reqStr, route } from "@/lib/api";
import { DOSE_UNITS, dosageLabel, FREQUENCY_LABEL, ROUTE_LABEL, TIMING_LABEL } from "@/lib/medical";
import { withTransaction } from "@/lib/db";
import { addInvoiceItems, getOrCreatePendingInvoice, type NewItem } from "@/lib/services/billing";
import { dispenseFEFO, type DispenseResult } from "@/lib/services/stock";

type RxIn = {
  medicine_id: unknown;
  quantity: unknown;
  dosage?: unknown; // free-text extra instruction
  dose_amount?: unknown;
  dose_unit?: unknown;
  route?: unknown;
  frequency?: unknown;
  timing?: unknown;
  duration_days?: unknown;
};
const optOneOf = <T extends string>(v: unknown, allowed: readonly T[], field: string): T | null =>
  v === undefined || v === null || v === "" ? null : oneOf(v, allowed, field);
type VaxIn = { medicine_id: unknown; dose_no?: unknown; next_due_date?: unknown; notes?: unknown };
type FollowUpIn = { appointment_at?: unknown; type?: unknown; reason?: unknown };

/**
 * POST /api/visits/:id/treatment — Veterinarian
 * One ACID transaction:
 *   1. save medical record (treatment)          4. bill: exam + procedures + meds + vaccines → owner's pending invoice
 *   2. prescriptions → FEFO stock deduction       5. optional follow-up appointment
 *   3. vaccinations (1 dose each, FEFO) + next due  6. visit → DISPENSING (waiting for dispense / payment)
 * Any failure (e.g. insufficient stock) → ROLLBACK: nothing is saved, no stock is cut.
 */
export const POST = route<{ id: string }>(
  ["VET"],
  async ({ req, params, user }) => {
    const visitId = reqInt(params.id, "visit_id");
    const b = await body(req);
    const symptoms = reqStr(b.symptoms, "อาการ (symptoms)");
    const diagnosis = reqStr(b.diagnosis, "ผลวินิจฉัย (diagnosis)");
    const rx = (Array.isArray(b.prescriptions) ? b.prescriptions : []) as RxIn[];
    const vax = (Array.isArray(b.vaccinations) ? b.vaccinations : []) as VaxIn[];
    const serviceIds = (Array.isArray(b.service_ids) ? b.service_ids : []).map((s) => reqInt(s, "service_id"));
    const followUp = (b.follow_up ?? null) as FollowUpIn | null;
    const differentials = (Array.isArray(b.differential_diagnoses) ? b.differential_diagnoses : [])
      .map((d) => (typeof d === "string" ? d.trim().slice(0, 200) : ""))
      .filter(Boolean)
      .slice(0, 20);

    return withTransaction(async (c) => {
      const visit = (
        await c.query(
          `SELECT v.*, p.owner_id FROM visits v JOIN pets p ON p.pet_id = v.pet_id WHERE v.visit_id = $1 FOR UPDATE OF v`,
          [visitId],
        )
      ).rows[0];
      if (!visit) throw notFound("ไม่พบคิว");
      if (visit.status !== "IN_PROGRESS") throw conflict("ต้องเรียกคิวเข้าห้องตรวจก่อนบันทึกการรักษา (สถานะ IN_PROGRESS)");

      // vitals default to the triage values recorded on the visit
      const weight = optNum(b.weight_kg) ?? visit.weight_kg;
      const t = (
        await c.query(
          `INSERT INTO treatments (visit_id, vet_id, weight_kg, temperature_c, heart_rate, respiratory_rate, hpi, symptoms, examination,
                                   differential_diagnoses, diagnosis, procedures, plan, advice, internal_note)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING treatment_id`,
          [visitId, user.userId, weight, optNum(b.temperature_c) ?? visit.temperature_c, optNum(b.heart_rate) ?? visit.heart_rate,
           optNum(b.respiratory_rate) ?? visit.respiratory_rate, optStr(b.hpi) ?? visit.hpi, symptoms, optStr(b.examination),
           differentials, diagnosis, optStr(b.procedures), optStr(b.plan), optStr(b.advice), optStr(b.internal_note)],
        )
      ).rows[0];
      if (weight) await c.query(`UPDATE pets SET weight_kg = $1 WHERE pet_id = $2`, [weight, visit.pet_id]);

      const items: NewItem[] = [];

      // services (exam fee + procedures); default exam fee when none chosen
      const services = serviceIds.length
        ? (await c.query(`SELECT * FROM services WHERE service_id = ANY($1::int[]) AND is_active`, [serviceIds])).rows
        : (await c.query(`SELECT * FROM services WHERE code = $1`, [visit.priority === "urgent" ? "EXAM-ER" : "EXAM"])).rows;
      if (serviceIds.length && services.length !== new Set(serviceIds).size) throw badRequest("มีรายการบริการที่ไม่ถูกต้อง");
      for (const s of services) {
        items.push({ item_type: s.category === "exam" ? "exam" : "procedure", description: s.name, quantity: 1,
          unit_price: Number(s.price), service_id: s.service_id, visit_id: visitId });
      }

      // prescriptions + FEFO
      const dispensed: DispenseResult[] = [];
      for (const r of rx) {
        const medicineId = reqInt(r.medicine_id, "medicine_id");
        const qty = reqInt(r.quantity, "จำนวนยา");
        const structured = {
          dose_amount: optNum(r.dose_amount),
          dose_unit: optOneOf(r.dose_unit, DOSE_UNITS, "หน่วยขนาดยา"),
          route: optOneOf(r.route, Object.keys(ROUTE_LABEL), "วิธีให้ยา"),
          frequency: optOneOf(r.frequency, Object.keys(FREQUENCY_LABEL), "ความถี่"),
          timing: optOneOf(r.timing, Object.keys(TIMING_LABEL), "เวลาให้ยา"),
          duration_days: r.duration_days ? reqInt(r.duration_days, "จำนวนวัน") : null,
        };
        if (structured.dose_amount != null && structured.dose_amount <= 0) throw badRequest("ขนาดยาต้องมากกว่า 0");
        // printed label: structured parts + any free-text note
        const label = dosageLabel(structured, optStr(r.dosage)) || null;
        await c.query(
          `INSERT INTO prescriptions (treatment_id, medicine_id, quantity, dosage, dose_amount, dose_unit, route, frequency, timing, duration_days)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [t.treatment_id, medicineId, qty, label, structured.dose_amount, structured.dose_unit, structured.route, structured.frequency,
           structured.timing, structured.duration_days],
        );
        const d = await dispenseFEFO(c, medicineId, qty, { type: "treatment", id: t.treatment_id }, user.userId);
        dispensed.push(d);
        items.push({ item_type: d.category === "vaccine" ? "vaccine" : "medicine", description: d.name, quantity: qty,
          unit_price: d.unit_price, medicine_id: medicineId, visit_id: visitId });
      }

      // vaccinations: 1 dose each (FEFO) + next due date
      for (const v of vax) {
        const medicineId = reqInt(v.medicine_id, "medicine_id (vaccine)");
        const d = await dispenseFEFO(c, medicineId, 1, { type: "treatment", id: t.treatment_id }, user.userId);
        if (d.category !== "vaccine") throw badRequest(`${d.name} ไม่ใช่วัคซีน`);
        dispensed.push(d);
        const due = optStr(v.next_due_date);
        await c.query(
          `INSERT INTO vaccinations (pet_id, treatment_id, medicine_id, vaccine_name, dose_no, vaccinated_at, next_due_date, vet_id, notes)
           VALUES ($1,$2,$3,$4,$5,(now() AT TIME ZONE 'Asia/Bangkok')::date,$6,$7,$8)`,
          [visit.pet_id, t.treatment_id, medicineId, d.name, v.dose_no ? reqInt(v.dose_no, "dose_no") : 1, due, user.userId,
           [optStr(v.notes), `Lot ${d.allocations.map((a) => a.lot_number).join(",")}`].filter(Boolean).join(" · ")],
        );
        items.push({ item_type: "vaccine", description: d.name, quantity: 1, unit_price: d.unit_price, medicine_id: medicineId, visit_id: visitId });
      }

      // single combined bill for the owner
      const invoice = await getOrCreatePendingInvoice(c, visit.owner_id, visitId);
      await addInvoiceItems(c, invoice.invoice_id, items);

      // follow-up appointment
      let followUpId: number | null = null;
      if (followUp?.appointment_at) {
        const at = reqStr(followUp.appointment_at, "วันนัดติดตาม");
        const r = await c.query(
          `INSERT INTO appointments (pet_id, doctor_id, appointment_at, type, reason, status, created_by)
           VALUES ($1,$2,$3::timestamp AT TIME ZONE 'Asia/Bangkok',$4,$5,'confirmed',$2) RETURNING appointment_id`,
          [visit.pet_id, user.userId, at, oneOf(followUp.type ?? "followup", ["followup", "vaccine", "checkup", "surgery"] as const, "type"),
           optStr(followUp.reason) ?? `ติดตามอาการ: ${diagnosis}`],
        );
        followUpId = r.rows[0].appointment_id;
      }

      await c.query(`UPDATE visits SET status = 'DISPENSING', treated_at = now() WHERE visit_id = $1`, [visitId]);
      if (visit.appointment_id) await c.query(`UPDATE appointments SET status = 'completed' WHERE appointment_id = $1`, [visit.appointment_id]);

      return {
        treatment_id: t.treatment_id,
        visit_status: "DISPENSING",
        invoice_id: invoice.invoice_id,
        invoice_no: invoice.invoice_no,
        follow_up_appointment_id: followUpId,
        dispensed,
      };
    });
  },
  { status: 201 },
);
