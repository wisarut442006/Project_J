import QRCode from "qrcode";
import { badRequest, conflict, optNum, reqInt, route } from "@/lib/api";
import { queryOne } from "@/lib/db";
import { getInvoiceFor } from "@/lib/services/invoices";
import { promptPayKind, promptPayPayload } from "@/lib/promptpay";

/**
 * GET /api/invoices/:id/qr?discount= — PromptPay QR for the bill's net amount (subtotal − discount).
 * Returns the EMVCo payload and an SVG. Payment is NOT confirmed automatically (see lib/promptpay.ts):
 * staff check the transfer, then close the bill with POST /api/invoices/pay.
 */
export const GET = route<{ id: string }>(["RECEPTIONIST", "MANAGER"], async ({ user, params, url }) => {
  const inv = await getInvoiceFor(user, reqInt(params.id, "invoice_id"));
  if (inv.status !== "pending") throw conflict("บิลนี้ชำระแล้วหรือถูกยกเลิก");
  const discount = optNum(url.searchParams.get("discount")) ?? 0;
  if (discount < 0 || discount > Number(inv.subtotal)) throw badRequest("ส่วนลดไม่ถูกต้อง");
  const amount = Math.round((Number(inv.subtotal) - discount) * 100) / 100;
  if (amount <= 0) throw badRequest("ยอดชำระเป็น 0 ไม่ต้องใช้ QR");

  const clinic = await queryOne<{ name: string; promptpay_id: string | null }>(`SELECT name, promptpay_id FROM clinics`);
  if (!clinic?.promptpay_id)
    throw badRequest("คลินิกยังไม่ได้ตั้งค่าพร้อมเพย์ — ผู้จัดการตั้งได้ที่ ผู้ใช้งานและสิทธิ์ → ข้อมูลคลินิก", { code: "NO_PROMPTPAY" });
  const payload = promptPayPayload(clinic.promptpay_id, amount);
  const svg = await QRCode.toString(payload, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#0F172A", light: "#FFFFFF" } });
  const id = clinic.promptpay_id;
  return {
    amount,
    payload,
    svg,
    receiver: clinic.name,
    promptpay_kind: promptPayKind(id),
    promptpay_masked: id.length === 10 ? `${id.slice(0, 3)}-xxx-${id.slice(6)}` : `${"x".repeat(id.length - 4)}${id.slice(-4)}`,
  };
});
