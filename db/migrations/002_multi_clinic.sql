-- =====================================================================
-- 002 — Multi-clinic (SaaS) + clinic licence verification + PromptPay
-- Idempotent: safe to run again. Existing data is kept and assigned to clinic #1.
--
-- Tenant isolation is enforced by PostgreSQL Row-Level Security, not by each query:
--  * every clinic-owned table has clinic_id (DEFAULT app_clinic_id())
--  * the app runs each request's statements as role petcare_tenant with app.clinic_id set
--    (see src/lib/db.ts), so a query that forgets "WHERE clinic_id" still only sees its clinic
--  * composite foreign keys (clinic_id, x_id) stop a row from pointing at another clinic's row
-- =====================================================================

-- Current request's clinic (NULL outside a tenant context)
CREATE OR REPLACE FUNCTION app_clinic_id() RETURNS int
  LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.clinic_id', true), '')::int $$;

CREATE TABLE IF NOT EXISTS clinics (
  clinic_id    SERIAL PRIMARY KEY,
  name         VARCHAR(200) NOT NULL,
  clinic_type  VARCHAR(20) NOT NULL DEFAULT 'no_overnight' CHECK (clinic_type IN ('overnight', 'no_overnight')),
  phone        VARCHAR(30),
  email        VARCHAR(150),
  address      TEXT,
  province     VARCHAR(80),
  tax_id       VARCHAR(20),
  promptpay_id VARCHAR(20),                                -- phone (10) / national or tax id (13) / e-wallet (15)
  status       VARCHAR(20) NOT NULL DEFAULT 'pending_license'
               CHECK (status IN ('pending_license', 'active', 'suspended')),
  activated_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Existing data becomes clinic #1 (already operating, so active)
INSERT INTO clinics (clinic_id, name, clinic_type, phone, address, province, status, activated_at)
VALUES (1, 'โรงพยาบาลสัตว์ เพ็ทแคร์', 'overnight', '02-123-4567', '123 ถ.สุขภาพดี แขวงรักสัตว์ เขตบางรัก กรุงเทพฯ 10110', 'กรุงเทพมหานคร', 'active', now())
ON CONFLICT (clinic_id) DO NOTHING;
SELECT setval('clinics_clinic_id_seq', GREATEST((SELECT max(clinic_id) FROM clinics), 1));

-- Uploaded licence files (สส.๓ / สส.๔ / ใบอนุญาตประกอบวิชาชีพ)
CREATE TABLE IF NOT EXISTS clinic_documents (
  doc_id      SERIAL PRIMARY KEY,
  clinic_id   INT NOT NULL DEFAULT app_clinic_id(),
  kind        VARCHAR(20) NOT NULL CHECK (kind IN ('SS3', 'SS4', 'VET_LICENSE')),
  filename    VARCHAR(200) NOT NULL,
  mime        VARCHAR(60) NOT NULL,
  size_bytes  INT NOT NULL,
  sha256      CHAR(64) NOT NULL,
  data        BYTEA NOT NULL,
  uploaded_by INT REFERENCES users(user_id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every licence submission: the typed key fields (extraction JSON) and the verifier's result
CREATE TABLE IF NOT EXISTS clinic_license_checks (
  check_id   SERIAL PRIMARY KEY,
  clinic_id  INT NOT NULL DEFAULT app_clinic_id(),
  extraction JSONB NOT NULL,                              -- docs/license-extraction.schema.json
  result     JSONB NOT NULL,                              -- per-rule outcome
  passed     BOOLEAN NOT NULL,
  checked_by INT REFERENCES users(user_id),
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Staff / portal accounts belong to one clinic
ALTER TABLE users ADD COLUMN IF NOT EXISTS clinic_id INT REFERENCES clinics(clinic_id);
UPDATE users SET clinic_id = 1 WHERE clinic_id IS NULL;
ALTER TABLE users ALTER COLUMN clinic_id SET DEFAULT app_clinic_id();
CREATE INDEX IF NOT EXISTS idx_users_clinic ON users(clinic_id);

-- ---------------------------------------------------------------------
-- clinic_id + RLS on every clinic-owned table
-- ---------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['owners','pets','services','medicines','stock_lots','appointments','visits','treatments',
                           'prescriptions','vaccinations','stock_movements','cages','boardings','boarding_logs',
                           'invoices','invoice_items','clinic_documents','clinic_license_checks'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS clinic_id INT', t);
    EXECUTE format('UPDATE %I SET clinic_id = 1 WHERE clinic_id IS NULL', t);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN clinic_id SET DEFAULT app_clinic_id(), ALTER COLUMN clinic_id SET NOT NULL', t);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = t || '_clinic_fk') THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (clinic_id) REFERENCES clinics(clinic_id)', t, t || '_clinic_fk');
    END IF;
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I(clinic_id)', 'idx_' || t || '_clinic', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (clinic_id = app_clinic_id()) WITH CHECK (clinic_id = app_clinic_id())', t);
  END LOOP;
END $$;

-- users: staff routes see only their clinic's accounts. Sign-in / sign-up run outside the tenant
-- role (RLS bypassed) because they must find an e-mail across all clinics.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON users;
CREATE POLICY tenant_isolation ON users USING (clinic_id = app_clinic_id()) WITH CHECK (clinic_id = app_clinic_id());

-- clinics: a tenant sees only its own row
ALTER TABLE clinics ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON clinics;
CREATE POLICY tenant_isolation ON clinics USING (clinic_id = app_clinic_id()) WITH CHECK (clinic_id = app_clinic_id());

-- Codes / numbers are unique per clinic, not globally
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('services',  'services_code_key',               'services_clinic_code_key',      'clinic_id, code'),
      ('medicines', 'medicines_code_key',              'medicines_clinic_code_key',     'clinic_id, code'),
      ('cages',     'cages_code_key',                  'cages_clinic_code_key',         'clinic_id, code'),
      ('pets',      'pets_microchip_key',              'pets_clinic_microchip_key',     'clinic_id, microchip'),
      ('visits',    'visits_visit_date_queue_no_key',  'visits_clinic_date_queue_key',  'clinic_id, visit_date, queue_no')
    ) v(tbl, old_name, new_name, cols) LOOP
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', r.tbl, r.old_name);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = r.new_name) THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I UNIQUE (%s)', r.tbl, r.new_name, r.cols);
    END IF;
  END LOOP;
END $$;

-- Same-clinic references: (clinic_id, pk) keys on parents + composite FKs on children.
-- Added next to the existing single-column FKs, which keep their CASCADE / SET NULL behaviour.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('owners','owner_id'), ('pets','pet_id'), ('medicines','medicine_id'), ('services','service_id'),
                                 ('appointments','appointment_id'), ('visits','visit_id'), ('treatments','treatment_id'),
                                 ('stock_lots','lot_id'), ('cages','cage_id'), ('boardings','boarding_id'),
                                 ('invoices','invoice_id'), ('users','user_id')) v(tbl, pk) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = r.tbl || '_clinic_pk_key') THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I UNIQUE (clinic_id, %I)', r.tbl, r.tbl || '_clinic_pk_key', r.pk);
    END IF;
  END LOOP;

  FOR r IN SELECT * FROM (VALUES
      ('owners','user_id','users','user_id'),
      ('pets','owner_id','owners','owner_id'),
      ('stock_lots','medicine_id','medicines','medicine_id'),
      ('appointments','pet_id','pets','pet_id'),
      ('appointments','doctor_id','users','user_id'),
      ('visits','pet_id','pets','pet_id'),
      ('visits','doctor_id','users','user_id'),
      ('visits','appointment_id','appointments','appointment_id'),
      ('treatments','visit_id','visits','visit_id'),
      ('prescriptions','treatment_id','treatments','treatment_id'),
      ('prescriptions','medicine_id','medicines','medicine_id'),
      ('vaccinations','pet_id','pets','pet_id'),
      ('vaccinations','treatment_id','treatments','treatment_id'),
      ('vaccinations','medicine_id','medicines','medicine_id'),
      ('stock_movements','lot_id','stock_lots','lot_id'),
      ('boardings','pet_id','pets','pet_id'),
      ('boardings','cage_id','cages','cage_id'),
      ('boarding_logs','boarding_id','boardings','boarding_id'),
      ('invoices','owner_id','owners','owner_id'),
      ('invoices','visit_id','visits','visit_id'),
      ('invoice_items','invoice_id','invoices','invoice_id'),
      ('invoice_items','medicine_id','medicines','medicine_id'),
      ('invoice_items','service_id','services','service_id'),
      ('invoice_items','visit_id','visits','visit_id'),
      ('invoice_items','boarding_id','boardings','boarding_id')
    ) v(child, col, parent, pk) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = r.child || '_' || r.col || '_same_clinic') THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (clinic_id, %I) REFERENCES %I (clinic_id, %I)',
                     r.child, r.child || '_' || r.col || '_same_clinic', r.col, r.parent, r.pk);
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- The role the app switches to for clinic-scoped work (RLS applies to it;
-- superusers and table owners bypass RLS, so the app must not stay as them)
-- ---------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'petcare_tenant') THEN
    CREATE ROLE petcare_tenant NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user)
     AND NOT pg_has_role(current_user, 'petcare_tenant', 'MEMBER') THEN
    EXECUTE format('GRANT petcare_tenant TO %I', current_user);
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO petcare_tenant;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO petcare_tenant;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO petcare_tenant;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO petcare_tenant;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO petcare_tenant;

