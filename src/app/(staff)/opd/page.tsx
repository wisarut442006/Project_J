"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { useHasRole } from "@/components/auth";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, PageHeader, Select, Textarea, cx, useToast } from "@/components/ui";
import { api, baht, bkkDate, fmtDate, SEX_LABEL, SPECIES_EMOJI, SPECIES_LABEL, useApi, VISIT_STATUS } from "@/lib/client";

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

type Rx = { medicine_id: string; quantity: string; dosage: string };
type Vx = { medicine_id: string; dose_no: string; next_due_date: string };

function VisitWorkspace({ id, onDone }: { id: string; onDone: () => void }) {
  const toast = useToast();
  const isVet = useHasRole("VET");
  const { data: v, error, reload } = useApi<any>(`/visits/${id}`);
  const { data: pet } = useApi<any>(v ? `/pets/${v.pet_id}` : null);
  const { data: meds } = useApi<any[]>("/medicines");
  const { data: services } = useApi<any[]>("/services");
  const [f, setF] = useState({ weight_kg: "", temperature_c: "", heart_rate: "", symptoms: "", examination: "", diagnosis: "", procedures: "", plan: "" });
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
    setF((s) => ({ ...s, symptoms: s.symptoms || v.chief_complaint || "", weight_kg: s.weight_kg || String(v.pet_weight ?? "") }));
  }

  const medById = useMemo(() => Object.fromEntries((meds ?? []).map((m) => [String(m.medicine_id), m])), [meds]);
  const drugs = (meds ?? []).filter((m) => m.category !== "vaccine" && m.is_active);
  const vaccines = (meds ?? []).filter((m) => m.category === "vaccine" && m.is_active);
  const estimate =
    (services ?? []).filter((s) => svc.includes(s.service_id)).reduce((t, s) => t + Number(s.price), 0) +
    rx.reduce((t, r) => t + (Number(medById[r.medicine_id]?.unit_price) || 0) * (Number(r.quantity) || 0), 0) +
    vx.reduce((t, r) => t + (Number(medById[r.medicine_id]?.unit_price) || 0), 0);

  if (error) return <ErrorBox error={error} />;
  if (!v) return <Loading />;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      const r = await api(`/visits/${id}/treatment`, {
        body: {
          ...f,
          service_ids: svc,
          prescriptions: rx.filter((r) => r.medicine_id).map((r) => ({ medicine_id: Number(r.medicine_id), quantity: Number(r.quantity), dosage: r.dosage })),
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
              {[["อาการ (S)", t.symptoms], ["ตรวจร่างกาย (O)", t.examination], ["วินิจฉัย (A)", t.diagnosis], ["แผนการรักษา (P)", t.plan], ["หัตถการ", t.procedures],
                ["สัญญาณชีพ", [t.weight_kg && `${t.weight_kg} กก.`, t.temperature_c && `${t.temperature_c} °C`, t.heart_rate && `HR ${t.heart_rate}`].filter(Boolean).join(" · ")]]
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
      <Card title="ซักประวัติ & ตรวจร่างกาย">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="น้ำหนัก (กก.)"><Input type="number" step="0.1" value={f.weight_kg} onChange={set("weight_kg")} /></Field>
          <Field label="อุณหภูมิ (°C)"><Input type="number" step="0.1" value={f.temperature_c} onChange={set("temperature_c")} placeholder="38.5" /></Field>
          <Field label="ชีพจร (ครั้ง/นาที)"><Input type="number" value={f.heart_rate} onChange={set("heart_rate")} /></Field>
          <Field label="อาการ / ประวัติ (Subjective) *" className="sm:col-span-3"><Textarea value={f.symptoms} onChange={set("symptoms")} /></Field>
          <Field label="ผลตรวจร่างกาย (Objective)" className="sm:col-span-3"><Textarea value={f.examination} onChange={set("examination")} /></Field>
          <Field label="ผลการวินิจฉัย (Diagnosis) *" className="sm:col-span-3"><Input value={f.diagnosis} onChange={set("diagnosis")} placeholder="เช่น Acute gastroenteritis" /></Field>
          <Field label="หัตถการที่ทำ" className="sm:col-span-3 lg:col-span-1"><Textarea rows={2} value={f.procedures} onChange={set("procedures")} /></Field>
          <Field label="แผนการรักษา / คำแนะนำ (Plan)" className="sm:col-span-3 lg:col-span-2"><Textarea rows={2} value={f.plan} onChange={set("plan")} /></Field>
        </div>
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

      <Card title="สั่งจ่ายยา" action={<Button size="sm" variant="secondary" icon="plus" onClick={() => setRx([...rx, { medicine_id: "", quantity: "1", dosage: "" }])}>เพิ่มยา</Button>}>
        {!rx.length && <p className="text-sm text-slate-400">ยังไม่มีรายการยา</p>}
        <div className="space-y-3">
          {rx.map((r, i) => {
            const m = medById[r.medicine_id];
            const short = m && Number(r.quantity) > m.total_qty;
            return (
              <div key={i} className="grid items-start gap-2 sm:grid-cols-[1fr_100px_1fr_auto]">
                <div>
                  <Select value={r.medicine_id} onChange={(e) => setRx(rx.map((x, j) => (j === i ? { ...x, medicine_id: e.target.value } : x)))}>
                    <option value="">— เลือกยา —</option>
                    {drugs.map((d) => <option key={d.medicine_id} value={d.medicine_id} disabled={d.total_qty === 0}>{d.name} (คงเหลือ {d.total_qty} {d.unit})</option>)}
                  </Select>
                  {short && <p className="mt-1 text-xs text-rose-600">สต็อกไม่พอ (คงเหลือ {m.total_qty})</p>}
                </div>
                <Input type="number" min={1} value={r.quantity} onChange={(e) => setRx(rx.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
                <Input placeholder="วิธีใช้ เช่น 1 เม็ด เช้า-เย็น หลังอาหาร" value={r.dosage} onChange={(e) => setRx(rx.map((x, j) => (j === i ? { ...x, dosage: e.target.value } : x)))} />
                <Button variant="ghost" size="sm" className="h-10" onClick={() => setRx(rx.filter((_, j) => j !== i))} aria-label="ลบ"><Icon name="trash" size={16} /></Button>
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
