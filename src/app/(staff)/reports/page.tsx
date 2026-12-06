"use client";
import { useState } from "react";
import { BarChart, HBars } from "@/components/charts";
import { Badge, Card, Empty, Input, Loading, PageHeader, Stat, Table, Td } from "@/components/ui";
import { baht, bkkDate, fmtDate, ITEM_TYPE, num, PAY_METHOD, SPECIES_LABEL, useApi } from "@/lib/client";

export default function ReportsPage() {
  const [from, setFrom] = useState(bkkDate(-29));
  const [to, setTo] = useState(bkkDate());
  const { data: r } = useApi<any>(`/reports/revenue?from=${from}&to=${to}`);
  const { data: stock } = useApi<any>("/reports/low-stock?days=90");
  const [showTable, setShowTable] = useState(false);

  return (
    <>
      <PageHeader
        title="รายงาน"
        subtitle="สรุปรายได้ สถิติการให้บริการ และแจ้งเตือนยาใกล้หมด/หมดอายุ"
        actions={
          <div className="flex items-center gap-2 text-sm">
            <Input type="date" className="w-40" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
            <span>–</span>
            <Input type="date" className="w-40" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </div>
        }
      />
      {!r ? <Loading /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat icon="receipt" label="รายได้รวม (บาท)" value={baht(r.revenue)} hint={`${fmtDate(r.from)} – ${fmtDate(r.to)}`} />
            <Stat icon="check" tone="sky" label="จำนวนบิล" value={num(r.bills)} />
            <Stat icon="chart" tone="violet" label="เฉลี่ยต่อบิล (บาท)" value={baht(r.avg_bill)} />
            <Stat icon="paw" tone="amber" label="จำนวนเคสตรวจ" value={num(r.species.reduce((s: number, x: any) => s + x.visits, 0))} />
          </div>

          <Card className="mt-6" title="รายได้รายวัน (บาท)" action={<button onClick={() => setShowTable(!showTable)} className="text-sm font-medium text-teal-700 hover:underline">{showTable ? "ดูกราฟ" : "ดูเป็นตาราง"}</button>}>
            {showTable ? (
              <div className="max-h-80 overflow-y-auto">
                <Table head={["วันที่", "จำนวนบิล", "รายได้"]}>
                  {r.daily.map((d: any) => <tr key={d.date}><Td>{fmtDate(d.date)}</Td><Td className="tabular-nums">{d.bills}</Td><Td className="tabular-nums text-slate-900">{baht(d.revenue)}</Td></tr>)}
                </Table>
              </div>
            ) : (
              <BarChart
                height={220}
                format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(0))}
                data={r.daily.map((d: any) => ({ label: String(Number(d.date.slice(8))), sub: `${fmtDate(d.date)} · ${d.bills} บิล`, value: Number(d.revenue) }))}
              />
            )}
          </Card>

          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            <Card title="รายได้ตามประเภทรายการ">
              {r.by_type.length ? <HBars format={(v) => baht(v)} data={r.by_type.map((t: any) => ({ label: ITEM_TYPE[t.item_type], value: Number(t.amount) }))} /> : <Empty />}
            </Card>
            <Card title="ช่องทางการชำระเงิน">
              {r.by_method.length ? <HBars format={(v) => baht(v)} data={r.by_method.map((t: any) => ({ label: `${PAY_METHOD[t.payment_method]} (${t.bills} บิล)`, value: Number(t.amount) }))} /> : <Empty />}
            </Card>
            <Card title="จำนวนเคสตามชนิดสัตว์">
              {r.species.length ? <HBars format={(v) => `${v} เคส`} data={r.species.map((t: any) => ({ label: SPECIES_LABEL[t.species] ?? t.species, value: t.visits }))} /> : <Empty />}
            </Card>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Card title="ยา/วัคซีนขายดี" pad={false}>
              {!r.top_medicines.length ? <Empty /> : (
                <Table head={["รายการ", "จำนวน", "ยอดขาย"]}>
                  {r.top_medicines.map((m: any) => <tr key={m.name}><Td className="text-slate-900">{m.name}</Td><Td className="tabular-nums">{num(m.qty)}</Td><Td className="tabular-nums text-slate-900">{baht(m.amount)}</Td></tr>)}
                </Table>
              )}
            </Card>
            <Card title="จำนวนเคสตามสัตวแพทย์" pad={false}>
              {!r.vets.length ? <Empty /> : (
                <Table head={["สัตวแพทย์", "จำนวนเคส"]}>
                  {r.vets.map((v: any) => <tr key={v.full_name}><Td className="text-slate-900">{v.full_name}</Td><Td className="tabular-nums">{v.cases}</Td></tr>)}
                </Table>
              )}
            </Card>
          </div>
        </>
      )}

      <h2 className="mb-3 mt-10 text-lg font-semibold">แจ้งเตือนคลังยา</h2>
      {!stock ? <Loading /> : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title={`ยาใกล้หมดสต็อก (${stock.low_stock.length})`} pad={false}>
            {!stock.low_stock.length ? <Empty text="สต็อกเพียงพอทุกรายการ" icon="pill" /> : (
              <Table head={["รายการ", "คงเหลือ", "จุดสั่งซื้อ", ""]}>
                {stock.low_stock.map((m: any) => (
                  <tr key={m.medicine_id}>
                    <Td className="text-slate-900">{m.name}<span className="block font-mono text-xs text-slate-500">{m.code}</span></Td>
                    <Td className="tabular-nums font-semibold text-rose-600">{m.total_qty} {m.unit}</Td>
                    <Td className="tabular-nums">{m.reorder_level}</Td>
                    <Td>{m.total_qty === 0 ? <Badge tone="rose">หมด</Badge> : <Badge tone="amber">ใกล้หมด</Badge>}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <Card title={`ล็อตหมดอายุ/ใกล้หมดอายุใน 90 วัน (${stock.expiring.length})`} pad={false}>
            {!stock.expiring.length ? <Empty text="ไม่มีล็อตใกล้หมดอายุ" icon="box" /> : (
              <Table head={["รายการ / Lot", "หมดอายุ", "คงเหลือ", "มูลค่าทุน"]}>
                {stock.expiring.map((l: any) => (
                  <tr key={l.lot_id}>
                    <Td className="text-slate-900">{l.name}<span className="block font-mono text-xs text-slate-500">{l.lot_number}</span></Td>
                    <Td>{fmtDate(l.exp_date)} <Badge tone={l.days_left <= 0 ? "rose" : "amber"}>{l.days_left <= 0 ? "หมดอายุแล้ว" : `${l.days_left} วัน`}</Badge></Td>
                    <Td className="tabular-nums">{l.qty_remaining} {l.unit}</Td>
                    <Td className="tabular-nums">{baht(l.value_at_risk)}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
