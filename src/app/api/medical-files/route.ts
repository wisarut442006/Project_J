import { badRequest, notFound, oneOf, optStr, reqDate, reqInt, route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";
import { MEDICAL_CATEGORIES, storeMedicalUpload } from "@/lib/services/medicalMedia";

const COLUMNS = `f.file_id, f.pet_id, f.visit_id, f.category, f.label, f.caption, f.taken_at, f.mime, f.size_bytes, f.width, f.height,
                 f.original_name, f.owner_visible, f.uploaded_at, (f.thumb_key IS NOT NULL) AS has_thumb, u.full_name AS uploaded_by_name,
                 v.visit_date`;

/** GET /api/medical-files?pet_id=&visit_id=&category= — staff: a pet's medical images (newest first, deleted hidden) */
export const GET = route(["RECEPTIONIST", "VET", "NURSE", "MANAGER"], async ({ url }) => {
  const sp = url.searchParams;
  const petId = sp.get("pet_id") ? reqInt(sp.get("pet_id"), "pet_id") : null;
  const visitId = sp.get("visit_id") ? reqInt(sp.get("visit_id"), "visit_id") : null;
  if (!petId && !visitId) throw badRequest("ต้องระบุ pet_id หรือ visit_id");
  const category = sp.get("category") ? oneOf(sp.get("category"), MEDICAL_CATEGORIES, "หมวด") : null;
  return query(
    `SELECT ${COLUMNS}
       FROM medical_files f LEFT JOIN users u ON u.user_id = f.uploaded_by LEFT JOIN visits v ON v.visit_id = f.visit_id
      WHERE f.deleted_at IS NULL AND ($1::int IS NULL OR f.pet_id = $1) AND ($2::int IS NULL OR f.visit_id = $2)
        AND ($3::text IS NULL OR f.category = $3)
      ORDER BY f.taken_at DESC, f.file_id DESC`,
    [petId, visitId, category],
  );
});

/**
 * POST /api/medical-files — nurse / vet / manager: upload one file (multipart/form-data)
 * fields: file, pet_id, category (lab|rapid_test|imaging|microscopy|progression), visit_id?, label?, caption?, taken_at?
 */
export const POST = route(
  ["VET", "NURSE", "MANAGER"],
  async ({ req, user }) => {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw badRequest("ต้องส่งเป็น multipart/form-data");
    }
    const file = form.get("file");
    if (!(file instanceof File)) throw badRequest("กรุณาเลือกไฟล์");
    const petId = reqInt(form.get("pet_id"), "pet_id");
    const visitId = form.get("visit_id") ? reqInt(form.get("visit_id"), "visit_id") : null;
    const category = oneOf(form.get("category"), MEDICAL_CATEGORIES, "หมวดรูป");
    const takenAt = form.get("taken_at") ? reqDate(form.get("taken_at"), "วันที่ถ่าย") : null;

    // the pet (and visit) must belong to this clinic — RLS hides other clinics' rows
    const pet = await queryOne(`SELECT pet_id FROM pets WHERE pet_id = $1`, [petId]);
    if (!pet) throw notFound("ไม่พบสัตว์เลี้ยง");
    if (visitId && !(await queryOne(`SELECT 1 FROM visits WHERE visit_id = $1 AND pet_id = $2`, [visitId, petId])))
      throw badRequest("การตรวจครั้งนี้ไม่ใช่ของสัตว์ตัวนี้");

    const stored = await storeMedicalUpload(Buffer.from(await file.arrayBuffer()));
    const name = file.name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 200) || null;
    return queryOne(
      `INSERT INTO medical_files (pet_id, visit_id, category, label, caption, taken_at, storage_key, thumb_key, original_name, mime,
                                  size_bytes, width, height, sha256, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,COALESCE($6::date, (now() AT TIME ZONE 'Asia/Bangkok')::date),$7,$8,$9,$10,$11,$12,$13,$14,$15)
       RETURNING file_id, pet_id, visit_id, category, label, caption, taken_at, mime, size_bytes, width, height, (thumb_key IS NOT NULL) AS has_thumb`,
      [petId, visitId, category, optStr(form.get("label"))?.slice(0, 100) ?? null, optStr(form.get("caption")), takenAt,
       stored.storage_key, stored.thumb_key, name, stored.mime, stored.size_bytes, stored.width, stored.height, stored.sha256, user.userId],
    );
  },
  { status: 201 },
);
