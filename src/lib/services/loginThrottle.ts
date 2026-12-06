import "server-only";
import type { PoolClient } from "pg";
import type { Db } from "../db";

export const LOGIN_MAX_FAILURES = 5; // wrong passwords in a row before the e-mail is locked
export const LOGIN_LOCK_MIN = 15; // lock duration
const FAILURE_WINDOW_MIN = 15; // failures older than this no longer count

export type ThrottleState = { locked: false } | { locked: true; minutesLeft: number };

/**
 * Locks the e-mail's throttle row for this transaction, so concurrent guesses are serialized
 * and cannot slip past the limit. Returns whether the e-mail is currently locked.
 */
export async function lockThrottleRow(c: PoolClient, email: string): Promise<ThrottleState> {
  await c.query(`INSERT INTO login_throttle (email) VALUES ($1) ON CONFLICT (email) DO NOTHING`, [email]);
  const r = await c.query<{ secs_left: number | null }>(
    `SELECT CASE WHEN locked_until > now() THEN CEIL(EXTRACT(EPOCH FROM locked_until - now()))::int END AS secs_left
       FROM login_throttle WHERE email = $1 FOR UPDATE`,
    [email],
  );
  const secs = r.rows[0]?.secs_left;
  return secs ? { locked: true, minutesLeft: Math.ceil(secs / 60) } : { locked: false };
}

/** Records a wrong password; returns attempts left (0 = now locked). */
export async function recordFailure(c: PoolClient, email: string): Promise<number> {
  const r = await c.query<{ failures: number }>(
    `UPDATE login_throttle SET
        failures = CASE
          WHEN locked_until IS NOT NULL OR last_failed_at IS NULL
            OR last_failed_at <= now() - make_interval(mins => $2) THEN 1   -- fresh start after a lock / quiet period
          ELSE failures + 1 END,
        last_failed_at = now(),
        locked_until = NULL
      WHERE email = $1
      RETURNING failures`,
    [email, FAILURE_WINDOW_MIN],
  );
  const failures = r.rows[0].failures;
  if (failures >= LOGIN_MAX_FAILURES) {
    await c.query(`UPDATE login_throttle SET locked_until = now() + make_interval(mins => $2) WHERE email = $1`, [email, LOGIN_LOCK_MIN]);
    return 0;
  }
  return LOGIN_MAX_FAILURES - failures;
}

/** Successful login, password reset or admin password change → clear the counter / lock. */
export async function clearFailures(db: Db, email: string) {
  await db.query(`DELETE FROM login_throttle WHERE email = $1`, [email.toLowerCase()]);
}

export const lockedMessage = (minutes: number) =>
  `ใส่รหัสผ่านผิดเกิน ${LOGIN_MAX_FAILURES} ครั้ง บัญชีถูกล็อกชั่วคราว กรุณาลองใหม่ใน ${minutes} นาที หรือใช้เมนู "ลืมรหัสผ่าน" เพื่อปลดล็อก`;
