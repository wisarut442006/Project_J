"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { useHasRole } from "@/components/auth";
import { Icon } from "@/components/icons";
import { MedicalFiles, rangeHint, VitalFlags } from "@/components/medical";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, PageHeader, Select, Textarea, cx, useToast } from "@/components/ui";
import { api, baht, bkkDate, fmtDate, fmtTime, SEX_LABEL, SPECIES_EMOJI, SPECIES_LABEL, useApi, VISIT_STATUS } from "@/lib/client";
import { allergyHit, type DosePreset, DOSE_UNITS, dosageLabel, FREQUENCY_LABEL, presetDose, ROUTE_LABEL, suggestQuantity, TIMING_LABEL } from "@/lib/medical";

export default function OpdPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Opd />
    </Suspense>
  );
}

function Opd() {
  const sp = useSearchParams();
  const router = useRouter();
  const visitId = sp.get("visit");
  const { data: queue, reload: reloadQueue } = useApi<any[]>("/visits/today");
  const active = (queue ?? []).filter((v) => v.status === "IN_PROGRESS" || v.status === "WAITING");

  return (
    <>
      <PageHeader title="บันทึกการตรวจรักษา (OPD)" subtitle="ซักประวัติ ตรวจร่างกาย วินิจฉัย สั่งยา ฉีดวัคซีน และนัดติดตาม" />
      <div className="grid gap-6 xl:grid-cols-[280px_1fr]">
        <Card title="ผู้ป่วยวันนี้" pad={false} className="h-fit">
          {!active.length ? (
            <Empty text="ไม่มีคิวรอ/กำลังตรวจ" icon="queue" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {active.map((v) => (
                <li key={v.visit_id}>
                  <button
                    onClick={() => router.push(`/opd?visit=${v.visit_id}`)}
                    className={cx("flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50", String(v.visit_id) === visitId && "bg-teal-50")}
                  >
                    <span className={cx("grid size-9 place-items-center rounded-lg text-sm font-bold text-white", v.status === "IN_PROGRESS" ? "bg-teal-600" : "bg-amber-500")}>{v.queue_no}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-slate-900">{SPECIES_EMOJI[v.species]} {v.pet_name}</span>
                      <span className="block truncate text-xs text-slate-500">{VISIT_STATUS[v.status].label}{v.doctor_name ? ` · ${v.doctor_name}` : ""}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {visitId ? <VisitWorkspace key={visitId} id={visitId} onDone={reloadQueue} /> : (
          <Card><Empty text="เลือกผู้ป่วยจากรายการ หรือเรียกคิวจากหน้าคิวตรวจ" icon="stethoscope" /></Card>
        )}
      </div>
    </>
  );
}

/** auto: weight the row was filled from a species preset with (null = typed by hand); copied: row repeated from an earlier visit */
type Rx = { medicine_id: string; quantity: string; dosage: string; dose_amount: string; dose_unit: string; route: string; frequency: string; timing: string; duration_days: string; auto: number | null; copied?: { date: string; weight: number | null } };
const NEW_RX: Rx = { medicine_id: "", quantity: "1", dosage: "", dose_amount: "", dose_unit: "tab", route: "PO", frequency: "BID", timing: "AFTER_MEAL", duration_days: "", auto: null };
const presetFor = (m: any, species: string): DosePreset | undefined => (m?.presets ?? []).find((p: DosePreset) => p.species === species);
/** course total only when the dose unit is the stock unit (tablets → tablets; not mg → tablets or ml → bottles) */
const countable = (m: any, unit: string) => !!m && unit === doseUnitFor(m) && unit !== "mg" && !String(m.unit).includes("ขวด");
/** Fill a prescription row from the medicine's preset for this species (weight × mg/kg → dose, route, frequency, days, label). */
function fillFromPreset(r: Rx, m: any, species: string, weight: number | null): Rx {
  const unit = doseUnitFor(m);
  const p = presetFor(m, species);
  if (!p) return { ...r, medicine_id: String(m.medicine_id), dose_unit: unit, auto: null, copied: undefined };
  const d = presetDose(weight, p, m.strength_mg == null ? null : Number(m.strength_mg), unit);
  const next: Rx = {
    ...r, medicine_id: String(m.medicine_id), dose_unit: unit,
    dose_amount: d?.amount != null ? String(d.amount) : "",
    route: p.route ?? r.route, frequency: p.frequency ?? r.frequency, timing: p.timing ?? r.timing,
    duration_days: p.duration_days != null ? String(p.duration_days) : "", dosage: p.note ?? "",
    auto: weight ?? 0, copied: undefined,
  };
  const q = countable(m, unit) ? suggestQuantity(structured(next)) : null;
  return { ...next, quantity: q != null ? String(q) : r.quantity };
}
const FRAC: Record<string, string> = { "0.25": "¼", "0.5": "½", "0.75": "¾" };
const pretty = (n: number, unit: string) => {
  if (unit !== "tab") return String(n);
  const whole = Math.floor(n), frac = FRAC[String(Math.round((n - whole) * 100) / 100)];
  return frac ? `${whole ? whole + " " : ""}${frac}` : String(n);
};
const UNIT_TH: Record<string, string> = { mg: "mg", ml: "ml", tab: "เม็ด", cap: "แคปซูล", drop: "หยด", unit: "unit", g: "g" };
/** dosing unit implied by the stock unit ("เม็ด" → tab …); mg when unknown */
function doseUnitFor(m: any): string {
  const u = String(m?.unit ?? "").toLowerCase();
  if (u.includes("เม็ด") || u.includes("tab")) return "tab";
  if (u.includes("แคป") || u.includes("cap")) return "cap";
  if (u.includes("ml") || u.includes("มล") || u.includes("ขวด")) return "ml";
  if (u.includes("หยด")) return "drop";
  return "mg";
}
const nz = (s: string) => (s.trim() === "" ? null : Number(s));
const structured = (r: Rx) => ({ dose_amount: nz(r.dose_amount), dose_unit: r.dose_unit || null, route: r.route || null, frequency: r.frequency || null, timing: r.timing || null, duration_days: nz(r.duration_days) });
type Vx = { medicine_id: string; dose_no: string; next_due_date: string };

const numStr = (x: unknown) => (x == null || x === "" ? "" : String(Number(x)));
/** Rebuild an editable row from a stored prescription. The stored `dosage` is the full label, so strip the generated part to get the vet's note back. */
function rxFromHistory(p: any, h: any): Rx {
  const st = { dose_amount: p.dose_amount == null ? null : Number(p.dose_amount), dose_unit: p.dose_unit ?? null, route: p.route ?? null, frequency: p.frequency ?? null, timing: p.timing ?? null, duration_days: p.duration_days == null ? null : Number(p.duration_days) };
  const base = dosageLabel(st);
  const full = String(p.dosage ?? "").trim();
  const note = !full ? "" : !base ? full : full.startsWith(base) ? full.slice(base.length).trim() : full === base ? "" : full;
  return {
    medicine_id: String(p.medicine_id), quantity: numStr(p.quantity) || "1", dosage: note,
    dose_amount: numStr(p.dose_amount), dose_unit: p.dose_unit ?? NEW_RX.dose_unit, route: p.route ?? "", frequency: p.frequency ?? "", timing: p.timing ?? "ANY",
    duration_days: numStr(p.duration_days), auto: null, copied: { date: h.visit_date, weight: h.weight_kg == null ? null : Number(h.weight_kg) },
  };
}

function VisitWorkspace({ id, onDone }: { id: string; onDone: () => void }) {
  const toast = useToast();
  const isVet = useHasRole("VET");
  const { data: v, error, reload } = useApi<any>(`/visits/${id}`);
  const { data: pet } = useApi<any>(v ? `/pets/${v.pet_id}` : null);
  const { data: meds } = useApi<any[]>("/medicines");
  const { data: services } = useApi<any[]>("/services");
  const [f, setF] = useState({ weight_kg: "", temperature_c: "", heart_rate: "", respiratory_rate: "", hpi: "", symptoms: "", examination: "", diagnosis: "", procedures: "", plan: "", advice: "", internal_note: "" });
  const [ddx, setDdx] = useState<string[]>([]);
  const [ddxText, setDdxText] = useState("");
  const [svc, setSvc] = useState<number[]>([]);
  const [rx, setRx] = useState<Rx[]>([]);
  const [vx, setVx] = useState<Vx[]>([]);
  const [follow, setFollow] = useState({ date: "", time: "10:00", reason: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);

  const [inited, setInited] = useState(false);
  if (v && services && !inited) {
    // one-time defaults once the visit and price list are loaded (render-phase state init)
    setInited(true);
    const exam = services.find((s) => s.code === (v.priority === "urgent" ? "EXAM-ER" : "EXAM"));
    if (exam) setSvc([exam.service_id]);
    // prefill from the nurse's triage (falls back to the pet's last weight)
    const str = (x: unknown) => (x == null ? "" : String(Number(x)));
    setF((s) => ({
      ...s,
      symptoms: s.symptoms || v.chief_complaint || "",
      hpi: s.hpi || v.hpi || "",
      weight_kg: s.weight_kg || str(v.weight_kg ?? v.pet_weight),
      temperature_c: s.temperature_c || str(v.temperature_c),
      heart_rate: s.heart_rate || str(v.heart_rate),
      respiratory_rate: s.respiratory_rate || str(v.respiratory_rate),
    }));
  }

  const medById = useMemo(() => Object.fromEntries((meds ?? []).map((m) => [String(m.medicine_id), m])), [meds]);
  const drugs = (meds ?? []).filter((m) => m.category !== "vaccine" && m.is_active);
  const vaccines = (meds ?? []).filter((m) => m.category === "vaccine" && m.is_active);
  const estimate =
    (services ?? []).filter((s) => svc.includes(s.service_id)).reduce((t, s) => t + Number(s.price), 0) +
    rx.reduce((t, r) => t + (Number(medById[r.medicine_id]?.unit_price) || 0) * (Number(r.quantity) || 0), 0) +
    vx.reduce((t, r) => t + (Number(medById[r.medicine_id]?.unit_price) || 0), 0);

  // most recent earlier visit that had a prescription (staff history includes medicine_id + structured fields)
  const lastRx = (pet?.history ?? []).find((h: any) => h.treatment_id && v && h.visit_id !== v.visit_id && h.prescriptions?.some((p: any) => p.medicine_id != null));

  function repeatLast() {
    if (!lastRx) return;
    const have = new Set(rx.map((r) => r.medicine_id));
    const skipped: string[] = [];
    const rows: Rx[] = [];
    for (const p of lastRx.prescriptions) {
      if (p.medicine_id == null) continue;
      const m = medById[String(p.medicine_id)];
      if (!m || !m.is_active || m.category === "vaccine") { skipped.push(`${p.name} (ปิดใช้งานแล้ว)`); continue; }
      if (have.has(String(p.medicine_id))) { skipped.push(`${p.name} (มีในรายการแล้ว)`); continue; }
      rows.push(rxFromHistory(p, lastRx));
    }
    setRx([...rx.filter((r) => r.medicine_id), ...rows]);
    if (rows.length) toast(`คัดลอกยา ${rows.length} รายการจากการตรวจ ${fmtDate(lastRx.visit_date)} — กรุณาตรวจทานขนาดยาก่อนบันทึก`);
    if (skipped.length) window.alert(`ไม่ได้คัดลอก:\n${skipped.join("\n")}`);
  }

  if (error) return <ErrorBox error={error} />;
  if (!v) return <Loading />;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  async function submit() {
    const hits = rx.filter((r) => r.medicine_id && allergyHit(v.allergies, medById[r.medicine_id]?.name)).map((r) => medById[r.medicine_id].name);
    if (hits.length && !window.confirm(`⚠ สัตว์ตัวนี้มีประวัติแพ้: ${v.allergies}\nยาที่อาจเกี่ยวข้อง: ${hits.join(", ")}\n\nยืนยันสั่งยานี้?`)) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api(`/visits/${id}/treatment`, {
        body: {
          ...f,
          service_ids: svc,
          differential_diagnoses: ddx,
          prescriptions: rx.filter((r) => r.medicine_id).map((r) => ({ medicine_id: Number(r.medicine_id), quantity: Number(r.quantity), dosage: r.dosage, ...structured(r) })),
          vaccinations: vx.filter((r) => r.medicine_id).map((r) => ({ medicine_id: Number(r.medicine_id), dose_no: Number(r.dose_no) || 1, next_due_date: r.next_due_date || null })),
          follow_up: follow.date ? { appointment_at: `${follow.date}T${follow.time}`, reason: follow.reason } : null,
        },
      });
      setResult(r);
      toast("บันทึกการรักษาและส่งรายการไปยังจุดจ่ายยา/การเงินแล้ว");
      reload();
      onDone();
    } catch (e) {
      setErr((e as Error).message);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setBusy(false);
    }
  }

  const header = (
    <Card>
      <div className="flex flex-wrap items-start gap-4">
        <div className="grid size-14 place-items-center rounded-xl bg-teal-50 text-3xl">{SPECIES_EMOJI[v.species]}</div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900">{v.pet_name}</h2>
            <Badge tone={VISIT_STATUS[v.status].tone}>{VISIT_STATUS[v.status].label}</Badge>
            <Badge>คิว {v.queue_no}</Badge>
            {v.priority === "urgent" && <Badge tone="rose">ด่วน</Badge>}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {SPECIES_LABEL[v.species]} {v.breed ?? ""} · {SEX_LABEL[v.sex]} · {v.age_years != null ? `${v.age_years} ปี ${v.age_months} ด.` : "-"} · {v.pet_weight ? `${v.pet_weight} กก.` : "-"}
          </p>
          <p className="text-sm text-slate-500">เจ้าของ {v.owner_name} ({v.hn}) · {v.owner_phone}</p>
        </div>
        <Link href={`/patients/${v.pet_id}`} className="text-sm font-medium text-teal-700 hover:underline">ประวัติทั้งหมด →</Link>
      </div>
      {v.allergies && (
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 ring-1 ring-rose-200">
          <Icon name="alert" size={18} /> แพ้ยา: {v.allergies}
        </div>
      )}
      {pet && pet.history.filter((h: any) => h.treatment_id && h.visit_id !== v.visit_id).length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">การรักษาครั้งก่อน</p>
          <ul className="space-y-1 text-sm">
            {pet.history.filter((h: any) => h.treatment_id && h.visit_id !== v.visit_id).slice(0, 3).map((h: any) => (
              <li key={h.visit_id} className="flex gap-3"><span className="w-24 shrink-0 text-slate-500">{fmtDate(h.visit_date)}</span><span className="text-slate-700">{h.diagnosis}</span></li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );

  if (result || v.treatment) {
    const t = v.treatment;
    return (
      <div className="space-y-6">
        {header}
        {result && (
          <Card className="ring-emerald-200">
            <div className="flex items-start gap-3">
              <div className="grid size-10 place-items-center rounded-full bg-emerald-100 text-emerald-600"><Icon name="check" /></div>
              <div className="flex-1">
                <p className="font-semibold text-slate-900">บันทึกเรียบร้อย — สถานะคิว: รอจ่ายยา/ชำระเงิน</p>
                <p className="text-sm text-slate-600">ส่งรายการไปยังบิล {result.invoice_no}{result.follow_up_appointment_id ? " · สร้างนัดติดตามแล้ว" : ""}</p>
                {result.dispensed.length > 0 && (
                  <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
                    <p className="mb-1 font-medium text-slate-700">ตัดสต็อก (FEFO)</p>
                    {result.dispensed.map((d: any, i: number) => (
                      <p key={i} className="text-slate-600">
                        {d.name} × {d.quantity} {d.unit} ← {d.allocations.map((a: any) => `Lot ${a.lot_number} (หมดอายุ ${fmtDate(a.exp_date)}) ×${a.quantity}`).join(", ")}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Card>
        )}
        {t && (
          <Card title="บันทึกการตรวจ">
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              {[["อาการสำคัญ (S)", t.symptoms], ["ประวัติ (HPI)", t.hpi], ["ตรวจร่างกาย (O)", t.examination],
                ["วินิจฉัยแยกโรค", (t.differential_diagnoses ?? []).join(", ")], ["วินิจฉัย (A)", t.diagnosis], ["แผนการรักษา (P)", t.plan], ["หัตถการ", t.procedures],
                ["คำแนะนำเจ้าของ", t.advice], ["บันทึกภายใน (ไม่ส่งต่อ)", t.internal_note],
                ["สัญญาณชีพ", [t.weight_kg && `${t.weight_kg} กก.`, t.temperature_c && `${t.temperature_c} °C`, t.heart_rate && `HR ${t.heart_rate}`, t.respiratory_rate && `RR ${t.respiratory_rate}`].filter(Boolean).join(" · ")]]
                .filter(([, val]) => val)
                .map(([k, val]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="whitespace-pre-wrap text-slate-800">{val}</dd></div>)}
            </dl>
            {v.prescriptions.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {v.prescriptions.map((p: any) => <Badge key={p.prescription_id} tone="sky">{p.name} × {p.quantity} {p.unit}{p.dosage ? ` — ${p.dosage}` : ""}</Badge>)}
              </div>
            )}
          </Card>
        )}
        <Card title="รูป / ผลตรวจของการตรวจครั้งนี้"><MedicalFiles petId={v.pet_id} visitId={v.visit_id} compact /></Card>
      </div>
    );
  }

  if (v.status !== "IN_PROGRESS") {
    return (
      <div className="space-y-6">
        {header}
        <Card><Empty text={v.status === "WAITING" ? "คิวนี้ยังไม่ถูกเรียกเข้าห้องตรวจ — เรียกคิวได้จากหน้าคิวตรวจ" : "ไม่มีบันทึกการตรวจ"} icon="queue" /></Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {header}
      <ErrorBox error={err} />
      {v.triaged_at && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 ring-1 ring-emerald-200">
          คัดกรองแล้ว{v.triaged_by_name ? ` โดย ${v.triaged_by_name}` : ""} เวลา {fmtTime(v.triaged_at)} — ค่าสัญญาณชีพด้านล่างดึงจากการคัดกรอง แก้ไขได้{v.triage_note ? ` · หมายเหตุ: ${v.triage_note}` : ""}
        </p>
      )}
      <Card title="S — ซักประวัติ">
        <div className="grid gap-4">
          <Field label="อาการสำคัญที่มา (Chief complaint) *"><Textarea rows={2} value={f.symptoms} onChange={set("symptoms")} /></Field>
          <Field label="ประวัติการเจ็บป่วยปัจจุบัน (HPI)"><Textarea rows={3} value={f.hpi} onChange={set("hpi")} placeholder="เริ่มเมื่อไร ลักษณะอาการ ความถี่ อาหาร ยาที่ได้รับมาก่อน" /></Field>
        </div>
      </Card>

      <Card title="O — ตรวจร่างกาย">
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="น้ำหนัก (กก.)"><Input type="number" step="0.01" value={f.weight_kg} onChange={set("weight_kg")} /></Field>
          <Field label="อุณหภูมิ (°C)"><Input type="number" step="0.1" value={f.temperature_c} onChange={set("temperature_c")} placeholder={rangeHint(v.species, "temperature_c")} /></Field>
          <Field label="ชีพจร HR (/นาที)"><Input type="number" value={f.heart_rate} onChange={set("heart_rate")} placeholder={rangeHint(v.species, "heart_rate")} /></Field>
          <Field label="หายใจ RR (/นาที)"><Input type="number" value={f.respiratory_rate} onChange={set("respiratory_rate")} placeholder={rangeHint(v.species, "respiratory_rate")} /></Field>
          <div className="sm:col-span-4"><VitalFlags species={v.species} values={f} /></div>
          <Field label="ผลตรวจร่างกาย (Physical exam)" className="sm:col-span-4"><Textarea value={f.examination} onChange={set("examination")} placeholder="เยื่อเมือก, CRT, ภาวะขาดน้ำ, ต่อมน้ำเหลือง, คลำช่องท้อง, ฟังปอด/หัวใจ…" /></Field>
        </div>
      </Card>

      <Card title="A — วินิจฉัย">
        <div className="grid gap-4">
          <Field label="วินิจฉัยแยกโรค (Differential diagnosis)" hint="พิมพ์แล้วกด Enter เพื่อเพิ่ม เรียงจากที่คิดว่าเป็นมากที่สุด">
            <div className="space-y-2">
              {ddx.length > 0 && (
                <ol className="flex flex-wrap gap-1.5">
                  {ddx.map((d, i) => (
                    <li key={i} className="inline-flex items-center gap-1 rounded-md bg-slate-100 py-1 pl-2 pr-1 text-sm text-slate-700">
                      <span className="text-xs text-slate-400">{i + 1}.</span> {d}
                      <button type="button" className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700" onClick={() => setDdx(ddx.filter((_, j) => j !== i))} aria-label={`ลบ ${d}`}><Icon name="x" size={13} /></button>
                    </li>
                  ))}
                </ol>
              )}
              <Input
                value={ddxText}
                onChange={(e) => setDdxText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  const t = ddxText.trim();
                  if (t && !ddx.includes(t) && ddx.length < 20) setDdx([...ddx, t]);
                  setDdxText("");
                }}
                placeholder="เช่น Dietary indiscretion, Parvovirus, Foreign body"
              />
            </div>
          </Field>
          <Field label="วินิจฉัยสุดท้าย (Definitive / Tentative diagnosis) *"><Input value={f.diagnosis} onChange={set("diagnosis")} placeholder="เช่น Acute gastroenteritis" /></Field>
        </div>
      </Card>

      <Card title="P — แผนการรักษา">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="หัตถการที่ทำ"><Textarea rows={2} value={f.procedures} onChange={set("procedures")} /></Field>
          <Field label="แผนการรักษา (Plan)"><Textarea rows={2} value={f.plan} onChange={set("plan")} placeholder="เช่น ให้สารน้ำ SC, งดอาหาร 12 ชม., ตรวจ CBC ซ้ำ 3 วัน" /></Field>
          <Field label="คำแนะนำสำหรับเจ้าของ" className="sm:col-span-2"><Textarea rows={2} value={f.advice} onChange={set("advice")} placeholder="สิ่งที่เจ้าของต้องทำที่บ้าน / อาการที่ต้องกลับมาพบแพทย์ทันที" /></Field>
          <Field label="บันทึกภายในคลินิก (ไม่ส่งต่อ / ไม่แสดงให้เจ้าของ)" className="sm:col-span-2">
            <Textarea rows={2} className="bg-amber-50/60" value={f.internal_note} onChange={set("internal_note")} placeholder="เช่น เจ้าของไม่สะดวกค่าใช้จ่าย เลือกรักษาแบบประคับประคอง" />
          </Field>
        </div>
      </Card>

      <Card title="รูป / ผลตรวจ (Lab, Rapid test, X-ray, กล้องจุลทรรศน์, ติดตามแผล)">
        <MedicalFiles petId={v.pet_id} visitId={v.visit_id} compact />
      </Card>

      <Card title="ค่าบริการ / หัตถการ">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {(services ?? []).map((s) => (
            <label key={s.service_id} className={cx("flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm ring-1", svc.includes(s.service_id) ? "bg-teal-50 ring-teal-300" : "ring-slate-200 hover:bg-slate-50")}>
              <input type="checkbox" className="size-4 accent-teal-600" checked={svc.includes(s.service_id)} onChange={(e) => setSvc(e.target.checked ? [...svc, s.service_id] : svc.filter((x) => x !== s.service_id))} />
              <span className="flex-1 text-slate-700">{s.name}</span>
              <span className="tabular-nums text-slate-500">{baht(s.price)}</span>
            </label>
          ))}
        </div>
      </Card>

      <Card
        title="สั่งจ่ายยา"
        action={
          <div className="flex flex-wrap gap-2">
            {lastRx && meds && (
              <Button size="sm" variant="secondary" icon="copy" onClick={repeatLast} title={lastRx.prescriptions.map((p: any) => p.name).join(", ")}>
                สั่งซ้ำจากครั้งก่อน ({fmtDate(lastRx.visit_date)})
              </Button>
            )}
            <Button size="sm" variant="secondary" icon="plus" onClick={() => setRx([...rx, { ...NEW_RX }])}>เพิ่มยา</Button>
          </div>
        }
      >
        {!rx.length && <p className="text-sm text-slate-400">ยังไม่มีรายการยา</p>}
        {rx.length > 0 && !nz(f.weight_kg) && (
          <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">ยังไม่ได้ชั่งน้ำหนัก — ระบบจะไม่คำนวณขนาดยาให้ กรุณากรอกน้ำหนักด้านบนก่อน</p>
        )}
        <div className="space-y-4">
          {rx.map((r, i) => {
            const m = medById[r.medicine_id];
            const short = m && Number(r.quantity) > m.total_qty;
            const upd = (patch: Partial<Rx>) => setRx(rx.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            const weight = nz(f.weight_kg);
            const preset = m ? presetFor(m, v.species) : undefined;
            const calc = preset ? presetDose(weight, preset, m.strength_mg == null ? null : Number(m.strength_mg), doseUnitFor(m)) : null;
            const allergic = m && allergyHit(v.allergies, m.name);
            const stale = r.auto != null && weight != null && r.auto !== weight;
            const qty = countable(m, r.dose_unit) ? suggestQuantity(structured(r)) : null;
            const label = dosageLabel(structured(r), r.dosage);
            const warn: string[] = [];
            if (m && m.category === "medicine" && !preset) warn.push(`ยังไม่มีค่าตั้งต้นของยานี้สำหรับ${SPECIES_LABEL[v.species] ?? "สัตว์ชนิดนี้"} — กรุณาระบุขนาดยาเอง (ตั้งได้ที่หน้าคลังยา)`);
            if (calc?.capped) warn.push(`ขนาดที่คำนวณเกินค่าสูงสุด — ใช้ ${preset!.max_dose_mg} mg/ครั้ง`);
            if (calc && calc.amount == null) warn.push("ยังไม่ได้ตั้งความแรงยา (mg ต่อหน่วย) — คำนวณเป็นจำนวนเม็ด/ml ไม่ได้");
            if (calc && calc.amount != null && Math.abs(calc.deviation) > 0.15)
              warn.push(`ปัดเป็น ${pretty(calc.amount, calc.unit)} ${UNIT_TH[calc.unit]} = ${calc.givenMg} mg ต่างจากที่คำนวณ (${calc.mg} mg) ${calc.deviation > 0 ? "+" : ""}${Math.round(calc.deviation * 100)}%`);
            if (r.copied) {
              const w0 = r.copied.weight;
              warn.push(
                w0 != null && weight != null && w0 !== weight
                  ? `คัดลอกจากการตรวจ ${fmtDate(r.copied.date)} ตอนนั้นหนัก ${w0} กก. ตอนนี้ ${weight} กก. (${weight > w0 ? "+" : ""}${Math.round(((weight - w0) / w0) * 100)}%) — ตรวจขนาดยาใหม่${preset ? " หรือกด “ใช้ค่าตั้งต้น”" : ""}`
                  : w0 == null || weight == null
                    ? `คัดลอกจากการตรวจ ${fmtDate(r.copied.date)} — ${weight == null ? "ยังไม่ได้ชั่งน้ำหนักครั้งนี้" : "ครั้งก่อนไม่ได้บันทึกน้ำหนัก"} ตรวจขนาดยาก่อนบันทึก`
                    : `คัดลอกจากการตรวจ ${fmtDate(r.copied.date)} (น้ำหนักเท่าเดิม ${weight} กก.) — กรุณาตรวจทาน`,
              );
            }
            if (stale) warn.push(r.auto ? `น้ำหนักเปลี่ยนจาก ${r.auto} เป็น ${weight} กก. หลังกรอกขนาดยา — กด “คำนวณใหม่”` : "เพิ่งกรอกน้ำหนักหลังเลือกยา — กด “คำนวณใหม่” เพื่อคำนวณขนาดยา");
            return (
              <div key={i} className={cx("space-y-2 rounded-lg p-3 ring-1", allergic ? "ring-2 ring-rose-400" : r.auto != null ? "bg-teal-50/40 ring-teal-200" : r.copied ? "bg-sky-50/40 ring-sky-200" : "ring-slate-200")}>
                <div className="grid items-start gap-2 sm:grid-cols-[1fr_110px_auto]">
                  <div>
                    <Select
                      value={r.medicine_id}
                      onChange={(e) => {
                        const nm = medById[e.target.value];
                        setRx(rx.map((x, j) => (j !== i ? x : nm ? fillFromPreset(x, nm, v.species, weight) : { ...x, medicine_id: "", auto: null })));
                      }}
                      aria-label="ยา"
                    >
                      <option value="">— เลือกยา —</option>
                      {drugs.map((d) => <option key={d.medicine_id} value={d.medicine_id} disabled={d.total_qty === 0}>{d.name} (คงเหลือ {d.total_qty} {d.unit})</option>)}
                    </Select>
                    {short && <p className="mt-1 text-xs text-rose-600">สต็อกไม่พอ (คงเหลือ {m.total_qty})</p>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input type="number" min={1} value={r.quantity} onChange={(e) => upd({ quantity: e.target.value })} aria-label="จำนวนจ่าย" />
                    <span className="shrink-0 text-sm text-slate-500">{m?.unit ?? ""}</span>
                  </div>
                  <Button variant="ghost" size="sm" className="h-10" onClick={() => setRx(rx.filter((_, j) => j !== i))} aria-label="ลบ"><Icon name="trash" size={16} /></Button>
                </div>
                {allergic && (
                  <p className="flex items-center gap-1.5 rounded bg-rose-50 px-2 py-1 text-sm font-medium text-rose-700"><Icon name="alert" size={15} /> สัตว์ตัวนี้มีประวัติแพ้: {v.allergies} — ตรวจสอบก่อนสั่ง</p>
                )}
                {m && preset && (
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-teal-800">
                    <span>
                      ค่าตั้งต้น{SPECIES_LABEL[v.species]}: {Number(preset.dose_mg_per_kg)} mg/kg
                      {calc ? <> × {weight} กก. = <b>{calc.mg} mg</b>{calc.amount != null && <> → <b>{pretty(calc.amount, calc.unit)} {UNIT_TH[calc.unit]}</b>{calc.unit !== "mg" && ` (${calc.givenMg} mg)`}</>}</> : " (ต้องมีน้ำหนัก)"}
                    </span>
                    {r.auto != null && <Badge tone="teal">กรอกอัตโนมัติ — กรุณาตรวจทาน</Badge>}
                    <button type="button" className="font-medium text-teal-700 hover:underline" onClick={() => setRx(rx.map((x, j) => (j === i ? fillFromPreset(x, m, v.species, weight) : x)))}>
                      {r.auto != null ? "คำนวณใหม่" : "ใช้ค่าตั้งต้น"}
                    </button>
                  </p>
                )}
                <div className="grid gap-2 sm:grid-cols-[90px_100px_1fr_1fr_1fr_80px]">
                  <Input type="number" step="any" min={0} value={r.dose_amount} onChange={(e) => upd({ dose_amount: e.target.value })} placeholder="ครั้งละ" aria-label="ขนาดต่อครั้ง" />
                  <Select value={r.dose_unit} onChange={(e) => upd({ dose_unit: e.target.value })} aria-label="หน่วย">
                    {DOSE_UNITS.map((u) => <option key={u} value={u}>{UNIT_TH[u]}</option>)}
                  </Select>
                  <Select value={r.route} onChange={(e) => upd({ route: e.target.value })} aria-label="วิธีให้ยา">
                    <option value="">— วิธีให้ยา: ไม่ระบุ —</option>
                    {Object.entries(ROUTE_LABEL).map(([k, l]) => <option key={k} value={k}>{k} · {l}</option>)}
                  </Select>
                  <Select value={r.frequency} onChange={(e) => upd({ frequency: e.target.value })} aria-label="ความถี่">
                    <option value="">— ความถี่: ไม่ระบุ —</option>
                    {Object.entries(FREQUENCY_LABEL).map(([k, l]) => <option key={k} value={k}>{k} · {l}</option>)}
                  </Select>
                  <Select value={r.timing} onChange={(e) => upd({ timing: e.target.value })} aria-label="เวลา">
                    {Object.entries(TIMING_LABEL).map(([k, l]) => <option key={k} value={k}>{l || "ไม่ระบุมื้อ"}</option>)}
                  </Select>
                  <Input type="number" min={1} value={r.duration_days} onChange={(e) => upd({ duration_days: e.target.value })} placeholder="วัน" aria-label="จำนวนวัน" />
                </div>
                <Input value={r.dosage} onChange={(e) => upd({ dosage: e.target.value })} placeholder="หมายเหตุเพิ่มเติมบนฉลาก เช่น บดผสมอาหาร / เขย่าขวดก่อนใช้" aria-label="หมายเหตุฉลาก" />
                {warn.map((w) => <p key={w} className="flex items-start gap-1.5 text-xs text-amber-700"><Icon name="alert" size={13} /> {w}</p>)}
                {qty != null && String(qty) !== r.quantity && (
                  <p className="text-xs text-slate-600">ควรจ่าย {qty} {m?.unit}<button type="button" className="ml-2 font-medium text-teal-700 hover:underline" onClick={() => upd({ quantity: String(qty) })}>ใช้จำนวนนี้</button></p>
                )}
                {label && <p className="rounded bg-sky-50 px-2 py-1 text-sm text-sky-800">ฉลาก: {label}</p>}
              </div>
            );
          })}
        </div>
      </Card>

      <Card title="ฉีดวัคซีน" action={<Button size="sm" variant="secondary" icon="plus" onClick={() => setVx([...vx, { medicine_id: "", dose_no: "1", next_due_date: bkkDate(365) }])}>เพิ่มวัคซีน</Button>}>
        {!vx.length && <p className="text-sm text-slate-400">ไม่มีการฉีดวัคซีนในครั้งนี้</p>}
        <div className="space-y-3">
          {vx.map((r, i) => (
            <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_100px_180px_auto]">
              <Field label="วัคซีน">
                <Select value={r.medicine_id} onChange={(e) => setVx(vx.map((x, j) => (j === i ? { ...x, medicine_id: e.target.value } : x)))}>
                  <option value="">— เลือกวัคซีน —</option>
                  {vaccines.map((d) => <option key={d.medicine_id} value={d.medicine_id} disabled={d.total_qty === 0}>{d.name} (คงเหลือ {d.total_qty})</option>)}
                </Select>
              </Field>
              <Field label="เข็มที่"><Input type="number" min={1} value={r.dose_no} onChange={(e) => setVx(vx.map((x, j) => (j === i ? { ...x, dose_no: e.target.value } : x)))} /></Field>
              <Field label="นัดเข็มถัดไป"><Input type="date" value={r.next_due_date} onChange={(e) => setVx(vx.map((x, j) => (j === i ? { ...x, next_due_date: e.target.value } : x)))} /></Field>
              <Button variant="ghost" size="sm" className="h-10" onClick={() => setVx(vx.filter((_, j) => j !== i))} aria-label="ลบ"><Icon name="trash" size={16} /></Button>
            </div>
          ))}
        </div>
      </Card>

      <Card title="นัดหมายตรวจติดตาม">
        <div className="grid gap-4 sm:grid-cols-[180px_140px_1fr]">
          <Field label="วันที่ (เว้นว่างถ้าไม่นัด)"><Input type="date" min={bkkDate(1)} value={follow.date} onChange={(e) => setFollow({ ...follow, date: e.target.value })} /></Field>
          <Field label="เวลา"><Input type="time" value={follow.time} onChange={(e) => setFollow({ ...follow, time: e.target.value })} /></Field>
          <Field label="เหตุผล"><Input value={follow.reason} onChange={(e) => setFollow({ ...follow, reason: e.target.value })} placeholder="เช่น ติดตามผลเลือด / ตัดไหม" /></Field>
        </div>
      </Card>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/95 p-4 shadow-lg ring-1 ring-slate-200 backdrop-blur">
        <p className="text-sm text-slate-600">ประมาณการค่าใช้จ่าย <span className="text-lg font-bold tabular-nums text-slate-900">{baht(estimate)}</span> บาท</p>
        {isVet ? (
          <Button loading={busy} icon="check" onClick={submit}>บันทึกการรักษา & ส่งจ่ายยา/การเงิน</Button>
        ) : (
          <p className="text-sm text-amber-700">เฉพาะสัตวแพทย์ที่บันทึกการรักษาได้</p>
        )}
      </div>
    </div>
  );
}
