# openbot-dashboard: notes for workers

A self-hosted, configurable e-ink dashboard that agents and scripts write to.
Read [docs/PLAN.md](docs/PLAN.md) first: it is the design, and it lists the milestones
(M0 to M6), each one worker and one pull request.

## Commands

| Command | What it does |
|---|---|
| `npm ci` | Install dependencies |
| `npm run db:up` / `npm run db:down` | Start or stop a throwaway Postgres 17 on `127.0.0.1:55432` (`docker-compose.dev.yml`) |
| `npm run dev` | Run `src/main.ts` with Node's type stripping, load `.env`, restart on change |
| `npm test` | Vitest, against the Postgres from `db:up` (or `TEST_DATABASE_URL`) |
| `npm run lint` | Biome lint and format check; `npm run format` fixes what it can |
| `npm run typecheck` | `tsc` over `src` and `test`, no output |
| `npm run build` | Compile `src` to `dist/` |
| `docker compose up -d --build` | The full stack (app and Postgres); needs a `.env` copied from `.env.example` |

Before you open a pull request, `npm run lint`, `npm run typecheck` and `npm test` must pass.
CI runs the same commands, plus a Docker build and a compose smoke test.

## Layout

```
src/
  main.ts          entry point: config, logger, startServer, signal handling
  config.ts        environment variables, validated with zod
  logger.ts        JSON-lines logger
  db.ts            Postgres pool (the porsager `postgres` driver)
  migrate.ts       SQL migration runner
  app.ts           the Hono app and its routes (GET /healthz)
  server.ts        startServer(): migrate, listen, graceful stop
  healthcheck.ts   the container healthcheck (calls /healthz)
migrations/        NNNN_name.sql, applied in order on startup
test/              Vitest tests; helpers/db.ts gives each test its own database
docs/PLAN.md       design and milestones
docker-compose.yml       the app and postgres:17
docker-compose.dev.yml   the throwaway Postgres for development and tests
```

## Conventions

- **TypeScript on Node 26, ESM.** Relative imports end in `.ts`: Node runs `src/` as is
  in development, and `tsc` rewrites the extensions to `.js` in `dist/`. Use only syntax
  Node can strip (`erasableSyntaxOnly`): no enums, namespaces or constructor parameter
  properties.
- **Configuration** comes only from environment variables, read and validated in
  `src/config.ts`. A new variable goes in the zod schema, the `Config` type,
  `.env.example` (with a safe placeholder) and, if compose needs it, `docker-compose.yml`.
  Don't read `process.env` anywhere else.
- **Migrations** are plain SQL in `migrations/`, named `NNNN_short_name.sql` with the next
  free number. Never edit a migration that has been merged: the runner checks checksums and
  refuses to start. Don't write `BEGIN` or `COMMIT`; the runner wraps all pending files in
  one transaction. If another branch took your number first, renumber yours: the runner
  rejects two files with the same number.
- **HTTP** uses Hono. Build routes in `createApp()` so tests can call `app.request()`
  without opening a port.
- **Tests** go in `test/` and run against a real Postgres, not mocks. Call
  `createTestDatabase()` for an empty database of your own, and `drop()` it afterwards.
- **Logging** goes through the `Logger` (one JSON object per line). Never log secrets,
  tokens or `DATABASE_URL`.
- **Formatting** is Biome's: 2 spaces, double quotes, 100 columns. Run `npm run format`.
- **Commits** are small and conventional (`feat:`, `fix:`, `chore:`, `docs:`, `test:`,
  `build:`, `ci:`). Work on a branch and open a pull request against `main`; never push to
  `main` and never merge.

## Constraints for every worker

From [docs/PLAN.md](docs/PLAN.md):

- The repo is public: no secrets, real mail or calendar data, hostnames or IPs.
  Config lives in `.env` and a gitignored `dashboard.yaml`; the repo ships
  `dashboard.example.yaml` and synthetic fixtures.
- Design for 800x480 and black and white first. Resolution and palette are per-device
  settings, not constants. Palettes, in order: `bw` (first), then `gray4`, then the
  three-color panels `bwr` (black/white/red) and `bwy` (black/white/yellow).
- Templates use semantic color roles (`ink`, `paper`, `accent`, `alert`), never
  literal colors. On `bw`, `accent` and `alert` map to black with a pattern or
  weight. On `bwr`/`bwy` they map to red or yellow. Adding color panels later is then a
  palette mapping plus dithering, not a template rewrite.
- Rendering is deterministic: the same data gives the same PNG bytes.
