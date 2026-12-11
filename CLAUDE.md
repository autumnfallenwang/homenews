# HomeNews

Personal AI news intelligence — Turborepo monorepo with Hono API + Next.js frontend + iOS Swift app.

## Stack

Turborepo + pnpm | Hono + Zod (API) | Next.js App Router (Web) | Swift + SwiftUI (iOS) | PostgreSQL + Drizzle | Vitest + Biome | SwiftLint

## Structure

- `apps/api/` — Hono backend API (port 3001)
- `apps/web/` — Next.js frontend (port 3000)
- `apps/ios/` — SwiftUI iOS app (Swift Package Manager)
- `packages/shared/` — shared Zod schemas and types
- `docs/` — design docs

## Commands

All commands run from the repo root via Turborepo:

- `pnpm dev` — start all dev servers (API + Web) in parallel
- `pnpm build` — build all packages
- `pnpm test` — run all tests
- `pnpm test:fast` — unit tests only
- `pnpm lint` — lint check all packages
- `pnpm lint:fix` — auto-fix lint

### Per-package commands

- `pnpm --filter @homenews/api dev` — start only the API server
- `pnpm --filter @homenews/web dev` — start only the web frontend
- `pnpm --filter @homenews/api test` — run API tests only

### iOS / Swift commands

- `cd apps/ios/HomeNews.swiftpm && xcodebuild build -scheme HomeNews -destination 'platform=iOS Simulator,name=iPhone 17 Pro' -quiet` — build iOS app
- `cd apps/ios/HomeNews.swiftpm && swiftlint` — lint Swift code

## Local dev

The codebase is 12-factor — dev and prod run identical code; only the env differs. The dev/prod split is in `apps/api/package.json`:

- `"dev": "tsx watch --env-file=.env src/index.ts"` — loads `apps/api/.env` at startup
- `"start": "tsx src/index.ts"` — no `--env-file`; relies on env vars injected by the container runtime (k8s chart in prod)

So dev reads `apps/api/.env` (gitignored, copy from `.env.example`); prod reads env values defined in `deploy/chart/values.yaml`'s `api.env` block. Same `process.env.DATABASE_URL` line in code, different value at runtime.

**Dev infra:**

- **DB**: `./scripts/db-start.sh` spins up a local `homenews-postgres` container on `localhost:5433` (pgvector/pgvector:pg17, named volume `homenews-pgdata`). Separate from the cluster's data — refactors and replays can't touch prod.
  - `./scripts/db-stop.sh` to stop, `./scripts/db-reset.sh` to wipe + recreate.
  - First-time setup: `pnpm --filter @homenews/api exec drizzle-kit push` applies the schema to the empty local DB.
- **LLM gateway**: dev reuses the cluster's llmgw at `http://llmgw.llmgw.svc.cluster.local` (only reachable from arch, where `/etc/hosts` points that name at the Service IP). No separate dev gateway process to manage.

- **Sign-in**: homeportal's. Every page and API route but `/health` needs a portal session with access to homenews (`apps/web/src/middleware.ts`, `apps/api/src/app.ts`). Locally, run the portal from its repo with `docker compose -f deploy/compose.yaml up -d` (web on :52100, API on :52101), create its admin, change homenews's address under Apps to `http://localhost:3000`, and give yourself access. Then copy `apps/api/.env.example`'s portal lines into `apps/api/.env`, and `apps/web/.env.example` to `apps/web/.env.local`.

**Dev workflow:**

```bash
pnpm --filter @homenews/api exec drizzle-kit push                       # only after schema changes
pnpm dev                                                                # auto-starts dev DB, then API :3001 + Web :3000
```

The root `predev` script (`./scripts/db-start.sh`) auto-runs before `dev` via pnpm's npm-lifecycle hooks — idempotent (running container is a fast no-op, ~50ms). Skip this auto-start by invoking workspace-filtered: `pnpm --filter @homenews/api dev`.

