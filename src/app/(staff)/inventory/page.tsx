"use client";
import { useDeferredValue, useState } from "react";
import { useHasRole } from "@/components/auth";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, SearchInput, Select, Table, Tabs, Td, Textarea, cx, useToast } from "@/components/ui";
import { api, baht, bkkDate, fmtDate, num, SPECIES_EMOJI, SPECIES_LABEL, useApi } from "@/lib/client";
import { FREQUENCY_LABEL, ROUTE_LABEL, TIMING_LABEL } from "@/lib/medical";

/** species shown in the dosing table; bird/other presets (if any) are kept untouched */
const PRESET_ROWS = ["dog", "cat", "rabbit"] as const;
type PresetRow = { species: string; dose_mg_per_kg: string; max_dose_mg: string; route: string; frequency: string; timing: string; duration_days: string; note: string };
const toRow = (species: string, p?: any): PresetRow => ({
  species,
  dose_mg_per_kg: p?.dose_mg_per_kg != null ? String(Number(p.dose_mg_per_kg)) : "",
  max_dose_mg: p?.max_dose_mg != null ? String(Number(p.max_dose_mg)) : "",
  route: p?.route ?? "PO", frequency: p?.frequency ?? "BID", timing: p?.timing ?? "AFTER_MEAL",
  duration_days: p?.duration_days != null ? String(p.duration_days) : "", note: p?.note ?? "",
});

const CAT: Record<string, string> = { medicine: "ยา", vaccine: "วัคซีน", supply: "เวชภัณฑ์" };

