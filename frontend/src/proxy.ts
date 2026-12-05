import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/constants";

// A quick, optimistic check before a protected page renders: no session
// cookie means straight to sign-in. It never decides on its own that a
// visitor IS signed in: each protected page checks the token with the API
// (lib/session.ts), since a cookie can be expired or forged.
export function proxy(request: NextRequest) {
  if (!request.cookies.has(SESSION_COOKIE)) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

// must be literal values: Next.js reads the matcher at build time
// (the same pages as PROTECTED_PATHS in lib/constants.ts)
export const config = {
  matcher: ["/portfolio/:path*", "/wallet/:path*", "/admin/:path*"],
};
