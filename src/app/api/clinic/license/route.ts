import { badRequest, body, route } from "@/lib/api";
import { clearClinicStatus } from "@/lib/clinicStatus";
import { query, withTransaction } from "@/lib/db";
import {
  bangkokToday,
  verifyLicenses,
  type ClinicLicenseDoc,
  type LicenseExtraction,
  type Location,
  type Markers,
  type Ss4Doc,
  type VetLicense,
} from "@/lib/license";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const intOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number.isInteger(Number(v)) ? Number(v) : null);

/** Builds a well-typed extraction from untrusted JSON (unknown keys dropped, wrong types → empty). */
function coerce(raw: unknown): LicenseExtraction {
  const r = obj(raw);
  const location = (v: unknown): Location => {
    const l = obj(v);
    return { house_no: str(l.house_no, 30), moo: str(l.moo, 10) || null, soi: str(l.soi, 100) || null, road: str(l.road, 100) || null,
      subdistrict: str(l.subdistrict, 100), district: str(l.district, 100), province: str(l.province, 80) };
  };
  const markers = (v: unknown): Markers => {
    const m = obj(v);
    return { garuda: m.garuda === true, photo: m.photo === true, signature: m.signature === true, seal: m.seal === true };
  };
  const doc = (v: unknown, form_code: "SS3" | "SS4"): ClinicLicenseDoc => {
    const d = obj(v);
    return { form_code, license_no: str(d.license_no, 40), licensee_name: str(d.licensee_name), clinic_name: str(d.clinic_name),
      clinic_type: d.clinic_type === "overnight" ? "overnight" : "no_overnight", capacity: intOrNull(d.capacity),
      vet_class: str(d.vet_class, 40), vet_branch: str(d.vet_branch, 100), location: location(d.location),
      issue_date: str(d.issue_date, 10), expiry_date: str(d.expiry_date, 10), issuer_name: str(d.issuer_name) || null, markers: markers(d.markers) };
  };
  const v = obj(r.vet_license);
  const vet: VetLicense = { license_no: str(v.license_no, 40), vet_name: str(v.vet_name), vet_class: str(v.vet_class, 40),
    issue_date: str(v.issue_date, 10), expiry_date: str(v.expiry_date, 10) };
  const ss4: Ss4Doc = { ...doc(r.ss4, "SS4"), form_code: "SS4", vet_license_no: str(obj(r.ss4).vet_license_no, 40) };
  return { schema_version: "1.0", source: "manual", ss3: doc(r.ss3, "SS3"), ss4, vet_license: vet };
}

/**
 * POST /api/clinic/license — Manager: submit the licence key fields typed from the uploaded scans.
 * Runs the validation rules + Gatekeeper (src/lib/license.ts) against today's date (Asia/Bangkok).
 * Every submission is stored (audit). All criteria pass → the clinic is activated.
 */
export const POST = route(
  ["MANAGER"],
  async ({ req, user }) => {
    const extraction = coerce(await body(req));
    const docs = await query<{ kind: string; doc_id: number }>(
      `SELECT DISTINCT ON (kind) kind, doc_id FROM clinic_documents ORDER BY kind, doc_id DESC`,
    );
    const byKind = Object.fromEntries(docs.map((d) => [d.kind, d.doc_id]));
    const missing = [["SS3", "แบบ สส.๓"], ["SS4", "แบบ สส.๔"], ["VET_LICENSE", "ใบอนุญาตประกอบวิชาชีพ"]].filter(([k]) => !byKind[k]);
    if (missing.length) throw badRequest(`กรุณาอัปโหลดไฟล์: ${missing.map(([, n]) => n).join(", ")}`);
    extraction.documents = { ss3: byKind.SS3, ss4: byKind.SS4, vet_license: byKind.VET_LICENSE };

    const result = verifyLicenses(extraction, bangkokToday());
    const saved = await withTransaction(async (c) => {
      const row = await c.query(
        `INSERT INTO clinic_license_checks (extraction, result, passed, checked_by) VALUES ($1, $2, $3, $4) RETURNING check_id, checked_at`,
        [extraction, result, result.passed, user.userId],
      );
      let clinic = (await c.query(`SELECT * FROM clinics`)).rows[0];
      if (result.passed && clinic.status === "pending_license") {
        // the verified สส.๔ is the source of truth for the clinic's legal name and type
        clinic = (
          await c.query(
            `UPDATE clinics SET status = 'active', activated_at = now(), name = $1, clinic_type = $2 RETURNING *`,
            [extraction.ss4.clinic_name, extraction.ss4.clinic_type],
          )
        ).rows[0];
      }
      return { check: row.rows[0], clinic };
    });
    clearClinicStatus(user.clinicId);
    return { ...saved, result, extraction };
  },
  { inactiveClinic: true },
);
