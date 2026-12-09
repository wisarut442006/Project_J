"use client";
import { useCallback, useEffect, useState } from "react";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;
async function refreshSession(): Promise<boolean> {
  refreshing ??= fetch("/api/auth/refresh", { method: "POST", credentials: "same-origin" })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

/** fetch wrapper for /api: JSON (or FormData) in, JSON out, silent access-token refresh on 401, typed errors */
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}, retry = true): Promise<T> {
  const form = opts.body instanceof FormData; // multipart upload: the browser sets the boundary header
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: opts.body && !form ? { "Content-Type": "application/json" } : undefined,
    body: form ? (opts.body as FormData) : opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: "same-origin",
  });
  // /auth/* calls never refresh (avoids loops on login/sign-up), except /auth/me which loads the session
  if (res.status === 401 && retry && (!path.startsWith("/auth/") || path === "/auth/me")) {
    if (await refreshSession()) return api<T>(path, opts, false);
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    throw new HttpError(401, "เซสชันหมดอายุ");
  }
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  // clinic not activated yet (licence not verified) or suspended → licence onboarding
  if (res.status === 403 && data?.details?.code === "CLINIC_NOT_ACTIVE" && window.location.pathname !== "/onboarding") {
    window.location.href = "/onboarding";
  }
  if (!res.ok) throw new HttpError(res.status, data?.error ?? `HTTP ${res.status}`, data?.details);
  return data as T;
}

/** Minimal data hook: loading / error / reload. Pass null to skip. */
export function useApi<T = any>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!path) return;
    let stale = false; // ignore responses from superseded requests
    api<T>(path)
      .then((d) => {
        if (stale) return;
        setData(d);
        setError(null);
      })
      .catch((e) => !stale && setError((e as Error).message))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [path, nonce]);
  const reload = useCallback(() => {
    setLoading(true);
    setNonce((n) => n + 1);
  }, []);
  return { data, error, loading, reload, setData };
}

// ---------------- formatting (Asia/Bangkok, Thai) ----------------
const TZ = "Asia/Bangkok";
export const baht = (n: number | string | null | undefined) =>
  Number(n ?? 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const num = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString("th-TH");

const asDate = (d: string | Date) => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + "T00:00:00+07:00") : new Date(d));
export const fmtDate = (d: string | Date | null | undefined) =>
  d ? asDate(d).toLocaleDateString("th-TH", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" }) : "-";
export const fmtDateTime = (d: string | Date | null | undefined) =>
  d ? asDate(d).toLocaleString("th-TH", { timeZone: TZ, day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-";
export const fmtTime = (d: string | Date | null | undefined) =>
  d ? asDate(d).toLocaleTimeString("th-TH", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : "-";

/** YYYY-MM-DD for "today + offset" in Bangkok */
export function bkkDate(offsetDays = 0, base?: Date) {
  const d = new Date((base ?? new Date()).getTime() + offsetDays * 864e5);
  return d.toLocaleDateString("en-CA", { timeZone: TZ });
}
/** 'YYYY-MM-DD' for a timestamp, in Bangkok */
export const toBkkDay = (d: string | Date) => new Date(d).toLocaleDateString("en-CA", { timeZone: TZ });
export const toBkkTime = (d: string | Date) => new Date(d).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

export function daysBetween(a: string, b: string) {
  return Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 864e5);
}

// ---------------- labels ----------------
export const SPECIES_LABEL: Record<string, string> = { dog: "สุนัข", cat: "แมว", rabbit: "กระต่าย", bird: "นก", other: "อื่น ๆ" };
export const SPECIES_EMOJI: Record<string, string> = { dog: "🐶", cat: "🐱", rabbit: "🐰", bird: "🐦", other: "🐾" };
export const SEX_LABEL: Record<string, string> = { male: "ผู้", female: "เมีย", unknown: "ไม่ระบุ" };

export const VISIT_STATUS: Record<string, { label: string; tone: Tone }> = {
  WAITING: { label: "รอตรวจ", tone: "amber" },
  IN_PROGRESS: { label: "กำลังตรวจ", tone: "teal" },
  DISPENSING: { label: "รอจ่ายยา/ชำระเงิน", tone: "violet" },
  COMPLETED: { label: "เสร็จสิ้น", tone: "emerald" },
  CANCELLED: { label: "ยกเลิก", tone: "slate" },
};
export const APPT_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "รอยืนยัน", tone: "amber" },
  confirmed: { label: "ยืนยันแล้ว", tone: "teal" },
  checked_in: { label: "เช็กอินแล้ว", tone: "violet" },
  completed: { label: "เสร็จสิ้น", tone: "emerald" },
  cancelled: { label: "ยกเลิก", tone: "slate" },
  no_show: { label: "ไม่มาตามนัด", tone: "rose" },
};
export const APPT_TYPE: Record<string, string> = {
  checkup: "ตรวจรักษา",
  vaccine: "ฉีดวัคซีน",
  followup: "ติดตามอาการ",
  surgery: "ผ่าตัด/หัตถการ",
  grooming: "อาบน้ำตัดขน",
};
export const BOARDING_STATUS: Record<string, { label: string; tone: Tone }> = {
  reserved: { label: "จองไว้", tone: "amber" },
  checked_in: { label: "เข้าพัก", tone: "teal" },
  checked_out: { label: "เช็กเอาต์แล้ว", tone: "slate" },
  cancelled: { label: "ยกเลิก", tone: "slate" },
};
export const ITEM_TYPE: Record<string, string> = {
  exam: "ค่าตรวจ",
  procedure: "หัตถการ/แล็บ",
  medicine: "ค่ายา",
  vaccine: "วัคซีน",
  boarding: "ฝากเลี้ยง",
  other: "อื่น ๆ",
};
export const PAY_METHOD: Record<string, string> = { cash: "เงินสด", card: "บัตร", transfer: "โอนเงิน", qr: "QR PromptPay" };

export type Tone = "teal" | "amber" | "emerald" | "slate" | "rose" | "violet" | "sky";
