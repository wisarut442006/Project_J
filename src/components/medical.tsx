"use client";
import { useRef, useState } from "react";
import { useHasRole } from "@/components/auth";
import { Icon } from "@/components/icons";
import { Badge, Button, Empty, ErrorBox, Field, Input, Modal, Select, Textarea, cx, useToast } from "@/components/ui";
import { api, bkkDate, fmtDate, SPECIES_EMOJI, useApi } from "@/lib/client";
import { MEDIA_CATEGORY, VITAL_LABEL, VITAL_RANGES, vitalFlags } from "@/lib/medical";

const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));

/** Amber/rose chips for vitals outside the species' reference range. */
export function VitalFlags({ species, values }: { species: string; values: { temperature_c?: string | number | null; heart_rate?: string | number | null; respiratory_rate?: string | number | null } }) {
  const flags = vitalFlags(species, {
    temperature_c: values.temperature_c == null || values.temperature_c === "" ? null : Number(values.temperature_c),
    heart_rate: values.heart_rate == null || values.heart_rate === "" ? null : Number(values.heart_rate),
    respiratory_rate: values.respiratory_rate == null || values.respiratory_rate === "" ? null : Number(values.respiratory_rate),
  });
  if (!flags.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5" role="status">
      {flags.map((f) => (
        <span key={f.field} className={cx("inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ring-1", f.level === "high" ? "bg-rose-50 text-rose-700 ring-rose-200" : "bg-sky-50 text-sky-700 ring-sky-200")}>
          <Icon name="alert" size={13} />
          {VITAL_LABEL[f.field]} {f.level === "high" ? "สูง" : "ต่ำ"}กว่าปกติ ({f.value}; ปกติ {f.range[0]}–{f.range[1]})
        </span>
      ))}
    </div>
  );
}

/** Placeholder text showing the normal range for the species, e.g. "ปกติ 38–39.2". */
export function rangeHint(species: string, field: keyof typeof VITAL_LABEL) {
  const r = VITAL_RANGES[species]?.[field];
  return r ? `ปกติ ${r[0]}–${r[1]}` : undefined;
}

