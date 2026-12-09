/**
 * Clinic licence verification — pure functions shared by the onboarding form (live feedback)
 * and the server (authoritative decision). Field-by-field analysis of the forms and the reasoning
 * behind every rule: docs/clinic-license-verification.md. Output shape:
 * docs/license-extraction.schema.json.
 *
 * Documents (ประกาศกรมปศุสัตว์, file 7.pdf):
 *  - แบบ สส.๓  ใบอนุญาตให้ตั้งสถานพยาบาลสัตว์      (page 8)  — licence to ESTABLISH the clinic
 *  - แบบ สส.๔  ใบอนุญาตให้ดำเนินการสถานพยาบาลสัตว์  (page 10) — licence to OPERATE it (names the operating vet)
 *  - ใบอนุญาตประกอบวิชาชีพการสัตวแพทย์ (สัตวแพทยสภา)  — the operating vet's professional licence
 */

export const LICENSE_TERM_YEARS = 3;
export const EXPIRY_WARNING_DAYS = 60;

export type ClinicType = "overnight" | "no_overnight";
export type Location = {
  house_no: string;
  moo?: string | null;
  soi?: string | null;
  road?: string | null;
  subdistrict: string;
  district: string;
  province: string;
};
/** Visual security features the uploader attests are present on the physical document. */
export type Markers = { garuda: boolean; photo: boolean; signature: boolean; seal: boolean };

export type ClinicLicenseDoc = {
  form_code: "SS3" | "SS4";
  license_no: string; //            ใบอนุญาตเลขที่
  licensee_name: string; //         อนุญาตให้ … (สส.๓: ผู้รับอนุญาตให้ตั้ง / สส.๔: ผู้ดำเนินการ = สัตวแพทย์)
  clinic_name: string; //           …สถานพยาบาลสัตว์ ชื่อ …
  clinic_type: ClinicType; //       ประเภท …
  capacity?: number | null; //      จำนวน … ที่  (overnight places)
  vet_class: string; //             เพื่อประกอบวิชาชีพการสัตวแพทย์ ชั้น …
  vet_branch: string; //            สาขา …
  location: Location; //            ตั้งอยู่เลขที่ … จังหวัด …
  issue_date: string; //            ออกให้ ณ วันที่ …   (ISO YYYY-MM-DD, Gregorian)
  expiry_date: string; //           ใบอนุญาตฉบับนี้ให้ใช้ได้จนถึงวันที่ …
  issuer_name?: string | null; //   (…) ผู้อนุญาต
  markers: Markers;
};
export type Ss4Doc = ClinicLicenseDoc & {
  form_code: "SS4";
  /** Not printed on the official สส.๔ template; taken from the operator's application / attachment. */
  vet_license_no: string;
};
export type VetLicense = {
  license_no: string;
  vet_name: string;
  vet_class: string;
  issue_date: string;
  expiry_date: string;
};
export type LicenseExtraction = {
  schema_version: "1.0";
  source: "manual";
  ss3: ClinicLicenseDoc;
  ss4: Ss4Doc;
  vet_license: VetLicense;
  documents?: { ss3?: number; ss4?: number; vet_license?: number };
};

export type RuleResult = {
  id: string;
  doc: "ss3" | "ss4" | "vet_license" | "cross";
  field?: string;
  level: "error" | "warning";
  ok: boolean;
  message: string;
};
export type GateCriterion = { id: "G1" | "G2" | "G3"; ok: boolean; title: string; detail: string };
export type VerificationResult = {
  reference_date: string;
  rules: RuleResult[];
  gate: GateCriterion[];
  errors: number;
  warnings: number;
  /** clinic may be activated: every Gatekeeper criterion passes and no rule is at error level */
  passed: boolean;
};

// ---------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------
const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";
export const arabicDigits = (s: string) => s.replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)));
const clean = (s: string | null | undefined) =>
  arabicDigits(String(s ?? "").normalize("NFC").replace(/[​-‍﻿]/g, "")).replace(/\s+/g, " ").trim();

/** Licence number as compared: Thai digits → 0-9, spaces dropped, upper case. */
export const normLicenseNo = (s: string | null | undefined) => clean(s).replace(/\s+/g, "").toUpperCase();
/** Professional licence numbers are compared ignoring separators too (1-1234/2560 ≡ 11234/2560 is NOT assumed: only spaces, dots and dashes). */
export const normVetLicenseNo = (s: string | null | undefined) => clean(s).replace(/[\s.\-–]/g, "").toUpperCase();

