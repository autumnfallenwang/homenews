import type {
  AnalyzedArticle,
  ArticleHighlight,
  ArticleInteraction,
  CreateArticleHighlight,
  CreateFeed,
  Feed,
  HighlightWithArticle,
  PipelineRun,
  PipelineStatus,
  RankedResponse,
  SearchMode,
  SearchResponse,
  SearchTarget,
  Setting,
  UpdateArticleInteraction,
  UpdateFeed,
} from "@homenews/shared";
import { PAGE_HEADER, WEB_ORIGIN } from "./portal";

// Two URLs intentionally — the Next.js server inside the cluster talks to the
// API over cluster Service DNS (one hop, never leaves the pod network), while
// the browser bundle uses the public ingress hostname. Next.js only inlines
// NEXT_PUBLIC_* env vars into the client bundle, so on the browser
// `process.env.API_URL` is `undefined` and the chain naturally falls through
// to `NEXT_PUBLIC_API_URL` (baked at build time). On the server, `API_URL`
// is read from runtime env and wins.
const API_URL = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

// --- The portal's sign-in (homeportal) ---
//
// The API lets in only people signed in to the portal with access to homenews.
// Every call goes through apiFetch, which sends the portal's cookie: from the
// browser with `credentials: "include"`, and from the web server by passing on
// the cookie of the visitor whose page it is rendering. Page loads are checked
// earlier, in middleware.ts; this handles a session that ends while a page is
// open (or between that check and the API call).

const onServer = typeof window === "undefined";

/** What the API says when the portal check refuses a call. */
interface Refusal {
  error?: string;
  signInUrl?: string;
}

/** The refusals that end the visit here. `wrong_origin` can't happen from our own pages. */
const LEAVE_FOR = new Set(["signed_out", "no_access", "portal_unavailable"]);

async function apiFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  let page = "/";
  if (onServer) {
    const { headers: incoming } = await import("next/headers");
    const request = await incoming();
    const cookie = request.get("cookie");
    if (cookie) headers.set("cookie", cookie);
    page = request.get(PAGE_HEADER) ?? "/";
  }
  const res = await fetch(input, {
    ...init,
    headers,
    ...(onServer ? {} : { credentials: "include" as const }),
  });
  if (res.status === 401 || res.status === 403 || res.status === 503) {
    const body = (await res
      .clone()
      .json()
      .catch(() => null)) as Refusal | null;
    if (body?.error && LEAVE_FOR.has(body.error)) await leaveFor(body, page);
  }
  return res;
}

/** Where a refusal sends the person: to sign in and back, or to a page that explains. */
function targetOf(refusal: Refusal, page: string): string {
  if (refusal.error === "signed_out" && refusal.signInUrl) {
    const back = onServer ? `${WEB_ORIGIN}${page}` : location.href;
    return `${refusal.signInUrl}?return=${encodeURIComponent(back)}`;
  }
  return refusal.error === "no_access" ? "/no-access" : "/portal-unavailable";
}

/** Sends the person where the refusal says. Never returns. */
async function leaveFor(refusal: Refusal, page: string): Promise<never> {
  const target = targetOf(refusal, page);
  if (onServer) {
    const { redirect } = await import("next/navigation");
    redirect(target);
  }
  window.location.assign(target);
  // Wait for the browser to leave, so the caller doesn't go on with a refused call.
  return new Promise<never>(() => undefined);
}

// Phase 13 server-side filter inputs. Mirror of `rankedQuerySchema` in the
// shared package, one per query param. Snake_case for score/date fields
// matches the backend schema verbatim; `includeFacets` is the lone camelCase
// concession because it's a local TS flag, not a URL field.
export interface RankedFilters {
  q?: string;
  sources?: string[];
  categories?: string[];
  tags?: string[];
  composite_gte?: number;
  relevance_gte?: number;
  importance_gte?: number;
  published_at_gte?: string;
  published_at_lte?: string;
  sort?: string;
  limit?: number;
  offset?: number;
  includeFacets?: boolean;
}

export async function fetchRanked(filters?: RankedFilters): Promise<RankedResponse> {
  const url = new URL(`${API_URL}/ranked`);
  const p = url.searchParams;
  if (filters?.q) p.set("q", filters.q);
  if (filters?.sources?.length) p.set("sources", filters.sources.join(","));
  if (filters?.categories?.length) p.set("categories", filters.categories.join(","));
  if (filters?.tags?.length) p.set("tags", filters.tags.join(","));
  if (filters?.composite_gte !== undefined) p.set("composite_gte", String(filters.composite_gte));
  if (filters?.relevance_gte !== undefined) p.set("relevance_gte", String(filters.relevance_gte));
  if (filters?.importance_gte !== undefined)
    p.set("importance_gte", String(filters.importance_gte));
  if (filters?.published_at_gte) p.set("published_at_gte", filters.published_at_gte);
  if (filters?.published_at_lte) p.set("published_at_lte", filters.published_at_lte);
  if (filters?.sort) p.set("sort", filters.sort);
  if (filters?.limit !== undefined) p.set("limit", String(filters.limit));
  if (filters?.offset !== undefined) p.set("offset", String(filters.offset));
  if (filters?.includeFacets) p.set("include_facets", "1");

  // Always fetch fresh — composite scores depend on live settings that can
  // change between runs, and Next.js's 300s ISR cache was hiding those
  // changes from the dashboard.
  const res = await apiFetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to fetch ranked articles: ${res.status}`);
  return res.json();
}

// --- Article interactions (Phase 14) ---

export async function fetchArticleInteraction(articleId: string): Promise<ArticleInteraction> {
  const res = await apiFetch(`${API_URL}/articles/${articleId}/interaction`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to fetch article interaction: ${res.status}`);
  return res.json();
}

