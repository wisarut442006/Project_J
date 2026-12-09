import { badRequest, body, optStr, reqPhone, reqStr, route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";
import { normalizePromptPayId } from "@/lib/promptpay";

// GET /api/clinic — staff: own clinic profile, latest licence check and uploaded documents (works before activation)
export const GET = route(
  ["RECEPTIONIST", "VET", "MANAGER"],
  async () => {
    const clinic = await queryOne(`SELECT * FROM clinics`); // RLS: only this clinic's row
    const check = await queryOne(
      `SELECT check_id, extraction, result, passed, checked_at FROM clinic_license_checks ORDER BY check_id DESC LIMIT 1`,
    );
    const documents = await query(
      `SELECT DISTINCT ON (kind) doc_id, kind, filename, mime, size_bytes, uploaded_at
         FROM clinic_documents ORDER BY kind, doc_id DESC`,
    );
    return { clinic, license_check: check, documents };
  },
  { inactiveClinic: true },
);

// PATCH /api/clinic — Manager: contact details + PromptPay. Name / type come from the verified licence.
export const PATCH = route(
  ["MANAGER"],
  async ({ req }) => {
    const b = await body(req);
    const pp = optStr(b.promptpay_id);
    const promptpay = pp ? normalizePromptPayId(pp) : null;
    if (pp && !promptpay) throw badRequest("พร้อมเพย์ต้องเป็นเบอร์มือถือ 10 หลัก, เลขบัตรประชาชน/เลขผู้เสียภาษี 13 หลัก หรือ e-Wallet 15 หลัก");
    const taxId = optStr(b.tax_id);
    if (taxId && !/^\d{13}$/.test(taxId.replace(/\D/g, ""))) throw badRequest("เลขประจำตัวผู้เสียภาษีต้องมี 13 หลัก");
    return queryOne(
      `UPDATE clinics SET phone = $1, address = $2, province = $3, tax_id = $4, promptpay_id = $5 RETURNING *`,
      [reqPhone(b.phone), reqStr(b.address, "ที่อยู่"), reqStr(b.province, "จังหวัด"), taxId?.replace(/\D/g, "") ?? null, promptpay],
    );
  },
  { inactiveClinic: true },
);