// Titles / academic & professional prefixes, longest first so "นางสาว" wins over "นาง"
const TITLES = [
  "นางสาว", "น.ส.", "นาง", "นาย", "ด.ญ.", "ด.ช.",
  "สพ.ญ.", "สพ.ญ", "น.สพ.", "น.สพ", "สพ.ดร.", "ศ.", "รศ.", "ผศ.", "ดร.",
  "Dr.", "DR.", "Mr.", "Mrs.", "Ms.", "Miss",
];
/** Person name as compared: titles removed (repeatedly, e.g. "ผศ.ดร.น.สพ."), whitespace collapsed. */
export function normPersonName(s: string | null | undefined) {
  let n = clean(s);
  for (let changed = true; changed; ) {
    changed = false;
    for (const t of TITLES) {
      if (n.startsWith(t)) {
        n = n.slice(t.length).trim();
        changed = true;
      }
    }
  }
  return n.replace(/\s+/g, " ").toLowerCase();
}
export const normText = (s: string | null | undefined) => clean(s).replace(/\s+/g, "").toLowerCase();
const normProvince = (s: string | null | undefined) => normText(s).replace(/^จังหวัด|^จ\./, "").replace(/^กทม\.?$|^กรุงเทพฯ?$/, "กรุงเทพมหานคร");
export const isBangkok = (province: string | null | undefined) => normProvince(province) === "กรุงเทพมหานคร";

// ---------------------------------------------------------------------
// Licence-number patterns. The forms leave the number blank ("ใบอนุญาตเลขที่ ……") and the
// announcement does not define a format, so these follow the common Thai government style
// "<issuing-office abbreviation> <running no.>/<B.E. year>" — ADJUST to real issued samples.
// Applied after normLicenseNo (Thai digits → 0-9, spaces removed).
// ---------------------------------------------------------------------
export const LICENSE_NO_PATTERNS = {
  /** กรุงเทพมหานคร — issued by กรมปศุสัตว์ (ส่วนกลาง): "กทม 125/2568", "กท.125/2568" */
  bangkok: /^(?:กทม|กท)\.?(\d{1,5})\/(25\d{2})$/,
  /** ต่างจังหวัด — issued by สำนักงานปศุสัตว์จังหวัด: "<อักษรย่อจังหวัด 2–3 ตัว> 45/2567", e.g. "ชม 45/2567", "นบ.7/2566" */
  province: /^(?!กทม|กท\.?\d)([ก-ฮ]{2,3})\.?(\d{1,5})\/(25\d{2})$/,
};
/** ใบอนุญาตประกอบวิชาชีพการสัตวแพทย์ — format not standardised in the brief: letters/digits with . - / allowed. */
export const VET_LICENSE_NO_PATTERN = /^[A-Za-zก-ฮ0-9.\-\/]{3,30}$/;

export function parseLicenseNo(raw: string): { region: "bangkok" | "province"; running: number; beYear: number } | null {
  const n = normLicenseNo(raw);
  let m = LICENSE_NO_PATTERNS.bangkok.exec(n);
  if (m) return { region: "bangkok", running: Number(m[1]), beYear: Number(m[2]) };
  m = LICENSE_NO_PATTERNS.province.exec(n);
  if (m) return { region: "province", running: Number(m[2]), beYear: Number(m[3]) };
  return null;
}

// ---------------------------------------------------------------------
// Dates (ISO YYYY-MM-DD, Gregorian; the UI shows พ.ศ. = ค.ศ. + 543)
// ---------------------------------------------------------------------
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const toUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const validIso = (d: string | null | undefined): d is string => {
  if (!d || !ISO.test(d)) return false;
  const t = new Date(toUtc(d));
  return t.toISOString().slice(0, 10) === d;
};
export const daysBetween = (a: string, b: string) => Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
export function addYears(d: string, years: number) {
  const t = new Date(toUtc(d));
  t.setUTCFullYear(t.getUTCFullYear() + years);
  return t.toISOString().slice(0, 10);
}
export const beYear = (d: string) => Number(d.slice(0, 4)) + 543;
/** Today in Asia/Bangkok as YYYY-MM-DD — the verifier's reference date. */
export const bangkokToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
/** Expected expiry for a licence issued on `issue`: the day before the 3rd anniversary. */
export const expectedExpiry = (issue: string) => {
  const t = new Date(toUtc(addYears(issue, LICENSE_TERM_YEARS)) - 86_400_000);
  return t.toISOString().slice(0, 10);
};

