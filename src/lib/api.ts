import "server-only";
import { NextResponse } from "next/server";
import { extractAccessToken, verifyAccessToken, type AuthUser } from "./auth";
import { getClinicStatus } from "./clinicStatus";
import { runAsClinic } from "./db";
import type { Role } from "./roles";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string, details?: unknown) => new ApiError(400, msg, details);
export const notFound = (msg = "ไม่พบข้อมูล") => new ApiError(404, msg);
export const forbidden = (msg = "ไม่มีสิทธิ์เข้าถึงฟังก์ชันนี้") => new ApiError(403, msg);
export const conflict = (msg: string) => new ApiError(409, msg);

type Ctx<P> = { req: Request; user: AuthUser; params: P; url: URL };
type PublicCtx<P> = { req: Request; user: AuthUser | null; params: P; url: URL };

function toResponse(err: unknown) {
  if (err instanceof ApiError) {
    return NextResponse.json({ error: err.message, details: err.details }, { status: err.status });
  }
  const pg = err as { code?: string; detail?: string; constraint?: string };
  if (pg?.code === "23P01") return NextResponse.json({ error: "ช่วงวันที่ซ้อนทับกับการจองอื่น (Double Booking)" }, { status: 409 });
  if (pg?.code === "23505") return NextResponse.json({ error: "ข้อมูลซ้ำกับที่มีอยู่แล้ว", details: pg.detail }, { status: 409 });
  if (pg?.code === "23514" || pg?.code === "22P02" || pg?.code === "23502" || pg?.code === "22007")
    return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง", details: pg.detail ?? pg.constraint }, { status: 400 });
  if (pg?.code === "23503") return NextResponse.json({ error: "อ้างอิงข้อมูลที่ไม่มีอยู่หรือยังถูกใช้งาน", details: pg.detail }, { status: 400 });
  console.error(err);
  return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในระบบ" }, { status: 500 });
}

function wrapResult(result: unknown, status = 200) {
  if (result instanceof Response) return result;
  return NextResponse.json(result ?? { ok: true }, { status });
}

/**
 * RBAC + tenant middleware for route handlers.
 * - no/invalid token → 401
 * - authenticated but role not allowed → 403 Forbidden (before the controller runs)
 * - clinic not activated (licence not verified) or suspended → 403 CLINIC_NOT_ACTIVE,
 *   except for routes marked { inactiveClinic: true } (onboarding / licence upload)
 * - the handler runs inside the user's clinic context (Row-Level Security, see lib/db.ts)
 */
export function route<P = Record<string, string>>(
  roles: Role[] | "any",
  handler: (ctx: Ctx<P>) => Promise<unknown>,
  opts: { status?: number; inactiveClinic?: boolean } = {},
) {
  return async (req: Request, segment: { params: Promise<P> }) => {
    try {
      const token = extractAccessToken(req);
      const user = token ? await verifyAccessToken(token) : null;
      if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
      if (roles !== "any" && !user.roles.some((r) => roles.includes(r))) throw forbidden();
      if (!opts.inactiveClinic) {
        const status = await getClinicStatus(user.clinicId);
        if (status !== "active")
          throw new ApiError(403, status === "suspended" ? "คลินิกถูกระงับการใช้งาน" : "คลินิกยังไม่ได้รับการยืนยันใบอนุญาต", { code: "CLINIC_NOT_ACTIVE", status });
      }
      const params = (await segment?.params) ?? ({} as P);
      const result = await runAsClinic(user.clinicId, () => handler({ req, user, params, url: new URL(req.url) }));
      return wrapResult(result, opts.status);
    } catch (err) {
      return toResponse(err);
    }
  };
}

export function publicRoute<P = Record<string, string>>(handler: (ctx: PublicCtx<P>) => Promise<unknown>) {
  return async (req: Request, segment: { params: Promise<P> }) => {
    try {
      const token = extractAccessToken(req);
      const user = token ? await verifyAccessToken(token) : null;
      const params = (await segment?.params) ?? ({} as P);
      return wrapResult(await handler({ req, user, params, url: new URL(req.url) }));
    } catch (err) {
      return toResponse(err);
    }
  };
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw badRequest("รูปแบบข้อมูล JSON ไม่ถูกต้อง");
  }
}

// --- tiny validation helpers ---
export function reqStr(v: unknown, field: string): string {
  if (typeof v !== "string" || !v.trim()) throw badRequest(`กรุณาระบุ ${field}`);
  return v.trim();
}
export function optStr(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}
export function reqInt(v: unknown, field: string, min = 1): number {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min) throw badRequest(`${field} ต้องเป็นจำนวนเต็ม >= ${min}`);
  return n;
}
export function optNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw badRequest("ตัวเลขไม่ถูกต้อง");
  return n;
}
export function reqDate(v: unknown, field: string): string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw badRequest(`${field} ต้องอยู่ในรูปแบบ YYYY-MM-DD`);
  return v;
}
export function oneOf<T extends string>(v: unknown, allowed: readonly T[], field: string): T {
  if (typeof v !== "string" || !allowed.includes(v as T)) throw badRequest(`${field} ต้องเป็นหนึ่งใน ${allowed.join(", ")}`);
  return v as T;
}

/** optional positive number (null when blank) */
export function posOrNull(v: unknown, field: string): number | null {
  const n = optNum(v);
  if (n != null && !(n > 0)) throw badRequest(`${field} ต้องมากกว่า 0`);
  return n;
}

export const isStaff = (u: AuthUser) => u.roles.some((r) => r !== "OWNER");
export function reqEmail(v: unknown): string {
  const e = reqStr(v, "อีเมล").toLowerCase();
  if (e.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw badRequest("รูปแบบอีเมลไม่ถูกต้อง");
  return e;
}
export function reqPassword(v: unknown, field = "รหัสผ่าน"): string {
  if (typeof v !== "string" || v.length < 8) throw badRequest(`${field} ต้องมีอย่างน้อย 8 ตัวอักษร`);
  if (v.length > 72) throw badRequest(`${field} ยาวเกิน 72 ตัวอักษร`); // bcrypt limit
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) throw badRequest(`${field} ต้องมีทั้งตัวอักษรและตัวเลข`);
  return v;
}
export function reqPhone(v: unknown): string {
  const p = reqStr(v, "เบอร์โทรศัพท์");
  if (!/^[0-9+\-\s]{9,15}$/.test(p)) throw badRequest("รูปแบบเบอร์โทรศัพท์ไม่ถูกต้อง");
  return p;
}