-- Clinic #1 was operating before licence checks existed: record a demo submission that passes the
-- verifier so the audit trail is complete. Replace with the real licence data in Settings.
INSERT INTO clinic_license_checks (clinic_id, extraction, result, passed)
SELECT 1,
  '{"schema_version":"1.0","source":"seed-demo",
    "ss3":{"form_code":"SS3","license_no":"กทม 125/2568","licensee_name":"บริษัท เพ็ทแคร์ จำกัด","clinic_name":"โรงพยาบาลสัตว์ เพ็ทแคร์","clinic_type":"overnight","capacity":20,"vet_class":"ชั้นหนึ่ง","vet_branch":"เวชกรรม","location":{"house_no":"123","moo":null,"soi":null,"road":"สุขภาพดี","subdistrict":"รักสัตว์","district":"บางรัก","province":"กรุงเทพมหานคร"},"issue_date":"2025-06-01","expiry_date":"2028-05-31","markers":{"garuda":true,"photo":true,"signature":true,"seal":true}},
    "ss4":{"form_code":"SS4","license_no":"กทม 126/2568","licensee_name":"สพ.ญ. ณัฐธิดา รักสัตว์","clinic_name":"โรงพยาบาลสัตว์ เพ็ทแคร์","clinic_type":"overnight","capacity":20,"vet_class":"ชั้นหนึ่ง","vet_branch":"เวชกรรม","operator_vet_name":"สพ.ญ. ณัฐธิดา รักสัตว์","operator_vet_license_no":"1-1234/2560","location":{"house_no":"123","moo":null,"soi":null,"road":"สุขภาพดี","subdistrict":"รักสัตว์","district":"บางรัก","province":"กรุงเทพมหานคร"},"issue_date":"2025-06-01","expiry_date":"2028-05-31","markers":{"garuda":true,"photo":true,"signature":true,"seal":true}},
    "vet_license":{"license_no":"1-1234/2560","vet_name":"สพ.ญ. ณัฐธิดา รักสัตว์","vet_class":"ชั้นหนึ่ง","issue_date":"2022-04-01","expiry_date":"2027-03-31"}}'::jsonb,
  '{"note":"seed demo — grandfathered clinic #1"}'::jsonb,
  true
WHERE NOT EXISTS (SELECT 1 FROM clinic_license_checks WHERE clinic_id = 1);
