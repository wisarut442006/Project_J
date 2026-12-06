import { NextResponse } from "next/server";
import { publicRoute } from "@/lib/api";
import { REFRESH_COOKIE, readCookie, sha256 } from "@/lib/auth";
import { query } from "@/lib/db";
import { clearSessionCookies } from "@/lib/services/session";

// POST /api/auth/logout — revoke refresh token and clear cookies
export const POST = publicRoute(async ({ req }) => {
  const token = readCookie(req, REFRESH_COOKIE);
  if (token) await query(`UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`, [sha256(token)]);
  return clearSessionCookies(NextResponse.json({ ok: true }));
});
