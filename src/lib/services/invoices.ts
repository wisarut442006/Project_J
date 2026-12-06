import "server-only";
import { ApiError } from "../api";
import type { AuthUser } from "../auth";
import { queryOne } from "../db";
import { INVOICE_DETAIL_SQL } from "./billing";

export type InvoiceDetail = {
  invoice_id: number;
  invoice_no: string;
  owner_id: number;
  status: string;
  subtotal: number;
  discount: number;
  total: number;
  payment_method: string | null;
  paid_amount: number | null;
  paid_at: string | null;
  created_at: string;
  owner_name: string;
  owner_phone: string;
  owner_address: string | null;
  hn: string;
  received_by_name: string | null;
  pet_names: string[];
  items: { item_id: number; item_type: string; description: string; quantity: number; unit_price: number; amount: number; medicine_id: number | null }[];
};

export async function getInvoiceFor(user: AuthUser, id: number): Promise<InvoiceDetail> {
  const inv = await queryOne<InvoiceDetail>(`${INVOICE_DETAIL_SQL} WHERE i.invoice_id = $1`, [id]);
  if (!inv) throw new ApiError(404, "ไม่พบใบแจ้งหนี้");
  const staff = user.roles.some((r) => r === "RECEPTIONIST" || r === "MANAGER");
  if (!staff && !(user.roles.includes("OWNER") && user.ownerId === inv.owner_id)) throw new ApiError(403, "ไม่มีสิทธิ์เข้าถึงใบเสร็จนี้");
  return inv;
}
