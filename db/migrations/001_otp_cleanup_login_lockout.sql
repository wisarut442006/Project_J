-- Upgrade an existing database (fresh installs get this from schema.sql).
-- Run: npm run db:migrate
BEGIN;
DELETE FROM otp_codes;                                   -- old rows were only marked consumed
ALTER TABLE otp_codes DROP COLUMN IF EXISTS consumed_at;
DROP INDEX IF EXISTS idx_otp_lookup;
DO $$ BEGIN
  ALTER TABLE otp_codes ADD CONSTRAINT otp_codes_email_purpose_key UNIQUE (email, purpose);
EXCEPTION WHEN duplicate_table OR duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS idx_otp_expires ON otp_codes(expires_at);

CREATE TABLE IF NOT EXISTS otp_rate (
  email        VARCHAR(150) NOT NULL,
  purpose      VARCHAR(20) NOT NULL,
  window_start TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_count   SMALLINT NOT NULL DEFAULT 0,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (email, purpose)
);
CREATE TABLE IF NOT EXISTS login_throttle (
  email          VARCHAR(150) PRIMARY KEY,
  failures       SMALLINT NOT NULL DEFAULT 0,
  last_failed_at TIMESTAMPTZ,
  locked_until   TIMESTAMPTZ
);
COMMIT;
