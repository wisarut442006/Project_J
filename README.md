# PetCare — ระบบโรงพยาบาลสัตว์

ระบบบริหารจัดการโรงพยาบาลสัตว์ครบวงจร พัฒนาด้วย **Next.js 16 (App Router) + React 19 + Tailwind CSS 4 + PostgreSQL**

- 4 บทบาท (RBAC): เจ้าของสัตว์, พนักงานต้อนรับ, สัตวแพทย์, ผู้จัดการ
- 13 หน้าจอ ตามเอกสารออกแบบ (Desktop สำหรับเจ้าหน้าที่ / Mobile-first สำหรับพอร์ทัลเจ้าของสัตว์)
- JWT Access Token (30 นาที) + Refresh Token (7 วัน, หมุนเวียนใช้ครั้งเดียว, เก็บ hash ใน DB) / bcrypt
- ACID Transactions: ตัดสต็อก FEFO + Rollback, รวมบิลเดียว, ล็อกกรงป้องกันจองซ้อน

## เริ่มต้นใช้งาน

```bash
npm install
cp .env.example .env.local      # แก้ DATABASE_URL / JWT secrets ตามต้องการ
npm run db:up                   # (ทางเลือก) เปิด PostgreSQL 17 ผ่าน Docker ที่พอร์ต 5544
npm run db:reset                # สร้างตาราง (db/schema.sql) + ข้อมูลตัวอย่าง
npm run dev                     # http://localhost:3000
# หรือ HTTPS (สร้าง certificate ด้วย mkcert ให้อัตโนมัติในครั้งแรก, เก็บใน ./certificates)
npm run dev:https               # https://localhost:3100  → ตั้ง APP_URL=https://localhost:3100
```

ใช้ PostgreSQL ที่ติดตั้งในเครื่องก็ได้ ให้แก้ `DATABASE_URL` ใน `.env.local` ให้ชี้ไปยังฐานข้อมูลนั้น (ต้องมี extension `btree_gist` ซึ่งมาพร้อม PostgreSQL)

### บัญชีทดลอง (รหัสผ่าน `password123`)

| บทบาท | อีเมล |
|---|---|
| ผู้จัดการ / Admin | manager@vet.local |
| พนักงานต้อนรับ | reception@vet.local |
| สัตวแพทย์ | vet@vet.local, vet2@vet.local |
| เจ้าของสัตว์ | owner@vet.local |

### ทดสอบระบบส่วนหลัง (ตารางที่ 6.2)

```bash
npm run db:reset && npm run dev        # terminal 1
npm run test:api                       # terminal 2  (ใช้ BASE_URL หรือ APP_URL, ค่าเริ่มต้น http://localhost:3000)
npm run test:api:https                 # เมื่อรันด้วย dev:https (เชื่อถือ certificate ของ mkcert)
```

ครอบคลุม TC-BE-01 … TC-BE-06 และกรณีเพิ่มเติม: การจองกรงพร้อมกัน (double booking), การนำ refresh token เก่ามาใช้ซ้ำ, เจ้าของสัตว์ดูข้อมูลสัตว์ของผู้อื่น, สมัครสมาชิก + OTP, ลืมรหัสผ่าน, OTP ผิดเกินกำหนด, Google OAuth state

## สมัครสมาชิก / ลืมรหัสผ่าน (OTP) / Google

| หน้า | ขั้นตอน |
|---|---|
| `/register` | กรอกชื่อ อีเมล เบอร์โทร รหัสผ่าน → รับ OTP 6 หลักทางอีเมล → ยืนยัน → สร้างบัญชีเจ้าของสัตว์ (OWNER) + ทะเบียนเจ้าของ แล้วเข้าสู่ระบบทันที (ถ้าต้อนรับเคยลงทะเบียนเจ้าของด้วยอีเมลเดียวกันไว้ จะเชื่อมกับทะเบียนเดิม) |
| `/forgot-password` | กรอกอีเมล → รับ OTP → ตั้งรหัสผ่านใหม่ → ออกจากระบบทุกอุปกรณ์เดิม แล้วเข้าสู่ระบบ |
| ปุ่ม Google | OAuth 2.0 + PKCE: บัญชีที่มีอีเมลตรงกันจะถูกเชื่อมอัตโนมัติ, ผู้ใช้ใหม่กรอกเบอร์โทรเพิ่มเพื่อสร้างบัญชีเจ้าของสัตว์ |

