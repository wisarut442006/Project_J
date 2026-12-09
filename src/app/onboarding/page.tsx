"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Logo } from "@/components/AppShell";
import { logout, type Me } from "@/components/auth";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, cx, ErrorBox, Field, Input, Loading, Select } from "@/components/ui";
import { api, fmtDateTime, useApi } from "@/lib/client";
import {
  bangkokToday,
  beYear,
  emptyExtraction,
  expectedExpiry,
  verifyLicenses,
  type ClinicLicenseDoc,
  type LicenseExtraction,
  type Location,
  type Markers,
  type VerificationResult,
} from "@/lib/license";
import { PROVINCES } from "@/lib/provinces";
import { homeFor } from "@/lib/roles";

type Doc = { doc_id: number; kind: "SS3" | "SS4" | "VET_LICENSE"; filename: string; size_bytes: number; uploaded_at: string };
const DOCS: { kind: Doc["kind"]; title: string; hint: string }[] = [
  { kind: "SS3", title: "แบบ สส.๓", hint: "ใบอนุญาตให้ตั้งสถานพยาบาลสัตว์" },
  { kind: "SS4", title: "แบบ สส.๔", hint: "ใบอนุญาตให้ดำเนินการสถานพยาบาลสัตว์" },
  { kind: "VET_LICENSE", title: "ใบประกอบวิชาชีพ", hint: "ใบอนุญาตประกอบวิชาชีพการสัตวแพทย์ (สัตวแพทยสภา)" },
];
const VET_CLASSES = ["ชั้นหนึ่ง", "ชั้นสอง", "ชั้นพิเศษ"];

/**
 * Clinic sign-up step 2 (mandatory): licence files + key fields → validation rules → Gatekeeper.
 * The same screen renews licences later (Settings → ข้อมูลคลินิก → ต่ออายุ).
 */
export default function OnboardingPage() {
  const me = useApi<Me>("/auth/me");
  const isManager = me.data?.roles.includes("MANAGER");
  const clinic = useApi<any>(isManager ? "/clinic" : null);

  if (me.error) return <div className="p-8"><ErrorBox error={me.error} /></div>;
  if (!me.data || (isManager && !clinic.data)) return <Loading />;
  const active = me.data.clinic?.status === "active";

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="flex items-center justify-between bg-gradient-to-r from-teal-600 to-teal-700 px-6 py-3">
        <Logo light subtitle={me.data.clinic?.name} />
        <div className="flex items-center gap-3 text-sm text-teal-50">
          <span className="hidden sm:inline">{me.data.full_name}</span>
          <button onClick={logout} className="rounded-lg px-3 py-1.5 ring-1 ring-white/30 hover:bg-white/10">ออกจากระบบ</button>
        </div>
      </header>
      <main className="mx-auto max-w-7xl p-4 sm:p-6">
        <div className="mb-6">
          <p className="text-sm font-medium text-teal-700">{active ? "ต่ออายุ / ปรับปรุงใบอนุญาต" : "ขั้นที่ 2/2 — บังคับก่อนเปิดใช้งานระบบ"}</p>
          <h1 className="text-2xl font-bold text-slate-900">ยืนยันใบอนุญาตสถานพยาบาลสัตว์</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            แนบไฟล์ใบอนุญาตทั้ง 3 ฉบับ และกรอกข้อมูลสำคัญตามที่ปรากฏบนเอกสาร ระบบจะตรวจรูปแบบเลขที่ ความสมเหตุสมผลของวันที่
            และความสอดคล้องระหว่างเอกสาร — ผ่านเกณฑ์ครบ คลินิกจะเปิดใช้งานทันที
          </p>
        </div>
        {active && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800 ring-1 ring-emerald-200">
            <span className="flex items-center gap-2"><Icon name="check" size={18} /> คลินิกเปิดใช้งานแล้ว</span>
            <Link href={homeFor(me.data.roles)} className="font-medium text-emerald-800 underline">ไปหน้าหลัก</Link>
          </div>
        )}
        {!isManager ? (
          <Card><p className="text-slate-700">คลินิกยังไม่ได้รับการยืนยันใบอนุญาต — กรุณาให้ผู้จัดการคลินิกเข้าสู่ระบบเพื่อแนบใบอนุญาต</p></Card>
        ) : (
          <LicenseWizard
            initial={clinic.data.license_check?.extraction?.source === "manual" ? clinic.data.license_check.extraction : null}
            documents={clinic.data.documents}
            lastCheck={clinic.data.license_check}
            onDocs={clinic.reload}
            roles={me.data.roles}
          />
        )}
      </main>
    </div>
  );
}

