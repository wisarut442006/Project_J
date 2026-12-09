import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { Pool, PoolClient, QueryResultRow, types } from "pg";

// DATE → keep as 'YYYY-MM-DD' string (avoid timezone shifts); NUMERIC/BIGINT → number
types.setTypeParser(1082, (v) => v);
types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));
types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));

const globalForPg = globalThis as unknown as { pgPool?: Pool; pgTenant?: AsyncLocalStorage<{ clinicId: number }> };

export const pool =
  globalForPg.pgPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    options: "-c timezone=Asia/Bangkok",
  });

if (process.env.NODE_ENV !== "production") globalForPg.pgPool = pool;

export type Db = Pick<PoolClient, "query">;

// ---------------------------------------------------------------------
// Clinic (tenant) context. Inside runAsClinic() every statement runs in a transaction as role
// petcare_tenant with app.clinic_id set, so PostgreSQL Row-Level Security limits it to that
// clinic's rows and fills clinic_id on INSERT (db/migrations/002_multi_clinic.sql).
// Outside it (login, sign-up, cron) statements run as the connecting role, which bypasses RLS:
// such code must filter by clinic itself.
// ---------------------------------------------------------------------
const tenant = (globalForPg.pgTenant ??= new AsyncLocalStorage<{ clinicId: number }>());

export function runAsClinic<T>(clinicId: number, fn: () => Promise<T>): Promise<T> {
  return tenant.run({ clinicId }, fn);
}
export const currentClinicId = () => tenant.getStore()?.clinicId ?? null;

async function enterTenant(client: PoolClient) {
  const t = tenant.getStore();
  // transaction-local (is_local = true): reset automatically on COMMIT / ROLLBACK
  if (t) await client.query(`SELECT set_config('role', 'petcare_tenant', true), set_config('app.clinic_id', $1, true)`, [String(t.clinicId)]);
}

export async function query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) {
  if (tenant.getStore()) return withTransaction(async (c) => (await c.query<T>(sql, params)).rows);
  const res = await pool.query<T>(sql, params);
  return res.rows;
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

/**
 * Runs `fn` inside a single ACID transaction.
 * Any thrown error → ROLLBACK (nothing is persisted), otherwise COMMIT.
 */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await enterTenant(client);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