Web's `apps/web/src/lib/api.ts` defaults `NEXT_PUBLIC_API_URL` to `http://localhost:3001` when unset, so the web→api hop in dev needs no env config at all.

## Cluster ops (post-Phase 17, GitOps)

Prod lives in the k3s cluster managed by `arch-infra`. ArgoCD owns the lifecycle (start/stop/scale/upgrade); humans `git push` and let CI + ArgoCD do the rest. The chart at `deploy/chart/` is the source of truth.

**Browse + observe:**

- ArgoCD UI: <http://argocd.arch.internal> — sync status, drift, manual sync
- Grafana (Loki): <http://grafana.arch.internal> — log search with full `event` / `req_id` / `run_id` schema
- Web app: <http://homenews.arch.internal>
- API: <http://homenews-api.arch.internal>
- `kubectl get pod,svc,ingress -n homenews` — quick health check from terminal

**Lifecycle (rare manual cases — usually ArgoCD does this):**

- `kubectl rollout restart deploy/homenews-api -n homenews` — bounce api pod (picks up env changes without a rebuild)
- `kubectl rollout restart deploy/homenews-web -n homenews` — bounce web pod
- `kubectl scale -n homenews deploy/homenews-{api,web} --replicas=0` — pause traffic (e.g. before invasive DB ops)
- `gh workflow run build.yml -R autumnfallenwang/homenews` — force a fresh image build without a code change

**Logs:**

- `kubectl logs -n homenews deploy/homenews-api -f` — real-time tail (single pod)
- Loki for history (30d retention): Grafana Explore at http://grafana.arch.internal. Loki is only reachable inside the cluster, so from a shell run `kubectl -n observability port-forward svc/loki 3100:3100` first, then e.g. `curl -sG http://localhost:3100/loki/api/v1/query_range --data-urlencode 'query={namespace="homenews"} | json | run_id="<id>"' --data-urlencode "start=$(date -u -d '-1 hour' +%s)000000000" --data-urlencode "end=$(date -u +%s)000000000"`

**Database (run inside the api pod, which has `tsx` + `drizzle-kit`):**

- `kubectl exec -n homenews deploy/homenews-api -- pnpm --filter @homenews/api exec drizzle-kit push` — apply pending migrations (idempotent)
- `kubectl exec -n homenews deploy/homenews-api -- pnpm --filter @homenews/api exec tsx src/db/seed.ts` — seed feeds (idempotent)
- `kubectl exec -n homenews deploy/homenews-api -- pnpm --filter @homenews/api exec tsx src/db/seed-settings.ts` — seed default settings (auto-runs at api boot too)
- `kubectl exec -n homenews deploy/homenews-api -- pnpm --filter @homenews/api exec tsx src/db/backfill-embeddings.ts` — one-shot embedding backfill (Task 91)
- `kubectl exec -n homenews deploy/homenews-api -- pnpm --filter @homenews/api exec tsx src/db/backfill-extraction.ts` — one-shot reader-mode backfill (Task 71b)
- `kubectl exec -n homenews homenews-db-0 -- psql -U homenews -d homenews` — psql shell directly in the DB pod

**Update flow:**

- `git push origin main` — CI runs `pnpm test:fast`, builds + pushes both images to GHCR at the commit SHA, and atomically bumps both `api.image.tag` + `web.image.tag` in `arch-infra/apps/homenews.yaml` via one `yq` write. ArgoCD picks up the change on its next ~3-min poll and rolls api + web together.
- `kubectl annotate app root -n argocd argocd.argoproj.io/refresh=hard --overwrite` — skip the 3-min poll. Refresh **`root`** (not `homenews`) because helm parameter changes flow through the app-of-apps.

## Docs

- [docs/progress.md](docs/progress.md) — current progress tracker
- [docs/design-plan.md](docs/design-plan.md) — app design and build phases
- [docs/lessons.md](docs/lessons.md) — corrections and patterns to avoid repeating
