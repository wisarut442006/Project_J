// Usage: npm run db:reset   (applies schema.sql then seeds demo data)
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import bcrypt from "bcryptjs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
else if (existsSync(".env")) process.loadEnvFile(".env");

const DEMO_PASSWORD = "password123";

/** Create the target database if it does not exist yet (connects to the "postgres" maintenance DB). */
async function ensureDatabase(url: string) {
  const u = new URL(url);
  const dbName = decodeURIComponent(u.pathname.slice(1));
  if (!dbName || dbName === "postgres") return;
  u.pathname = "/postgres";
  const admin = new Client({ connectionString: u.toString() });
  await admin.connect();
  try {
    const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (exists.rowCount === 0) {
      console.log(`→ creating database "${dbName}"`);
      await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
    }
  } finally {
    await admin.end();
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (.env.local)");
  await ensureDatabase(url);
  const client = new Client({ connectionString: url });
  await client.connect();
  await client.query("SET TIME ZONE 'Asia/Bangkok'");
  const q = (sql: string, params: unknown[] = []) => client.query(sql, params);
  const one = async (sql: string, params: unknown[] = []) => (await q(sql, params)).rows[0];

  console.log("→ applying schema.sql");
  const schema = readFileSync(join(__dirname, "schema.sql"), "utf8");
  await q(schema.charCodeAt(0) === 0xfeff ? schema.slice(1) : schema);
  // schema.sql is the base; migrations add the rest (multi-clinic, RLS, ...)
  const migDir = join(__dirname, "migrations");
  for (const f of readdirSync(migDir).filter((n) => n.endsWith(".sql")).sort()) {
    console.log(`→ applying migrations/${f}`);
    const sql = readFileSync(join(migDir, f), "utf8");
    await q(sql.charCodeAt(0) === 0xfeff ? sql.slice(1) : sql);
  }
  // demo data belongs to clinic #1 (clinic_id columns default to app.clinic_id)
  await q(`SELECT set_config('app.clinic_id', '1', false)`);

  await q("BEGIN");

  // ---------------- roles & users ----------------
  await q(`INSERT INTO roles (code, name_th, description) VALUES
    ('OWNER','เจ้าของสัตว์','ดูโปรไฟล์สัตว์เลี้ยงของตนเอง ประวัติการรักษา/วัคซีน และจองนัดหมาย'),
    ('RECEPTIONIST','พนักงานต้อนรับ','ทะเบียน คิวตรวจ รับฝากเลี้ยง และการเงิน'),
    ('VET','สัตวแพทย์','ตรวจรักษา สั่งยา บันทึกวัคซีน และนัดติดตาม'),
    ('MANAGER','ผู้จัดการ / ผู้ดูแลระบบ','จัดการผู้ใช้ สต็อกยา และรายงาน')`);

  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const mkUser = async (email: string, name: string, role: string, phone?: string) => {
    const u = await one(
      `INSERT INTO users (email, password_hash, full_name, phone, email_verified_at) VALUES ($1,$2,$3,$4,now()) RETURNING user_id`,
      [email, hash, name, phone ?? null],
    );
    await q(`INSERT INTO user_roles (user_id, role_id) SELECT $1, role_id FROM roles WHERE code=$2`, [u.user_id, role]);
    return u.user_id as number;
  };
  const manager = await mkUser("manager@vet.local", "สมศักดิ์ ใจดี", "MANAGER", "081-000-0001");
  const recep = await mkUser("reception@vet.local", "มาลี ยิ้มแย้ม", "RECEPTIONIST", "081-000-0002");
  const vet1 = await mkUser("vet@vet.local", "สพ.ญ. ณัฐธิดา รักสัตว์", "VET", "081-000-0003");
  const vet2 = await mkUser("vet2@vet.local", "น.สพ. ธนกร เมตตา", "VET", "081-000-0004");
  const ownerUser = await mkUser("owner@vet.local", "วิภาวดี ศรีสุข", "OWNER", "089-123-4567");

  // ---------------- owners & pets ----------------
  const owners = [
    ["วิภาวดี ศรีสุข", "089-123-4567", "owner@vet.local", "12/3 ถ.สุขุมวิท กรุงเทพฯ", ownerUser],
    ["ประเสริฐ ทองดี", "086-555-1212", null, "88 ม.4 ต.บางพูด นนทบุรี", null],
    ["กาญจนา มีสุข", "092-777-8899", "kanjana@example.com", "45/9 ถ.พหลโยธิน กรุงเทพฯ", null],
    ["อนุชา พรหมมา", "081-234-5678", null, "9 ซ.ลาดพร้าว 71 กรุงเทพฯ", null],
    ["ศิริพร แสงทอง", "095-111-2233", "siriporn@example.com", "101 ถ.รัตนาธิเบศร์ นนทบุรี", null],
  ];
  const ownerIds: number[] = [];
  for (const o of owners) {
    const r = await one(
      `INSERT INTO owners (full_name, phone, email, address, user_id) VALUES ($1,$2,$3,$4,$5) RETURNING owner_id`,
      o,
    );
    ownerIds.push(r.owner_id);
  }
  const pets: [number, string, string, string, string, string, number, string | null][] = [
    [0, "ข้าวปั้น", "dog", "Pomeranian", "male", "2021-03-14", 3.2, null],
    [0, "มะลิ", "cat", "Scottish Fold", "female", "2022-07-01", 4.1, "แพ้ Penicillin"],
    [1, "บราวนี่", "dog", "Golden Retriever", "male", "2019-11-20", 31.5, null],
    [2, "โมจิ", "cat", "Persian", "female", "2020-05-05", 3.8, null],
    [2, "ถั่วแดง", "rabbit", "Holland Lop", "male", "2023-02-10", 1.6, null],
    [3, "ทองคำ", "dog", "Thai Ridgeback", "female", "2018-09-09", 22.0, "แพ้ Sulfa"],
    [4, "ซูชิ", "cat", "Domestic Short Hair", "male", "2024-01-15", 2.9, null],
    [4, "ลัคกี้", "dog", "Shih Tzu", "male", "2017-06-30", 6.4, null],
  ];
  const petIds: number[] = [];
  let chip = 900000001;
  for (const p of pets) {
    const r = await one(
      `INSERT INTO pets (owner_id, name, species, breed, sex, birth_date, weight_kg, allergies, microchip, neutered)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING pet_id`,
      [ownerIds[p[0]], p[1], p[2], p[3], p[4], p[5], p[6], p[7], String(chip++), Math.random() > 0.4],
    );
    petIds.push(r.pet_id);
  }

  // ---------------- services ----------------
  await q(`INSERT INTO services (code, name, category, price) VALUES
    ('EXAM','ค่าตรวจรักษาทั่วไป','exam',300),
    ('EXAM-ER','ค่าตรวจนอกเวลา/ฉุกเฉิน','exam',600),
    ('VAC-INJ','ค่าบริการฉีดวัคซีน','procedure',150),
    ('WOUND','ทำแผล','procedure',250),
    ('FLUID','ให้สารน้ำใต้ผิวหนัง','procedure',350),
    ('CBC','ตรวจเลือด CBC','lab',450),
    ('XRAY','เอกซเรย์ (ต่อท่า)','lab',800),
    ('NAIL','ตัดเล็บ','grooming',100)`);

  // ---------------- medicines & lots ----------------
  const meds: [string, string, string, string, string, number, number][] = [
    ["MED-AMX250", "Amoxicillin 250 mg", "medicine", "เม็ด", "ยาปฏิชีวนะ ติดเชื้อแบคทีเรีย", 8, 100],
    ["MED-MTZ200", "Metronidazole 200 mg", "medicine", "เม็ด", "ท้องเสีย ติดเชื้อโปรโตซัว", 6, 80],
    ["MED-MLX1", "Meloxicam 1 mg", "medicine", "เม็ด", "ลดปวด ลดอักเสบ", 12, 50],
    ["MED-PRED5", "Prednisolone 5 mg", "medicine", "เม็ด", "ลดอักเสบ ภูมิแพ้", 5, 60],
    ["MED-NEX", "NexGard (กันเห็บหมัด)", "medicine", "เม็ด", "ป้องกันเห็บ หมัด", 450, 20],
    ["MED-EAR", "Otomax ยาหยอดหู", "medicine", "ขวด", "หูอักเสบ", 380, 10],
    ["VAC-DHPPL", "วัคซีนรวมสุนัข DHPPi+L", "vaccine", "โดส", "ป้องกันไข้หัด ลำไส้อักเสบ ฉี่หนู", 450, 15],
    ["VAC-RAB", "วัคซีนพิษสุนัขบ้า", "vaccine", "โดส", "ป้องกันโรคพิษสุนัขบ้า", 250, 20],
    ["VAC-FVRCP", "วัคซีนรวมแมว FVRCP", "vaccine", "โดส", "ป้องกันหวัดแมว ไข้หัดแมว", 500, 15],
    ["SUP-SYR3", "Syringe 3 ml", "supply", "ชิ้น", "เวชภัณฑ์", 10, 200],
  ];
  const medIds: Record<string, number> = {};
  for (const m of meds) {
    const r = await one(
      `INSERT INTO medicines (code, name, category, unit, indications, unit_price, reorder_level)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING medicine_id`,
      m,
    );
    medIds[m[0]] = r.medicine_id;
  }
  // demo dosing data for the OPD calculator — EXAMPLE values only; each clinic sets its own protocol.
  // No rabbit row for amoxicillin on purpose (oral penicillins are unsafe in rabbits → OPD will not calculate).
  for (const [code, strength] of [["MED-AMX250", 250], ["MED-MTZ200", 200], ["MED-MLX1", 1], ["MED-PRED5", 5]] as const)
    await one(`UPDATE medicines SET strength_mg = $2 WHERE code = $1 RETURNING medicine_id`, [code, strength]);
  await client.query(readFileSync(join(__dirname, "demo-dose-presets.sql"), "utf8"));
  const lot = async (code: string, lotNo: string, expDays: number, qty: number, remaining: number, cost: number) => {
    const r = await one(
      `INSERT INTO stock_lots (medicine_id, lot_number, mfg_date, exp_date, cost_per_unit, qty_received, qty_remaining, received_by)
       VALUES ($1,$2, CURRENT_DATE - 300, CURRENT_DATE + $3::int, $4, $5, $6, $7) RETURNING lot_id`,
      [medIds[code], lotNo, expDays, cost, qty, remaining, manager],
    );
    await q(`INSERT INTO stock_movements (lot_id, change_qty, reason, ref_type, created_by) VALUES ($1,$2,'receive','manual',$3)`,
      [r.lot_id, qty, manager]);
  };
  // Amoxicillin: three lots with different expiry → demonstrates FEFO
  await lot("MED-AMX250", "AMX-2401", 45, 200, 6, 3);     // expires soonest, only 6 left
  await lot("MED-AMX250", "AMX-2405", 200, 500, 300, 3);
  await lot("MED-AMX250", "AMX-2410", 420, 500, 500, 3.2);
  await lot("MED-MTZ200", "MTZ-2402", 25, 300, 40, 2);     // near expiry
  await lot("MED-MTZ200", "MTZ-2409", 380, 300, 260, 2);
  await lot("MED-MLX1", "MLX-2403", 300, 200, 35, 5);      // below reorder (50)
  await lot("MED-PRED5", "PRD-2311", -10, 100, 12, 1.5);   // already expired
  await lot("MED-PRED5", "PRD-2406", 260, 300, 210, 1.5);
  await lot("MED-NEX", "NXG-2404", 330, 60, 18, 290);      // below reorder (20)
  await lot("MED-EAR", "OTO-2405", 400, 30, 24, 220);
  await lot("VAC-DHPPL", "DHP-2406", 150, 60, 42, 210);
  await lot("VAC-RAB", "RAB-2407", 210, 80, 64, 90);
  await lot("VAC-FVRCP", "FVR-2405", 20, 40, 9, 240);      // near expiry + low
  await lot("SUP-SYR3", "SYR-2401", 700, 1000, 820, 2);

  // ---------------- cages ----------------
  await q(`INSERT INTO cages (code, size, cage_type, daily_rate, status) VALUES
    ('D-01','L','dog',450,'active'),('D-02','L','dog',450,'active'),('D-03','M','dog',350,'active'),
    ('D-04','M','dog',350,'active'),('D-05','S','dog',280,'maintenance'),
    ('C-01','M','cat',300,'active'),('C-02','M','cat',300,'active'),('C-03','S','cat',250,'active'),
    ('S-01','S','small_pet',200,'active')`);

  // ---------------- appointments (this week) ----------------
  const appt = (pet: number, doc: number, dayOffset: number, time: string, type: string, reason: string, status: string) =>
    q(`INSERT INTO appointments (pet_id, doctor_id, appointment_at, type, reason, status, created_by)
       VALUES ($1,$2, (CURRENT_DATE + $3::int) + $4::time, $5,$6,$7,$8)`,
      [petIds[pet], doc, dayOffset, time, type, reason, status, recep]);
  await appt(0, vet1, 0, "10:00", "vaccine", "ฉีดวัคซีนรวมประจำปี", "confirmed");
  await appt(3, vet2, 0, "13:30", "checkup", "ขนร่วง คันผิวหนัง", "confirmed");
  await appt(5, vet1, 0, "15:00", "followup", "ติดตามอาการหลังผ่าตัด", "pending");
  await appt(2, vet2, 1, "09:30", "checkup", "ตรวจสุขภาพประจำปี", "confirmed");
  await appt(1, vet1, 2, "11:00", "vaccine", "วัคซีนรวมแมวเข็มกระตุ้น", "pending");
  await appt(6, vet1, 3, "14:00", "checkup", "ซึม ไม่กินอาหาร", "confirmed");
  await appt(7, vet2, 5, "10:30", "surgery", "ขูดหินปูน", "confirmed");

  // ---------------- past visits + treatments + paid invoices (revenue history) ----------------
  let invSeq = 0;
  const invNo = (d: string) => `INV${d.replace(/-/g, "")}-${String(++invSeq).padStart(4, "0")}`;
  for (let d = 14; d >= 1; d--) {
    const nVisits = 2 + ((d * 7) % 4);
    for (let i = 0; i < nVisits; i++) {
      const petIdx = (d + i) % petIds.length;
      const pet = await one(`SELECT owner_id FROM pets WHERE pet_id=$1`, [petIds[petIdx]]);
      const doc = i % 2 ? vet1 : vet2;
      const v = await one(
        `INSERT INTO visits (pet_id, doctor_id, visit_date, queue_no, status, chief_complaint, check_in_at, called_at, treated_at, completed_at, created_by)
         VALUES ($1,$2, CURRENT_DATE - $3::int, $4::int, 'COMPLETED', $5,
           (CURRENT_DATE - $3::int) + time '09:00' + ($4::int * interval '35 min'),
           (CURRENT_DATE - $3::int) + time '09:10' + ($4::int * interval '35 min'),
           (CURRENT_DATE - $3::int) + time '09:30' + ($4::int * interval '35 min'),
           (CURRENT_DATE - $3::int) + time '09:45' + ($4::int * interval '35 min'), $6)
         RETURNING visit_id, visit_date::text AS vd`,
        [petIds[petIdx], doc, d, i + 1, ["ท้องเสีย", "คันผิวหนัง", "ตรวจสุขภาพ", "ไอ จาม"][i % 4], recep],
      );
      const diag = ["Gastroenteritis", "Allergic dermatitis", "Healthy - annual check", "Upper respiratory infection"][i % 4];
      const t = await one(
        `INSERT INTO treatments (visit_id, vet_id, symptoms, diagnosis, temperature_c, created_at)
         VALUES ($1,$2,$3,$4,38.6, (CURRENT_DATE - $5::int) + time '09:30') RETURNING treatment_id`,
        [v.visit_id, doc, "อาการตามที่เจ้าของแจ้ง", diag, d],
      );
      const medCode = ["MED-MTZ200", "MED-PRED5", "VAC-DHPPL", "MED-AMX250"][i % 4];
      const med = await one(`SELECT medicine_id, name, unit_price FROM medicines WHERE code=$1`, [medCode]);
      const qty = med.unit_price > 100 ? 1 : 10;
      await q(`INSERT INTO prescriptions (treatment_id, medicine_id, quantity, dosage) VALUES ($1,$2,$3,'ตามแพทย์สั่ง')`,
        [t.treatment_id, med.medicine_id, qty]);
      const items: [string, string, number | null, number, number][] = [
        ["exam", "ค่าตรวจรักษาทั่วไป", null, 1, 300],
        [medCode.startsWith("VAC") ? "vaccine" : "medicine", med.name, med.medicine_id, qty, Number(med.unit_price)],
      ];
      if (i % 3 === 0) items.push(["lab", "ตรวจเลือด CBC", null, 1, 450]);
      const total = items.reduce((s, it) => s + it[3] * it[4], 0);
      const inv = await one(
        `INSERT INTO invoices (invoice_no, owner_id, visit_id, status, subtotal, total, payment_method, paid_amount, paid_at, received_by, created_at)
         VALUES ($1,$2,$3,'paid',$4,$4,$5,$4,(CURRENT_DATE - $6::int) + time '10:00' + ($7::int * interval '35 min'),$8,(CURRENT_DATE - $6::int) + time '09:45')
         RETURNING invoice_id`,
        [invNo(v.vd), pet.owner_id, v.visit_id, total, ["cash", "qr", "card", "transfer"][i % 4], d, i, recep],
      );
      for (const it of items) {
        await q(
          `INSERT INTO invoice_items (invoice_id, item_type, description, medicine_id, visit_id, quantity, unit_price, amount)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [inv.invoice_id, it[0] === "lab" ? "procedure" : it[0], it[1], it[2], v.visit_id, it[3], it[4], it[3] * it[4]],
        );
      }
    }
  }

  // ---------------- today's queue (various states) ----------------
  const todayVisit = (pet: number, no: number, status: string, complaint: string, doc: number | null) =>
    one(`INSERT INTO visits (pet_id, doctor_id, queue_no, status, chief_complaint, called_at, created_by)
         VALUES ($1,$2,$3,$4,$5, CASE WHEN $4::varchar <> 'WAITING' THEN now() END, $6) RETURNING visit_id`,
      [petIds[pet], doc, no, status, complaint, recep]);
  await todayVisit(2, 1, "IN_PROGRESS", "ขาหลังซ้ายเดินกะเผลก", vet2);
  await todayVisit(4, 2, "WAITING", "ไม่กินอาหาร 2 วัน", null);
  await todayVisit(6, 3, "WAITING", "อาเจียน", null);
  // one visit already treated → waiting for dispensing / payment (shows up in POS)
  const disp = await todayVisit(1, 4, "DISPENSING", "เกาหูบ่อย มีกลิ่น", vet1);
  const dt = await one(
    `INSERT INTO treatments (visit_id, vet_id, weight_kg, temperature_c, symptoms, examination, diagnosis, plan)
     VALUES ($1,$2,4.1,38.7,'เกาหูบ่อย 1 สัปดาห์ มีกลิ่น','หูซ้ายแดง มีขี้หูสีน้ำตาล','Otitis externa (L)','หยอดยาวันละ 2 ครั้ง 7 วัน นัดดูอาการ 1 สัปดาห์')
     RETURNING treatment_id`,
    [disp.visit_id, vet1],
  );
  await q(`UPDATE visits SET treated_at = now() WHERE visit_id = $1`, [disp.visit_id]);
  const ear = await one(`SELECT medicine_id, name, unit_price FROM medicines WHERE code = 'MED-EAR'`);
  await q(`INSERT INTO prescriptions (treatment_id, medicine_id, quantity, dosage) VALUES ($1,$2,1,'หยอดหูซ้าย 3 หยด เช้า-เย็น')`, [dt.treatment_id, ear.medicine_id]);
  const earLot = await one(`UPDATE stock_lots SET qty_remaining = qty_remaining - 1 WHERE lot_number = 'OTO-2405' RETURNING lot_id`);
  await q(`INSERT INTO stock_movements (lot_id, change_qty, reason, ref_type, ref_id, created_by) VALUES ($1,-1,'dispense','treatment',$2,$3)`,
    [earLot.lot_id, dt.treatment_id, vet1]);
  const pend = await one(`INSERT INTO invoices (owner_id, visit_id, subtotal, total) VALUES ($1,$2,680,680) RETURNING invoice_id`,
    [ownerIds[0], disp.visit_id]);
  await q(`INSERT INTO invoice_items (invoice_id, item_type, description, service_id, visit_id, quantity, unit_price, amount)
           SELECT $1, 'exam', name, service_id, $2, 1, price, price FROM services WHERE code = 'EXAM'`, [pend.invoice_id, disp.visit_id]);
  await q(`INSERT INTO invoice_items (invoice_id, item_type, description, medicine_id, visit_id, quantity, unit_price, amount)
           VALUES ($1,'medicine',$2,$3,$4,1,$5,$5)`, [pend.invoice_id, ear.name, ear.medicine_id, disp.visit_id, ear.unit_price]);

  // ---------------- vaccinations ----------------
  const vac = (pet: number, code: string, name: string, givenDaysAgo: number, dueIn: number | null, dose = 1) =>
    q(`INSERT INTO vaccinations (pet_id, medicine_id, vaccine_name, dose_no, vaccinated_at, next_due_date, vet_id)
       VALUES ($1,$2,$3,$4, CURRENT_DATE - $5::int, CASE WHEN $6::int IS NULL THEN NULL ELSE CURRENT_DATE + $6::int END, $7)`,
      [petIds[pet], medIds[code], name, dose, givenDaysAgo, dueIn, vet1]);
  await vac(0, "VAC-DHPPL", "วัคซีนรวมสุนัข DHPPi+L", 365, 0, 3);
  await vac(0, "VAC-RAB", "วัคซีนพิษสุนัขบ้า", 340, 25, 2);
  await vac(1, "VAC-FVRCP", "วัคซีนรวมแมว FVRCP", 380, -15, 2);   // overdue
  await vac(2, "VAC-RAB", "วัคซีนพิษสุนัขบ้า", 200, 165, 4);
  await vac(3, "VAC-FVRCP", "วัคซีนรวมแมว FVRCP", 30, 335, 3);
  await vac(5, "VAC-DHPPL", "วัคซีนรวมสุนัข DHPPi+L", 358, 7, 5);
  await vac(6, "VAC-FVRCP", "วัคซีนรวมแมว FVRCP", 21, 7, 1);
  await vac(7, "VAC-RAB", "วัคซีนพิษสุนัขบ้า", 400, -35, 6);        // overdue

  // ---------------- boarding ----------------
  const b = await one(
    `INSERT INTO boardings (pet_id, cage_id, check_in_date, check_out_date, status, daily_rate, feeding_instructions, care_notes, actual_check_in_at, created_by)
     SELECT $1, cage_id, CURRENT_DATE - 2, CURRENT_DATE + 2, 'checked_in', daily_rate,
            'อาหารเม็ด Royal Canin 2 มื้อ (เช้า/เย็น) มื้อละ 1 ถ้วย', 'กลัวเสียงดัง ห้ามให้ไก่', now() - interval '2 days', $2
     FROM cages WHERE code='D-03' RETURNING boarding_id`,
    [petIds[7], recep],
  );
  await q(`INSERT INTO boarding_logs (boarding_id, log_date, feeding, behavior, notes, staff_id) VALUES
    ($1, CURRENT_DATE - 2, 'กินหมด', 'ร่าเริง', 'อาบน้ำแล้ว', $2),
    ($1, CURRENT_DATE - 1, 'กินครึ่งถ้วยมื้อเย็น', 'ปกติ', '-', $2)`, [b.boarding_id, recep]);
  await q(`INSERT INTO boardings (pet_id, cage_id, check_in_date, check_out_date, status, daily_rate, feeding_instructions, actual_check_in_at, created_by)
     SELECT $1, cage_id, CURRENT_DATE - 1, CURRENT_DATE + 3, 'checked_in', daily_rate, 'อาหารเปียก 3 มื้อ', now() - interval '1 day', $2
     FROM cages WHERE code='C-01'`, [petIds[3], recep]);
  await q(`INSERT INTO boardings (pet_id, cage_id, check_in_date, check_out_date, status, daily_rate, created_by)
     SELECT $1, cage_id, CURRENT_DATE + 3, CURRENT_DATE + 6, 'reserved', daily_rate, $2
     FROM cages WHERE code='D-01'`, [petIds[0], recep]);

  await q("COMMIT");
  await client.end();
  console.log("✓ seed complete");
  console.log(`  demo password for all accounts: ${DEMO_PASSWORD}`);
  console.log("  manager@vet.local | reception@vet.local | vet@vet.local | vet2@vet.local | owner@vet.local");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
