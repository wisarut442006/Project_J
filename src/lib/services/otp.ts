import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";
import { ApiError } from "../api";
import { pool, withTransaction, type Db } from "../db";

export type OtpPurpose = "REGISTER" | "RESET_PASSWORD";

export const OTP_TTL_SEC = 10 * 60; // code valid for 10 minutes
export const OTP_MAX_ATTEMPTS = 5; // wrong guesses before the code is deleted
export const OTP_RESEND_SEC = 60; // cooldown between two codes
const OTP_MAX_PER_HOUR = 5;

function otpKey() {
  const k = process.env.OTP_SECRET || process.env.JWT_REFRESH_SECRET;
  if (!k) throw new Error("OTP_SECRET or JWT_REFRESH_SECRET must be set");
  return k;
}
const hashCode = (purpose: OtpPurpose, email: string, code: string) =>
  createHmac("sha256", otpKey()).update(`${purpose}:${email}:${code}`).digest("hex");

/**
 * Deletes expired OTP codes, stale rate-limit windows and old login-failure rows.
 * Runs on every OTP request/check and on a timer (src/instrumentation.ts).
 */
export async function purgeExpiredAuthRows(db: Db = pool) {
  const codes = await db.query(`DELETE FROM otp_codes WHERE expires_at <= now()`);
  await db.query(`DELETE FROM otp_rate WHERE window_start <= now() - interval '1 hour'`);
  await db.query(
    `DELETE FROM login_throttle
      WHERE (locked_until IS NULL OR locked_until <= now()) AND last_failed_at <= now() - interval '1 day'`,
  );
  return codes.rowCount ?? 0;
}

/**
 * Creates a fresh 6-digit code and deletes the previous one for the same e-mail/purpose.
 * Enforces a resend cooldown and an hourly cap → 429.
 */
export async function issueOtp(email: string, purpose: OtpPurpose, payload: unknown = null): Promise<string> {
  return withTransaction(async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`otp:${purpose}:${email}`]);
    await purgeExpiredAuthRows(c);

    const rate = await c.query<{ sent_count: number; since: number }>(
      `SELECT sent_count, EXTRACT(EPOCH FROM now() - last_sent_at)::int AS since FROM otp_rate WHERE email = $1 AND purpose = $2`,
      [email, purpose],
    );
    const r = rate.rows[0];
    if (r && r.since < OTP_RESEND_SEC)
      throw new ApiError(429, `กรุณารอ ${OTP_RESEND_SEC - r.since} วินาที ก่อนขอรหัส OTP ใหม่`, { retry_after: OTP_RESEND_SEC - r.since });
    if (r && r.sent_count >= OTP_MAX_PER_HOUR) throw new ApiError(429, "ขอรหัส OTP บ่อยเกินไป กรุณาลองใหม่ภายหลัง");

    await c.query(
      `INSERT INTO otp_rate (email, purpose, sent_count) VALUES ($1, $2, 1)
       ON CONFLICT (email, purpose) DO UPDATE SET sent_count = otp_rate.sent_count + 1, last_sent_at = now()`,
      [email, purpose],
    );
    // the new code replaces the old one (UNIQUE (email, purpose))
    await c.query(`DELETE FROM otp_codes WHERE email = $1 AND purpose = $2`, [email, purpose]);
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await c.query(
      `INSERT INTO otp_codes (email, purpose, code_hash, payload, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))`,
      [email, purpose, hashCode(purpose, email, code), payload === null ? null : JSON.stringify(payload), OTP_TTL_SEC],
    );
    return code;
  });
}

export type OtpCheck<T> = { ok: true; payload: T } | { ok: false; error: string };

/**
 * Checks a code inside the caller's transaction. Never throws for a wrong code, so the
 * attempt counter is committed together with the caller's (non-throwing) return.
 * A correct code is deleted (single use); so is a code that reached the attempt limit.
 */
export async function checkOtp<T = unknown>(c: PoolClient, email: string, purpose: OtpPurpose, code: string): Promise<OtpCheck<T>> {
  await purgeExpiredAuthRows(c);
  const r = await c.query<{ otp_id: number; code_hash: string; attempts: number; payload: T }>(
    `SELECT otp_id, code_hash, attempts, payload FROM otp_codes
      WHERE email = $1 AND purpose = $2 AND expires_at > now()
      FOR UPDATE`,
    [email, purpose],
  );
  const row = r.rows[0];
  if (!row) return { ok: false, error: "รหัส OTP หมดอายุหรือไม่ถูกต้อง กรุณาขอรหัสใหม่" };

  const expected = Buffer.from(row.code_hash, "hex");
  const given = Buffer.from(hashCode(purpose, email, /^\d{6}$/.test(code) ? code : "x"), "hex");
  if (!timingSafeEqual(expected, given)) {
    const attempts = row.attempts + 1;
    if (attempts >= OTP_MAX_ATTEMPTS) {
      await c.query(`DELETE FROM otp_codes WHERE otp_id = $1`, [row.otp_id]);
      return { ok: false, error: "ใส่รหัสผิดเกินกำหนด กรุณาขอรหัส OTP ใหม่" };
    }
    await c.query(`UPDATE otp_codes SET attempts = $2 WHERE otp_id = $1`, [row.otp_id, attempts]);
    return { ok: false, error: `รหัส OTP ไม่ถูกต้อง (เหลือ ${OTP_MAX_ATTEMPTS - attempts} ครั้ง)` };
  }
  await c.query(`DELETE FROM otp_codes WHERE otp_id = $1`, [row.otp_id]);
  return { ok: true, payload: row.payload };
}
