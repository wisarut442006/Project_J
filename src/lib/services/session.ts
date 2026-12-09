import "server-only";
import { NextResponse } from "next/server";
import type { PoolClient } from "pg";
import { ApiError } from "../api";
import { query, queryOne } from "../db";
import {
  ACCESS_COOKIE,
  ACCESS_TTL_SEC,
  REFRESH_COOKIE,
  REFRESH_TTL_SEC,
  sha256,
  signAccessToken,
  signRefreshToken,
  type AuthUser,
} from "../auth";
import type { Role } from "../roles";

export async function loadAuthUser(userId: number): Promise<(AuthUser & { isActive: boolean }) | null> {
  const row = await queryOne<{
    user_id: number;
    email: string;
    full_name: string;
    is_active: boolean;
    roles: Role[];
    owner_id: number | null;
    clinic_id: number | null;
  }>(
    `SELECT u.user_id, u.email, u.full_name, u.is_active, u.clinic_id,
            COALESCE(array_agg(r.code) FILTER (WHERE r.code IS NOT NULL), '{}') AS roles,
            (SELECT owner_id FROM owners o WHERE o.user_id = u.user_id) AS owner_id
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.user_id
       LEFT JOIN roles r ON r.role_id = ur.role_id
      WHERE u.user_id = $1
      GROUP BY u.user_id`,
    [userId],
  );
  if (!row || row.clinic_id == null) return null;
  return {
    userId: row.user_id,
    email: row.email,
    name: row.full_name,
    roles: row.roles,
    ownerId: row.owner_id,
    clinicId: row.clinic_id,
    isActive: row.is_active,
  };
}

/** Creates a new access + refresh pair and stores the refresh token's hash. */
async function createTokens(user: AuthUser) {
  const accessToken = await signAccessToken(user);
  const refreshToken = await signRefreshToken(user.userId);
  await query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))`,
    [user.userId, sha256(refreshToken), REFRESH_TTL_SEC],
  );
  return { accessToken, refreshToken };
}

function setSessionCookies(res: NextResponse, t: { accessToken: string; refreshToken: string }) {
  const secure = process.env.NODE_ENV === "production";
  res.cookies.set(ACCESS_COOKIE, t.accessToken, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: ACCESS_TTL_SEC });
  res.cookies.set(REFRESH_COOKIE, t.refreshToken, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: REFRESH_TTL_SEC });
  return res;
}

/** Issues a new session as JSON (tokens in body + httpOnly cookies). */
export async function issueSession(user: AuthUser) {
  const t = await createTokens(user);
  const res = NextResponse.json({
    access_token: t.accessToken,
    refresh_token: t.refreshToken,
    token_type: "Bearer",
    expires_in: ACCESS_TTL_SEC,
    user: { user_id: user.userId, email: user.email, full_name: user.name, roles: user.roles, owner_id: user.ownerId },
  });
  return setSessionCookies(res, t);
}

/** Issues a new session and redirects (used by the Google OAuth callback). */
export async function issueSessionRedirect(user: AuthUser, url: URL) {
  return setSessionCookies(NextResponse.redirect(url), await createTokens(user));
}

/** Validates a clinic chosen on a public sign-up form: it must exist and be active. */
export async function reqActiveClinic(c: PoolClient, v: unknown): Promise<number> {
  const id = Number(v);
  if (!Number.isInteger(id) || id < 1) throw new ApiError(400, "กรุณาเลือกคลินิก");
  const r = await c.query(`SELECT 1 FROM clinics WHERE clinic_id = $1 AND status = 'active'`, [id]);
  if (!r.rowCount) throw new ApiError(400, "คลินิกที่เลือกยังไม่เปิดให้บริการ");
  return id;
}

/**
 * Creates an OWNER account (user + role + owners record) in `clinicId`, inside a transaction.
 * Runs outside the tenant context (public sign-up), so clinic_id is set explicitly.
 * An owners record registered at that clinic's front desk with the same e-mail and no portal
 * account yet is linked instead of duplicated.
 */
export async function createOwnerAccount(
  c: PoolClient,
  a: { clinicId: number; email: string; fullName: string; phone: string; passwordHash: string | null; googleSub?: string | null },
): Promise<number> {
  const u = await c.query<{ user_id: number }>(
    `INSERT INTO users (clinic_id, email, password_hash, full_name, phone, google_sub, email_verified_at, last_login_at)
     VALUES ($1, $2, $3, $4, $5, $6, now(), now()) RETURNING user_id`,
    [a.clinicId, a.email, a.passwordHash, a.fullName, a.phone, a.googleSub ?? null],
  );
  const userId = u.rows[0].user_id;
  await c.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, role_id FROM roles WHERE code = 'OWNER'`, [userId]);
  const linked = await c.query(
    `UPDATE owners SET user_id = $1
      WHERE owner_id = (SELECT owner_id FROM owners WHERE clinic_id = $3 AND lower(email) = $2 AND user_id IS NULL
                         ORDER BY owner_id DESC LIMIT 1)
      RETURNING owner_id`,
    [userId, a.email, a.clinicId],
  );
  if (!linked.rowCount) {
    await c.query(`INSERT INTO owners (clinic_id, user_id, full_name, phone, email) VALUES ($1, $2, $3, $4, $5)`, [
      a.clinicId, userId, a.fullName, a.phone, a.email,
    ]);
  }
  return userId;
}

export function clearSessionCookies(res: NextResponse) {
  res.cookies.set(ACCESS_COOKIE, "", { path: "/", maxAge: 0 });
  res.cookies.set(REFRESH_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