ความปลอดภัยของ OTP: เก็บเฉพาะ HMAC ของรหัส, หมดอายุ 10 นาที, ใช้ได้ครั้งเดียว, ผิดได้ 5 ครั้ง, ขอใหม่ได้ทุก 60 วินาที (สูงสุด 5 ครั้ง/ชั่วโมง), ลืมรหัสผ่านตอบเหมือนกันทุกอีเมล (ไม่บอกว่ามีบัญชีหรือไม่)
- เก็บรหัสที่ใช้ได้อยู่เพียง 1 รหัสต่ออีเมล: ขอใหม่ → ลบรหัสเก่า, ใช้แล้ว/ผิดครบ 5 ครั้ง → ลบ, หมดอายุ → ลบทุกครั้งที่มีคำขอ OTP และทุก 5 นาที (`src/instrumentation.ts`)

ล็อกอินผิด: ใส่รหัสผ่านผิดติดกัน 5 ครั้ง → ล็อกอีเมลนั้น 15 นาที (HTTP 429 แม้ใส่รหัสถูก) ปลดล็อกได้ด้วย "ลืมรหัสผ่าน" หรือผู้จัดการตั้งรหัสผ่านใหม่ให้ในหน้าผู้ใช้งาน ปรับค่าได้ที่ `src/lib/services/loginThrottle.ts`

อัปเกรดฐานข้อมูลเดิมโดยไม่ลบข้อมูล: `npm run db:migrate` (ไฟล์ใน `db/migrations`)

**ส่งอีเมล:** ตั้งค่า `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` ใน `.env.local` (Gmail: `smtp.gmail.com` พอร์ต 465 + App Password). ถ้าไม่ตั้งค่า ระบบจะพิมพ์ OTP ใน console ของเซิร์ฟเวอร์และแสดงบนหน้าจอ (เฉพาะโหมดพัฒนา)

**Google:** Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID (Web application) → Authorized redirect URI: `<APP_URL>/api/auth/google/callback` ให้ตรงทุกตัวอักษร เช่น `https://localhost:3100/api/auth/google/callback` (ลงทะเบียนได้หลาย URI) → ใส่ `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` ใน `.env.local` แล้วรีสตาร์ท `npm run dev`

## หลายคลินิก (SaaS) และการยืนยันใบอนุญาต

- คลินิกสมัครที่ `/register/clinic` (ยืนยันอีเมลด้วย OTP) → ต้องแนบใบอนุญาตที่ `/onboarding` ก่อนใช้งาน (แบบ สส.๓, สส.๔, ใบประกอบวิชาชีพ)
- กฎตรวจสอบ + Gatekeeper: `src/lib/license.ts` · วิเคราะห์เอกสาร/Regex/กฎ: `docs/clinic-license-verification.md` · JSON Schema: `docs/license-extraction.schema.json`
- แยกข้อมูลแต่ละคลินิกด้วย PostgreSQL Row-Level Security (`db/migrations/002_multi_clinic.sql`, `src/lib/db.ts` → `runAsClinic`) — ข้อมูลเดิมและบัญชีทดลองอยู่ในคลินิก #1
- QR พร้อมเพย์ในหน้าคิดเงิน: ตั้งเลขพร้อมเพย์ที่ ผู้ใช้งานและสิทธิ์ → ข้อมูลคลินิก (ระบบไม่ได้รับแจ้งเมื่อเงินเข้า ต้องตรวจยอดก่อนกดปิดบิล)
- อัปเกรดฐานข้อมูลเดิม: `npm run db:migrate`

