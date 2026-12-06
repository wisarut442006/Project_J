"use client";
import Link from "next/link";
import { useHasRole } from "@/components/auth";
import { BarChart } from "@/components/charts";
import { Icon } from "@/components/icons";
import { Badge, Card, Empty, Loading, PageHeader, Stat } from "@/components/ui";
import { APPT_STATUS, APPT_TYPE, SPECIES_EMOJI, VISIT_STATUS, baht, bkkDate, fmtDate, fmtTime, num, useApi } from "@/lib/client";

export default function DashboardPage() {
  const isManager = useHasRole("MANAGER");
  const today = bkkDate();
  const { data: s } = useApi<any>(isManager ? "/reports/dashboard" : "/reports/operations");
  const { data: queue } = useApi<any[]>("/visits/today");
  const { data: appts } = useApi<any[]>(`/appointments?from=${today}&to=${today}`);
  const { data: due } = useApi<any[]>("/vaccinations?view=due&days=7");
  const { data: stock } = useApi<any>(isManager ? "/reports/low-stock" : null);

  if (!s) return <Loading />;
  const activeQueue = (queue ?? []).filter((v) => ["WAITING", "IN_PROGRESS", "DISPENSING"].includes(v.status));
  const change = isManager && s.revenue_yesterday ? ((s.revenue_today - s.revenue_yesterday) / s.revenue_yesterday) * 100 : null;

  return (
    <>
      <PageHeader
        title="ภาพรวมคลินิก"
        subtitle={new Date().toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "full" })}
        actions={
          <>
            <Link href="/patients" className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-white px-4 text-sm font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">
              <Icon name="plus" size={16} /> ลงทะเบียน
            </Link>
            <Link href="/queue" className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-teal-600 px-4 text-sm font-medium text-white hover:bg-teal-700">
              <Icon name="queue" size={16} /> คิวตรวจวันนี้
            </Link>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon="paw" label="ผู้ป่วยวันนี้" value={num(s.cases_today)} hint={`เสร็จสิ้น ${s.completed} · กำลังตรวจ ${s.in_progress}`} />
        <Stat icon="queue" tone="amber" label="คิวที่รอตรวจ" value={num(s.waiting)} hint={`รอจ่ายยา/ชำระเงิน ${s.dispensing}`} />
        {isManager ? (
          <Stat
            icon="receipt"
            tone="violet"
            label="ยอดขายวันนี้ (บาท)"
            value={baht(s.revenue_today)}
            hint={change === null ? `เดือนนี้ ${baht(s.revenue_month)}` : `${change >= 0 ? "▲" : "▼"} ${Math.abs(change).toFixed(0)}% จากเมื่อวาน · เดือนนี้ ${baht(s.revenue_month)}`}
          />
        ) : (
          <Stat icon="receipt" tone="violet" label="บิลรอชำระ" value={num(s.pending_invoices)} hint="ที่เคาน์เตอร์การเงิน" />
        )}
        <Stat icon="home" tone="sky" label="ห้องพักฝากเลี้ยง" value={`${s.boarding_occupied}/${s.cages_total}`} hint={`ว่าง ${s.cages_total - s.boarding_occupied} ห้อง`} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {isManager && (
            <Card title="ยอดขาย 7 วันล่าสุด (บาท)" action={<Link href="/reports" className="text-sm font-medium text-teal-700 hover:underline">ดูรายงาน</Link>}>
              <BarChart
                highlightLast
                format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(0))}
                data={(s.revenue7d ?? []).map((d: any) => ({
                  label: new Date(d.date + "T00:00:00+07:00").toLocaleDateString("th-TH", { weekday: "short" }),
                  sub: fmtDate(d.date),
                  value: Number(d.revenue),
                }))}
              />
              <p className="mt-2 text-xs text-slate-500">แท่งสีส้ม = วันนี้ (ยังไม่ปิดยอด)</p>
            </Card>
          )}

          <Card title="คิวที่กำลังดำเนินการ" action={<Link href="/queue" className="text-sm font-medium text-teal-700 hover:underline">จัดการคิว</Link>} pad={false}>
            {!activeQueue.length ? (
              <Empty text="ไม่มีคิวค้าง" icon="queue" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {activeQueue.slice(0, 8).map((v) => (
                  <li key={v.visit_id} className="flex items-center gap-4 px-5 py-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-slate-100 font-bold tabular-nums text-slate-900">{v.queue_no}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-slate-900">
                        {SPECIES_EMOJI[v.species]} {v.pet_name} <span className="font-normal text-slate-500">· {v.owner_name}</span>
                      </p>
                      <p className="truncate text-sm text-slate-500">{v.chief_complaint ?? "-"}</p>
                    </div>
                    {v.priority === "urgent" && <Badge tone="rose">ด่วน</Badge>}
                    <Badge tone={VISIT_STATUS[v.status].tone}>{VISIT_STATUS[v.status].label}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="การแจ้งเตือน" action={<Icon name="bell" size={18} className="text-amber-500" />}>
            <ul className="space-y-3 text-sm">
              {s.appointments_unconfirmed > 0 && (
                <Alert href="/appointments" tone="amber" icon="calendar" text={`นัดหมายรอยืนยัน ${s.appointments_unconfirmed} รายการ`} />
              )}
              {s.vaccines_due > 0 && <Alert href="/vaccines" tone="amber" icon="syringe" text={`วัคซีนครบกำหนด/เลยกำหนดใน 7 วัน ${s.vaccines_due} รายการ`} />}
              {isManager && s.low_stock > 0 && <Alert href="/reports" tone="rose" icon="pill" text={`ยาใกล้หมดสต็อก ${s.low_stock} รายการ`} />}
              {isManager && s.expiring_lots > 0 && <Alert href="/inventory" tone="rose" icon="alert" text={`ล็อตยาใกล้หมดอายุ/หมดอายุ (60 วัน) ${s.expiring_lots} ล็อต`} />}
              {s.pending_invoices > 0 && <Alert href="/billing" tone="violet" icon="receipt" text={`บิลรอชำระ ${s.pending_invoices} รายการ${isManager ? ` (${baht(s.pending_amount)} บาท)` : ""}`} />}
            </ul>
            {isManager && stock?.low_stock?.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">ยาใกล้หมด</p>
                {stock.low_stock.slice(0, 4).map((m: any) => (
                  <div key={m.medicine_id} className="flex justify-between py-1 text-sm">
                    <span className="truncate text-slate-700">{m.name}</span>
                    <span className="shrink-0 tabular-nums text-rose-600">
                      {m.total_qty}/{m.reorder_level} {m.unit}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title={`นัดหมายวันนี้ (${appts?.length ?? 0})`} pad={false}>
            {!appts?.length ? (
              <Empty text="ไม่มีนัดหมาย" icon="calendar" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {appts.map((a) => (
                  <li key={a.appointment_id} className="flex items-center gap-3 px-5 py-3 text-sm">
                    <span className="w-12 shrink-0 font-semibold tabular-nums text-teal-700">{fmtTime(a.appointment_at)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-slate-900">{a.pet_name}</p>
                      <p className="truncate text-xs text-slate-500">{APPT_TYPE[a.type]} · {a.doctor_name ?? "ไม่ระบุแพทย์"}</p>
                    </div>
                    <Badge tone={APPT_STATUS[a.status].tone}>{APPT_STATUS[a.status].label}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {!!due?.length && (
            <Card title="วัคซีนที่ต้องติดตาม" pad={false}>
              <ul className="divide-y divide-slate-100">
                {due.slice(0, 5).map((v) => (
                  <li key={v.vaccine_record_id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{v.pet_name}</p>
                      <p className="truncate text-xs text-slate-500">{v.vaccine_name}</p>
                    </div>
                    <Badge tone={v.days_left < 0 ? "rose" : "amber"}>{v.days_left < 0 ? `เลย ${-v.days_left} วัน` : v.days_left === 0 ? "วันนี้" : `อีก ${v.days_left} วัน`}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function Alert({ href, text, icon, tone }: { href: string; text: string; icon: string; tone: "amber" | "rose" | "violet" }) {
  const c = { amber: "bg-amber-50 text-amber-700", rose: "bg-rose-50 text-rose-700", violet: "bg-violet-50 text-violet-700" }[tone];
  return (
    <li>
      <Link href={href} className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 ${c} hover:brightness-95`}>
        <Icon name={icon} size={18} className="shrink-0" />
        <span className="flex-1">{text}</span>
        <Icon name="chevronRight" size={16} />
      </Link>
    </li>
  );
}