// ---------------------------------------------------------------------
// Triage (nurse / assistant): vitals + chief complaint + history before the vet sees the patient
// ---------------------------------------------------------------------
export function TriageModal({ visit, onClose, onSaved }: { visit: any | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ weight_kg: "", temperature_c: "", heart_rate: "", respiratory_rate: "", chief_complaint: "", hpi: "", triage_note: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<any>(undefined);
  if (visit !== last) {
    setLast(visit);
    if (visit) {
      const s = (x: unknown) => (x == null ? "" : String(x));
      setF({
        weight_kg: s(visit.weight_kg ?? visit.pet_weight), temperature_c: s(visit.temperature_c), heart_rate: s(visit.heart_rate),
        respiratory_rate: s(visit.respiratory_rate), chief_complaint: s(visit.chief_complaint), hpi: s(visit.hpi), triage_note: s(visit.triage_note),
      });
      setErr(null);
    }
    return null;
  }
  if (!visit) return null;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  async function save() {
    setBusy(true);
    setErr(null);
    try {
      const r = await api(`/visits/${visit.visit_id}/triage`, {
        method: "PUT",
        body: {
          weight_kg: numOrNull(f.weight_kg), temperature_c: numOrNull(f.temperature_c), heart_rate: numOrNull(f.heart_rate),
          respiratory_rate: numOrNull(f.respiratory_rate), chief_complaint: f.chief_complaint, hpi: f.hpi, triage_note: f.triage_note,
        },
      });
      toast(r.flags?.length ? `บันทึกคัดกรองแล้ว — มีสัญญาณชีพผิดปกติ ${r.flags.length} รายการ` : "บันทึกคัดกรองแล้ว", r.flags?.length ? "err" : undefined);
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`คัดกรอง (Triage) — คิว ${visit.queue_no} ${SPECIES_EMOJI[visit.species] ?? ""} ${visit.pet_name}`}
      footer={<><Button variant="secondary" onClick={onClose}>ปิด</Button><Button loading={busy} icon="check" onClick={save}>บันทึกคัดกรอง</Button></>}
    >
      <div className="space-y-5">
        <ErrorBox error={err} />
        {visit.allergies && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 ring-1 ring-rose-200">⚠ แพ้: {visit.allergies}</p>}
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="น้ำหนัก (กก.)"><Input type="number" step="0.01" min={0} value={f.weight_kg} onChange={set("weight_kg")} /></Field>
          <Field label="อุณหภูมิ (°C)"><Input type="number" step="0.1" value={f.temperature_c} onChange={set("temperature_c")} placeholder={rangeHint(visit.species, "temperature_c")} /></Field>
          <Field label="ชีพจร HR (/นาที)"><Input type="number" value={f.heart_rate} onChange={set("heart_rate")} placeholder={rangeHint(visit.species, "heart_rate")} /></Field>
          <Field label="หายใจ RR (/นาที)"><Input type="number" value={f.respiratory_rate} onChange={set("respiratory_rate")} placeholder={rangeHint(visit.species, "respiratory_rate")} /></Field>
        </div>
        <VitalFlags species={visit.species} values={f} />
        <Field label="อาการสำคัญที่มา (Chief complaint)"><Input value={f.chief_complaint} onChange={set("chief_complaint")} placeholder="เช่น อาเจียน 3 ครั้ง ไม่กินอาหาร 1 วัน" /></Field>
        <Field label="ประวัติการเจ็บป่วยปัจจุบัน (HPI)" hint="เริ่มเมื่อไร เป็นอย่างไร ความถี่ อาหาร/ยาที่ได้รับ การขับถ่าย วัคซีน">
          <Textarea rows={4} value={f.hpi} onChange={set("hpi")} />
        </Field>
        <Field label="หมายเหตุผู้คัดกรอง"><Input value={f.triage_note} onChange={set("triage_note")} placeholder="เช่น ดุ ต้องใส่ muzzle / เจ้าของขอพบแพทย์ประจำ" /></Field>
        <div className="border-t border-slate-100 pt-4">
          <p className="mb-2 text-sm font-semibold text-slate-800">แนบรูป / ผลตรวจเบื้องต้น</p>
          <MedicalFiles petId={visit.pet_id} visitId={visit.visit_id} compact />
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
// Medical images: upload, category filter, viewer, before/after compare
// ---------------------------------------------------------------------
type MF = { file_id: number; category: string; label: string | null; caption: string | null; taken_at: string; mime: string; has_thumb: boolean; visit_id: number | null; visit_date: string | null; uploaded_by_name: string | null; original_name: string | null; width: number | null; height: number | null };
const src = (f: MF, thumb = false) => `/api/medical-files/${f.file_id}${thumb && f.has_thumb ? "?variant=thumb" : ""}`;
const isImage = (f: MF) => f.mime.startsWith("image/");

export function MedicalFiles({ petId, visitId, compact }: { petId: number; visitId?: number; compact?: boolean }) {
  const canUpload = useHasRole("VET", "NURSE", "MANAGER");
  const canDelete = useHasRole("VET", "MANAGER");
  const toast = useToast();
  const [cat, setCat] = useState<string>("");
  const qs = new URLSearchParams(visitId && compact ? { visit_id: String(visitId) } : { pet_id: String(petId) });
  if (cat) qs.set("category", cat);
  const { data, error, reload } = useApi<MF[]>(`/medical-files?${qs}`);
  const [up, setUp] = useState({ category: "lab", label: "", taken_at: bkkDate(), caption: "" });
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<MF | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [compare, setCompare] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    let ok = 0;
    for (const file of Array.from(files)) {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("pet_id", String(petId));
      if (visitId) fd.set("visit_id", String(visitId));
      fd.set("category", up.category);
      fd.set("label", up.label);
      fd.set("caption", up.caption);
      fd.set("taken_at", up.taken_at);
      try {
        await api("/medical-files", { body: fd });
        ok++;
      } catch (e) {
        toast(`${file.name}: ${(e as Error).message}`, "err");
      }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    if (ok) {
      toast(`อัปโหลดแล้ว ${ok} ไฟล์`);
      setUp((u) => ({ ...u, label: "", caption: "" }));
      reload();
    }
  }

  async function remove(f: MF) {
    const reason = window.prompt("เหตุผลที่ลบรูปนี้ออกจากเวชระเบียน (เช่น อัปโหลดผิดตัว)");
    if (!reason?.trim()) return;
    try {
      await api(`/medical-files/${f.file_id}`, { method: "DELETE", body: { reason } });
      toast("ลบออกจากเวชระเบียนแล้ว");
      setView(null);
      setPicked((p) => p.filter((x) => x !== f.file_id));
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }

  const list = data ?? [];
  const pickedFiles = list.filter((f) => picked.includes(f.file_id)).sort((a, b) => a.taken_at.localeCompare(b.taken_at) || a.file_id - b.file_id);
  const togglePick = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p.slice(-1), id]));

  return (
    <div className="space-y-3">
      {canUpload && (
        <div className="grid gap-2 rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200 sm:grid-cols-[170px_1fr_150px_auto]">
          <Select value={up.category} onChange={(e) => setUp({ ...up, category: e.target.value })} aria-label="หมวดรูป">
            {Object.entries(MEDIA_CATEGORY).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}
          </Select>
          <Input value={up.label} onChange={(e) => setUp({ ...up, label: e.target.value })} placeholder={`ชื่อ เช่น ${MEDIA_CATEGORY[up.category]?.examples.slice(0, 2).join(", ")}`} aria-label="ชื่อรายการ" />
          <Input type="date" max={bkkDate()} value={up.taken_at} onChange={(e) => setUp({ ...up, taken_at: e.target.value })} aria-label="วันที่ถ่าย" />
          <Button icon="plus" loading={busy} onClick={() => input.current?.click()}>อัปโหลด</Button>
          <input ref={input} type="file" multiple hidden accept="image/jpeg,image/png,image/webp,application/pdf,.dcm" onChange={(e) => upload(e.target.files)} />
          {!compact && <Input className="sm:col-span-4" value={up.caption} onChange={(e) => setUp({ ...up, caption: e.target.value })} placeholder="คำอธิบาย / ผลอ่าน (ถ้ามี)" aria-label="คำอธิบาย" />}
          <p className="text-xs text-slate-500 sm:col-span-4">{MEDIA_CATEGORY[up.category]?.hint} · JPG/PNG/WebP/PDF/DICOM ไม่เกิน 20 MB · ระบบลบข้อมูล GPS/EXIF ออกจากรูปอัตโนมัติ</p>
        </div>
      )}

      {!compact && (
        <div className="flex flex-wrap items-center gap-1.5">
          {[["", "ทั้งหมด"], ...Object.entries(MEDIA_CATEGORY).map(([k, c]) => [k, c.label])].map(([k, label]) => (
            <button key={k} onClick={() => setCat(k)} className={cx("rounded-full px-3 py-1 text-sm ring-1", cat === k ? "bg-teal-600 text-white ring-teal-600" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50")}>{label}</button>
          ))}
          <span className="ml-auto text-xs text-slate-500">{picked.length ? `เลือก ${picked.length}/2 รูป` : "เลือก 2 รูปเพื่อเทียบก่อน/หลัง"}</span>
          <Button size="sm" variant="secondary" disabled={pickedFiles.length !== 2} onClick={() => setCompare(true)}>เปรียบเทียบ</Button>
        </div>
      )}

      <ErrorBox error={error} />
      {data && !list.length && (compact ? <p className="text-sm text-slate-400">ยังไม่มีไฟล์แนบ</p> : <Empty text="ยังไม่มีรูป/ผลตรวจในหมวดนี้" icon="paw" />)}
      <div className={cx("grid gap-3", compact ? "grid-cols-3 sm:grid-cols-5" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5")}>
        {list.map((f) => (
          <figure key={f.file_id} className={cx("group relative overflow-hidden rounded-lg bg-white ring-1", picked.includes(f.file_id) ? "ring-2 ring-teal-500" : "ring-slate-200")}>
            <button className="block aspect-square w-full bg-slate-100" onClick={() => setView(f)} aria-label={`ดู ${f.label ?? MEDIA_CATEGORY[f.category]?.label}`}>
              {isImage(f) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={src(f, true)} alt={f.label ?? ""} loading="lazy" className="size-full object-cover" />
              ) : (
                <span className="grid size-full place-items-center text-sm font-semibold text-slate-500">{f.mime === "application/pdf" ? "PDF" : "DICOM"}</span>
              )}
            </button>
            <figcaption className="px-2 py-1.5 text-xs">
              <span className="block truncate font-medium text-slate-800">{f.label ?? MEDIA_CATEGORY[f.category]?.label}</span>
              <span className="text-slate-500">{fmtDate(f.taken_at)}</span>
            </figcaption>
            {!compact && isImage(f) && (
              <label className="absolute left-1.5 top-1.5 flex items-center rounded bg-white/90 p-1 shadow-sm">
                <input type="checkbox" className="size-4 accent-teal-600" checked={picked.includes(f.file_id)} onChange={() => togglePick(f.file_id)} aria-label="เลือกเพื่อเปรียบเทียบ" />
              </label>
            )}
            {!cat && !compact && <Badge className="absolute right-1.5 top-1.5" tone="slate">{MEDIA_CATEGORY[f.category]?.label}</Badge>}
          </figure>
        ))}
      </div>

      <Modal open={!!view} onClose={() => setView(null)} wide title={view ? `${MEDIA_CATEGORY[view.category]?.label} — ${view.label ?? view.original_name ?? ""}` : ""}
        footer={view && (
          <>
            {canDelete && <Button variant="ghost" icon="trash" onClick={() => remove(view)}>ลบออกจากเวชระเบียน</Button>}
            <a href={src(view)} target="_blank" rel="noopener" className="inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium text-teal-700 ring-1 ring-slate-200 hover:bg-slate-50">เปิดไฟล์เต็ม</a>
            <Button variant="secondary" onClick={() => setView(null)}>ปิด</Button>
          </>
        )}>
        {view && (
          <div className="space-y-3">
            {isImage(view) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={src(view)} alt={view.label ?? ""} className="mx-auto max-h-[65vh] rounded-lg object-contain" />
            ) : view.mime === "application/pdf" ? (
              <iframe src={src(view)} title={view.label ?? "PDF"} className="h-[65vh] w-full rounded-lg ring-1 ring-slate-200" />
            ) : (
              <p className="text-sm text-slate-600">ไฟล์ DICOM — กด “เปิดไฟล์เต็ม” เพื่อดาวน์โหลดไปเปิดด้วยโปรแกรมอ่านภาพ</p>
            )}
            <p className="text-sm text-slate-600">
              ถ่ายเมื่อ {fmtDate(view.taken_at)}{view.visit_date ? ` · จากการตรวจวันที่ ${fmtDate(view.visit_date)}` : ""}{view.uploaded_by_name ? ` · อัปโหลดโดย ${view.uploaded_by_name}` : ""}
            </p>
            {view.caption && <p className="whitespace-pre-wrap text-sm text-slate-800">{view.caption}</p>}
          </div>
        )}
      </Modal>

      <Modal open={compare && pickedFiles.length === 2} onClose={() => setCompare(false)} wide title="เปรียบเทียบก่อน / หลัง">
        <div className="grid gap-4 sm:grid-cols-2">
          {pickedFiles.map((f, i) => (
            <figure key={f.file_id} className="space-y-2">
              <p className="text-sm font-semibold text-slate-800">{i === 0 ? "ก่อน" : "หลัง"} · {fmtDate(f.taken_at)}</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src(f)} alt={f.label ?? ""} className="max-h-[60vh] w-full rounded-lg bg-slate-100 object-contain" />
              <figcaption className="text-xs text-slate-600">{f.label}{f.caption ? ` — ${f.caption}` : ""}</figcaption>
            </figure>
          ))}
        </div>
      </Modal>
    </div>
  );
}
