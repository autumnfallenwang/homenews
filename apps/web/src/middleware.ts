// Every page load asks homeportal first: who is this, and may they read
// homenews? Signed out goes to the portal's sign-in and back to this page; no
// access and an unreachable portal get a page that says so. The API checks
// again on every call (apps/api/src/app.ts): this is for a smooth visit, the
// API is the protection.

import { createPortalClient } from "@homeportal/client";
import { type NextRequest, NextResponse } from "next/server";
import { PAGE_HEADER, WEB_ORIGIN } from "@/lib/portal";

const portal = createPortalClient({ app: "homenews" });

export async function middleware(req: NextRequest) {
  const page = `${req.nextUrl.pathname}${req.nextUrl.search}`;

  let result: Awaited<ReturnType<typeof portal.check>>;
  try {
    result = await portal.check(req.headers.get("cookie"));
  } catch {
    return NextResponse.rewrite(new URL("/portal-unavailable", req.url));
  }

  if (result.status === "signed_out") {
    const signIn = new URL(`${portal.webUrl}/sign-in`);
    signIn.searchParams.set("return", `${WEB_ORIGIN}${page}`);
    return NextResponse.redirect(signIn);
  }
  if (result.status === "no_access") return NextResponse.rewrite(new URL("/no-access", req.url));

  // Server-rendered API calls need the page too, to come back to it after sign-in.
  const headers = new Headers(req.headers);
  headers.set(PAGE_HEADER, page);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // The portal client hashes the session with node:crypto.
  runtime: "nodejs",
  // Not the explanation pages, the health check, or static files.
  matcher: [
    "/((?!_next/|health|no-access|portal-unavailable|favicon\\.ico|icon|manifest\\.json).*)",
  ],
};