export async function updateArticleInteraction(
  articleId: string,
  body: UpdateArticleInteraction,
): Promise<ArticleInteraction> {
  const res = await apiFetch(`${API_URL}/articles/${articleId}/interaction`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Failed to update article interaction: ${res.status}`);
  return res.json();
}

export async function fetchArticleHighlights(articleId: string): Promise<ArticleHighlight[]> {
  const res = await apiFetch(`${API_URL}/articles/${articleId}/highlights`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to fetch highlights: ${res.status}`);
  return res.json();
}

export async function fetchAllHighlights(params?: {
  limit?: number;
  offset?: number;
}): Promise<HighlightWithArticle[]> {
  const url = new URL(`${API_URL}/highlights`);
  if (params?.limit !== undefined) url.searchParams.set("limit", String(params.limit));
  if (params?.offset !== undefined) url.searchParams.set("offset", String(params.offset));
  const res = await apiFetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to fetch highlights: ${res.status}`);
  return res.json();
}

export async function deleteArticleHighlight(highlightId: string): Promise<void> {
  const res = await apiFetch(`${API_URL}/highlights/${highlightId}`, {
    method: "DELETE",
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Failed to delete highlight: ${res.status}`);
}

export async function createArticleHighlight(
  articleId: string,
  body: CreateArticleHighlight,
): Promise<ArticleHighlight> {
  const res = await apiFetch(`${API_URL}/articles/${articleId}/highlights`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Failed to create highlight: ${res.status}`);
  return res.json();
}

export async function trackArticleView(articleId: string): Promise<void> {
  const res = await apiFetch(`${API_URL}/articles/${articleId}/interaction/view`, {
    method: "POST",
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Failed to track article view: ${res.status}`);
}

export async function fetchRankedArticle(id: string): Promise<AnalyzedArticle | null> {
  const res = await apiFetch(`${API_URL}/ranked/${id}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Failed to fetch ranked article: ${res.status}`);
  return res.json();
}

export async function fetchFeeds(): Promise<Feed[]> {
  const res = await apiFetch(`${API_URL}/feeds`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to fetch feeds: ${res.status}`);
  return res.json();
}

export async function createFeed(data: CreateFeed): Promise<Feed> {
  const res = await apiFetch(`${API_URL}/feeds`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error(`Failed to create feed: ${res.status}`);
  return res.json();
}

export async function updateFeed(id: string, data: UpdateFeed): Promise<Feed> {
  const res = await apiFetch(`${API_URL}/feeds/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error(`Failed to update feed: ${res.status}`);
  return res.json();
}

export async function deleteFeed(id: string): Promise<void> {
  const res = await apiFetch(`${API_URL}/feeds/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error(`Failed to delete feed: ${res.status}`);
}

export async function triggerFetchFeed(id: string): Promise<{ added: number }> {
  const res = await apiFetch(`${API_URL}/feeds/${id}/fetch`, { method: "POST" });
  if (!res.ok) throw new Error(`Failed to trigger fetch: ${res.status}`);
  return res.json();
}

// --- Settings ---

// --- Search (Phase 15) ---

export async function fetchSearch(params: {
  q: string;
  mode?: SearchMode;
  target?: SearchTarget;
  limit?: number;
  offset?: number;
}): Promise<SearchResponse> {
  const url = new URL(`${API_URL}/search`);
  url.searchParams.set("q", params.q);
  if (params.mode) url.searchParams.set("mode", params.mode);
  if (params.target) url.searchParams.set("target", params.target);
  if (params.limit !== undefined) url.searchParams.set("limit", String(params.limit));
  if (params.offset !== undefined) url.searchParams.set("offset", String(params.offset));

  const res = await apiFetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to search: ${res.status}`);
  return res.json();
}

export async function fetchSettings(): Promise<Setting[]> {
  const res = await apiFetch(`${API_URL}/settings`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to fetch settings: ${res.status}`);
  return res.json();
}

export async function updateSetting(
  key: string,
  value: unknown,
): Promise<{ key: string; value: unknown; valueType: string; description: string | null }> {
  const res = await apiFetch(`${API_URL}/settings/${key}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ value }),
  });
  if (!res.ok) throw new Error(`Failed to update setting ${key}: ${res.status}`);
  return res.json();
}

export async function resetAllSettings(): Promise<{ reset: number }> {
  const res = await apiFetch(`${API_URL}/settings/reset`, { method: "POST" });
  if (!res.ok) throw new Error(`Failed to reset settings: ${res.status}`);
  return res.json();
}

// --- Phase 9 observability endpoints ---

/** SSE stream URL — consumed via `new EventSource(PIPELINE_STREAM_URL)`. */
export const PIPELINE_STREAM_URL = `${API_URL}/admin/pipeline/stream`;

export async function fetchPipelineStatus(): Promise<PipelineStatus> {
  const res = await apiFetch(`${API_URL}/admin/pipeline/status`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to fetch pipeline status: ${res.status}`);
  return res.json();
}

export async function cancelPipelineRun(runId: string): Promise<void> {
  const res = await apiFetch(`${API_URL}/admin/pipeline/runs/${runId}/cancel`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(`Failed to cancel run: ${res.status}`);
}

export async function fetchPipelineRuns(params?: {
  limit?: number;
  trigger?: "manual" | "scheduler";
}): Promise<PipelineRun[]> {
  const url = new URL(`${API_URL}/admin/pipeline/runs`);
  if (params?.limit) url.searchParams.set("limit", String(params.limit));
  if (params?.trigger) url.searchParams.set("trigger", params.trigger);
  const res = await apiFetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to fetch pipeline runs: ${res.status}`);
  return res.json();
}
