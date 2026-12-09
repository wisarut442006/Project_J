-- =====================================================================
-- ระบบโรงพยาบาลสัตว์ (Veterinary Hospital System) — PostgreSQL schema
-- Normalized (3NF) + constraints that protect stock, billing and boarding
-- Base schema only: db/migrations/*.sql run after it (db:reset does both) and add
-- multi-clinic tenancy (clinic_id + Row-Level Security), licences and PromptPay.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist;   -- for cage double-booking exclusion constraint

DROP TABLE IF EXISTS clinic_license_checks, clinic_documents, clinics, boarding_logs, boardings, cages, invoice_items, invoices,
  stock_movements, prescriptions, vaccinations, treatments, visits, appointments,
  stock_lots, medicines, services, pets, owners, login_throttle, otp_rate, otp_codes, refresh_tokens, user_roles, users, roles CASCADE;
DROP SEQUENCE IF EXISTS owner_hn_seq, invoice_no_seq;

CREATE SEQUENCE owner_hn_seq START 1;
CREATE SEQUENCE invoice_no_seq START 1;

-- ---------------------------------------------------------------------
-- 3.1 Users & access
-- ---------------------------------------------------------------------
CREATE TABLE roles (
  role_id     SERIAL PRIMARY KEY,
  code        VARCHAR(30) NOT NULL UNIQUE,          -- OWNER | RECEPTIONIST | VET | MANAGER
  name_th     VARCHAR(100) NOT NULL,
  description TEXT
);

CREATE TABLE users (
  user_id       SERIAL PRIMARY KEY,
  email         VARCHAR(150) NOT NULL UNIQUE,
  password_hash VARCHAR(100),                         -- bcrypt (salted); NULL = Google-only account
  full_name     VARCHAR(150) NOT NULL,
  phone         VARCHAR(30),
  google_sub    VARCHAR(64) UNIQUE,                   -- Google account id ("sub" claim)
  email_verified_at TIMESTAMPTZ,                      -- set after OTP / Google verification
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_roles (
  user_id INT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  role_id INT NOT NULL REFERENCES roles(role_id) ON DELETE RESTRICT,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE refresh_tokens (
  token_id    SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  token_hash  CHAR(64) NOT NULL UNIQUE,               -- sha256 of the refresh JWT
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One-time passwords for e-mail verification (REGISTER) and password reset.
-- Only an HMAC of the code is stored. At most one live code per e-mail/purpose: a new request
-- deletes the old one, a used/burned code is deleted, and expired codes are purged.
CREATE TABLE otp_codes (
  otp_id      SERIAL PRIMARY KEY,
  email       VARCHAR(150) NOT NULL,
  purpose     VARCHAR(20) NOT NULL CHECK (purpose IN ('REGISTER', 'RESET_PASSWORD')),
  code_hash   CHAR(64) NOT NULL,
  payload     JSONB,                                  -- pending sign-up data (name, phone, password hash)
  attempts    SMALLINT NOT NULL DEFAULT 0,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (email, purpose)
);
CREATE INDEX idx_otp_expires ON otp_codes(expires_at);

-- OTP send rate limit (kept apart from the codes so deleting a code does not reset the limit)
CREATE TABLE otp_rate (
  email        VARCHAR(150) NOT NULL,
  purpose      VARCHAR(20) NOT NULL,
  window_start TIMESTAMPTZ NOT NULL DEFAULT now(),    -- 1-hour window
  sent_count   SMALLINT NOT NULL DEFAULT 0,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (email, purpose)
);

-- Failed password logins per e-mail (also for unknown e-mails, so lockout reveals nothing)
CREATE TABLE login_throttle (
  email          VARCHAR(150) PRIMARY KEY,
  failures       SMALLINT NOT NULL DEFAULT 0,
  last_failed_at TIMESTAMPTZ,
  locked_until   TIMESTAMPTZ
);

-- ---------------------------------------------------------------------
-- 3.2 Medical records: owners & pets
-- ---------------------------------------------------------------------
CREATE TABLE owners (
  owner_id   SERIAL PRIMARY KEY,
  user_id    INT UNIQUE REFERENCES users(user_id) ON DELETE SET NULL,  -- portal account (optional)
  hn         VARCHAR(20) NOT NULL UNIQUE DEFAULT ('HN' || lpad(nextval('owner_hn_seq')::text, 6, '0')),  -- เลขทะเบียนเจ้าของ
  full_name  VARCHAR(150) NOT NULL,
  phone      VARCHAR(30) NOT NULL,
  email      VARCHAR(150),
  address    TEXT,
  line_id    VARCHAR(60),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_owners_phone ON owners(phone);

CREATE TABLE pets (
  pet_id      SERIAL PRIMARY KEY,
  owner_id    INT NOT NULL REFERENCES owners(owner_id) ON DELETE RESTRICT,
  name        VARCHAR(100) NOT NULL,
  species     VARCHAR(30) NOT NULL,                   -- dog | cat | rabbit | bird | other
  breed       VARCHAR(100),
  sex         VARCHAR(10) CHECK (sex IN ('male','female','unknown')),
  neutered    BOOLEAN NOT NULL DEFAULT FALSE,
  birth_date  DATE,
  weight_kg   NUMERIC(6,2),
  color       VARCHAR(60),
  microchip   VARCHAR(30) UNIQUE,
  allergies   TEXT,                                   -- ประวัติแพ้ยา
  notes       TEXT,
  is_deceased BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_pets_owner ON pets(owner_id);

-- ---------------------------------------------------------------------
-- Catalog: billable services (exam fee, procedures)
-- ---------------------------------------------------------------------
CREATE TABLE services (
  service_id SERIAL PRIMARY KEY,
  code       VARCHAR(30) NOT NULL UNIQUE,
  name       VARCHAR(150) NOT NULL,
  category   VARCHAR(30) NOT NULL CHECK (category IN ('exam','procedure','lab','grooming','other')),
  price      NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  is_active  BOOLEAN NOT NULL DEFAULT TRUE
);

-- ---------------------------------------------------------------------
-- 3.4 Pharmacy & stock
-- ---------------------------------------------------------------------
CREATE TABLE medicines (
  medicine_id   SERIAL PRIMARY KEY,
  code          VARCHAR(30) NOT NULL UNIQUE,
  name          VARCHAR(150) NOT NULL,
  category      VARCHAR(20) NOT NULL CHECK (category IN ('medicine','vaccine','supply')),
  unit          VARCHAR(30) NOT NULL,                 -- เม็ด, ขวด, โดส, ml
  indications   TEXT,                                 -- ข้อบ่งใช้
  unit_price    NUMERIC(10,2) NOT NULL CHECK (unit_price >= 0),
  reorder_level INT NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),   -- จุดแจ้งเตือนขั้นต่ำ
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE stock_lots (
  lot_id        SERIAL PRIMARY KEY,
  medicine_id   INT NOT NULL REFERENCES medicines(medicine_id) ON DELETE RESTRICT,
  lot_number    VARCHAR(50) NOT NULL,
  mfg_date      DATE,
  exp_date      DATE NOT NULL,
  cost_per_unit NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (cost_per_unit >= 0),
  qty_received  INT NOT NULL CHECK (qty_received > 0),
  qty_remaining INT NOT NULL CHECK (qty_remaining >= 0),        -- never negative
  received_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_by   INT REFERENCES users(user_id),
  UNIQUE (medicine_id, lot_number),
  CHECK (qty_remaining <= qty_received),
  CHECK (mfg_date IS NULL OR mfg_date <= exp_date)
);
CREATE INDEX idx_lots_fefo ON stock_lots(medicine_id, exp_date, received_at) WHERE qty_remaining > 0;

-- ---------------------------------------------------------------------
-- 3.3 Services & treatment
-- ---------------------------------------------------------------------
CREATE TABLE appointments (
  appointment_id SERIAL PRIMARY KEY,
  pet_id         INT NOT NULL REFERENCES pets(pet_id) ON DELETE CASCADE,
  doctor_id      INT REFERENCES users(user_id),
  appointment_at TIMESTAMPTZ NOT NULL,
  duration_min   INT NOT NULL DEFAULT 30,
  type           VARCHAR(20) NOT NULL CHECK (type IN ('checkup','vaccine','followup','surgery','grooming')),
  reason         TEXT,
  status         VARCHAR(20) NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','confirmed','checked_in','completed','cancelled','no_show')),
  created_by     INT REFERENCES users(user_id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_appt_time ON appointments(appointment_at);

CREATE TABLE visits (
  visit_id        SERIAL PRIMARY KEY,
  pet_id          INT NOT NULL REFERENCES pets(pet_id) ON DELETE RESTRICT,
  doctor_id       INT REFERENCES users(user_id),
  appointment_id  INT UNIQUE REFERENCES appointments(appointment_id),
  visit_date      DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Bangkok')::date,
  queue_no        INT NOT NULL,
  priority        VARCHAR(10) NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','urgent')),
  status          VARCHAR(20) NOT NULL DEFAULT 'WAITING'
                  CHECK (status IN ('WAITING','IN_PROGRESS','DISPENSING','COMPLETED','CANCELLED')),
  chief_complaint TEXT,
  check_in_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  called_at       TIMESTAMPTZ,
  treated_at      TIMESTAMPTZ,
  completed_at    TIMESTAMPTZ,
  created_by      INT REFERENCES users(user_id),
  UNIQUE (visit_date, queue_no)
);
CREATE INDEX idx_visits_date ON visits(visit_date, status);

CREATE TABLE treatments (
  treatment_id   SERIAL PRIMARY KEY,
  visit_id       INT NOT NULL UNIQUE REFERENCES visits(visit_id) ON DELETE RESTRICT,
  vet_id         INT NOT NULL REFERENCES users(user_id),
  weight_kg      NUMERIC(6,2),
  temperature_c  NUMERIC(4,1),
  heart_rate     INT,
  symptoms       TEXT NOT NULL,                       -- Subjective / history
  examination    TEXT,                                -- Objective findings
  diagnosis      TEXT NOT NULL,
  procedures     TEXT,
  plan           TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE prescriptions (
  prescription_id SERIAL PRIMARY KEY,
  treatment_id    INT NOT NULL REFERENCES treatments(treatment_id) ON DELETE CASCADE,
  medicine_id     INT NOT NULL REFERENCES medicines(medicine_id),
  quantity        INT NOT NULL CHECK (quantity > 0),
  dosage          TEXT                                -- วิธีใช้
);

CREATE TABLE vaccinations (
  vaccine_record_id SERIAL PRIMARY KEY,
  pet_id            INT NOT NULL REFERENCES pets(pet_id) ON DELETE CASCADE,
  treatment_id      INT REFERENCES treatments(treatment_id) ON DELETE SET NULL,
  medicine_id       INT REFERENCES medicines(medicine_id),
  vaccine_name      VARCHAR(150) NOT NULL,
  dose_no           INT NOT NULL DEFAULT 1,
  vaccinated_at     DATE NOT NULL,
  next_due_date     DATE,                              -- กำหนดเข็มถัดไป
  vet_id            INT REFERENCES users(user_id),
  notes             TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (next_due_date IS NULL OR next_due_date > vaccinated_at)
);
CREATE INDEX idx_vacc_due ON vaccinations(next_due_date);

-- Audit trail of every stock change (receive / dispense / adjust)
CREATE TABLE stock_movements (
  movement_id SERIAL PRIMARY KEY,
  lot_id      INT NOT NULL REFERENCES stock_lots(lot_id),
  change_qty  INT NOT NULL,
  reason      VARCHAR(20) NOT NULL CHECK (reason IN ('receive','dispense','adjust')),
  ref_type    VARCHAR(20),                             -- treatment | invoice | manual
  ref_id      INT,
  created_by  INT REFERENCES users(user_id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 3.5 Pet hotel
-- ---------------------------------------------------------------------
CREATE TABLE cages (
  cage_id    SERIAL PRIMARY KEY,
  code       VARCHAR(20) NOT NULL UNIQUE,
  size       VARCHAR(5) NOT NULL CHECK (size IN ('S','M','L','XL')),
  cage_type  VARCHAR(20) NOT NULL CHECK (cage_type IN ('dog','cat','small_pet')),
  daily_rate NUMERIC(10,2) NOT NULL CHECK (daily_rate >= 0),
  status     VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance'))
);

CREATE TABLE boardings (
  boarding_id          SERIAL PRIMARY KEY,
  pet_id               INT NOT NULL REFERENCES pets(pet_id) ON DELETE RESTRICT,
  cage_id              INT NOT NULL REFERENCES cages(cage_id),
  check_in_date        DATE NOT NULL,
  check_out_date       DATE NOT NULL,                  -- planned
  status               VARCHAR(20) NOT NULL DEFAULT 'reserved'
                       CHECK (status IN ('reserved','checked_in','checked_out','cancelled')),
  daily_rate           NUMERIC(10,2) NOT NULL,
  feeding_instructions TEXT,
  care_notes           TEXT,                           -- ข้อควรระวัง
  actual_check_in_at   TIMESTAMPTZ,
  actual_check_out_at  TIMESTAMPTZ,
  created_by           INT REFERENCES users(user_id),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (check_out_date > check_in_date),
  -- Double-booking guard at the DB level: no two active stays overlap on one cage
  CONSTRAINT no_cage_overlap EXCLUDE USING gist (
    cage_id WITH =,
    daterange(check_in_date, check_out_date, '[)') WITH &&
  ) WHERE (status IN ('reserved','checked_in'))
);

CREATE TABLE boarding_logs (
  log_id      SERIAL PRIMARY KEY,
  boarding_id INT NOT NULL REFERENCES boardings(boarding_id) ON DELETE CASCADE,
  log_date    DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Bangkok')::date,
  feeding     TEXT,
  medication  TEXT,
  behavior    TEXT,
  notes       TEXT,
  staff_id    INT REFERENCES users(user_id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 3.4 Billing
-- ---------------------------------------------------------------------
CREATE TABLE invoices (
  invoice_id     SERIAL PRIMARY KEY,
  invoice_no     VARCHAR(30) NOT NULL UNIQUE DEFAULT ('INV' || to_char(now() AT TIME ZONE 'Asia/Bangkok', 'YYYYMMDD') || '-' || lpad(nextval('invoice_no_seq')::text, 5, '0')),
  owner_id       INT NOT NULL REFERENCES owners(owner_id),
  visit_id       INT REFERENCES visits(visit_id),      -- originating visit (if any)
  status         VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','void')),
  subtotal       NUMERIC(12,2) NOT NULL DEFAULT 0,
  discount       NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  total          NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  payment_method VARCHAR(20) CHECK (payment_method IN ('cash','card','transfer','qr')),
  paid_amount    NUMERIC(12,2),
  paid_at        TIMESTAMPTZ,
  received_by    INT REFERENCES users(user_id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_invoices_status ON invoices(status, created_at);
-- one open bill per owner: exam, meds and boarding charges merge into one bill
CREATE UNIQUE INDEX uq_one_pending_invoice_per_owner ON invoices(owner_id) WHERE status = 'pending';

CREATE TABLE invoice_items (
  item_id     SERIAL PRIMARY KEY,
  invoice_id  INT NOT NULL REFERENCES invoices(invoice_id) ON DELETE CASCADE,
  item_type   VARCHAR(20) NOT NULL CHECK (item_type IN ('exam','procedure','medicine','vaccine','boarding','other')),
  description VARCHAR(200) NOT NULL,
  medicine_id INT REFERENCES medicines(medicine_id),
  service_id  INT REFERENCES services(service_id),
  visit_id    INT REFERENCES visits(visit_id),
  boarding_id INT REFERENCES boardings(boarding_id),
  quantity    NUMERIC(10,2) NOT NULL CHECK (quantity > 0),
  unit_price  NUMERIC(10,2) NOT NULL CHECK (unit_price >= 0),
  amount      NUMERIC(12,2) NOT NULL
);
CREATE INDEX idx_items_invoice ON invoice_items(invoice_id);

