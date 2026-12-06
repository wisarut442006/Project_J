"use client";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { PetPicker } from "@/components/PetPicker";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Stat, Textarea, cx, useToast } from "@/components/ui";
import { api, baht, bkkDate, BOARDING_STATUS, daysBetween, fmtDate, fmtDateTime, SPECIES_EMOJI, useApi } from "@/lib/client";

const TYPE: Record<string, string> = { dog: "สุนัข", cat: "แมว", small_pet: "สัตว์เล็ก" };

export default function HotelPage() {
  const toast = useToast();
  const [from, setFrom] = useState(bkkDate());
  const [to, setTo] = useState(bkkDate(1));
  const valid = to > from;
  const cages = useApi<any[]>(valid ? `/boardings/cages?from=${from}&to=${to}` : null);
  const stays = useApi<any[]>("/boardings");
  const [book, setBook] = useState<any>(null);
  const [logFor, setLogFor] = useState<any>(null);
  const [checkout, setCheckout] = useState<any>(null);

  const refresh = () => {
    cages.reload();
    stays.reload();
  };
  async function action(b: any, a: "arrive" | "cancel") {
    try {
      await api(`/boardings/${b.boarding_id}/${a}`, { method: "POST" });
      toast(a === "arrive" ? `${b.pet_name} เช็กอินเข้าพักแล้ว` : "ยกเลิกการจองแล้ว");
      refresh();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }

  const available = (cages.data ?? []).filter((c) => c.available).length;
  const inHouse = (stays.data ?? []).filter((s) => s.status === "checked_in");
  const reserved = (stays.data ?? []).filter((s) => s.status === "reserved");
  const leavingToday = inHouse.filter((s) => s.check_out_date <= bkkDate()).length;

  return (
    <>
      <PageHeader title="ระบบรับฝากเลี้ยง (Pet Hotel)" subtitle="ตรวจสอบห้องว่างตามช่วงวันที่ → เช็กอิน → บันทึกการดูแลรายวัน → เช็กเอาต์ & ส่งยอดไปการเงิน" />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon="home" label="กำลังเข้าพัก" value={inHouse.length} hint={`จากทั้งหมด ${cages.data?.filter((c) => c.status === "active").length ?? "-"} ห้อง`} />
        <Stat icon="calendar" tone="amber" label="จองล่วงหน้า" value={reserved.length} />
        <Stat icon="logout" tone="violet" label="ครบกำหนดออกวันนี้" value={leavingToday} />
        <Stat icon="check" tone="sky" label="ห้องว่างในช่วงที่เลือก" value={valid ? available : "-"} />
      </div>

      <Card
        title="ห้องพัก / กรง"
        action={
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-500">เข้า</span>
            <Input type="date" className="w-40" min={bkkDate()} value={from} onChange={(e) => setFrom(e.target.value)} />
            <span className="text-slate-500">ออก</span>
            <Input type="date" className="w-40" min={from} value={to} onChange={(e) => setTo(e.target.value)} />
            {valid && <Badge tone="teal">{daysBetween(from, to)} คืน</Badge>}
          </div>
        }
      >
        {!valid ? <ErrorBox error="วันที่ออกต้องหลังวันที่เข้า" /> : !cages.data ? <Loading /> : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {cages.data.map((c) => {
              const state = c.status === "maintenance" ? "maint" : c.available ? "free" : "busy";
              return (
                <button
                  key={c.cage_id}
                  disabled={state !== "free"}
                  onClick={() => setBook(c)}
                  className={cx(
                    "rounded-xl p-3 text-left ring-1 transition",
                    state === "free" && "bg-emerald-50/60 ring-emerald-200 hover:-translate-y-0.5 hover:shadow-md hover:ring-emerald-400",
                    state === "busy" && "cursor-not-allowed bg-white ring-slate-200",
                    state === "maint" && "cursor-not-allowed bg-slate-100 ring-slate-200 opacity-70",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-lg font-bold text-slate-900">{c.code}</span>
                    <Badge tone={state === "free" ? "emerald" : state === "busy" ? "amber" : "slate"}>{state === "free" ? "ว่าง" : state === "busy" ? "ไม่ว่าง" : "ปิดปรับปรุง"}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{TYPE[c.cage_type]} · ไซซ์ {c.size} · {baht(c.daily_rate)}/คืน</p>
                  <div className="mt-2 min-h-[2.5rem] space-y-0.5 text-xs">
                    {c.bookings.slice(0, 2).map((b: any) => (
                      <p key={b.boarding_id} className={cx("truncate", b.status === "checked_in" ? "text-teal-700" : "text-amber-700")}>
                        {b.status === "checked_in" ? "●" : "○"} {b.pet_name} {fmtDate(b.from).replace(/ \d{4}$/, "")}–{fmtDate(b.to).replace(/ \d{4}$/, "")}
                      </p>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Card>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {!stays.data ? <Loading /> : !stays.data.length ? <Card className="lg:col-span-2"><Empty text="ไม่มีสัตว์เข้าพัก" icon="home" /></Card> : stays.data.map((s) => (
          <Card key={s.boarding_id}>
            <div className="flex items-start gap-3">
              <div className="grid size-12 place-items-center rounded-xl bg-teal-50 text-2xl">{SPECIES_EMOJI[s.species]}</div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-slate-900">{s.pet_name}</p>
                  <Badge tone={BOARDING_STATUS[s.status].tone}>{BOARDING_STATUS[s.status].label}</Badge>
                  <Badge>กรง {s.cage_code}</Badge>
                </div>
                <p className="text-sm text-slate-500">{s.owner_name} · {s.owner_phone}</p>
                <p className="mt-1 text-sm text-slate-600">
                  {fmtDate(s.check_in_date)} → {fmtDate(s.check_out_date)} ({s.planned_nights} คืน){s.status === "checked_in" && ` · พักแล้ว ${Math.max(0, s.nights_so_far)} คืน`}
                </p>
              </div>
            </div>
            {(s.feeding_instructions || s.care_notes || s.allergies) && (
              <div className="mt-3 space-y-1 rounded-lg bg-amber-50/70 p-3 text-sm ring-1 ring-amber-200/60">
                {s.feeding_instructions && <p><span className="font-medium text-amber-800">อาหาร:</span> {s.feeding_instructions}</p>}
                {s.care_notes && <p><span className="font-medium text-amber-800">ข้อควรระวัง:</span> {s.care_notes}</p>}
                {s.allergies && <p className="text-rose-700"><span className="font-medium">แพ้ยา:</span> {s.allergies}</p>}
              </div>
            )}
            {s.logs.length > 0 && (
              <div className="mt-3">
                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">บันทึกการดูแล</p>
                <ul className="space-y-1.5 text-sm">
                  {s.logs.slice(0, 3).map((l: any) => (
                    <li key={l.log_id} className="flex gap-3">
                      <span className="w-20 shrink-0 text-xs text-slate-500">{fmtDate(l.log_date).replace(/ \d{4}$/, "")}</span>
                      <span className="text-slate-700">{[l.feeding && `กิน: ${l.feeding}`, l.medication && `ยา: ${l.medication}`, l.behavior && `พฤติกรรม: ${l.behavior}`, l.notes].filter(Boolean).join(" · ")}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              {s.status === "reserved" && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => action(s, "cancel")}>ยกเลิกจอง</Button>
                  <Button size="sm" disabled={s.check_in_date > bkkDate()} onClick={() => action(s, "arrive")}>เช็กอินเข้าพัก</Button>
                </>
              )}
              {s.status === "checked_in" && (
                <>
                  <Button size="sm" variant="secondary" icon="plus" onClick={() => setLogFor(s)}>บันทึกการดูแลวันนี้</Button>
                  <Button size="sm" variant="accent" icon="logout" onClick={() => setCheckout(s)}>เช็กเอาต์</Button>
                </>
              )}
            </div>
          </Card>
        ))}
      </div>

      <CheckInModal cage={book} from={from} to={to} onClose={() => setBook(null)} onSaved={() => { setBook(null); refresh(); }} />
      <LogModal stay={logFor} onClose={() => setLogFor(null)} onSaved={() => { setLogFor(null); stays.reload(); }} />
      <CheckoutModal stay={checkout} onClose={() => setCheckout(null)} onDone={refresh} />
    </>
  );
}

function CheckInModal({ cage, from, to, onClose, onSaved }: { cage: any; from: string; to: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [pet, setPet] = useState<any>(null);
  const [feeding, setFeeding] = useState("");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nights = daysBetween(from, to);
  async function save() {
    if (!pet) return setErr("กรุณาเลือกสัตว์เลี้ยง");
    setBusy(true);
    try {
      const b = await api("/boardings/check-in", { body: { pet_id: pet.pet_id, cage_id: cage.cage_id, check_in_date: from, check_out_date: to, feeding_instructions: feeding, care_notes: notes } });
      toast(b.status === "checked_in" ? `${pet.name} เข้าพักกรง ${cage.code} แล้ว` : `จองกรง ${cage.code} ให้ ${pet.name} แล้ว`);
      setPet(null);
      setFeeding("");
      setNotes("");
      setErr(null);
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={!!cage} onClose={onClose} title={`${from <= bkkDate() ? "เช็กอิน" : "จอง"}กรง ${cage?.code ?? ""}`} footer={<><Button variant="secondary" onClick={onClose}>ยกเลิก</Button><Button loading={busy} onClick={save}>ยืนยัน</Button></>}>
      {cage && (
        <div className="space-y-4">
          <ErrorBox error={err} />
          <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-sm">
            <div><p className="text-xs text-slate-500">ช่วงวันที่</p><p className="text-slate-900">{fmtDate(from)} – {fmtDate(to)}</p></div>
            <div><p className="text-xs text-slate-500">จำนวน</p><p className="text-slate-900">{nights} คืน × {baht(cage.daily_rate)}</p></div>
            <div><p className="text-xs text-slate-500">ประมาณการ</p><p className="font-semibold text-slate-900">{baht(nights * cage.daily_rate)} บาท</p></div>
          </div>
          <Field label="สัตว์เลี้ยง *"><PetPicker value={pet} onChange={setPet} /></Field>
          <Field label="การให้อาหาร"><Textarea rows={2} value={feeding} onChange={(e) => setFeeding(e.target.value)} placeholder="ชนิดอาหาร ปริมาณ จำนวนมื้อ" /></Field>
          <Field label="ข้อควรระวัง / การดูแลพิเศษ"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ยาประจำ โรคประจำตัว นิสัย" /></Field>
        </div>
      )}
    </Modal>
  );
}

function LogModal({ stay, onClose, onSaved }: { stay: any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ feeding: "", medication: "", behavior: "", notes: "" });
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      await api(`/boardings/${stay.boarding_id}/logs`, { body: f });
      toast("บันทึกการดูแลแล้ว");
      setF({ feeding: "", medication: "", behavior: "", notes: "" });
      setErr(null);
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <Modal open={!!stay} onClose={onClose} title={`บันทึกการดูแล — ${stay?.pet_name ?? ""}`} footer={<><Button variant="secondary" onClick={onClose}>ยกเลิก</Button><Button onClick={save}>บันทึก</Button></>}>
      <div className="space-y-4">
        <ErrorBox error={err} />
        <Field label="การกินอาหาร"><Input value={f.feeding} onChange={(e) => setF({ ...f, feeding: e.target.value })} placeholder="กินหมด / กินครึ่ง / ไม่กิน" /></Field>
        <Field label="การให้ยา"><Input value={f.medication} onChange={(e) => setF({ ...f, medication: e.target.value })} /></Field>
        <Field label="พฤติกรรม / การขับถ่าย"><Input value={f.behavior} onChange={(e) => setF({ ...f, behavior: e.target.value })} /></Field>
        <Field label="หมายเหตุ"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function CheckoutModal({ stay, onClose, onDone }: { stay: any; onClose: () => void; onDone: () => void }) {
  const [result, setResult] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => {
    setResult(null);
    setErr(null);
    onClose();
  };
  const nights = stay ? Math.max(1, daysBetween(stay.check_in_date, bkkDate())) : 0;
  async function go() {
    setBusy(true);
    try {
      setResult(await api(`/boardings/${stay.boarding_id}/check-out`, { method: "POST" }));
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={!!stay}
      onClose={close}
      title={`เช็กเอาต์ — ${stay?.pet_name ?? ""}`}
      footer={result ? (
        <Link href={`/billing?invoice=${result.invoice_id}`} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-teal-600 px-4 text-sm font-medium text-white hover:bg-teal-700"><Icon name="receipt" size={16} /> ไปชำระเงิน</Link>
      ) : (
        <><Button variant="secondary" onClick={close}>ยกเลิก</Button><Button variant="accent" loading={busy} onClick={go}>ยืนยันเช็กเอาต์</Button></>
      )}
    >
      {stay && (
        <div className="space-y-3 text-sm">
          <ErrorBox error={err} />
          <div className="rounded-lg bg-slate-50 p-4">
            <div className="flex justify-between"><span className="text-slate-500">เข้าพัก</span><span className="text-slate-900">{fmtDateTime(stay.actual_check_in_at ?? stay.check_in_date)}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">ออก</span><span className="text-slate-900">วันนี้</span></div>
            <div className="flex justify-between"><span className="text-slate-500">จำนวนคืน</span><span className="text-slate-900">{result?.nights ?? nights} คืน × {baht(stay.daily_rate)}</span></div>
            <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-base"><span className="font-medium text-slate-700">ค่าฝากเลี้ยง</span><span className="font-bold text-slate-900">{baht(result?.amount ?? nights * stay.daily_rate)} บาท</span></div>
          </div>
          {result && <p className="flex items-center gap-2 text-emerald-700"><Icon name="check" size={18} /> ส่งยอดไปยังบิล {result.invoice_no} แล้ว (รวมกับค่ารักษาอื่นที่ค้างชำระในบิลเดียว)</p>}
        </div>
      )}
    </Modal>
  );
}
