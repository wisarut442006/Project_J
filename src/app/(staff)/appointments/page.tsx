"use client";
import { useMemo, useState } from "react";
import { PetPicker } from "@/components/PetPicker";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, ErrorBox, Field, Input, Modal, PageHeader, Select, Textarea, cx, useToast } from "@/components/ui";
import { api, APPT_STATUS, APPT_TYPE, bkkDate, fmtDateTime, SPECIES_EMOJI, toBkkDay, toBkkTime, useApi } from "@/lib/client";

function startOfWeek(dateStr: string) {
  const d = new Date(dateStr + "T00:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
const addDays = (s: string, n: number) => {
  const d = new Date(s + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export default function AppointmentsPage() {
  const toast = useToast();
  const today = bkkDate();
  const [week, setWeek] = useState(startOfWeek(today));
  const [doctor, setDoctor] = useState("");
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week]);
  const { data, reload } = useApi<any[]>(`/appointments?from=${days[0]}&to=${days[6]}${doctor ? `&doctor_id=${doctor}` : ""}`);
  const { data: doctors } = useApi<any[]>("/doctors");
  const [create, setCreate] = useState<string | null>(null);
  const [selected, setSelected] = useState<any | null>(null);

  const byDay = useMemo(() => {
    const m: Record<string, any[]> = {};
    for (const a of data ?? []) (m[toBkkDay(a.appointment_at)] ??= []).push(a);
    return m;
  }, [data]);

  async function setStatus(a: any, status: string) {
    try {
      await api(`/appointments/${a.appointment_id}/status`, { method: "PATCH", body: { status } });
      toast("อัปเดตสถานะแล้ว");
      setSelected(null);
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  async function checkIn(a: any) {
    try {
      const v = await api("/visits", { body: { pet_id: a.pet_id, appointment_id: a.appointment_id } });
      toast(`เช็กอินแล้ว ออกคิวที่ ${v.queue_no}`);
      setSelected(null);
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }

  const label = `${new Date(days[0] + "T00:00:00+07:00").toLocaleDateString("th-TH", { day: "numeric", month: "short" })} – ${new Date(days[6] + "T00:00:00+07:00").toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" })}`;

  return (
    <>
      <PageHeader
        title="ระบบนัดหมาย"
        subtitle="ปฏิทินนัดหมายรายสัปดาห์ — คลิกที่วันเพื่อสร้างนัด คลิกที่นัดเพื่อยืนยัน/เช็กอิน"
        actions={<Button icon="plus" onClick={() => setCreate(today)}>สร้างนัดหมาย</Button>}
      />
      <Card pad={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setWeek(addDays(week, -7))} aria-label="สัปดาห์ก่อน"><Icon name="chevronLeft" size={16} /></Button>
            <Button variant="secondary" size="sm" onClick={() => setWeek(startOfWeek(today))}>สัปดาห์นี้</Button>
            <Button variant="secondary" size="sm" onClick={() => setWeek(addDays(week, 7))} aria-label="สัปดาห์ถัดไป"><Icon name="chevronRight" size={16} /></Button>
            <span className="ml-2 font-semibold text-slate-900">{label}</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-3 whitespace-nowrap text-xs text-slate-500 md:flex">
              <span className="flex items-center gap-1"><span className="size-2.5 rounded-full bg-amber-500" />รอยืนยัน</span>
              <span className="flex items-center gap-1"><span className="size-2.5 rounded-full bg-teal-600" />ยืนยันแล้ว</span>
              <span className="flex items-center gap-1"><span className="size-2.5 rounded-full bg-violet-500" />เช็กอิน</span>
            </div>
            <Select value={doctor} onChange={(e) => setDoctor(e.target.value)} className="w-48">
              <option value="">แพทย์ทุกคน</option>
              {doctors?.map((d) => <option key={d.user_id} value={d.user_id}>{d.full_name}</option>)}
            </Select>
          </div>
        </div>
        <div className="grid grid-cols-1 divide-y divide-slate-100 md:grid-cols-7 md:divide-x md:divide-y-0">
          {days.map((d) => {
            const list = byDay[d] ?? [];
            const isToday = d === today;
            const past = d < today;
            const date = new Date(d + "T00:00:00+07:00");
            return (
              <div key={d} className={cx("min-h-[420px] p-2", isToday && "bg-teal-50/40")}>
                <button
                  disabled={past}
                  onClick={() => setCreate(d)}
                  className="group mb-2 flex w-full items-center justify-between rounded-md px-1.5 py-1 text-left hover:bg-slate-100 disabled:hover:bg-transparent"
                >
                  <span>
                    <span className="block text-xs text-slate-500">{date.toLocaleDateString("th-TH", { weekday: "short" })}</span>
                    <span className={cx("text-lg font-bold", isToday ? "text-teal-700" : past ? "text-slate-400" : "text-slate-900")}>{date.getDate()}</span>
                  </span>
                  {!past && <Icon name="plus" size={16} className="text-slate-300 group-hover:text-teal-600" />}
                </button>
                <div className="space-y-1.5">
                  {list.map((a) => (
                    <button
                      key={a.appointment_id}
                      onClick={() => setSelected(a)}
                      className={cx(
                        "w-full rounded-lg border-l-4 bg-white px-2 py-1.5 text-left text-xs shadow-sm ring-1 ring-slate-200 hover:ring-teal-300",
                        { pending: "border-amber-500", confirmed: "border-teal-600", checked_in: "border-violet-500", completed: "border-emerald-500", cancelled: "border-slate-300 opacity-50", no_show: "border-rose-400 opacity-60" }[a.status as string],
                      )}
                    >
                      <span className="font-semibold tabular-nums text-slate-900">{toBkkTime(a.appointment_at)}</span>{" "}
                      <span className="text-slate-700">{SPECIES_EMOJI[a.species]} {a.pet_name}</span>
                      <span className="block truncate text-slate-500">{APPT_TYPE[a.type]}{a.doctor_name ? ` · ${a.doctor_name.replace(/^(สพ\.ญ\.|น\.สพ\.)\s*/, "")}` : ""}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <CreateAppointment date={create} doctors={doctors ?? []} onClose={() => setCreate(null)} onSaved={() => { setCreate(null); reload(); }} />

      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title="รายละเอียดนัดหมาย"
        footer={
          selected && (
            <>
              {["pending", "confirmed"].includes(selected.status) && <Button variant="danger" onClick={() => setStatus(selected, "cancelled")}>ยกเลิกนัด</Button>}
              {selected.status === "confirmed" && selected.appointment_at < new Date().toISOString() && (
                <Button variant="secondary" onClick={() => setStatus(selected, "no_show")}>ไม่มาตามนัด</Button>
              )}
              {selected.status === "pending" && <Button variant="accent" onClick={() => setStatus(selected, "confirmed")}>ยืนยันนัด</Button>}
              {["pending", "confirmed"].includes(selected.status) && toBkkDay(selected.appointment_at) === today && (
                <Button icon="queue" onClick={() => checkIn(selected)}>เช็กอิน & ออกคิว</Button>
              )}
            </>
          )
        }
      >
        {selected && (
          <dl className="grid grid-cols-3 gap-y-3 text-sm">
            <dt className="text-slate-500">สถานะ</dt><dd className="col-span-2"><Badge tone={APPT_STATUS[selected.status].tone}>{APPT_STATUS[selected.status].label}</Badge></dd>
            <dt className="text-slate-500">วันเวลา</dt><dd className="col-span-2 text-slate-900">{fmtDateTime(selected.appointment_at)} ({selected.duration_min} นาที)</dd>
            <dt className="text-slate-500">สัตว์เลี้ยง</dt><dd className="col-span-2 text-slate-900">{SPECIES_EMOJI[selected.species]} {selected.pet_name}</dd>
            <dt className="text-slate-500">เจ้าของ</dt><dd className="col-span-2">{selected.owner_name} · {selected.owner_phone}</dd>
            <dt className="text-slate-500">ประเภท</dt><dd className="col-span-2">{APPT_TYPE[selected.type]}</dd>
            <dt className="text-slate-500">แพทย์</dt><dd className="col-span-2">{selected.doctor_name ?? "-"}</dd>
            <dt className="text-slate-500">เหตุผล</dt><dd className="col-span-2">{selected.reason ?? "-"}</dd>
          </dl>
        )}
      </Modal>
    </>
  );
}

function CreateAppointment({ date, doctors, onClose, onSaved }: { date: string | null; doctors: any[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [pet, setPet] = useState<any>(null);
  const [f, setF] = useState({ time: "10:00", type: "checkup", doctor_id: "", reason: "", duration_min: "30" });
  const [day, setDay] = useState(date ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastDate, setLastDate] = useState<string | null>(null);
  if (date !== lastDate) {
    setLastDate(date);
    if (date) {
      setDay(date);
      setPet(null);
      setErr(null);
    }
  }
  async function save() {
    if (!pet) return setErr("กรุณาเลือกสัตว์เลี้ยง");
    setBusy(true);
    try {
      await api("/appointments", { body: { pet_id: pet.pet_id, appointment_at: `${day}T${f.time}`, type: f.type, doctor_id: f.doctor_id || null, reason: f.reason, duration_min: Number(f.duration_min) } });
      toast("สร้างนัดหมายแล้ว");
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={!!date} onClose={onClose} title="สร้างนัดหมาย" footer={<><Button variant="secondary" onClick={onClose}>ยกเลิก</Button><Button loading={busy} onClick={save}>บันทึกนัด</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <ErrorBox error={err} />
        <Field label="สัตว์เลี้ยง *" className="sm:col-span-2"><PetPicker value={pet} onChange={setPet} /></Field>
        <Field label="วันที่"><Input type="date" value={day} min={bkkDate()} onChange={(e) => setDay(e.target.value)} /></Field>
        <Field label="เวลา"><Input type="time" step={900} value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></Field>
        <Field label="ประเภท">
          <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            {Object.entries(APPT_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="ระยะเวลา">
          <Select value={f.duration_min} onChange={(e) => setF({ ...f, duration_min: e.target.value })}>
            {[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} นาที</option>)}
          </Select>
        </Field>
        <Field label="แพทย์ผู้ตรวจ" className="sm:col-span-2">
          <Select value={f.doctor_id} onChange={(e) => setF({ ...f, doctor_id: e.target.value })}>
            <option value="">ไม่ระบุ</option>
            {doctors.map((d) => <option key={d.user_id} value={d.user_id}>{d.full_name}</option>)}
          </Select>
        </Field>
        <Field label="เหตุผล / อาการ" className="sm:col-span-2"><Textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
