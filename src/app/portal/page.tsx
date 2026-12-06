"use client";
import { useState } from "react";
import { Logo } from "@/components/AppShell";
import { logout, useMe } from "@/components/auth";
import { Icon } from "@/components/icons";
import { PetProfile } from "@/components/PetProfile";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Select, Textarea, cx, useToast } from "@/components/ui";
import { api, APPT_STATUS, APPT_TYPE, baht, bkkDate, fmtDate, fmtDateTime, SPECIES_EMOJI, SPECIES_LABEL, useApi } from "@/lib/client";

export default function PortalPage() {
  const me = useMe();
  const { data, error, reload } = useApi<any>("/portal");
  const [petId, setPetId] = useState<number | null>(null);
  const [booking, setBooking] = useState(false);

  const upcoming = (data?.appointments ?? []).filter((a: any) => new Date(a.appointment_at) >= new Date() && ["pending", "confirmed"].includes(a.status));
  const next = upcoming[0];
  const today = bkkDate();

  return (
    <div className="min-h-screen pb-20">
      <header className="bg-gradient-to-br from-teal-600 to-emerald-700 px-4 pb-20 pt-4 text-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          <Logo light />
          <button onClick={logout} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-teal-50 hover:bg-white/10">
            <Icon name="logout" size={16} /> ออกจากระบบ
          </button>
        </div>
        <div className="mx-auto mt-6 max-w-3xl">
          <p className="text-teal-100">สวัสดีค่ะ/ครับ</p>
          <h1 className="text-2xl font-bold text-white">คุณ{me.full_name}</h1>
          {data && <p className="mt-1 text-sm text-teal-100">เลขทะเบียน {data.owner.hn} · {data.owner.phone}</p>}
        </div>
      </header>

      <main className="mx-auto -mt-14 max-w-3xl space-y-5 px-4">
        <ErrorBox error={error} />
        {!data ? <Loading /> : (
          <>
            {next ? (
              <div className="rounded-2xl bg-white p-4 shadow-md ring-1 ring-amber-200">
                <div className="flex items-start gap-3">
                  <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-amber-500 text-white"><Icon name="calendar" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-amber-700">นัดหมายครั้งถัดไป</p>
                    <p className="font-semibold text-slate-900">{fmtDateTime(next.appointment_at)}</p>
                    <p className="text-sm text-slate-600">{next.pet_name} · {APPT_TYPE[next.type]}{next.doctor_name ? ` · ${next.doctor_name}` : ""}</p>
                  </div>
                  <Badge tone={APPT_STATUS[next.status].tone}>{APPT_STATUS[next.status].label}</Badge>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-white p-4 shadow-md ring-1 ring-slate-200">
                <p className="text-sm text-slate-600">ยังไม่มีนัดหมายที่จะถึง</p>
              </div>
            )}

            <Button variant="accent" icon="plus" className="h-12 w-full text-base" onClick={() => setBooking(true)}>จองนัดหมาย</Button>

            <section>
              <h2 className="mb-3 font-semibold">สัตว์เลี้ยงของฉัน</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {data.pets.map((p: any) => {
                  const overdue = p.next_vaccine_due && p.next_vaccine_due < today;
                  return (
                    <button key={p.pet_id} onClick={() => setPetId(p.pet_id)} className="flex items-center gap-4 rounded-2xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200 transition hover:ring-teal-300">
                      <div className="grid size-14 place-items-center rounded-2xl bg-teal-50 text-3xl">{SPECIES_EMOJI[p.species]}</div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-900">{p.name}</p>
                        <p className="truncate text-sm text-slate-500">{SPECIES_LABEL[p.species]} · {p.breed ?? "-"} · {p.age_years ?? "-"} ปี</p>
                        {p.next_vaccine_due && (
                          <p className={cx("mt-1 text-xs font-medium", overdue ? "text-rose-600" : "text-amber-700")}>
                            💉 วัคซีน{overdue ? "เลยกำหนด" : "ครั้งถัดไป"} {fmtDate(p.next_vaccine_due)}
                          </p>
                        )}
                      </div>
                      <Icon name="chevronRight" className="text-slate-300" />
                    </button>
                  );
                })}
                {!data.pets.length && <Card className="sm:col-span-2"><Empty text="ยังไม่มีสัตว์เลี้ยงในระบบ กรุณาติดต่อเคาน์เตอร์" /></Card>}
              </div>
            </section>

            <Card title="ตารางนัดหมาย" pad={false}>
              {!data.appointments.length ? <Empty text="ไม่มีนัดหมาย" icon="calendar" /> : (
                <ul className="divide-y divide-slate-100">
                  {data.appointments.map((a: any) => (
                    <li key={a.appointment_id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900">{fmtDateTime(a.appointment_at)}</p>
                        <p className="truncate text-xs text-slate-500">{a.pet_name} · {APPT_TYPE[a.type]}{a.reason ? ` · ${a.reason}` : ""}</p>
                      </div>
                      <Badge tone={APPT_STATUS[a.status].tone}>{APPT_STATUS[a.status].label}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="ประวัติวัคซีน" pad={false}>
              {!data.vaccinations.length ? <Empty text="ยังไม่มีประวัติวัคซีน" icon="syringe" /> : (
                <ul className="divide-y divide-slate-100">
                  {data.vaccinations.map((v: any) => (
                    <li key={v.vaccine_record_id} className="px-4 py-3 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-medium text-slate-900">{v.pet_name} · {v.vaccine_name}</p>
                        <span className="shrink-0 text-xs text-slate-500">{fmtDate(v.vaccinated_at)}</span>
                      </div>
                      <p className="text-xs text-slate-500">เข็มที่ {v.dose_no}{v.next_due_date ? ` · เข็มถัดไป ${fmtDate(v.next_due_date)}` : ""}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="ใบเสร็จของฉัน" pad={false}>
              {!data.invoices.length ? <Empty text="ยังไม่มีใบเสร็จ" icon="receipt" /> : (
                <ul className="divide-y divide-slate-100">
                  {data.invoices.map((i: any) => (
                    <li key={i.invoice_id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <div>
                        <p className="font-medium text-slate-900">{i.invoice_no}</p>
                        <p className="text-xs text-slate-500">{fmtDate(i.paid_at ?? i.created_at)} · {baht(i.total)} บาท</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={i.status === "paid" ? "emerald" : "amber"}>{i.status === "paid" ? "ชำระแล้ว" : "รอชำระ"}</Badge>
                        <a href={`/api/invoices/${i.invoice_id}/pdf`} target="_blank" className="rounded-lg p-1.5 text-teal-700 hover:bg-teal-50" aria-label="ดาวน์โหลด PDF"><Icon name="download" size={18} /></a>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </>
        )}
      </main>

      <PetSheet petId={petId} onClose={() => setPetId(null)} />
      <BookModal open={booking} pets={data?.pets ?? []} onClose={() => setBooking(false)} onSaved={() => { setBooking(false); reload(); }} />
    </div>
  );
}

function PetSheet({ petId, onClose }: { petId: number | null; onClose: () => void }) {
  const { data } = useApi<any>(petId ? `/pets/${petId}` : null);
  return (
    <Modal open={!!petId} onClose={onClose} title="ข้อมูลสัตว์เลี้ยง" wide>
      {!data || data.pet_id !== petId ? <Loading /> : <PetProfile pet={data} compact />}
    </Modal>
  );
}

function BookModal({ open, pets, onClose, onSaved }: { open: boolean; pets: any[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const { data: doctors } = useApi<any[]>(open ? "/doctors" : null);
  const [f, setF] = useState({ pet_id: "", date: bkkDate(1), time: "10:00", type: "checkup", doctor_id: "", reason: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api("/appointments", { body: { pet_id: Number(f.pet_id || pets[0]?.pet_id), appointment_at: `${f.date}T${f.time}`, type: f.type, doctor_id: f.doctor_id || null, reason: f.reason } });
      toast("ส่งคำขอนัดหมายแล้ว รอคลินิกยืนยัน");
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="จองนัดหมาย" footer={<><Button variant="secondary" onClick={onClose}>ยกเลิก</Button><Button loading={busy} onClick={save}>ส่งคำขอนัด</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <ErrorBox error={err} />
        <Field label="สัตว์เลี้ยง" className="sm:col-span-2">
          <Select value={f.pet_id} onChange={(e) => setF({ ...f, pet_id: e.target.value })}>
            {pets.map((p) => <option key={p.pet_id} value={p.pet_id}>{SPECIES_EMOJI[p.species]} {p.name}</option>)}
          </Select>
        </Field>
        <Field label="วันที่"><Input type="date" min={bkkDate()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="เวลา">
          <Select value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })}>
            {["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30", "17:00", "18:00", "19:00"].map((t) => <option key={t}>{t}</option>)}
          </Select>
        </Field>
        <Field label="บริการ">
          <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            {Object.entries(APPT_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="แพทย์ (ถ้ามีคนที่ต้องการ)">
          <Select value={f.doctor_id} onChange={(e) => setF({ ...f, doctor_id: e.target.value })}>
            <option value="">ไม่ระบุ</option>
            {doctors?.map((d) => <option key={d.user_id} value={d.user_id}>{d.full_name}</option>)}
          </Select>
        </Field>
        <Field label="อาการ / รายละเอียด" className="sm:col-span-2"><Textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