// ---------------------------------------------------------------------
// Validation rules + Gatekeeper
// ---------------------------------------------------------------------
export function verifyLicenses(x: LicenseExtraction, referenceDate: string): VerificationResult {
  const rules: RuleResult[] = [];
  const add = (r: Omit<RuleResult, "ok"> & { ok: boolean }) => rules.push(r);
  const req = (doc: RuleResult["doc"], field: string, v: unknown, label: string) =>
    add({ id: "R0", doc, field, level: "error", ok: v !== undefined && v !== null && String(v).trim() !== "", message: `ต้องกรอก${label}` });

  for (const key of ["ss3", "ss4"] as const) {
    const d = x[key];
    const name = key === "ss3" ? "สส.๓" : "สส.๔";
    req(key, "license_no", d.license_no, `เลขที่ใบอนุญาต (${name})`);
    req(key, "licensee_name", d.licensee_name, key === "ss3" ? "ชื่อผู้รับอนุญาตให้ตั้ง (สส.๓)" : "ชื่อผู้ดำเนินการ (สส.๔)");
    req(key, "clinic_name", d.clinic_name, `ชื่อสถานพยาบาลสัตว์ (${name})`);
    req(key, "vet_class", d.vet_class, `ชั้นวิชาชีพ (${name})`);
    for (const [f, label] of [["house_no", "เลขที่"], ["subdistrict", "ตำบล/แขวง"], ["district", "อำเภอ/เขต"], ["province", "จังหวัด"]] as const)
      req(key, `location.${f}`, d.location?.[f], `ที่ตั้ง: ${label} (${name})`);

    // R1 licence-number format, and region consistent with the province on the document
    if (d.license_no) {
      const p = parseLicenseNo(d.license_no);
      add({ id: "R1", doc: key, field: "license_no", level: "error", ok: !!p,
        message: p ? `${name} เลขที่ ${normLicenseNo(d.license_no)} รูปแบบถูกต้อง (${p.region === "bangkok" ? "กรุงเทพฯ" : "ต่างจังหวัด"})`
                   : `${name} เลขที่ใบอนุญาตไม่ตรงรูปแบบ (กทม: "กทม 125/2568", ต่างจังหวัด: "ชม 45/2567")` });
      if (p && d.location?.province) {
        const bkk = isBangkok(d.location.province);
        add({ id: "R1b", doc: key, field: "license_no", level: "error", ok: (p.region === "bangkok") === bkk,
          message: bkk ? `${name} ที่ตั้งอยู่กรุงเทพฯ เลขที่ต้องขึ้นต้น กทม/กท` : `${name} ที่ตั้งอยู่ต่างจังหวัด เลขที่ต้องขึ้นต้นด้วยอักษรย่อจังหวัด ไม่ใช่ กทม` });
        if (validIso(d.issue_date))
          add({ id: "R1c", doc: key, field: "license_no", level: "warning", ok: p.beYear <= beYear(d.issue_date),
            message: `${name} ปี พ.ศ. ท้ายเลขที่ (${p.beYear}) ต้องไม่เกินปีที่ออก (${beYear(d.issue_date)})` });
      }
    }

    // R2 dates: valid, not entered as B.E., issued ≤ today, expiry after issue, term ≤ 3 years
    const di = validIso(d.issue_date), de = validIso(d.expiry_date);
    add({ id: "R2", doc: key, field: "issue_date", level: "error", ok: di, message: `${name} วันที่ออกใบอนุญาตไม่ถูกต้อง` });
    add({ id: "R2", doc: key, field: "expiry_date", level: "error", ok: de, message: `${name} วันสิ้นอายุไม่ถูกต้อง` });
    if (di && de) {
      const be = [d.issue_date, d.expiry_date].some((v) => Number(v.slice(0, 4)) > 2400);
      add({ id: "R2a", doc: key, level: "error", ok: !be, message: `${name} ปีดูเหมือนเป็น พ.ศ. — กรุณาเลือกวันที่จากปฏิทิน (ระบบแปลง พ.ศ. ให้เอง)` });
      add({ id: "R2b", doc: key, field: "issue_date", level: "error", ok: d.issue_date <= referenceDate, message: `${name} วันที่ออกต้องไม่เป็นวันในอนาคต` });
      add({ id: "R2c", doc: key, field: "expiry_date", level: "error", ok: d.expiry_date > d.issue_date, message: `${name} วันสิ้นอายุต้องอยู่หลังวันที่ออก` });
      const max = addYears(d.issue_date, LICENSE_TERM_YEARS);
      add({ id: "R2d", doc: key, field: "expiry_date", level: "error", ok: d.expiry_date <= max,
        message: `${name} อายุใบอนุญาตเกิน ${LICENSE_TERM_YEARS} ปี (ออก ${d.issue_date} ต้องหมดอายุไม่เกิน ${max})` });
      const short = daysBetween(d.expiry_date, expectedExpiry(d.issue_date));
      add({ id: "R2e", doc: key, field: "expiry_date", level: "warning", ok: short <= 31,
        message: `${name} อายุสั้นกว่า ${LICENSE_TERM_YEARS} ปีมากกว่า 1 เดือน (คาดว่าหมดอายุ ${expectedExpiry(d.issue_date)}) — ตรวจสอบอีกครั้ง` });
      // R3 not expired / expiring soon
      add({ id: "R3", doc: key, field: "expiry_date", level: "error", ok: d.expiry_date >= referenceDate, message: `${name} หมดอายุแล้ว (${d.expiry_date})` });
      if (d.expiry_date >= referenceDate)
        add({ id: "R3b", doc: key, field: "expiry_date", level: "warning", ok: daysBetween(referenceDate, d.expiry_date) > EXPIRY_WARNING_DAYS,
          message: `${name} จะหมดอายุใน ${daysBetween(referenceDate, d.expiry_date)} วัน — เตรียมต่ออายุ` });
    }

    // R4 overnight clinics state how many places
    if (d.clinic_type === "overnight")
      add({ id: "R4", doc: key, field: "capacity", level: "warning", ok: Number(d.capacity) > 0, message: `${name} ประเภทมีที่พักค้างคืน ควรระบุจำนวน (ที่)` });

    // R5 security features attested present (position: ครุฑ top-centre, รูปถ่าย 4×5 ซม. top-left,
    // ลายมือชื่อผู้อนุญาต lower-right, ตราประทับ over/next to the signature)
    add({ id: "R5", doc: key, field: "markers.garuda", level: "error", ok: !!d.markers?.garuda, message: `${name} ต้องมีตราครุฑ (กึ่งกลางด้านบน)` });
    add({ id: "R5", doc: key, field: "markers.signature", level: "error", ok: !!d.markers?.signature, message: `${name} ต้องมีลายมือชื่อผู้อนุญาต (ล่างขวา)` });
    add({ id: "R5", doc: key, field: "markers.seal", level: "error", ok: !!d.markers?.seal, message: `${name} ต้องมีตราประทับราชการ (บริเวณลายมือชื่อ)` });
    add({ id: "R5", doc: key, field: "markers.photo", level: "warning", ok: !!d.markers?.photo, message: `${name} ควรมีรูปถ่ายผู้รับอนุญาต 4×5 ซม. (มุมซ้ายบน)` });
  }

  // R6 สส.๓ and สส.๔ describe the same clinic
  const s3 = x.ss3, s4 = x.ss4;
  add({ id: "R6", doc: "cross", field: "clinic_name", level: "error", ok: !!s3.clinic_name && normText(s3.clinic_name) === normText(s4.clinic_name),
    message: "ชื่อสถานพยาบาลใน สส.๓ และ สส.๔ ต้องตรงกัน" });
  add({ id: "R6", doc: "cross", field: "clinic_type", level: "error", ok: s3.clinic_type === s4.clinic_type, message: "ประเภทสถานพยาบาลใน สส.๓ และ สส.๔ ต้องตรงกัน" });
  const loc = (l: Location) => [l?.house_no, l?.moo, l?.subdistrict, l?.district].map(normText).join("|") + "|" + normProvince(l?.province);
  add({ id: "R6", doc: "cross", field: "location", level: "error", ok: loc(s3.location) === loc(s4.location), message: "ที่ตั้งใน สส.๓ และ สส.๔ ต้องตรงกัน (เลขที่ หมู่ ตำบล อำเภอ จังหวัด)" });
  if (validIso(s3.issue_date) && validIso(s4.issue_date))
    add({ id: "R6b", doc: "cross", field: "issue_date", level: "warning", ok: s4.issue_date >= s3.issue_date, message: "สส.๔ (ดำเนินการ) ปกติออกหลังหรือพร้อม สส.๓ (ตั้ง)" });

  // R7 vet professional licence fields
  const v = x.vet_license;
  req("vet_license", "license_no", v.license_no, "เลขที่ใบอนุญาตประกอบวิชาชีพ");
  req("vet_license", "vet_name", v.vet_name, "ชื่อสัตวแพทย์ (ใบประกอบวิชาชีพ)");
  req("ss4", "vet_license_no", s4.vet_license_no, "เลขที่ใบอนุญาตประกอบวิชาชีพที่ระบุใน สส.๔");
  if (v.license_no)
    add({ id: "R7", doc: "vet_license", field: "license_no", level: "error", ok: VET_LICENSE_NO_PATTERN.test(normLicenseNo(v.license_no)),
      message: "เลขที่ใบอนุญาตประกอบวิชาชีพมีอักขระไม่ถูกต้อง" });
  const vi = validIso(v.issue_date), ve = validIso(v.expiry_date);
  add({ id: "R7", doc: "vet_license", field: "issue_date", level: "error", ok: vi, message: "วันที่ออกใบประกอบวิชาชีพไม่ถูกต้อง" });
  add({ id: "R7", doc: "vet_license", field: "expiry_date", level: "error", ok: ve, message: "วันสิ้นอายุใบประกอบวิชาชีพไม่ถูกต้อง" });
  if (vi && ve) {
    add({ id: "R7b", doc: "vet_license", field: "expiry_date", level: "error", ok: v.expiry_date > v.issue_date && v.issue_date <= referenceDate,
      message: "วันที่ใบประกอบวิชาชีพไม่สมเหตุสมผล (ออกในอนาคต หรือหมดอายุก่อนออก)" });
    if (v.expiry_date >= referenceDate)
      add({ id: "R3b", doc: "vet_license", field: "expiry_date", level: "warning", ok: daysBetween(referenceDate, v.expiry_date) > EXPIRY_WARNING_DAYS,
        message: `ใบประกอบวิชาชีพจะหมดอายุใน ${daysBetween(referenceDate, v.expiry_date)} วัน` });
  }
  if (s4.vet_class && v.vet_class)
    add({ id: "R8", doc: "cross", field: "vet_class", level: "warning", ok: normText(s4.vet_class) === normText(v.vet_class),
      message: `ชั้นวิชาชีพใน สส.๔ (${s4.vet_class}) ไม่ตรงกับใบประกอบวิชาชีพ (${v.vet_class})` });

  // ---------------- Gatekeeper: Clinic System Activation Verifier ----------------
  const alive = (d: string) => validIso(d) && d >= referenceDate;
  const gate: GateCriterion[] = [
    {
      id: "G1",
      ok: alive(s4.expiry_date) && alive(v.expiry_date),
      title: "เอกสารทั้ง 2 ฉบับยังไม่หมดอายุ",
      detail: `สส.๔ หมดอายุ ${s4.expiry_date || "-"} · ใบประกอบวิชาชีพหมดอายุ ${v.expiry_date || "-"} (เทียบกับ ${referenceDate})`,
    },
    {
      id: "G2",
      ok: !!s4.licensee_name && normPersonName(s4.licensee_name) === normPersonName(v.vet_name),
      title: "ชื่อสัตวแพทย์ผู้ดำเนินการ (สส.๔) ตรงกับใบประกอบวิชาชีพ",
      detail: `"${s4.licensee_name || "-"}" ↔ "${v.vet_name || "-"}" (เทียบโดยตัดคำนำหน้า เช่น นาย/น.สพ./สพ.ญ.)`,
    },
    {
      id: "G3",
      ok: !!s4.vet_license_no && normVetLicenseNo(s4.vet_license_no) === normVetLicenseNo(v.license_no),
      title: "เลขที่ใบอนุญาตประกอบวิชาชีพใน สส.๔ ตรงกับเอกสารสัตวแพทยสภา",
      detail: `${s4.vet_license_no || "-"} ↔ ${v.license_no || "-"}`,
    },
  ];

  const failed = rules.filter((r) => !r.ok);
  const errors = failed.filter((r) => r.level === "error").length;
  return {
    reference_date: referenceDate,
    rules,
    gate,
    errors,
    warnings: failed.length - errors,
    passed: errors === 0 && gate.every((g) => g.ok),
  };
}

/** An empty extraction for the form. */
export function emptyExtraction(): LicenseExtraction {
  const loc: Location = { house_no: "", moo: "", soi: "", road: "", subdistrict: "", district: "", province: "" };
  const markers: Markers = { garuda: false, photo: false, signature: false, seal: false };
  const base = { license_no: "", licensee_name: "", clinic_name: "", clinic_type: "no_overnight" as ClinicType, capacity: null,
    vet_class: "ชั้นหนึ่ง", vet_branch: "", issue_date: "", expiry_date: "", issuer_name: "" };
  return {
    schema_version: "1.0",
    source: "manual",
    ss3: { form_code: "SS3", ...base, location: { ...loc }, markers: { ...markers } },
    ss4: { form_code: "SS4", ...base, vet_license_no: "", location: { ...loc }, markers: { ...markers } },
    vet_license: { license_no: "", vet_name: "", vet_class: "ชั้นหนึ่ง", issue_date: "", expiry_date: "" },
  };
}
