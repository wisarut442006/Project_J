"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useHasRole, useMe } from "@/components/auth";
import { Icon } from "@/components/icons";
import { TriageModal, VitalFlags } from "@/components/medical";
import { PetPicker } from "@/components/PetPicker";
import { Badge, Button, ErrorBox, Field, Modal, PageHeader, Select, Textarea, cx, useToast } from "@/components/ui";
import { api, fmtTime, SPECIES_EMOJI, useApi } from "@/lib/client";

const COLUMNS = [
  { status: "WAITING", title: "รอตรวจ", color: "bg-amber-500", ring: "ring-amber-200" },
  { status: "IN_PROGRESS", title: "กำลังตรวจ", color: "bg-teal-600", ring: "ring-teal-200" },
  { status: "DISPENSING", title: "รอจ่ายยา / ชำระเงิน", color: "bg-violet-500", ring: "ring-violet-200" },
  { status: "COMPLETED", title: "เสร็จสิ้น", color: "bg-emerald-500", ring: "ring-emerald-200" },
] as const;

export default function QueuePage() {
  const me = useMe();
  const router = useRouter();
  const toast = useToast();
  const isVet = useHasRole("VET");
  const isFront = useHasRole("RECEPTIONIST", "MANAGER");
  const { data, error, reload } = useApi<any[]>("/visits/today");
  const [walkIn, setWalkIn] = useState(false);
  const [triage, setTriage] = useState<any>(null);

  useEffect(() => {
    const t = setInterval(reload, 20000);
    return () => clearInterval(t);
  }, [reload]);

  async function act(path: string, msg: string, then?: () => void) {
    try {
      await api(path, { method: "PATCH" });
      toast(msg);
      reload();
      then?.();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }

  const visits = (data ?? []).filter((v) => v.status !== "CANCELLED");
  return (
    <>
      <PageHeader
        title="คิวตรวจรายวัน"
        subtitle={`${new Date().toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "full" })} · อัปเดตอัตโนมัติทุก 20 วินาที`}
        actions={
          <>
            <Button variant="secondary" icon="clock" onClick={reload}>รีเฟรช</Button>
            {isFront && <Button icon="plus" onClick={() => setWalkIn(true)}>รับ Walk-in / เปิดคิว</Button>}
          </>
        }
      />
      <ErrorBox error={error} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((col) => {
          const list = visits.filter((v) => v.status === col.status);
          return (
            <section key={col.status} className="flex min-h-[300px] flex-col rounded-xl bg-slate-100/70 p-3">
              <header className="mb-3 flex items-center gap-2 px-1">
                <span className={cx("size-2.5 rounded-full", col.color)} />
                <h2 className="text-sm font-semibold text-slate-900">{col.title}</h2>
                <span className="ml-auto rounded-full bg-white px-2 text-xs font-semibold tabular-nums text-slate-600 ring-1 ring-slate-200">{list.length}</span>
              </header>
              <div className="flex-1 space-y-2.5">
                {list.map((v) => (
                  <article key={v.visit_id} className={cx("rounded-xl bg-white p-3 shadow-sm ring-1", v.priority === "urgent" ? "ring-rose-300" : "ring-slate-200")}>
                    <div className="flex items-start gap-3">
                      <span className={cx("grid size-11 shrink-0 place-items-center rounded-lg text-lg font-bold tabular-nums text-white", col.color)}>{v.queue_no}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-slate-900">{SPECIES_EMOJI[v.species]} {v.pet_name}</p>
                        <p className="truncate text-xs text-slate-500">{v.owner_name} · {v.owner_phone}</p>
                      </div>
                      {v.priority === "urgent" && <Badge tone="rose">ด่วน</Badge>}
                    </div>
                    <p className="mt-2 line-clamp-2 text-sm text-slate-600">{v.chief_complaint ?? "—"}</p>
                    {v.triaged_at && (
                      <div className="mt-2 space-y-1.5">
                        <p className="text-xs tabular-nums text-slate-600">
                          {[v.weight_kg && `${Number(v.weight_kg)} กก.`, v.temperature_c && `T ${Number(v.temperature_c)}°C`, v.heart_rate && `HR ${v.heart_rate}`, v.respiratory_rate && `RR ${v.respiratory_rate}`].filter(Boolean).join(" · ")}
                        </p>
                        <VitalFlags species={v.species} values={v} />
                      </div>
                    )}
                    {v.allergies && <p className="mt-1 text-xs font-medium text-rose-600">⚠ แพ้: {v.allergies}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span className="flex items-center gap-1"><Icon name="clock" size={12} />เข้าคิว {fmtTime(v.check_in_at)}</span>
                      {v.status === "WAITING" && <span className={v.wait_minutes > 30 ? "font-medium text-amber-600" : ""}>รอ {v.wait_minutes} นาที</span>}
                      {v.appointment_id && <Badge tone="amber">มีนัด</Badge>}
                      {v.doctor_name && <span>{v.doctor_name}</span>}
                      {v.triaged_at && <Badge tone="emerald">คัดกรองแล้ว{v.triaged_by_name ? ` · ${v.triaged_by_name}` : ""}</Badge>}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {(v.status === "WAITING" || v.status === "IN_PROGRESS") && (
                        <Button size="sm" variant={v.triaged_at ? "secondary" : "accent"} icon="heart" onClick={() => setTriage(v)}>
                          {v.triaged_at ? "แก้คัดกรอง" : "คัดกรอง"}
                        </Button>
                      )}
                      {v.status === "WAITING" && isVet && (
                        <Button size="sm" className="flex-1" icon="arrowRight" onClick={() => act(`/visits/${v.visit_id}/call`, `เรียกคิว ${v.queue_no} เข้าห้องตรวจ`, () => router.push(`/opd?visit=${v.visit_id}`))}>
                          เรียกคิว
                        </Button>
                      )}
                      {v.status === "WAITING" && isFront && (
                        <Button size="sm" variant="ghost" onClick={() => act(`/visits/${v.visit_id}/cancel`, "ยกเลิกคิวแล้ว")}>ยกเลิก</Button>
                      )}
                      {v.status === "IN_PROGRESS" && isVet && (
                        <Link href={`/opd?visit=${v.visit_id}`} className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-teal-600 px-3 text-sm font-medium text-white hover:bg-teal-700">
                          <Icon name="stethoscope" size={16} /> {v.doctor_id === me.user_id ? "บันทึกการตรวจ" : "เปิดเวชระเบียน"}
                        </Link>
                      )}
                      {v.status === "DISPENSING" && isFront && (
                        <Link href={`/billing${v.invoice_id ? `?invoice=${v.invoice_id}` : ""}`} className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-amber-500 px-3 text-sm font-medium text-white hover:bg-amber-600">
                          <Icon name="receipt" size={16} /> ไปชำระเงิน
                        </Link>
                      )}
                    </div>
                  </article>
                ))}
                {!list.length && <p className="py-8 text-center text-sm text-slate-400">ว่าง</p>}
              </div>
            </section>
          );
        })}
      </div>
      <TriageModal visit={triage} onClose={() => setTriage(null)} onSaved={() => { setTriage(null); reload(); }} />
      <WalkInModal open={walkIn} onClose={() => setWalkIn(false)} onSaved={() => { setWalkIn(false); reload(); }} />
    </>
  );
}

function WalkInModal({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [pet, setPet] = useState<any>(null);
  const [complaint, setComplaint] = useState("");
  const [priority, setPriority] = useState("normal");
  const [doctor, setDoctor] = useState("");
  const { data: doctors } = useApi<any[]>(open ? "/doctors" : null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!pet) return setErr("กรุณาเลือกสัตว์เลี้ยง (ถ้ายังไม่มีในระบบ ลงทะเบียนที่หน้าทะเบียนก่อน)");
    setBusy(true);
    try {
      const v = await api("/visits", { body: { pet_id: pet.pet_id, chief_complaint: complaint, priority, doctor_id: doctor || null } });
      toast(`ออกคิวที่ ${v.queue_no} ให้ ${pet.name}`);
      setPet(null);
      setComplaint("");
      setErr(null);
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="เปิดคิวตรวจใหม่ (Walk-in)" footer={<><Button variant="secondary" onClick={onClose}>ยกเลิก</Button><Button loading={busy} onClick={save}>ออกคิว</Button></>}>
      <div className="space-y-4">
        <ErrorBox error={err} />
        <Field label="สัตว์เลี้ยง *"><PetPicker value={pet} onChange={setPet} /></Field>
        <Field label="อาการเบื้องต้น"><Textarea value={complaint} onChange={(e) => setComplaint(e.target.value)} placeholder="เช่น อาเจียน 2 ครั้ง ไม่กินอาหาร" /></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="ความเร่งด่วน">
            <Select value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="normal">ปกติ</option>
              <option value="urgent">ด่วน / ฉุกเฉิน</option>
            </Select>
          </Field>
          <Field label="แพทย์ (ถ้าระบุ)">
            <Select value={doctor} onChange={(e) => setDoctor(e.target.value)}>
              <option value="">แพทย์ที่ว่าง</option>
              {doctors?.map((d) => <option key={d.user_id} value={d.user_id}>{d.full_name}</option>)}
            </Select>
          </Field>
        </div>
      </div>
    </Modal>
  );
}
