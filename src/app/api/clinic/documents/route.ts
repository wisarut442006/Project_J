import { createHash } from "node:crypto";
import { badRequest, oneOf, route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";

const MAX_BYTES = 5 * 1024 * 1024;
// accepted by content, not by the file name: PDF / JPEG / PNG magic bytes
function sniff(b: Buffer): string | null {
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  return null;
}

// GET /api/clinic/documents — staff: every uploaded licence file (metadata only)
export const GET = route(
  ["MANAGER"],
  async () => query(`SELECT doc_id, kind, filename, mime, size_bytes, sha256, uploaded_at FROM clinic_documents ORDER BY doc_id DESC`),
  { inactiveClinic: true },
);

// POST /api/clinic/documents — Manager: upload a licence scan (multipart: kind=SS3|SS4|VET_LICENSE, file)
export const POST = route(
  ["MANAGER"],
  async ({ req, user }) => {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw badRequest("ต้องส่งเป็น multipart/form-data");
    }
    const kind = oneOf(form.get("kind"), ["SS3", "SS4", "VET_LICENSE"] as const, "ประเภทเอกสาร");
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw badRequest("กรุณาเลือกไฟล์");
    if (file.size > MAX_BYTES) throw badRequest("ไฟล์ต้องมีขนาดไม่เกิน 5 MB");
    const data = Buffer.from(await file.arrayBuffer());
    const mime = sniff(data);
    if (!mime) throw badRequest("รองรับเฉพาะไฟล์ PDF, JPG หรือ PNG");
    const name = file.name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 200) || "document";
    return queryOne(
      `INSERT INTO clinic_documents (kind, filename, mime, size_bytes, sha256, data, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING doc_id, kind, filename, mime, size_bytes, uploaded_at`,
      [kind, name, mime, data.length, createHash("sha256").update(data).digest("hex"), data, user.userId],
    );
  },
  { status: 201, inactiveClinic: true },
);
