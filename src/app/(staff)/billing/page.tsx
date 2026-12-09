"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useDeferredValue, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { PetPicker } from "@/components/PetPicker";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, SearchInput, Select, Table, Tabs, Td, cx, useToast } from "@/components/ui";
import { api, baht, bkkDate, fmtDateTime, ITEM_TYPE, PAY_METHOD, useApi } from "@/lib/client";

export default function BillingPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Billing />
    </Suspense>
  );
}

function Billing() {
  const sp = useSearchParams();
  const [tab, setTab] = useState<"pending" | "history">("pending");
  const pending = useApi<any[]>("/invoices/pending");
  const [selId, setSelId] = useState<number | null>(sp.get("invoice") ? Number(sp.get("invoice")) : null);
  const [sale, setSale] = useState(false);
  const sel = selId ?? pending.data?.[0]?.invoice_id ?? null;

  return (
    <>
      <PageHeader
        title="คิดเงินและออกใบเสร็จ (POS)"
        subtitle="ค่าตรวจ ค่าหัตถการ ค่ายา และค่าฝากเลี้ยงของเจ้าของเดียวกันรวมเป็นบิลเดียว"
        actions={<Button variant="secondary" icon="plus" onClick={() => setSale(true)}>ขายยา/สินค้าหน้าร้าน</Button>}
      />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ value: "pending", label: `รอชำระ (${pending.data?.length ?? 0})` }, { value: "history", label: "ประวัติใบเสร็จ" }]} /></div>
      {tab === "pending" ? (
        <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
          <Card pad={false} className="h-fit">
            {!pending.data ? <Loading /> : !pending.data.length ? <Empty text="ไม่มีบิลรอชำระ" icon="receipt" /> : (
              <ul className="divide-y divide-slate-100">
                {pending.data.map((i) => (
                  <li key={i.invoice_id}>
                    <button onClick={() => setSelId(i.invoice_id)} className={cx("flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50", sel === i.invoice_id && "bg-teal-50")}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-slate-900">{i.owner_name}</p>
                        <p className="truncate text-xs text-slate-500">{i.invoice_no} · {i.pet_names.join(", ") || "หน้าร้าน"}</p>
                      </div>
                      <span className="font-semibold tabular-nums text-slate-900">{baht(i.total)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {sel ? <InvoicePanel key={sel} id={sel} onPaid={() => { setSelId(sel); pending.reload(); }} /> : <Card><Empty text="เลือกบิลเพื่อชำระเงิน" icon="receipt" /></Card>}
        </div>
      ) : (
        <History />
      )}
      <SaleModal open={sale} onClose={() => setSale(false)} onDone={(id) => { setSale(false); pending.reload(); setSelId(id); setTab("pending"); }} />
    </>
  );
}

function InvoicePanel({ id, onPaid }: { id: number; onPaid: () => void }) {
  const toast = useToast();
  const { data: inv, error, reload } = useApi<any>(`/invoices/${id}`);
  const { data: services } = useApi<any[]>("/services");
  const { data: meds } = useApi<any[]>("/medicines");
  const [method, setMethod] = useState("cash");
  const [discount, setDiscount] = useState("");
  const [received, setReceived] = useState("");
  const [add, setAdd] = useState({ kind: "service", ref: "", qty: "1", desc: "", price: "" });
  const [busy, setBusy] = useState(false);
  const [paid, setPaid] = useState<any>(null);
  const [printing, setPrinting] = useState(false);

  if (error) return <ErrorBox error={error} />;
  if (!inv) return <Loading />;
  const total = Math.max(0, inv.subtotal - (Number(discount) || 0));
  const change = (Number(received) || 0) - total;

  async function addItem() {
    try {
      const body = add.kind === "service" ? { service_id: Number(add.ref), quantity: Number(add.qty) } : add.kind === "medicine" ? { medicine_id: Number(add.ref), quantity: Number(add.qty) } : { description: add.desc, unit_price: Number(add.price), quantity: Number(add.qty) };
      await api(`/invoices/${id}/items`, { body });
      setAdd({ ...add, ref: "", qty: "1", desc: "", price: "" });
      reload();
      onPaid();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  async function removeItem(itemId: number) {
    try {
      await api(`/invoices/${id}/items?item_id=${itemId}`, { method: "DELETE" });
      reload();
      onPaid();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  async function pay() {
    setBusy(true);
    try {
      const r = await api("/invoices/pay", { body: { invoice_id: id, payment_method: method, discount: Number(discount) || 0, paid_amount: method === "cash" ? Number(received) || total : total } });
      setPaid(r);
      setPrinting(true); // receipt print dialog pops up right away — no tab switching
      toast(`รับชำระ ${baht(r.total)} บาท เรียบร้อย`);
      reload();
      onPaid();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }

  const isPending = inv.status === "pending";
  return (
    <Card pad={false}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-5">
        <div>
          <p className="text-xs text-slate-500">{isPending ? "ใบแจ้งค่าบริการ" : "ใบเสร็จรับเงิน"} · {inv.invoice_no}</p>
          <h2 className="text-xl font-bold text-slate-900">{inv.owner_name}</h2>
          <p className="text-sm text-slate-500">{inv.hn} · {inv.owner_phone}{inv.pet_names.length ? ` · ${inv.pet_names.join(", ")}` : ""}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={isPending ? "amber" : "emerald"}>{isPending ? "รอชำระ" : "ชำระแล้ว"}</Badge>
          {!isPending && <Button size="sm" variant="secondary" icon="printer" onClick={() => setPrinting(true)}>พิมพ์ใบเสร็จ</Button>}
          <a href={`/api/invoices/${id}/pdf`} target="_blank" className="inline-flex h-8 items-center gap-1 rounded-lg px-3 text-sm text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><Icon name="download" size={16} /> PDF</a>
        </div>
      </div>
      <Table head={["รายการ", "ประเภท", "จำนวน", "ราคา/หน่วย", "จำนวนเงิน", ""]}>
        {inv.items.map((it: any) => (
          <tr key={it.item_id}>
            <Td className="text-slate-900">{it.description}</Td>
            <Td><Badge tone={it.item_type === "boarding" ? "sky" : it.item_type === "exam" ? "teal" : it.item_type === "vaccine" ? "violet" : "slate"}>{ITEM_TYPE[it.item_type]}</Badge></Td>
            <Td className="tabular-nums">{Number(it.quantity)}</Td>
            <Td className="tabular-nums">{baht(it.unit_price)}</Td>
            <Td className="tabular-nums font-medium text-slate-900">{baht(it.amount)}</Td>
            <Td>{isPending && !it.medicine_id && !it.boarding_id && <button onClick={() => removeItem(it.item_id)} className="text-slate-400 hover:text-rose-600" aria-label="ลบ"><Icon name="trash" size={16} /></button>}</Td>
          </tr>
        ))}
      </Table>

      {isPending && (
        <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 bg-slate-50/60 p-4">
          <Field label="เพิ่มรายการ">
            <Select value={add.kind} onChange={(e) => setAdd({ ...add, kind: e.target.value, ref: "" })} className="w-32">
              <option value="service">บริการ</option><option value="medicine">ยา/สินค้า</option><option value="other">อื่น ๆ</option>
            </Select>
          </Field>
          {add.kind === "other" ? (
            <>
              <Field label="รายละเอียด" className="min-w-48 flex-1"><Input value={add.desc} onChange={(e) => setAdd({ ...add, desc: e.target.value })} /></Field>
              <Field label="ราคา"><Input type="number" className="w-28" value={add.price} onChange={(e) => setAdd({ ...add, price: e.target.value })} /></Field>
            </>
          ) : (
            <Field label={add.kind === "service" ? "บริการ" : "ยา (ตัดสต็อก FEFO)"} className="min-w-56 flex-1">
              <Select value={add.ref} onChange={(e) => setAdd({ ...add, ref: e.target.value })}>
                <option value="">— เลือก —</option>
                {add.kind === "service"
                  ? services?.map((s) => <option key={s.service_id} value={s.service_id}>{s.name} ({baht(s.price)})</option>)
                  : meds?.filter((m) => m.is_active).map((m) => <option key={m.medicine_id} value={m.medicine_id} disabled={!m.total_qty}>{m.name} — {baht(m.unit_price)}/{m.unit} (คงเหลือ {m.total_qty})</option>)}
              </Select>
            </Field>
          )}
          <Field label="จำนวน"><Input type="number" min={1} className="w-20" value={add.qty} onChange={(e) => setAdd({ ...add, qty: e.target.value })} /></Field>
          <Button variant="secondary" icon="plus" onClick={addItem} disabled={add.kind === "other" ? !add.desc || !add.price : !add.ref}>เพิ่ม</Button>
        </div>
      )}

      <div className="grid gap-6 border-t border-slate-100 p-5 md:grid-cols-2">
        <div className="space-y-4">
          {isPending ? (
            <>
              <Field label="วิธีชำระเงิน">
                <div className="grid grid-cols-4 gap-2">
                  {Object.entries(PAY_METHOD).map(([k, v]) => (
                    <button key={k} onClick={() => setMethod(k)} className={cx("rounded-lg px-2 py-2 text-sm ring-1", method === k ? "bg-teal-600 text-white ring-teal-600" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}>{v}</button>
                  ))}
                </div>
              </Field>
              {method === "qr" && <PromptPayQr invoiceId={id} discount={Number(discount) || 0} />}
              <div className="grid grid-cols-2 gap-3">
                <Field label="ส่วนลด (บาท)"><Input type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
                {method === "cash" && <Field label="รับเงินมา (บาท)"><Input type="number" min={0} value={received} onChange={(e) => setReceived(e.target.value)} placeholder={total.toFixed(2)} /></Field>}
              </div>
            </>
          ) : (
            <div className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800 ring-1 ring-emerald-200">
              <p className="font-semibold">ชำระแล้ว {fmtDateTime(inv.paid_at)}</p>
              <p>วิธีชำระ: {PAY_METHOD[inv.payment_method]} · รับเงิน {baht(inv.paid_amount)} · ผู้รับเงิน {inv.received_by_name}</p>
              {paid && paid.change > 0 && <p className="mt-1 text-lg font-bold">เงินทอน {baht(paid.change)} บาท</p>}
            </div>
          )}
        </div>
        <div className="space-y-1.5 text-sm">
          <div className="flex justify-between"><span>รวมเป็นเงิน</span><span className="tabular-nums text-slate-900">{baht(inv.subtotal)}</span></div>
          <div className="flex justify-between"><span>ส่วนลด</span><span className="tabular-nums text-slate-900">-{baht(isPending ? Number(discount) || 0 : inv.discount)}</span></div>
          <div className="flex items-baseline justify-between border-t border-slate-200 pt-2"><span className="font-medium text-slate-700">ยอดสุทธิ</span><span className="text-3xl font-bold tabular-nums text-teal-700">{baht(isPending ? total : inv.total)}</span></div>
          {isPending && method === "cash" && received && <div className={cx("flex justify-between", change < 0 ? "text-rose-600" : "text-slate-900")}><span>เงินทอน</span><span className="tabular-nums font-semibold">{change < 0 ? "เงินไม่พอ" : baht(change)}</span></div>}
          {isPending && (
            <Button className="mt-3 w-full" size="md" loading={busy} disabled={!inv.items.length || (method === "cash" && !!received && change < 0)} onClick={pay} icon="check">
              {method === "qr" || method === "transfer" ? "ยืนยันว่าเงินเข้าแล้ว และปิดบิล" : "รับชำระเงินและปิดบิล"}
            </Button>
          )}
        </div>
      </div>
      <ReceiptPrintModal invoiceId={printing ? id : null} onClose={() => setPrinting(false)} />
    </Card>
  );
}

/**
 * Receipt in a popup that opens the browser's print dialog by itself (the PDF is loaded into an
 * iframe on this page, so staff never leave the billing screen).
 */
function ReceiptPrintModal({ invoiceId, onClose }: { invoiceId: number | null; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const printNow = () => {
    try {
      frame.current?.contentWindow?.focus();
      frame.current?.contentWindow?.print();
    } catch {
      window.open(`/api/invoices/${invoiceId}/pdf`, "_blank");
    }
  };
  return (
    <Modal
      open={invoiceId !== null}
      onClose={onClose}
      wide
      title="พิมพ์ใบเสร็จรับเงิน"
      footer={<><Button variant="secondary" onClick={onClose}>ปิด</Button><Button icon="printer" onClick={printNow}>พิมพ์อีกครั้ง</Button></>}
    >
      {invoiceId !== null && (
        <iframe
          ref={frame}
          src={`/api/invoices/${invoiceId}/pdf#view=FitH`}
          title="ใบเสร็จรับเงิน"
          className="h-[65vh] w-full rounded-lg ring-1 ring-slate-200"
          // the PDF viewer needs a moment after load before it can print
          onLoad={() => setTimeout(printNow, 600)}
        />
      )}
    </Modal>
  );
}

/** PromptPay QR with the bill's net amount. Scanning pays; it does not notify this system. */
function PromptPayQr({ invoiceId, discount }: { invoiceId: number; discount: number }) {
  const d = useDeferredValue(discount);
  const { data, error } = useApi<any>(`/invoices/${invoiceId}/qr?discount=${d}`);
  if (error) return <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 ring-1 ring-amber-200">{error}</div>;
  if (!data) return <Loading />;
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl bg-white p-4 text-center ring-1 ring-slate-200">
      <div className="w-52 overflow-hidden rounded-lg ring-1 ring-slate-200 [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: data.svg }} />
      <div className="w-full space-y-1 text-sm">
        <p className="font-semibold text-[#113566]">Thai QR Payment · พร้อมเพย์</p>
        <p className="text-slate-600">ผู้รับ: <span className="text-slate-900">{data.receiver}</span></p>
        <p className="text-slate-600">พร้อมเพย์: <span className="font-mono text-slate-900">{data.promptpay_masked}</span></p>
        <p className="text-2xl font-bold tabular-nums text-teal-700">{baht(data.amount)} บาท</p>
        <p className="text-xs text-amber-700">ระบบไม่ได้รับแจ้งเมื่อเงินเข้าโดยอัตโนมัติ — ตรวจยอดในแอปธนาคาร/สลิปก่อนกดปิดบิล</p>
      </div>
    </div>
  );
}

function History() {
  const [q, setQ] = useState("");
  const [printId, setPrintId] = useState<number | null>(null);
  const [from, setFrom] = useState(bkkDate(-30));
  const [to, setTo] = useState(bkkDate());
  const { data } = useApi<any[]>(`/invoices?status=paid&from=${from}&to=${to}&q=${encodeURIComponent(q)}`);
  return (
    <Card pad={false}>
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
        <div className="w-64"><SearchInput value={q} onChange={setQ} placeholder="เลขที่บิล / ชื่อ / HN" /></div>
        <Input type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        <span>–</span>
        <Input type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
        {data && <span className="ml-auto text-sm text-slate-600">{data.length} บิล · รวม <b className="text-slate-900">{baht(data.reduce((s, i) => s + Number(i.total), 0))}</b> บาท</span>}
      </div>
      {!data ? <Loading /> : !data.length ? <Empty icon="receipt" /> : (
        <Table head={["เลขที่", "วันที่ชำระ", "ลูกค้า", "วิธีชำระ", "ยอดสุทธิ", "ผู้รับเงิน", ""]}>
          {data.map((i) => (
            <tr key={i.invoice_id} className="hover:bg-slate-50">
              <Td className="font-mono text-xs">{i.invoice_no}</Td>
              <Td>{fmtDateTime(i.paid_at)}</Td>
              <Td className="text-slate-900">{i.owner_name}<span className="block text-xs text-slate-500">{i.hn}</span></Td>
              <Td>{PAY_METHOD[i.payment_method]}</Td>
              <Td className="font-medium tabular-nums text-slate-900">{baht(i.total)}</Td>
              <Td>{i.received_by_name}</Td>
              <Td>
                <div className="flex items-center gap-3">
                  <button onClick={() => setPrintId(i.invoice_id)} className="inline-flex items-center gap-1 text-sm text-teal-700 hover:underline"><Icon name="printer" size={14} /> พิมพ์</button>
                  <a href={`/api/invoices/${i.invoice_id}/pdf`} target="_blank" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:underline"><Icon name="download" size={14} /> PDF</a>
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      )}
      <ReceiptPrintModal invoiceId={printId} onClose={() => setPrintId(null)} />
    </Card>
  );
}

function SaleModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (invoiceId: number) => void }) {
  const [pet, setPet] = useState<any>(null);
  const { data: meds } = useApi<any[]>(open ? "/medicines" : null);
  const [items, setItems] = useState([{ medicine_id: "", quantity: "1" }]);
  const [err, setErr] = useState<string | null>(null);
  async function go() {
    if (!pet) return setErr("เลือกลูกค้า (ค้นจากชื่อสัตว์/เจ้าของ)");
    try {
      const r = await api("/stock-lots/dispense", { body: { owner_id: pet.owner_id, items: items.filter((i) => i.medicine_id).map((i) => ({ medicine_id: Number(i.medicine_id), quantity: Number(i.quantity) })) } });
      setPet(null);
      setItems([{ medicine_id: "", quantity: "1" }]);
      setErr(null);
      onDone(r.invoice_id);
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="ขายยา/สินค้าหน้าร้าน" footer={<><Button variant="secondary" onClick={onClose}>ยกเลิก</Button><Button onClick={go}>ลงบิล</Button></>}>
      <div className="space-y-3">
        <ErrorBox error={err} />
        <Field label="ลูกค้า (ค้นหาจากสัตว์เลี้ยง/เจ้าของ)"><PetPicker value={pet} onChange={setPet} /></Field>
        {items.map((it, i) => (
          <div key={i} className="flex gap-2">
            <Select value={it.medicine_id} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, medicine_id: e.target.value } : x)))}>
              <option value="">— เลือกสินค้า —</option>
              {meds?.filter((m) => m.is_active).map((m) => <option key={m.medicine_id} value={m.medicine_id} disabled={!m.total_qty}>{m.name} — {baht(m.unit_price)} (คงเหลือ {m.total_qty})</option>)}
            </Select>
            <Input type="number" min={1} className="w-24" value={it.quantity} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
          </div>
        ))}
        <Button size="sm" variant="ghost" icon="plus" onClick={() => setItems([...items, { medicine_id: "", quantity: "1" }])}>เพิ่มรายการ</Button>
      </div>
    </Modal>
  );
}