## เวชระเบียน: คัดกรอง, SOAP, สั่งยา, รูปผลตรวจ
- **คัดกรอง (พยาบาล/ผู้ช่วย, role `NURSE`)** — ปุ่ม “คัดกรอง” ที่หน้าคิว: น้ำหนัก, T, HR, RR, อาการสำคัญ, HPI พร้อมเตือนค่าผิดปกติตามชนิดสัตว์ → ค่าถูกดึงไปหน้า OPD อัตโนมัติ (`PUT /api/visits/:id/triage`)
- **OPD แบบ SOAP** — วินิจฉัยแยกโรค (หลายรายการ) + วินิจฉัยสุดท้าย, คำแนะนำเจ้าของ, บันทึกภายใน (ไม่แสดงให้เจ้าของ/ไม่ส่งต่อ)
- **สั่งยาแบบโครงสร้าง + ค่าตั้งต้นแยกชนิดสัตว์** — ตั้งที่หน้าคลังยา (ความแรง mg/หน่วย + ตาราง หมา/แมว/กระต่าย: mg/kg, สูงสุด, วิธีให้, ความถี่, มื้อ, วัน, หมายเหตุฉลาก).
  หน้า OPD เลือกยาแล้วคำนวณ น้ำหนัก × mg/kg ปัดเป็น ¼ เม็ด และกรอกวิธีใช้/จำนวนจ่ายให้ โดย **ไม่ใช้ค่าข้ามชนิดสัตว์** และเตือนเมื่อ: ไม่มีน้ำหนัก, ไม่มีค่าตั้งต้นของชนิดนั้น, เกินขนาดสูงสุด, ปัดต่างเกิน 15%, น้ำหนักเปลี่ยนหลังคำนวณ, ชื่อยาตรงกับประวัติแพ้ยา (`PUT /api/medicines/:id/presets`).
  ค่าใน `db/demo-dose-presets.sql` เป็น **ตัวอย่างสำหรับเดโมเท่านั้น**
- **รูปผลตรวจ 5 หมวด** (Lab, Rapid test, X-ray/US, กล้องจุลทรรศน์, ติดตามอาการ) — อัปโหลดจากคัดกรอง/OPD/หน้าประวัติสัตว์, กรองตามหมวด, เทียบก่อน/หลัง.
  ระบบลบ EXIF/GPS, ทำรูปย่อ, ตรวจชนิดไฟล์จากเนื้อไฟล์, ลบแบบซ่อน (ต้องมีเหตุผล). ไฟล์เก็บที่ `.media/` (`MEDIA_DIR`) ผ่าน `src/lib/storage` — เฟส 2 จะเพิ่ม S3/R2
- ฐานข้อมูลเดิม: `npm run db:migrate` (ใช้ซ้ำได้) แล้ว `psql … -f db/demo-dose-presets.sql` ถ้าต้องการค่าตัวอย่าง

## หน้าจอ (13)

| # | หน้าจอ | Path | บทบาท |
|---|---|---|---|
| 1 | เข้าสู่ระบบ / สมัครสมาชิก / ลืมรหัสผ่าน | `/login`, `/register`, `/forgot-password` | Public |
| 2 | พอร์ทัลเจ้าของสัตว์ (Mobile) | `/portal` | Owner |
| 3 | Dashboard ภาพรวมคลินิก | `/dashboard` | Staff (ยอดขายเฉพาะ Manager) |
| 4 | ทะเบียนเจ้าของและสัตว์เลี้ยง | `/patients`, `/patients/[id]` | Staff |
| 5 | ระบบนัดหมาย (ปฏิทินรายสัปดาห์) | `/appointments` | Staff |
| 6 | คิวตรวจรายวัน (State board) | `/queue` | Staff |
| 7 | บันทึกการตรวจรักษา (OPD) | `/opd` | Vet, Manager (บันทึกได้เฉพาะ Vet) |
| 8 | ตารางและประวัติวัคซีน | `/vaccines` | Staff |
| 9 | คลังยาแยกล็อต | `/inventory` | Staff (รับเข้า/แก้ไขเฉพาะ Manager) |
| 10 | รับฝากเลี้ยง (Pet Hotel) | `/hotel` | Receptionist, Manager |
| 11 | คิดเงินและออกใบเสร็จ (POS) | `/billing` | Receptionist, Manager |
| 12 | รายงาน | `/reports` | Manager |
| 13 | ผู้ใช้งานและสิทธิ์ | `/settings` | Manager |

## Workflow & State Machine

```
นัดหมาย / Walk-in → [ต้อนรับ] ลงทะเบียน + เปิดคิว  ─────────────► WAITING
                    [สัตวแพทย์] เรียกคิว  PATCH /visits/:id/call ─► IN_PROGRESS
                    [สัตวแพทย์] บันทึกการรักษา POST /visits/:id/treatment
                       └ 1 transaction: treatment + prescriptions + ตัดสต็อก FEFO
                         + vaccinations (นัดเข็มถัดไป) + บิล + นัดติดตาม ────► DISPENSING
                    [การเงิน] รับชำระ POST /invoices/pay ───────────────────► COMPLETED
```

