import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/lib/constants";

// The static pages (/, /how-it-works, /ledger, /faq) can't read the httpOnly
// session cookie, so public/site-session.js asks here which buttons to show.
// Like proxy.ts, this only checks that the cookie exists (it expires with the
// token, after a day): enough to pick buttons, never to grant access, which
// every protected page still checks with the API.
export async function GET() {
  const signedIn = (await cookies()).has(SESSION_COOKIE);
  return Response.json({ signedIn }, { headers: { "Cache-Control": "no-store" } });
}
