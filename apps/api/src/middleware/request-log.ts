// Phase 16 — Hono per-request access log.
//
// Mounted before all routes in app.ts. Emits one `event: "http.request"`
// JSON line per request with method/path/status/latency_ms/req_id, plus
// person_id once the portal check has let the person in. The
// req_id is also stashed via c.set("req_id", id) so route handlers can
// pull it out and stitch their own logs to the same trace via
// `log.child({ req_id: c.get("req_id") })`.

import type { MiddlewareHandler } from "hono";
import { log } from "../lib/logger.js";

export const requestLog: MiddlewareHandler = async (c, next) => {
  const start = Date.now();
  // Local var is camelCase per project lint; the JSON field stays snake_case
  // because that's the Loki/conventions standard the gateway also uses.
  const reqId = crypto.randomUUID();
  c.set("req_id", reqId);
  await next();
  log.info(
    {
      event: "http.request",
      req_id: reqId,
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      latency_ms: Date.now() - start,
      person_id: c.get("person")?.id,
    },
    "request handled",
  );
};
