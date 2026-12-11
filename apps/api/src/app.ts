import { type PortalEnv, portalAuth } from "@homeportal/client";
import { Hono, type MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import { log } from "./lib/logger.js";
import { requestLog } from "./middleware/request-log.js";
import adminApp from "./routes/admin.js";
import articlesApp from "./routes/articles.js";
import feedsApp from "./routes/feeds.js";
import highlightsApp from "./routes/highlights.js";
import rankedApp from "./routes/ranked.js";
import searchApp from "./routes/search.js";
import settingsApp from "./routes/settings.js";

// The web app's address. Browsers may call the API from there only, with the
// portal's cookie. Locally that's the Next.js dev server.
const WEB_ORIGIN = process.env.WEB_ORIGIN ?? "http://localhost:3000";

/**
 * Every route but /health needs a person signed in to the portal with access
 * to homenews. The portal says who they are; the data stays shared, so routes
 * don't use the person, only the request log does.
 */
export const portalCheck: MiddlewareHandler<PortalEnv> = portalAuth({
  app: "homenews",
  isPublic: (path) => path === "/health",
  onUnavailable: (err) =>
    log.warn({ event: "portal.unavailable", err }, "the portal couldn't be asked"),
});

/** The API, with the check passed in so tests can stand in for the portal. */
export function createApp(check: MiddlewareHandler<PortalEnv>) {
  const app = new Hono<PortalEnv>();

  // Request-log first so every response (including CORS preflights, 401s and
  // 404s) is captured. CORS runs before the check, so the browser can read a
  // 401 and send the person to sign in.
  app.use("*", requestLog);
  app.use("*", cors({ origin: WEB_ORIGIN, credentials: true }));

  app.get("/health", (c) => {
    return c.json({ status: "ok" });
  });

  app.use("*", check);

  app.route("/feeds", feedsApp);
  app.route("/articles", articlesApp);
  app.route("/highlights", highlightsApp);
  app.route("/ranked", rankedApp);
  app.route("/search", searchApp);
  app.route("/settings", settingsApp);
  app.route("/admin", adminApp);

  return app;
}

export default createApp(portalCheck);
