import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { canAccessPath, homeFor, type Role } from "@/lib/roles";

/**
 * Page-level guard. (APIs enforce RBAC themselves and return 401/403.)
 * - no session → /login
 * - valid access token but wrong role for the screen → that role's home screen
 * - expired access token but refresh cookie present → let the page load; the client refreshes silently
 */
/** Pages for signed-out visitors; a signed-in user is sent to their home screen instead. */
const PUBLIC_PAGES = new Set(["/login", "/register", "/register/clinic", "/forgot-password"]);

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const access = req.cookies.get("access_token")?.value;
  const refresh = req.cookies.get("refresh_token")?.value;

  let roles: Role[] | null = null;
  if (access && process.env.JWT_ACCESS_SECRET) {
    try {
      const { payload } = await jwtVerify(access, new TextEncoder().encode(process.env.JWT_ACCESS_SECRET));
      roles = payload.roles as Role[];
    } catch {
      roles = null;
    }
  }

  if (PUBLIC_PAGES.has(pathname) || pathname === "/") {
    if (roles) return NextResponse.redirect(new URL(homeFor(roles), req.url));
    if (pathname === "/") return NextResponse.redirect(new URL("/login", req.url));
    return NextResponse.next();
  }

  if (!roles && !refresh) {
    const url = new URL("/login", req.url);
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  if (roles && !canAccessPath(roles, pathname)) {
    return NextResponse.redirect(new URL(homeFor(roles), req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|jpg|ico|webp)$).*)"],
};
