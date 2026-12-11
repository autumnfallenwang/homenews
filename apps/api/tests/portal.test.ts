// The portal check as the API really wires it (app.ts): who may call which
// route, and what the browser gets back when they can't. The portal itself is
// stood in for by a fake `fetch`, installed before app.ts is loaded.

import { beforeEach, describe, expect, it, vi } from "vitest";

const { portal } = vi.hoisted(() => {
  const fake = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  vi.stubGlobal("fetch", fake);
  return { portal: fake };
});

vi.mock("../src/db/index.js", () => ({
  db: {
    select: () => ({
      from: () => Object.assign(Promise.resolve([]), { where: () => [] }),
    }),
  },
}));
vi.mock("../src/services/feed-fetcher.js", () => ({
  fetchFeed: vi.fn(),
  fetchAllFeeds: vi.fn().mockResolvedValue([]),
}));

import { createApp, portalCheck } from "../src/app.js";

const app = createApp(portalCheck);
const WEB = "http://localhost:3000"; // WEB_ORIGIN's default
const APP_URL = "http://homenews.arch.internal"; // homenews's address in the portal

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ok = () =>
  json({
    status: "ok",
    person: { id: "p1", name: "Alex", email: "alex@example.test" },
    role: null,
    appUrl: APP_URL,
  });

// A yes is remembered for a minute per session, so each test signs in with its own.
let n = 0;
const session = () => `homeportal.session_token=s${++n}`;

beforeEach(() => {
  portal.mockReset();
});

describe("portal check", () => {
  it("keeps /health open, without asking the portal", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(portal).not.toHaveBeenCalled();
  });

  it("sends a visitor without a session to sign in, readable by the web app", async () => {
    const res = await app.request("/feeds", { headers: { origin: WEB } });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: "signed_out",
      signInUrl: "http://homeportal.arch.internal/sign-in",
    });
    expect(res.headers.get("access-control-allow-origin")).toBe(WEB);
    expect(res.headers.get("access-control-allow-credentials")).toBe("true");
    expect(portal).not.toHaveBeenCalled();
  });

  it("lets in a person with access, passing on only the portal's cookie", async () => {
    portal.mockResolvedValueOnce(ok());
    const cookie = `theme=dark; ${session()}`;
    const res = await app.request("/feeds", { headers: { cookie } });
    expect(res.status).toBe(200);
    expect(portal).toHaveBeenCalledTimes(1);
    const [url, init] = portal.mock.calls[0];
    expect(url).toMatch(/\/internal\/check$/);
    expect(JSON.parse(String(init.body))).toEqual({ app: "homenews" });
    expect(new Headers(init.headers).get("cookie")).toBe(`homeportal.session_token=s${n}`);
  });

  it("refuses a person without access to homenews", async () => {
    portal.mockResolvedValueOnce(json({ status: "no_access" }));
    const res = await app.request("/feeds", { headers: { cookie: session() } });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "no_access" });
  });

  it("takes changes only from homenews's own web address", async () => {
    portal.mockImplementation(async () => ok());
    const fetchAll = (origin: string, cookie: string) =>
      app.request("/feeds/fetch", { method: "POST", headers: { cookie, origin } });
    const other = await fetchAll("http://evil.arch.internal", session());
    expect(other.status).toBe(403);
    expect(await other.json()).toEqual({ error: "wrong_origin" });
    expect((await fetchAll(APP_URL, session())).status).toBe(200);
  });

  it("answers 503 when the portal can't be asked, and never lets the request through", async () => {
    portal.mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
    const res = await app.request("/feeds", { headers: { cookie: session() } });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "portal_unavailable" });
  });

  it("allows browser calls with the cookie from the web app only", async () => {
    const preflight = (origin: string) =>
      app.request("/feeds/fetch", {
        method: "OPTIONS",
        headers: { origin, "access-control-request-method": "POST" },
      });
    const own = await preflight(WEB);
    expect(own.headers.get("access-control-allow-origin")).toBe(WEB);
    expect(own.headers.get("access-control-allow-credentials")).toBe("true");
    const other = await preflight("http://evil.arch.internal");
    expect(other.headers.get("access-control-allow-origin")).not.toBe("http://evil.arch.internal");
    expect(portal).not.toHaveBeenCalled();
  });
});
