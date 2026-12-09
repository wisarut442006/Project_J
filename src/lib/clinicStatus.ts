import "server-only";
import { queryOne } from "./db";

export type ClinicStatus = "pending_license" | "active" | "suspended";

// Checked on every API call; a short cache keeps that cheap. Call clearClinicStatus() after a change.
const TTL_MS = 5_000;
// on globalThis: Next bundles route handlers separately, and every bundle must share one cache
const g = globalThis as unknown as { clinicStatusCache?: Map<number, { status: ClinicStatus | null; at: number }> };
const cache = (g.clinicStatusCache ??= new Map());

export async function getClinicStatus(clinicId: number): Promise<ClinicStatus | null> {
  const hit = cache.get(clinicId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.status;
  // runs outside the tenant context on purpose (only reads the status column)
  const row = await queryOne<{ status: ClinicStatus }>(`SELECT status FROM clinics WHERE clinic_id = $1`, [clinicId]);
  const status = row?.status ?? null;
  cache.set(clinicId, { status, at: Date.now() });
  return status;
}

export const clearClinicStatus = (clinicId: number) => cache.delete(clinicId);
