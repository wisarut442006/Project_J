import { NextResponse } from "next/server";
import { googleConfigured, newAuthRequest, OAUTH_COOKIE } from "@/lib/services/google";

// GET /api/auth/google?next=/portal — Public: start "Sign in with Google" (OAuth 2.0 code flow + PKCE)
export async function GET(req: Request) {
  if (!googleConfigured()) return NextResponse.redirect(new URL("/login?error=google_not_configured", req.url));
  const next = new URL(req.url).searchParams.get("next");
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : null;
  const { url, cookie } = newAuthRequest(req, safeNext);
  const res = NextResponse.redirect(url);
  res.cookies.set(OAUTH_COOKIE, cookie, {
    httpOnly: true,
    sameSite: "lax", // must survive the top-level redirect back from Google
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/google",
    maxAge: 600,
  });
  return res;
}
