import { NextResponse } from "next/server";
import { publicRoute } from "@/lib/api";
import { REFRESH_COOKIE, readCookie, sha256, verifyRefreshToken } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { clearSessionCookies, issueSession, loadAuthUser } from "@/lib/services/session";

// POST /api/auth/refresh — rotate refresh token and issue a new Access Token
export const POST = publicRoute(async ({ req }) => {
  let token = readCookie(req, REFRESH_COOKIE);
  if (!token) {
    const b = await req.json().catch(() => ({}));
    token = typeof b?.refresh_token === "string" ? b.refresh_token : null;
  }
  const fail = () => clearSessionCookies(NextResponse.json({ error: "Refresh token ไม่ถูกต้องหรือหมดอายุ" }, { status: 401 }));
  if (!token) return fail();

  const userId = await verifyRefreshToken(token);
  if (!userId) return fail();

  // single-use: revoke atomically; if it was already revoked/expired → reject
  const revoked = await queryOne(
    `UPDATE refresh_tokens SET revoked_at = now()
      WHERE token_hash = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > now()
      RETURNING token_id`,
    [sha256(token), userId],
  );
  if (!revoked) return fail();

  const user = await loadAuthUser(userId);
  if (!user || !user.isActive) return fail();
  return issueSession(user); // roles re-read from DB, so permission changes apply on refresh
});
