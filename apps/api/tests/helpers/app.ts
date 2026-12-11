// The API as the route tests use it: the portal check is replaced by one that
// lets everyone in as a fixed reader. tests/portal.test.ts covers the real check.

import type { PortalEnv } from "@homeportal/client";
import type { MiddlewareHandler } from "hono";
import { createApp } from "../../src/app.js";

export const READER = {
  id: "00000000-0000-4000-8000-0000000000aa",
  name: "Reader",
  email: "reader@example.test",
  role: null,
};

const signedIn: MiddlewareHandler<PortalEnv> = async (c, next) => {
  c.set("person", READER);
  await next();
};

export const app = createApp(signedIn);
