import { join } from "node:path";
import PDFDocument from "pdfkit";
import { reqInt, route } from "@/lib/api";
import { queryOne } from "@/lib/db";
import { getInvoiceFor } from "@/lib/services/invoices";

const FONT = join(process.cwd(), "assets", "fonts", "Sarabun-Regular.ttf");
const FONT_BOLD = join(process.cwd(), "assets", "fonts", "Sarabun-Bold.ttf");
const TEAL = "#0D9488";
const SLATE900 = "#0F172A";
const SLATE600 = "#475569";

const baht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const thDate = (d: string | Date) =>
  new Date(d).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" });
const METHOD: Record<string, string> = { cash: "เงินสด", card: "บัตรเครดิต/เดบิต", transfer: "โอนเงิน", qr: "QR PromptPay" };

// GET /api/invoices/:id/pdf — download the receipt (paid) / invoice (pending) as PDF
export const GET = route<{ id: string }>(["RECEPTIONIST", "MANAGER", "OWNER"], async ({ user, params }) => {
  const inv = await getInvoiceFor(user, reqInt(params.id, "invoice_id"));
  const paid = inv.status === "paid";
  // the bill's clinic (Row-Level Security: the only row visible in this request)
  const clinic = await queryOne<{ name: string; address: string | null; phone: string | null; tax_id: string | null }>(
    `SELECT name, address, phone, tax_id FROM clinics`,
  );

  const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: inv.invoice_no } });
  doc.registerFont("th", FONT);
  doc.registerFont("th-bold", FONT_BOLD);
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  const L = 48;
  const R = doc.page.width - 48;
  const W = R - L;

  // header band
  doc.rect(0, 0, doc.page.width, 92).fill(TEAL);
  doc.fillColor("#FFFFFF").font("th-bold").fontSize(20).text(clinic?.name ?? "", L, 24, { width: W * 0.68, lineBreak: false, ellipsis: true });
  const contact = [clinic?.address, clinic?.phone && `โทร ${clinic.phone}`, clinic?.tax_id && `เลขผู้เสียภาษี ${clinic.tax_id}`].filter(Boolean).join(" · ");
  doc.font("th").fontSize(10).text(contact, L, 54, { width: W * 0.68, lineBreak: false, ellipsis: true });
  doc.font("th-bold").fontSize(16).text(paid ? "ใบเสร็จรับเงิน" : "ใบแจ้งค่าบริการ", L, 30, { width: W, align: "right" });
  doc.font("th").fontSize(9).text(paid ? "RECEIPT" : "INVOICE", L, 54, { width: W, align: "right" });

  // meta
  let y = 112;
  doc.fillColor(SLATE600).font("th").fontSize(10);
  doc.text("เลขที่", L, y).text("วันที่", L, y + 16).text("ลูกค้า", L, y + 32).text("สัตว์เลี้ยง", L, y + 48);
  doc.fillColor(SLATE900).font("th-bold");
  doc.text(inv.invoice_no, L + 70, y);
  doc.font("th").text(thDate(inv.paid_at ?? inv.created_at), L + 70, y + 16);
  doc.text(`${inv.owner_name} (${inv.hn}) · ${inv.owner_phone}`, L + 70, y + 32);
  doc.text(inv.pet_names.join(", ") || "-", L + 70, y + 48);
  if (paid) {
    doc.roundedRect(R - 90, y, 90, 26, 6).fill("#D1FAE5");
    doc.fillColor("#047857").font("th-bold").fontSize(12).text("ชำระแล้ว", R - 90, y + 5, { width: 90, align: "center" });
  }

  // table
  y += 80;
  const cols = { desc: L + 8, qty: L + W * 0.58, price: L + W * 0.7, amount: L + W * 0.84 };
  doc.rect(L, y, W, 24).fill("#F1F5F9");
  doc.fillColor(SLATE600).font("th-bold").fontSize(10);
  doc.text("รายการ", cols.desc, y + 6);
  doc.text("จำนวน", cols.qty, y + 6, { width: W * 0.1, align: "right" });
  doc.text("ราคา/หน่วย", cols.price, y + 6, { width: W * 0.13, align: "right" });
  doc.text("จำนวนเงิน", cols.amount, y + 6, { width: W * 0.16 - 8, align: "right" });
  y += 30;
  doc.font("th").fillColor(SLATE900);
  for (const it of inv.items) {
    if (y > doc.page.height - 160) {
      doc.addPage();
      y = 48;
    }
    doc.text(it.description, cols.desc, y, { width: W * 0.56, lineBreak: false, ellipsis: true });
    doc.text(String(Number(it.quantity)), cols.qty, y, { width: W * 0.1, align: "right" });
    doc.text(baht(Number(it.unit_price)), cols.price, y, { width: W * 0.13, align: "right" });
    doc.text(baht(Number(it.amount)), cols.amount, y, { width: W * 0.16 - 8, align: "right" });
    y += 20;
    doc.moveTo(L, y - 4).lineTo(R, y - 4).strokeColor("#E2E8F0").lineWidth(0.5).stroke();
  }

  // totals
  y += 8;
  const row = (label: string, value: string, bold = false) => {
    doc.font(bold ? "th-bold" : "th").fontSize(bold ? 13 : 10).fillColor(bold ? SLATE900 : SLATE600);
    doc.text(label, L + W * 0.55, y, { width: W * 0.25, align: "right" });
    doc.fillColor(SLATE900).text(value, cols.amount - 20, y, { width: W * 0.16 + 12, align: "right" });
    y += bold ? 22 : 16;
  };
  row("รวมเป็นเงิน", baht(Number(inv.subtotal)));
  if (Number(inv.discount) > 0) row("ส่วนลด", `-${baht(Number(inv.discount))}`);
  row("ยอดสุทธิ (บาท)", baht(Number(inv.total)), true);
  if (paid) {
    row(`รับชำระ (${METHOD[inv.payment_method ?? ""] ?? "-"})`, baht(Number(inv.paid_amount)));
    row("เงินทอน", baht(Number(inv.paid_amount) - Number(inv.total)));
  }

  // footer
  doc.fontSize(9).font("th").fillColor(SLATE600);
  doc.text(paid ? `ผู้รับเงิน: ${inv.received_by_name ?? "-"}` : "กรุณาชำระเงินที่เคาน์เตอร์การเงิน", L, doc.page.height - 100);
  doc.text("ขอบคุณที่ไว้วางใจให้เราดูแลสมาชิกในครอบครัวของคุณ", L, doc.page.height - 84);
  doc.end();

  const pdf = await done;
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${inv.invoice_no}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
});
