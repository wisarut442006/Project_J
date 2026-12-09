import { badRequest, body, notFound, oneOf, optStr, reqDate, reqInt, route } from "@/lib/api";
import { queryOne } from "@/lib/db";
import { MEDICAL_CATEGORIES } from "@/lib/services/medicalMedia";
import { storage } from "@/lib/storage";

type P = { id: string };

/**
 * GET /api/medical-files/:id?variant=thumb — staff: the file bytes (own clinic only, via RLS).
 * Never cached by shared caches; DICOM is offered as a download (browsers cannot display it).
 */
export const GET = route<P>(["RECEPTIONIST", "VET", "NURSE", "MANAGER"], async ({ params, url }) => {
  const f = await queryOne<{ storage_key: string; thumb_key: string | null; mime: string; original_name: string | null; file_id: number }>(
    `SELECT file_id, storage_key, thumb_key, mime, original_name FROM medical_files WHERE file_id = $1 AND deleted_at IS NULL`,
    [reqInt(params.id, "file_id")],
  );
  if (!f) throw notFound("ไม่พบไฟล์");
  const thumb = url.searchParams.get("variant") === "thumb" && f.thumb_key;
  const data = await storage().get(thumb ? f.thumb_key! : f.storage_key);
  if (!data) throw notFound("ไม่พบไฟล์ในที่จัดเก็บ");
  const name = f.original_name ?? `medical-${f.file_id}`;
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": thumb ? "image/webp" : f.mime,
      "Content-Disposition": `${f.mime === "application/dicom" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, max-age=3600", // immutable object; private = browser only
      "X-Content-Type-Options": "nosniff",
    },
  });
});

/** PATCH /api/medical-files/:id — nurse / vet / manager: fix category, label, caption, date */
export const PATCH = route<P>(["VET", "NURSE", "MANAGER"], async ({ req, params }) => {
  const b = await body(req);
  const row = await queryOne(
    `UPDATE medical_files SET category = $2, label = $3, caption = $4, taken_at = $5
      WHERE file_id = $1 AND deleted_at IS NULL
      RETURNING file_id, category, label, caption, taken_at`,
    [reqInt(params.id, "file_id"), oneOf(b.category, MEDICAL_CATEGORIES, "หมวด"), optStr(b.label)?.slice(0, 100) ?? null, optStr(b.caption),
     reqDate(b.taken_at, "วันที่ถ่าย")],
  );
  if (!row) throw notFound("ไม่พบไฟล์");
  return row;
});

/**
 * DELETE /api/medical-files/:id — vet / manager: hide from the record (soft delete, reason required).
 * The row and the stored object stay: it is part of the medical record.
 */
export const DELETE = route<P>(["VET", "MANAGER"], async ({ req, params, user }) => {
  const b = await body(req).catch(() => ({}) as Record<string, unknown>);
  const reason = optStr((b as Record<string, unknown>).reason);
  if (!reason) throw badRequest("กรุณาระบุเหตุผลที่ลบ");
  const row = await queryOne(
    `UPDATE medical_files SET deleted_at = now(), deleted_by = $2, delete_reason = $3
      WHERE file_id = $1 AND deleted_at IS NULL RETURNING file_id`,
    [reqInt(params.id, "file_id"), user.userId, reason],
  );
  if (!row) throw notFound("ไม่พบไฟล์");
  return { ok: true };
});
