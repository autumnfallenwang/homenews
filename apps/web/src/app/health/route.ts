// For the pod's probes: the web server is up. Outside middleware.ts's check,
// so it answers without a session and without asking the portal.
export const dynamic = "force-dynamic";

// biome-ignore lint/style/useNamingConvention: Next.js names route handlers after the HTTP method
export function GET() {
  return Response.json({ status: "ok" });
}
