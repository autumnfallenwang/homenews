// Where homeportal's sign-in meets this app: middleware.ts checks each page
// load, lib/api.ts each API call. Server-side values: read at runtime from the
// pod's env, never inlined into the browser bundle.

/** The middleware tells server-rendered API calls which page they belong to. */
export const PAGE_HEADER = "x-homenews-page";

/** This app's address as registered in the portal; sign-in sends people back under it. */
export const WEB_ORIGIN = process.env.WEB_ORIGIN ?? "http://localhost:3000";

/** The portal's own pages: sign-in, and the front page "no access" points to. */
export const PORTAL_URL = (process.env.HOMEPORTAL_URL ?? "http://homeportal.arch.internal").replace(
  /\/+$/,
  "",
);
