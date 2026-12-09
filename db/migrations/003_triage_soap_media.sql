-- =====================================================================
-- 003 — Phase 1 medical records: triage, full SOAP, structured prescriptions, medical images
-- Idempotent. Existing rows keep their values; every new column is nullable or has a default.
-- =====================================================================

-- Nurse / vet assistant: triage, images, read-only patient data (no billing, no treatment sign-off)
INSERT INTO roles (code, name_th, description)
VALUES ('NURSE', 'พยาบาล / ผู้ช่วยสัตวแพทย์', 'คัดกรอง ชั่งน้ำหนัก วัดสัญญาณชีพ และแนบรูปผลตรวจ')
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------------
-- Triage (ขั้นคัดกรอง) — recorded on the visit while the pet waits; the vet's treatment copies it
-- ---------------------------------------------------------------------
ALTER TABLE visits
  ADD COLUMN IF NOT EXISTS weight_kg        NUMERIC(6,2) CHECK (weight_kg IS NULL OR (weight_kg > 0 AND weight_kg < 1000)),
  ADD COLUMN IF NOT EXISTS temperature_c    NUMERIC(4,1) CHECK (temperature_c IS NULL OR temperature_c BETWEEN 25 AND 45),
  ADD COLUMN IF NOT EXISTS heart_rate       INT          CHECK (heart_rate IS NULL OR heart_rate BETWEEN 10 AND 400),
  ADD COLUMN IF NOT EXISTS respiratory_rate INT          CHECK (respiratory_rate IS NULL OR respiratory_rate BETWEEN 2 AND 200),
  ADD COLUMN IF NOT EXISTS hpi              TEXT,        -- ประวัติการเจ็บป่วย: เป็นมากี่วัน ยาที่กินมา อาหาร
  ADD COLUMN IF NOT EXISTS triage_note      TEXT,
  ADD COLUMN IF NOT EXISTS triaged_at       TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS triaged_by       INT REFERENCES users(user_id);

-- ---------------------------------------------------------------------
-- SOAP: S = symptoms (+hpi), O = examination + vitals, A = differential list + diagnosis (definitive),
-- P = procedures / plan / advice / prescriptions / follow-up
-- ---------------------------------------------------------------------
ALTER TABLE treatments
  ADD COLUMN IF NOT EXISTS respiratory_rate       INT CHECK (respiratory_rate IS NULL OR respiratory_rate BETWEEN 2 AND 200),
  ADD COLUMN IF NOT EXISTS hpi                    TEXT,
  ADD COLUMN IF NOT EXISTS differential_diagnoses TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS advice                 TEXT,          -- คำแนะนำสำหรับเจ้าของ
  ADD COLUMN IF NOT EXISTS internal_note          TEXT,          -- หมายเหตุภายใน: never sent to owners / other clinics
  ADD COLUMN IF NOT EXISTS released_at            TIMESTAMPTZ;   -- future owner app: when results were released to the owner

-- Structured prescription (the old free-text `dosage` stays as the printed label text)
ALTER TABLE prescriptions
  ADD COLUMN IF NOT EXISTS dose_amount   NUMERIC(10,3) CHECK (dose_amount IS NULL OR dose_amount > 0),
  ADD COLUMN IF NOT EXISTS dose_unit     VARCHAR(10),            -- mg | ml | tab | cap | drop | unit | g
  ADD COLUMN IF NOT EXISTS route         VARCHAR(12) CHECK (route IS NULL OR route IN ('PO','SC','IM','IV','TOPICAL','OPHTHALMIC','OTIC','INHAL','RECTAL')),
  ADD COLUMN IF NOT EXISTS frequency     VARCHAR(8)  CHECK (frequency IS NULL OR frequency IN ('ONCE','SID','BID','TID','QID','Q4H','Q6H','EOD','WEEKLY','PRN')),
  ADD COLUMN IF NOT EXISTS timing        VARCHAR(12) CHECK (timing IS NULL OR timing IN ('BEFORE_MEAL','AFTER_MEAL','WITH_MEAL','ANY')),
  ADD COLUMN IF NOT EXISTS duration_days INT CHECK (duration_days IS NULL OR duration_days BETWEEN 1 AND 365);

-- Dosing reference for weight-based calculation (optional per medicine)
ALTER TABLE medicines
  ADD COLUMN IF NOT EXISTS strength_mg    NUMERIC(10,3) CHECK (strength_mg IS NULL OR strength_mg > 0),     -- mg per unit (เม็ด / ml)
  ADD COLUMN IF NOT EXISTS dose_mg_per_kg NUMERIC(10,3) CHECK (dose_mg_per_kg IS NULL OR dose_mg_per_kg > 0); -- usual dose

-- One identity per animal across clinics (phase 3: referral / transfer). Not used by screens yet.
ALTER TABLE pets ADD COLUMN IF NOT EXISTS global_patient_id UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS idx_pets_global_patient ON pets(clinic_id, global_patient_id);
CREATE INDEX IF NOT EXISTS idx_pets_microchip ON pets(microchip) WHERE microchip IS NOT NULL;

-- ---------------------------------------------------------------------
-- Medical images (รูปผลตรวจ). Bytes live in object storage (src/lib/storage): local folder now,
-- S3/R2 later. storage_key has no clinic in it, so a referral can point at the same file.
-- Rows are never deleted (medical record): deleted_at hides them.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS medical_files (
  file_id       SERIAL PRIMARY KEY,
  clinic_id     INT NOT NULL DEFAULT app_clinic_id() REFERENCES clinics(clinic_id),
  pet_id        INT NOT NULL REFERENCES pets(pet_id) ON DELETE RESTRICT,
  visit_id      INT REFERENCES visits(visit_id),
  category      VARCHAR(20) NOT NULL CHECK (category IN ('lab','rapid_test','imaging','microscopy','progression')),
  label         VARCHAR(100),                      -- e.g. CBC, FIV/FeLV, X-ray Lateral, Ear cytology, Wound day 7
  caption       TEXT,
  taken_at      DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Bangkok')::date,
  storage_key   VARCHAR(200) NOT NULL UNIQUE,
  thumb_key     VARCHAR(200),
  original_name VARCHAR(200),
  mime          VARCHAR(60) NOT NULL,
  size_bytes    INT NOT NULL,
  width         INT,
  height        INT,
  sha256        CHAR(64) NOT NULL,
  owner_visible BOOLEAN NOT NULL DEFAULT FALSE,    -- future owner app
  uploaded_by   INT REFERENCES users(user_id),
  uploaded_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ,
  deleted_by    INT REFERENCES users(user_id),
  delete_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_medical_files_pet ON medical_files(pet_id, category, taken_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_medical_files_visit ON medical_files(visit_id) WHERE visit_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_files_pet_id_same_clinic') THEN
    ALTER TABLE medical_files ADD CONSTRAINT medical_files_pet_id_same_clinic FOREIGN KEY (clinic_id, pet_id) REFERENCES pets (clinic_id, pet_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_files_visit_id_same_clinic') THEN
    ALTER TABLE medical_files ADD CONSTRAINT medical_files_visit_id_same_clinic FOREIGN KEY (clinic_id, visit_id) REFERENCES visits (clinic_id, visit_id);
  END IF;
END $$;

ALTER TABLE medical_files ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON medical_files;
CREATE POLICY tenant_isolation ON medical_files USING (clinic_id = app_clinic_id()) WITH CHECK (clinic_id = app_clinic_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO petcare_tenant;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO petcare_tenant;