Pet Hotel: เลือกช่วงวันที่ → ดูกรงว่าง → check-in (ล็อกแถวกรง `FOR UPDATE` + exclusion constraint `no_cage_overlap`) → บันทึกการดูแลรายวัน → check-out (คำนวณจำนวนคืน → ส่งยอดเข้าบิลค้างชำระของเจ้าของ)

## API (prefix `/api`)

| Method | Endpoint | Roles |
|---|---|---|
| POST | /auth/login · /auth/refresh · /auth/logout | Public |
| POST | /auth/register · /auth/register/verify | Public |
| POST | /auth/forgot-password · /auth/reset-password | Public |
| GET | /auth/google → /auth/google/callback · GET /auth/google/pending · POST /auth/google/complete | Public |
| GET | /auth/providers | Public |
| GET | /auth/me | ทุก Role |
| GET / POST | /owners | Staff / Receptionist, Manager |
| GET / POST | /pets | Staff / Receptionist, Manager |
| GET | /pets/:id | ทุก Role (Owner เฉพาะสัตว์ของตน) |
| GET / POST | /appointments | ทุก Role |
| PATCH | /appointments/:id/status | Receptionist, Vet, Manager |
| GET | /visits/today | Receptionist, Vet, Manager |
| POST | /visits | Receptionist, Manager |
| PATCH | /visits/:id/call | Veterinarian |
| POST | /visits/:id/treatment | Veterinarian |
| GET | /medicines | Receptionist, Vet, Manager |
| POST | /stock-lots | Manager |
| POST | /stock-lots/dispense | Receptionist, Vet, Manager |
| GET | /boardings/cages?from&to | Receptionist, Manager |
| POST | /boardings/check-in · /boardings/:id/check-out | Receptionist, Manager |
| GET | /invoices/pending | Receptionist, Manager |
| POST | /invoices/pay | Receptionist, Manager |
| GET | /invoices/:id/pdf | Receptionist, Manager, Owner |
| GET | /reports/dashboard · /reports/low-stock | Manager |

เพิ่มเติม: `/portal`, `/doctors`, `/vaccinations`, `/services`, `/cages`, `/users`, `/roles`, `/boardings/:id/logs|arrive|cancel`, `/invoices/:id/items`, `/reports/revenue`, `/reports/operations`

การตอบกลับข้อผิดพลาด: 400 ข้อมูลไม่ถูกต้อง/สต็อกไม่พอ · 401 ไม่ได้เข้าสู่ระบบ · 403 นอกสิทธิ์ · 404 ไม่พบ · 409 สถานะขัดแย้ง/จองซ้อน

## โครงสร้างโปรเจกต์

```
db/schema.sql            ตารางทั้งหมด + constraints (CHECK, EXCLUDE, partial unique)
db/seed.ts               ข้อมูลตัวอย่าง
src/proxy.ts             ป้องกันหน้าเว็บตามบทบาท (Next 16 "proxy" = middleware เดิม)
src/lib/api.ts           route() wrapper: ตรวจ JWT + RBAC (403) + แปลง error
src/lib/auth.ts          JWT sign/verify
src/lib/db.ts            pg Pool + withTransaction()
src/lib/services/        stock.ts (FEFO), billing.ts (รวมบิล), session.ts, ...
src/app/api/**           RESTful route handlers
src/app/(staff)/**       หน้าจอเจ้าหน้าที่ (sidebar)
src/app/portal           พอร์ทัลเจ้าของสัตว์
tests/backend.test.ts    integration tests
```

## โทนสี

| ใช้กับ | สี |
|---|---|
| Primary — ปุ่มหลัก, แถบเมนู | Teal `#0D9488` (teal-600) |
| Accent — ไฮไลต์, แจ้งเตือนนัด, Badge | Amber `#F59E0B` (amber-500) |
| พื้นหลัง / การ์ด | `#F8FAFC` (slate-50) / `#FFFFFF` |
| หัวข้อ / เนื้อหา | `#0F172A` (slate-900) / `#475569` (slate-600) |

ฟอนต์ใบเสร็จ PDF: Sarabun (SIL Open Font License) ใน `assets/fonts`