function LicenseWizard({ initial, documents, lastCheck, onDocs, roles }: {
  initial: LicenseExtraction | null;
  documents: Doc[];
  lastCheck: any;
  onDocs: () => void;
  roles: Me["roles"];
}) {
  const [x, setX] = useState<LicenseExtraction>(() => initial ?? emptyExtraction());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState<{ result: VerificationResult; clinic: any } | null>(null);
  const today = bangkokToday();
  const result = useMemo(() => verifyLicenses(x, today), [x, today]);
  const byKind = Object.fromEntries(documents.map((d) => [d.kind, d])) as Record<Doc["kind"], Doc | undefined>;
  const allUploaded = DOCS.every((d) => byKind[d.kind]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const r = await api("/clinic/license", { body: x });
      setSubmitted(r);
      if (r.clinic.status === "active" && r.result.passed) setTimeout(() => (window.location.href = homeFor(roles)), 1800);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const copyFromSs3 = () =>
    setX((p) => ({ ...p, ss4: { ...p.ss4, clinic_name: p.ss3.clinic_name, clinic_type: p.ss3.clinic_type, capacity: p.ss3.capacity, location: { ...p.ss3.location } } }));

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="space-y-6">
        <Card title="1. แนบไฟล์ใบอนุญาต (PDF / JPG / PNG ไม่เกิน 5 MB)">
          <div className="grid gap-3 md:grid-cols-3">
            {DOCS.map((d) => <UploadBox key={d.kind} {...d} doc={byKind[d.kind]} onUploaded={onDocs} />)}
          </div>
        </Card>

        <DocSection
          step="2"
          title="แบบ สส.๓ — ใบอนุญาตให้ตั้งสถานพยาบาลสัตว์"
          licenseeLabel="อนุญาตให้ (ผู้รับอนุญาตให้ตั้ง)"
          value={x.ss3}
          onChange={(ss3) => setX((p) => ({ ...p, ss3: { ...p.ss3, ...ss3 } }))}
          today={today}
        />
        <DocSection
          step="3"
          title="แบบ สส.๔ — ใบอนุญาตให้ดำเนินการสถานพยาบาลสัตว์"
          licenseeLabel="อนุญาตให้ (สัตวแพทย์ผู้ดำเนินการ)"
          value={x.ss4}
          onChange={(ss4) => setX((p) => ({ ...p, ss4: { ...p.ss4, ...ss4 } }))}
          today={today}
          action={<Button size="sm" variant="secondary" onClick={copyFromSs3}>คัดลอกชื่อ/ประเภท/ที่ตั้งจาก สส.๓</Button>}
          extra={
            <Field
              label="เลขที่ใบอนุญาตประกอบวิชาชีพฯ ของผู้ดำเนินการ"
              hint="แบบฟอร์ม สส.๔ ฉบับประกาศไม่มีช่องนี้พิมพ์ไว้ — กรอกตามที่ระบุ/แนบกับใบอนุญาต สส.๔ ของคลินิก"
              className="sm:col-span-2"
            >
              <Input value={x.ss4.vet_license_no} onChange={(e) => setX((p) => ({ ...p, ss4: { ...p.ss4, vet_license_no: e.target.value } }))} />
            </Field>
          }
        />

        <Card title="4. ใบอนุญาตประกอบวิชาชีพการสัตวแพทย์ (สัตวแพทยสภา)">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="ชื่อสัตวแพทย์ (ตามใบประกอบวิชาชีพ)">
              <Input value={x.vet_license.vet_name} onChange={(e) => setX((p) => ({ ...p, vet_license: { ...p.vet_license, vet_name: e.target.value } }))} />
            </Field>
            <Field label="เลขที่ใบอนุญาตประกอบวิชาชีพ">
              <Input value={x.vet_license.license_no} onChange={(e) => setX((p) => ({ ...p, vet_license: { ...p.vet_license, license_no: e.target.value } }))} />
            </Field>
            <Field label="ชั้น">
              <Select value={x.vet_license.vet_class} onChange={(e) => setX((p) => ({ ...p, vet_license: { ...p.vet_license, vet_class: e.target.value } }))}>
                {VET_CLASSES.map((c) => <option key={c}>{c}</option>)}
              </Select>
            </Field>
            <div />
            <DateField label="วันที่ออก" value={x.vet_license.issue_date} max={today} onChange={(v) => setX((p) => ({ ...p, vet_license: { ...p.vet_license, issue_date: v } }))} />
            <DateField label="วันสิ้นอายุ" value={x.vet_license.expiry_date} onChange={(v) => setX((p) => ({ ...p, vet_license: { ...p.vet_license, expiry_date: v } }))} />
          </div>
        </Card>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-4 lg:h-fit">
        <VerifierPanel result={submitted?.result ?? result} submitted={!!submitted} />
        <ErrorBox error={error} />
        {submitted && (
          <div className={cx("rounded-xl p-4 text-sm ring-1", submitted.result.passed ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-rose-50 text-rose-800 ring-rose-200")}>
            {submitted.result.passed
              ? submitted.clinic.status === "active" ? "ผ่านการตรวจสอบ — เปิดใช้งานคลินิกแล้ว กำลังพาไปหน้าหลัก…" : "ผ่านการตรวจสอบ — บันทึกแล้ว"
              : "ยังไม่ผ่าน — แก้ไขรายการด้านบนแล้วส่งใหม่ได้ (ทุกครั้งที่ส่งถูกบันทึกไว้)"}
          </div>
        )}
        <Button className="w-full" icon="check" loading={busy} disabled={!allUploaded || !result.passed} onClick={submit}>
          ส่งตรวจและเปิดใช้งานคลินิก
        </Button>
        {!allUploaded && <p className="text-center text-xs text-slate-500">แนบไฟล์ให้ครบ 3 ฉบับก่อน</p>}
        {lastCheck && <p className="text-center text-xs text-slate-500">ส่งครั้งล่าสุด {fmtDateTime(lastCheck.checked_at)} · {lastCheck.passed ? "ผ่าน" : "ไม่ผ่าน"}</p>}
        <details className="rounded-xl bg-white p-3 text-xs ring-1 ring-slate-200">
          <summary className="cursor-pointer font-medium text-slate-700">ดูข้อมูลที่จะส่ง (JSON ตาม license-extraction.schema.json)</summary>
          <pre className="mt-2 max-h-80 overflow-auto rounded bg-slate-900 p-3 text-[11px] text-slate-100">{JSON.stringify(x, null, 2)}</pre>
        </details>
      </aside>
    </div>
  );
}

function UploadBox({ kind, title, hint, doc, onUploaded }: { kind: Doc["kind"]; title: string; hint: string; doc?: Doc; onUploaded: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function upload(file: File) {
    setBusy(true);
    setErr(null);
    const fd = new FormData();
    fd.set("kind", kind);
    fd.set("file", file);
    try {
      const res = await fetch("/api/clinic/documents", { method: "POST", body: fd, credentials: "same-origin" });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      onUploaded();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <label className={cx("flex cursor-pointer flex-col gap-1 rounded-xl border-2 border-dashed p-4 text-sm transition-colors", doc ? "border-emerald-300 bg-emerald-50/60" : "border-slate-300 hover:border-teal-400 hover:bg-teal-50/40")}>
      <span className="flex items-center justify-between font-semibold text-slate-900">
        {title} {doc ? <Badge tone="emerald">แนบแล้ว</Badge> : <Badge tone="amber">ยังไม่แนบ</Badge>}
      </span>
      <span className="text-xs text-slate-500">{hint}</span>
      {doc && (
        <a href={`/api/clinic/documents/${doc.doc_id}`} target="_blank" onClick={(e) => e.stopPropagation()} className="truncate text-xs text-teal-700 hover:underline">
          {doc.filename}
        </a>
      )}
      <span className="mt-1 text-xs font-medium text-teal-700">{busy ? "กำลังอัปโหลด…" : doc ? "เปลี่ยนไฟล์" : "เลือกไฟล์"}</span>
      {err && <span className="text-xs text-rose-600">{err}</span>}
      <input
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        className="sr-only"
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload(f);
          e.target.value = "";
        }}
      />
    </label>
  );
}

/** Gregorian date picker with the Buddhist-era year shown beside it (Thai licences print พ.ศ.). */
function DateField({ label, value, onChange, max, hint }: { label: string; value: string; onChange: (v: string) => void; max?: string; hint?: React.ReactNode }) {
  return (
    <div>
      <span className="mb-1 flex items-baseline justify-between text-sm font-medium text-slate-700">
        {label} {value && <span className="text-xs font-normal text-slate-500">พ.ศ. {beYear(value)}</span>}
      </span>
      <Input type="date" value={value} max={max} onChange={(e) => onChange(e.target.value)} />
      {hint}
    </div>
  );
}

function DocSection({ step, title, licenseeLabel, value, onChange, today, action, extra }: {
  step: string;
  title: string;
  licenseeLabel: string;
  value: ClinicLicenseDoc;
  onChange: (v: Partial<Omit<ClinicLicenseDoc, "form_code">>) => void;
  today: string;
  action?: React.ReactNode;
  extra?: React.ReactNode;
}) {
  const loc = (k: keyof Location) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange({ location: { ...value.location, [k]: e.target.value } });
  const mark = (k: keyof Markers) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ markers: { ...value.markers, [k]: e.target.checked } });
  const suggested = value.issue_date ? expectedExpiry(value.issue_date) : null;
  return (
    <Card title={`${step}. ${title}`} action={action}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="ใบอนุญาตเลขที่" hint="กทม: เช่น กทม 125/2568 · ต่างจังหวัด: อักษรย่อจังหวัด เช่น ชม 45/2567">
          <Input value={value.license_no} onChange={(e) => onChange({ license_no: e.target.value })} />
        </Field>
        <Field label={licenseeLabel}><Input value={value.licensee_name} onChange={(e) => onChange({ licensee_name: e.target.value })} /></Field>
        <Field label="ชื่อสถานพยาบาลสัตว์" className="sm:col-span-2"><Input value={value.clinic_name} onChange={(e) => onChange({ clinic_name: e.target.value })} /></Field>
        <Field label="ประเภท">
          <Select value={value.clinic_type} onChange={(e) => onChange({ clinic_type: e.target.value as ClinicLicenseDoc["clinic_type"] })}>
            <option value="no_overnight">ไม่มีที่พักค้างคืน</option>
            <option value="overnight">มีที่พักค้างคืน</option>
          </Select>
        </Field>
        <Field label="จำนวน (ที่)">
          <Input type="number" min={0} value={value.capacity ?? ""} onChange={(e) => onChange({ capacity: e.target.value === "" ? null : Number(e.target.value) })} />
        </Field>
        <Field label="ประกอบวิชาชีพการสัตวแพทย์ ชั้น">
          <Select value={value.vet_class} onChange={(e) => onChange({ vet_class: e.target.value })}>
            {VET_CLASSES.map((c) => <option key={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="สาขา"><Input value={value.vet_branch} onChange={(e) => onChange({ vet_branch: e.target.value })} placeholder="เช่น เวชกรรม" /></Field>

        <fieldset className="grid gap-3 rounded-lg p-3 ring-1 ring-slate-200 sm:col-span-2 sm:grid-cols-4">
          <legend className="px-1 text-sm font-medium text-slate-700">ตั้งอยู่</legend>
          <Field label="เลขที่"><Input value={value.location.house_no} onChange={loc("house_no")} /></Field>
          <Field label="หมู่ที่"><Input value={value.location.moo ?? ""} onChange={loc("moo")} /></Field>
          <Field label="ตรอก/ซอย"><Input value={value.location.soi ?? ""} onChange={loc("soi")} /></Field>
          <Field label="ถนน"><Input value={value.location.road ?? ""} onChange={loc("road")} /></Field>
          <Field label="ตำบล/แขวง"><Input value={value.location.subdistrict} onChange={loc("subdistrict")} /></Field>
          <Field label="อำเภอ/เขต"><Input value={value.location.district} onChange={loc("district")} /></Field>
          <Field label="จังหวัด" className="sm:col-span-2">
            <Select value={value.location.province} onChange={loc("province")}>
              <option value="">— เลือก —</option>
              {PROVINCES.map((p) => <option key={p}>{p}</option>)}
            </Select>
          </Field>
        </fieldset>

        <DateField label="ออกให้ ณ วันที่" value={value.issue_date} max={today} onChange={(v) => onChange({ issue_date: v })} />
        <DateField
          label="ใช้ได้จนถึงวันที่"
          value={value.expiry_date}
          onChange={(v) => onChange({ expiry_date: v })}
          hint={suggested && value.expiry_date !== suggested && (
            <button type="button" onClick={() => onChange({ expiry_date: suggested })} className="mt-1 text-xs text-teal-700 hover:underline">
              ใช้ {suggested} (อายุ 3 ปี)
            </button>
          )}
        />
        <Field label="ผู้อนุญาต (ชื่อในวงเล็บใต้ลายมือชื่อ)" className="sm:col-span-2">
          <Input value={value.issuer_name ?? ""} onChange={(e) => onChange({ issuer_name: e.target.value })} />
        </Field>

        <fieldset className="rounded-lg bg-slate-50 p-3 sm:col-span-2">
          <legend className="px-1 text-sm font-medium text-slate-700">จุดสังเกตบนเอกสาร (ยืนยันว่ามีจริงบนไฟล์ที่แนบ)</legend>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            {([
              ["garuda", "ตราครุฑ — กึ่งกลางด้านบน"],
              ["photo", "รูปถ่าย 4×5 ซม. — มุมซ้ายบน"],
              ["signature", "ลายมือชื่อผู้อนุญาต — ล่างขวา"],
              ["seal", "ตราประทับราชการ — บริเวณลายมือชื่อ"],
            ] as [keyof Markers, string][]).map(([k, l]) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" className="size-4 accent-teal-600" checked={value.markers[k]} onChange={mark(k)} /> {l}
              </label>
            ))}
          </div>
        </fieldset>
        {extra}
      </div>
    </Card>
  );
}

function VerifierPanel({ result, submitted }: { result: VerificationResult; submitted: boolean }) {
  const failed = result.rules.filter((r) => !r.ok);
  const errors = failed.filter((r) => r.level === "error");
  const warnings = failed.filter((r) => r.level === "warning");
  return (
    <Card title={submitted ? "ผลการตรวจจากระบบ" : "ตรวจสอบอัตโนมัติ (ขณะกรอก)"} action={<Badge tone={result.passed ? "emerald" : "rose"}>{result.passed ? "ผ่าน" : "ยังไม่ผ่าน"}</Badge>}>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Gatekeeper · เทียบวันที่ {result.reference_date}</p>
      <ul className="space-y-2">
        {result.gate.map((g) => (
          <li key={g.id} className="flex gap-2 text-sm">
            <span className={cx("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-white", g.ok ? "bg-emerald-600" : "bg-rose-500")}>
              <Icon name={g.ok ? "check" : "x"} size={12} />
            </span>
            <span>
              <span className="font-medium text-slate-900">{g.title}</span>
              <span className="block text-xs text-slate-500">{g.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-4 border-t border-slate-100 pt-3">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
          กฎตรวจสอบ · ผิด {errors.length} · เตือน {warnings.length}
        </p>
        {!failed.length ? (
          <p className="text-sm text-emerald-700">ผ่านทุกข้อ</p>
        ) : (
          <ul className="max-h-72 space-y-1 overflow-auto text-sm">
            {errors.map((r, i) => <li key={`e${i}`} className="flex gap-1.5 text-rose-700"><Icon name="alert" size={14} className="mt-0.5 shrink-0" /> {r.message}</li>)}
            {warnings.map((r, i) => <li key={`w${i}`} className="flex gap-1.5 text-amber-700"><Icon name="clock" size={14} className="mt-0.5 shrink-0" /> {r.message}</li>)}
          </ul>
        )}
      </div>
    </Card>
  );
}
