// Phase 16 — extend Hono's context map with the per-request fields the
// request-log middleware sets, so `c.set("req_id", id)` and
// `c.get("req_id")` are typed throughout the codebase without each app
// instance having to declare its own Variables generic.

import type { PortalPerson } from "@homeportal/client";
import "hono";

declare module "hono" {
  interface ContextVariableMap {
    req_id: string;
    /** Set by the portal check (app.ts); missing on /health and refused requests. */
    person?: PortalPerson;
  }
}
