import "server-only";
import { createHash } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { Role } from "./roles";

export const ACCESS_TTL_SEC = 30 * 60; // 30 minutes
export const REFRESH_TTL_SEC = 7 * 24 * 60 * 60; // 7 days
export const ACCESS_COOKIE = "access_token";
export const REFRESH_COOKIE = "refresh_token";

const enc = (s: string | undefined, name: string) => {
  if (!s || s.length < 32) throw new Error(`${name} must be set (>= 32 chars)`);
  return new TextEncoder().encode(s);
};
const accessKey = () => enc(process.env.JWT_ACCESS_SECRET, "JWT_ACCESS_SECRET");
const refreshKey = () => enc(process.env.JWT_REFRESH_SECRET, "JWT_REFRESH_SECRET");

export type AuthUser = {
  userId: number;
  email: string;
  name: string;
  roles: Role[];
  ownerId: number | null;
  clinicId: number;
};

export async function signAccessToken(u: AuthUser) {
  return new SignJWT({ email: u.email, name: u.name, roles: u.roles, ownerId: u.ownerId, clinicId: u.clinicId, typ: "access" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(u.userId))
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_SEC}s`)
    .sign(accessKey());
}

export async function signRefreshToken(userId: number) {
  return new SignJWT({ typ: "refresh", jti: crypto.randomUUID() })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime(`${REFRESH_TTL_SEC}s`)
    .sign(refreshKey());
}

export async function verifyAccessToken(token: string): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, accessKey(), { algorithms: ["HS256"] });
    if (payload.typ !== "access") return null;
    // tokens issued before multi-clinic carry no clinic: treat as expired so the client refreshes
    if (typeof payload.clinicId !== "number") return null;
    return {
      userId: Number(payload.sub),
      email: payload.email as string,
      name: payload.name as string,
      roles: payload.roles as Role[],
      ownerId: (payload.ownerId as number | null) ?? null,
      clinicId: payload.clinicId,
    };
  } catch {
    return null;
  }
}

export async function verifyRefreshToken(token: string): Promise<number | null> {
  try {
    const { payload } = await jwtVerify(token, refreshKey(), { algorithms: ["HS256"] });
    if (payload.typ !== "refresh") return null;
    return Number(payload.sub);
  } catch {
    return null;
  }
}

/** Pending Google sign-up (Google verified the e-mail; we still need the phone number). 15 min. */
export type SignupTicket = { sub: string; email: string; name: string };
export const SIGNUP_COOKIE = "google_signup";

export async function signSignupTicket(t: SignupTicket) {
  return new SignJWT({ typ: "google_signup", email: t.email, name: t.name })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(t.sub)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(accessKey());
}

export async function verifySignupTicket(token: string | null): Promise<SignupTicket | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, accessKey(), { algorithms: ["HS256"] });
    if (payload.typ !== "google_signup" || !payload.sub) return null;
    return { sub: payload.sub, email: payload.email as string, name: payload.name as string };
  } catch {
    return null;
  }
}

/** Proof that an e-mail passed the REGISTER OTP; required by POST /api/auth/register. 30 min. */
export const EMAIL_TICKET_COOKIE = "email_verified";
export const EMAIL_TICKET_TTL_SEC = 30 * 60;

export async function signEmailTicket(email: string) {
  return new SignJWT({ typ: "email_verified", email })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${EMAIL_TICKET_TTL_SEC}s`)
    .sign(accessKey());
}

export async function verifyEmailTicket(token: string | null): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, accessKey(), { algorithms: ["HS256"] });
    return payload.typ === "email_verified" && typeof payload.email === "string" ? payload.email : null;
  } catch {
    return null;
  }
}

/**
 * Proof that the RESET_PASSWORD OTP was entered; required by POST /api/auth/reset-password. 15 min.
 * Bound to a fingerprint of the current password hash, so it stops working once the password changes
 * (single use).
 */
export const RESET_TICKET_COOKIE = "password_reset";
export const RESET_TICKET_TTL_SEC = 15 * 60;
export const passwordFingerprint = (hash: string | null) => createHash("sha256").update(hash ?? "(none)").digest("hex").slice(0, 16);

export async function signResetTicket(email: string, fingerprint: string) {
  return new SignJWT({ typ: "password_reset", email, pwf: fingerprint })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${RESET_TICKET_TTL_SEC}s`)
    .sign(accessKey());
}

export async function verifyResetTicket(token: string | null): Promise<{ email: string; fingerprint: string } | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, accessKey(), { algorithms: ["HS256"] });
    if (payload.typ !== "password_reset" || typeof payload.email !== "string" || typeof payload.pwf !== "string") return null;
    return { email: payload.email, fingerprint: payload.pwf };
  } catch {
    return null;
  }
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Reads the access token from `Authorization: Bearer <token>` (preferred) or the httpOnly cookie. */
export function extractAccessToken(req: Request): string | null {
  const h = req.headers.get("authorization");
  if (h?.toLowerCase().startsWith("bearer ")) return h.slice(7).trim();
  const cookie = req.headers.get("cookie") ?? "";
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${ACCESS_COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export function readCookie(req: Request, name: string): string | null {
  const cookie = req.headers.get("cookie") ?? "";
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}
