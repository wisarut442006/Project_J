-- 004: per-species dosing presets (ค่าตั้งต้นการใช้ยา แยกตามชนิดสัตว์)
-- Set once per medicine × species; the OPD picks the row for the patient's species and fills
-- dose (weight × mg/kg), route, frequency, timing, days and the label note. A medicine with no
-- row for that species is NOT calculated (no cross-species fallback: e.g. some drugs are unsafe in cats/rabbits).
-- Idempotent.

CREATE TABLE IF NOT EXISTS medicine_dose_presets (
  preset_id      SERIAL PRIMARY KEY,
  clinic_id      INT NOT NULL DEFAULT app_clinic_id() REFERENCES clinics(clinic_id),
  medicine_id    INT NOT NULL REFERENCES medicines(medicine_id) ON DELETE CASCADE,
  species        VARCHAR(10) NOT NULL CHECK (species IN ('dog','cat','rabbit','bird','other')),
  dose_mg_per_kg NUMERIC(8,3) NOT NULL CHECK (dose_mg_per_kg > 0),
  max_dose_mg    NUMERIC(10,3) CHECK (max_dose_mg > 0),          -- cap per dose (large animals)
  route          VARCHAR(12) CHECK (route IN ('PO','SC','IM','IV','TOPICAL','OPHTHALMIC','OTIC','INHAL','RECTAL')),
  frequency      VARCHAR(10) CHECK (frequency IN ('ONCE','SID','BID','TID','QID','Q4H','Q6H','EOD','WEEKLY','PRN')),
  timing         VARCHAR(12) CHECK (timing IN ('AFTER_MEAL','BEFORE_MEAL','WITH_MEAL','ANY')),
  duration_days  INT CHECK (duration_days BETWEEN 1 AND 365),
  note           VARCHAR(200),                                    -- printed on the label, e.g. "บดผสมอาหาร"
  updated_by     INT REFERENCES users(user_id),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medicine_dose_presets_one_per_species') THEN
    ALTER TABLE medicine_dose_presets ADD CONSTRAINT medicine_dose_presets_one_per_species UNIQUE (clinic_id, medicine_id, species);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medicine_dose_presets_medicine_id_same_clinic') THEN
    ALTER TABLE medicine_dose_presets ADD CONSTRAINT medicine_dose_presets_medicine_id_same_clinic
      FOREIGN KEY (clinic_id, medicine_id) REFERENCES medicines (clinic_id, medicine_id) ON DELETE CASCADE;
  END IF;
END $$;

ALTER TABLE medicine_dose_presets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON medicine_dose_presets;
CREATE POLICY tenant_isolation ON medicine_dose_presets USING (clinic_id = app_clinic_id()) WITH CHECK (clinic_id = app_clinic_id());

-- carry over the single mg/kg value set in 003 as a dog preset (it was entered with dogs in mind)
INSERT INTO medicine_dose_presets (clinic_id, medicine_id, species, dose_mg_per_kg)
SELECT clinic_id, medicine_id, 'dog', dose_mg_per_kg FROM medicines WHERE dose_mg_per_kg IS NOT NULL
ON CONFLICT (clinic_id, medicine_id, species) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO petcare_tenant;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO petcare_tenant;