export default function InventoryPage() {
  const isManager = useHasRole("MANAGER");
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const [cat, setCat] = useState<"" | "medicine" | "vaccine" | "supply">("");
  const meds = useApi<any[]>(`/medicines?q=${encodeURIComponent(dq)}${cat ? `&category=${cat}` : ""}`);
  const [sel, setSel] = useState<any>(null);
  const lots = useApi<any[]>(sel ? `/stock-lots?medicine_id=${sel.medicine_id}` : null);
  const [receive, setReceive] = useState(false);
  const [dispense, setDispense] = useState(false);
  const [medForm, setMedForm] = useState<any | null>(null);

  const refresh = () => {
    meds.reload();
    lots.reload();
  };

  return (
    <>
      <PageHeader
        title="คลังยาและเวชภัณฑ์ (แยกล็อต)"
        subtitle="ตัดสต็อกอัตโนมัติแบบ FEFO — ล็อตที่หมดอายุก่อนถูกใช้ก่อน ล็อตหมดอายุไม่ถูกนำมาจ่าย"
        actions={
          <>
            <Button variant="secondary" icon="pill" onClick={() => setDispense(true)}>เบิก/จ่ายยา</Button>
            {isManager && <Button variant="secondary" icon="plus" onClick={() => setMedForm({})}>เพิ่มรายการยา</Button>}
            {isManager && <Button icon="box" onClick={() => setReceive(true)}>รับยาเข้าล็อตใหม่</Button>}
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
        <Card pad={false}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
            <Tabs value={cat} onChange={setCat} tabs={[{ value: "", label: "ทั้งหมด" }, { value: "medicine", label: "ยา" }, { value: "vaccine", label: "วัคซีน" }, { value: "supply", label: "เวชภัณฑ์" }]} />
            <div className="w-full sm:w-72"><SearchInput value={q} onChange={setQ} placeholder="ค้นหาชื่อ/รหัสยา" /></div>
          </div>
          <ErrorBox error={meds.error} />
          {!meds.data ? <Loading /> : !meds.data.length ? <Empty icon="pill" /> : (
            <Table head={["รหัส / ชื่อ", "ประเภท", "คงเหลือ (ใช้ได้)", "ล็อต", "หมดอายุเร็วสุด", "ราคา/หน่วย"]}>
              {meds.data.map((m) => {
                const days = m.nearest_exp ? Math.round((new Date(m.nearest_exp).getTime() - new Date(bkkDate()).getTime()) / 864e5) : null;
                return (
                  <tr key={m.medicine_id} onClick={() => setSel(m)} className={cx("cursor-pointer hover:bg-slate-50", sel?.medicine_id === m.medicine_id && "bg-teal-50/60")}>
                    <Td>
                      <span className="font-medium text-slate-900">{m.name}</span>
                      <span className="block font-mono text-xs text-slate-500">{m.code}{!m.is_active && " · ปิดใช้งาน"}</span>
                    </Td>
                    <Td><Badge tone={m.category === "vaccine" ? "violet" : m.category === "supply" ? "slate" : "sky"}>{CAT[m.category]}</Badge></Td>
                    <Td>
                      <span className={cx("font-semibold tabular-nums", m.is_low ? "text-rose-600" : "text-slate-900")}>{num(m.total_qty)}</span> <span className="text-xs">{m.unit}</span>
                      {m.is_low && <Badge tone="rose" className="ml-2">ต่ำกว่าจุดสั่งซื้อ ({m.reorder_level})</Badge>}
                      {m.expired_qty > 0 && <span className="block text-xs text-rose-500">หมดอายุค้างคลัง {m.expired_qty}</span>}
                    </Td>
                    <Td className="tabular-nums">{m.active_lots}</Td>
                    <Td>{m.nearest_exp ? <>{fmtDate(m.nearest_exp)} {days !== null && days <= 60 && <Badge tone="amber">{days} วัน</Badge>}</> : "-"}</Td>
                    <Td className="tabular-nums">{baht(m.unit_price)}</Td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Card>

        <Card
          title={sel ? `ล็อตของ ${sel.name}` : "รายละเอียดล็อต"}
          action={sel && isManager && <Button size="sm" variant="ghost" onClick={() => setMedForm(sel)}>แก้ไขยา</Button>}
          className="h-fit xl:sticky xl:top-6"
          pad={false}
        >
          {!sel ? <Empty text="เลือกรายการยาเพื่อดูล็อต" icon="box" /> : !lots.data ? <Loading /> : !lots.data.length ? <Empty text="ยังไม่มีล็อต" icon="box" /> : (
            <ul className="divide-y divide-slate-100">
              {lots.data.map((l, i) => {
                const expired = l.days_to_expiry <= 0;
                const empty = l.qty_remaining === 0;
                const nextOut = !expired && !empty && lots.data!.findIndex((x) => x.days_to_expiry > 0 && x.qty_remaining > 0) === i;
                return (
                  <li key={l.lot_id} className={cx("px-5 py-3 text-sm", (empty || expired) && "opacity-60")}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-mono font-semibold text-slate-900">{l.lot_number}</p>
                      <div className="flex gap-1">
                        {nextOut && <Badge tone="teal">ใช้ก่อน (FEFO)</Badge>}
                        {expired ? <Badge tone="rose">หมดอายุ</Badge> : l.days_to_expiry <= 60 ? <Badge tone="amber">อีก {l.days_to_expiry} วัน</Badge> : null}
                        {empty && <Badge>หมด</Badge>}
                      </div>
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-slate-100">
                      <div className={cx("h-1.5 rounded-full", expired ? "bg-rose-400" : "bg-teal-600")} style={{ width: `${(l.qty_remaining / l.qty_received) * 100}%` }} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-xs text-slate-500">
                      <span>คงเหลือ <b className="text-slate-700">{l.qty_remaining}</b>/{l.qty_received} {l.unit}</span>
                      <span>ผลิต {fmtDate(l.mfg_date)} · หมดอายุ {fmtDate(l.exp_date)}</span>
                      <span>ทุน {baht(l.cost_per_unit)}/หน่วย</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <ReceiveModal open={receive} meds={meds.data ?? []} preset={sel} onClose={() => setReceive(false)} onSaved={() => { setReceive(false); refresh(); }} />
      <DispenseModal open={dispense} meds={meds.data ?? []} onClose={() => setDispense(false)} onSaved={refresh} />
      <MedicineModal med={medForm} onClose={() => setMedForm(null)} onSaved={() => { setMedForm(null); refresh(); }} />
    </>
  );
}

function ReceiveModal({ open, meds, preset, onClose, onSaved }: { open: boolean; meds: any[]; preset: any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ medicine_id: "", lot_number: "", mfg_date: "", exp_date: "", quantity: "", cost_per_unit: "" });
  const [err, setErr] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setF({ medicine_id: preset ? String(preset.medicine_id) : "", lot_number: "", mfg_date: "", exp_date: "", quantity: "", cost_per_unit: "" });
      setErr(null);
    }
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    try {
      await api("/stock-lots", { body: { ...f, medicine_id: Number(f.medicine_id), quantity: Number(f.quantity), mfg_date: f.mfg_date || null } });
      toast(`รับเข้าล็อต ${f.lot_number.toUpperCase()} แล้ว`);
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="รับยาเข้าล็อตใหม่" footer={<><Button variant="secondary" onClick={onClose}>ยกเลิก</Button><Button onClick={save}>บันทึกรับเข้า</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <ErrorBox error={err} />
        <Field label="รายการยา *" className="sm:col-span-2">
          <Select value={f.medicine_id} onChange={set("medicine_id")}>
            <option value="">— เลือก —</option>
            {meds.map((m) => <option key={m.medicine_id} value={m.medicine_id}>{m.code} · {m.name}</option>)}
          </Select>
        </Field>
        <Field label="Lot Number *"><Input value={f.lot_number} onChange={set("lot_number")} /></Field>
        <Field label="จำนวนรับเข้า *"><Input type="number" min={1} value={f.quantity} onChange={set("quantity")} /></Field>
        <Field label="วันผลิต"><Input type="date" value={f.mfg_date} onChange={set("mfg_date")} /></Field>
        <Field label="วันหมดอายุ *"><Input type="date" min={bkkDate(1)} value={f.exp_date} onChange={set("exp_date")} /></Field>
        <Field label="ต้นทุนต่อหน่วย (บาท)"><Input type="number" step="0.01" value={f.cost_per_unit} onChange={set("cost_per_unit")} /></Field>
      </div>
    </Modal>
  );
}

function DispenseModal({ open, meds, onClose, onSaved }: { open: boolean; meds: any[]; onClose: () => void; onSaved: () => void }) {
  const [items, setItems] = useState([{ medicine_id: "", quantity: "1" }]);
  const [result, setResult] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => {
    setItems([{ medicine_id: "", quantity: "1" }]);
    setResult(null);
    setErr(null);
    onClose();
  };
  async function go() {
    setBusy(true);
    setErr(null);
    try {
      const r = await api("/stock-lots/dispense", { body: { items: items.filter((i) => i.medicine_id).map((i) => ({ medicine_id: Number(i.medicine_id), quantity: Number(i.quantity) })) } });
      setResult(r);
      onSaved();
    } catch (e) {
      setErr((e as Error).message + " — ไม่มีการตัดสต็อกใด ๆ (Rollback)");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onClose={close} title="เบิก/จ่ายยา (FEFO)" footer={result ? <Button onClick={close}>เสร็จสิ้น</Button> : <><Button variant="secondary" onClick={close}>ยกเลิก</Button><Button loading={busy} onClick={go}>ยืนยันตัดสต็อก</Button></>}>
      {result ? (
        <div className="space-y-3 text-sm">
          <p className="flex items-center gap-2 font-medium text-emerald-700"><Icon name="check" /> ตัดสต็อกเรียบร้อย</p>
          {result.dispensed.map((d: any, i: number) => (
            <div key={i} className="rounded-lg bg-slate-50 p-3">
              <p className="font-medium text-slate-900">{d.name} × {d.quantity} {d.unit}</p>
              {d.allocations.map((a: any) => <p key={a.lot_id} className="text-slate-600">Lot {a.lot_number} (หมดอายุ {fmtDate(a.exp_date)}) → {a.quantity}</p>)}
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <ErrorBox error={err} />
          <p className="text-xs text-slate-500">ใช้สำหรับเบิกใช้ภายใน หากขายให้ลูกค้าให้เพิ่มที่หน้าคิดเงิน (POS) เพื่อลงบิลอัตโนมัติ</p>
          {items.map((it, i) => (
            <div key={i} className="flex gap-2">
              <Select value={it.medicine_id} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, medicine_id: e.target.value } : x)))}>
                <option value="">— เลือกยา —</option>
                {meds.map((m) => <option key={m.medicine_id} value={m.medicine_id}>{m.name} (คงเหลือ {m.total_qty})</option>)}
              </Select>
              <Input type="number" min={1} className="w-24" value={it.quantity} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
            </div>
          ))}
          <Button size="sm" variant="ghost" icon="plus" onClick={() => setItems([...items, { medicine_id: "", quantity: "1" }])}>เพิ่มรายการ</Button>
        </div>
      )}
    </Modal>
  );
}

function MedicineModal({ med, onClose, onSaved }: { med: any | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<any>({});
  const [err, setErr] = useState<string | null>(null);
  const [pr, setPr] = useState<PresetRow[]>([]);
  const [last, setLast] = useState<any>(undefined);
  if (med !== last) {
    setLast(med);
    if (med) {
      setF({ code: "", name: "", category: "medicine", unit: "เม็ด", indications: "", unit_price: "", reorder_level: "10", is_active: true, ...med });
      const existing: any[] = med.presets ?? [];
      setPr([...PRESET_ROWS.map((sp) => toRow(sp, existing.find((p) => p.species === sp))),
             ...existing.filter((p) => !(PRESET_ROWS as readonly string[]).includes(p.species)).map((p) => toRow(p.species, p))]);
      setErr(null);
    }
    return null;
  }
  const editing = !!med?.medicine_id;
  const set = (k: string) => (e: React.ChangeEvent<any>) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  async function save() {
    try {
      const saved = await api(editing ? `/medicines/${med.medicine_id}` : "/medicines", { method: editing ? "PATCH" : "POST", body: f });
      if (f.category === "medicine") {
        const presets = pr.filter((r) => r.dose_mg_per_kg.trim() !== "").map((r) => ({
          ...r, dose_mg_per_kg: Number(r.dose_mg_per_kg), max_dose_mg: r.max_dose_mg ? Number(r.max_dose_mg) : null,
          duration_days: r.duration_days ? Number(r.duration_days) : null,
        }));
        await api(`/medicines/${saved.medicine_id}/presets`, { method: "PUT", body: { presets } });
      }
      toast("บันทึกข้อมูลยาแล้ว");
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <Modal open={!!med} wide onClose={onClose} title={editing ? "แก้ไขข้อมูลยา" : "เพิ่มรายการยา/เวชภัณฑ์"} footer={<><Button variant="secondary" onClick={onClose}>ยกเลิก</Button><Button onClick={save}>บันทึก</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <ErrorBox error={err} />
        <Field label="รหัส *"><Input value={f.code ?? ""} onChange={set("code")} disabled={editing} /></Field>
        <Field label="ประเภท">
          <Select value={f.category} onChange={set("category")} disabled={editing}>
            {Object.entries(CAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="ชื่อ *" className="sm:col-span-2"><Input value={f.name ?? ""} onChange={set("name")} /></Field>
        <Field label="หน่วยนับ *"><Input value={f.unit ?? ""} onChange={set("unit")} /></Field>
        <Field label="ราคาขาย/หน่วย"><Input type="number" step="0.01" value={f.unit_price ?? ""} onChange={set("unit_price")} /></Field>
        <Field label="จุดแจ้งเตือนขั้นต่ำ"><Input type="number" value={f.reorder_level ?? ""} onChange={set("reorder_level")} /></Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700"><input type="checkbox" className="size-4 accent-teal-600" checked={!!f.is_active} onChange={set("is_active")} /> เปิดใช้งาน</label>
        {f.category === "medicine" && (
          <>
            <Field label="ความแรง (mg ต่อ 1 หน่วยนับ)" hint="เช่น 250 = 1 เม็ดมี 250 mg · ใช้คำนวณจำนวนเม็ด/ml"><Input type="number" step="any" value={f.strength_mg ?? ""} onChange={set("strength_mg")} /></Field>
            <div className="sm:col-span-2">
              <p className="text-sm font-medium text-slate-700">ค่าตั้งต้นการใช้ยา แยกตามชนิดสัตว์</p>
              <p className="mb-2 text-xs text-slate-500">
                หน้า OPD จะเลือกแถวตามชนิดของสัตว์ที่มาตรวจ แล้วคำนวณขนาดยา = น้ำหนัก × mg/kg และกรอกวิธีใช้ให้อัตโนมัติ ·
                เว้น mg/kg ว่าง = ไม่มีค่าตั้งต้นสำหรับชนิดนั้น (ระบบจะไม่คำนวณแทน) · ตรวจสอบค่าตามแนวทางของคลินิก
              </p>
              <div className="overflow-x-auto rounded-lg ring-1 ring-slate-200">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500">
                    <tr>{["ชนิด", "mg/kg/ครั้ง", "สูงสุด mg/ครั้ง", "วิธีให้", "ความถี่", "มื้อ", "วัน", "หมายเหตุฉลาก"].map((h) => <th key={h} className="px-2 py-2 text-left font-medium">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pr.map((r, i) => {
                      const up = (k: keyof PresetRow) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setPr(pr.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)));
                      const off = r.dose_mg_per_kg.trim() === "";
                      return (
                        <tr key={r.species} className={off ? "bg-slate-50/60" : ""}>
                          <td className="whitespace-nowrap px-2 py-1.5">{SPECIES_EMOJI[r.species]} {SPECIES_LABEL[r.species]}</td>
                          <td className="px-1 py-1.5"><Input className="w-20" type="number" step="any" min={0} value={r.dose_mg_per_kg} onChange={up("dose_mg_per_kg")} placeholder="—" aria-label={`mg/kg ${SPECIES_LABEL[r.species]}`} /></td>
                          <td className="px-1 py-1.5"><Input className="w-20" type="number" step="any" min={0} value={r.max_dose_mg} onChange={up("max_dose_mg")} disabled={off} aria-label="สูงสุด mg" /></td>
                          <td className="px-1 py-1.5"><Select className="w-24" value={r.route} onChange={up("route")} disabled={off} aria-label="วิธีให้">{Object.keys(ROUTE_LABEL).map((k) => <option key={k} value={k}>{k}</option>)}</Select></td>
                          <td className="px-1 py-1.5"><Select className="w-24" value={r.frequency} onChange={up("frequency")} disabled={off} aria-label="ความถี่">{Object.keys(FREQUENCY_LABEL).map((k) => <option key={k} value={k}>{k}</option>)}</Select></td>
                          <td className="px-1 py-1.5"><Select className="w-28" value={r.timing} onChange={up("timing")} disabled={off} aria-label="มื้อ">{Object.entries(TIMING_LABEL).map(([k, l]) => <option key={k} value={k}>{l || "ไม่ระบุ"}</option>)}</Select></td>
                          <td className="px-1 py-1.5"><Input className="w-16" type="number" min={1} value={r.duration_days} onChange={up("duration_days")} disabled={off} aria-label="วัน" /></td>
                          <td className="px-1 py-1.5"><Input className="w-40" value={r.note} onChange={up("note")} disabled={off} placeholder="เช่น บดผสมอาหาร" aria-label="หมายเหตุ" /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
        <Field label="ข้อบ่งใช้" className="sm:col-span-2"><Textarea rows={2} value={f.indications ?? ""} onChange={set("indications")} /></Field>
      </div>
    </Modal>
  );
}
