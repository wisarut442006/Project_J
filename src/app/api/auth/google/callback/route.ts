import { NextResponse } from "next/server";
import { readCookie, SIGNUP_COOKIE, signSignupTicket } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { canAccessPath, homeFor } from "@/lib/roles";
import { exchangeCode, OAUTH_COOKIE } from "@/lib/services/google";
import { issueSessionRedirect, loadAuthUser } from "@/lib/services/session";

// GET /api/auth/google/callback — Google redirects here with ?code&state
export async function GET(req: Request) {
  const url = new URL(req.url);
  const fail = (code: string) => {
    const res = NextResponse.redirect(new URL(`/login?error=${code}`, req.url));
    res.cookies.set(OAUTH_COOKIE, "", { path: "/api/auth/google", maxAge: 0 });
    return res;
  };

  if (url.searchParams.get("error")) return fail("google_cancelled");
  let saved: { state: string; verifier: string; next: string | null };
  try {
    saved = JSON.parse(readCookie(req, OAUTH_COOKIE) ?? "");
  } catch {
    return fail("google_state");
  }
  const code = url.searchParams.get("code");
  if (!code || !saved?.state || url.searchParams.get("state") !== saved.state) return fail("google_state");

  let profile;
  try {
    profile = await exchangeCode(req, code, saved.verifier);
  } catch (e) {
    console.error(e);
    return fail("google_failed");
  }

  // 1) already linked  2) same verified e-mail → link  3) new → finish sign-up (phone number)
  let row = await queryOne<{ user_id: number; google_sub: string | null; is_active: boolean }>(
    `SELECT user_id, google_sub, is_active FROM users WHERE google_sub = $1`,
    [profile.sub],
  );
  if (!row) {
    row = await queryOne(`SELECT user_id, google_sub, is_active FROM users WHERE lower(email) = $1`, [profile.email]);
    if (row?.google_sub && row.google_sub !== profile.sub) return fail("google_other_account");
    if (row) {
      await query(`UPDATE users SET google_sub = $2, email_verified_at = COALESCE(email_verified_at, now()) WHERE user_id = $1`, [
        row.user_id,
        profile.sub,
      ]);
    }
  }

  if (!row) {
    const res = NextResponse.redirect(new URL("/register?google=1", req.url));
    res.cookies.set(OAUTH_COOKIE, "", { path: "/api/auth/google", maxAge: 0 });
    res.cookies.set(SIGNUP_COOKIE, await signSignupTicket(profile), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 900,
    });
    return res;
  }
  if (!row.is_active) return fail("inactive");

  await query(`UPDATE users SET last_login_at = now() WHERE user_id = $1`, [row.user_id]);
  const user = (await loadAuthUser(row.user_id))!;
  const dest = saved.next && canAccessPath(user.roles, saved.next) ? saved.next : homeFor(user.roles);
  const res = await issueSessionRedirect(user, new URL(dest, req.url));
  res.cookies.set(OAUTH_COOKIE, "", { path: "/api/auth/google", maxAge: 0 });
  return res;
}
