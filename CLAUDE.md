# openbot-dashboard: notes for workers

A self-hosted, configurable e-ink dashboard that agents and scripts write to.
Read [docs/PLAN.md](docs/PLAN.md) first: it is the design, and it lists the milestones
(M0 to M6), each one worker and one pull request.

## Commands

Run them from the repository root; they cover every workspace.

| Command | What it does |
|---|---|
| `npm ci` | Install every workspace's dependencies |
| `npm run db:up` / `npm run db:down` | Start or stop a throwaway Postgres 17 on `127.0.0.1:55432` (`docker-compose.dev.yml`) |
| `npm run dev` | Run `apps/server/src/main.ts` with Node's type stripping, load the root `.env`, restart on change, pretty logs |
| `npm test` | Vitest in every workspace, against the Postgres from `db:up` (or `TEST_DATABASE_URL`) |
| `npm run lint` | Biome lint and format check over the whole repo; `npm run format` fixes what it can |
| `npm run typecheck` | `tsc` in every workspace, no output |
| `npm run build` | Compile every workspace to its `dist/` |
| `docker compose up -d --build` | The full stack (server and Postgres); needs a `.env` copied from `.env.example` |

For one workspace, add `--workspace @openbot-dashboard/server` (or `-w`) to an npm command.
Before you open a pull request, `npm run lint`, `npm run typecheck` and `npm test` must pass.
CI runs the same commands, then builds the Docker image and smoke-tests the compose stack.

## Layout

An npm-workspaces monorepo: deployable apps in `apps/*`, shared libraries in `packages/*`
(the Turborepo convention). Inside the server, the layout follows what fastify-cli generates.

```
apps/
  server/                     @openbot-dashboard/server, the Fastify app
    src/
      main.ts                 entry: config, migrate, listen, graceful shutdown
      app.ts                  buildApp(deps): registers plugins/, then routes/
      config.ts               environment variables, validated with zod
      healthcheck.ts          the container healthcheck (calls /healthz)
      plugins/                infrastructure, wrapped with fastify-plugin
        db.ts                 the postgres.js pool as app.sql, ended on close
        swagger.ts            OpenAPI from the route schemas, served at /openapi.json
      routes/                 one folder per route group; the folder name is the URL prefix
        healthz/index.ts      GET /healthz
      lib/                    plain modules with no Fastify dependency
        migrate.ts            the SQL migration runner
    migrations/               NNNN_name.sql, applied in order on startup
    test/                     Vitest; mirrors src/ (plugins/, routes/, lib/)
    Dockerfile                built with the repo root as context
packages/                     shared code; none yet
docs/PLAN.md                  design and milestones
docker-compose.yml            the server and postgres:17
docker-compose.dev.yml        the throwaway Postgres for development and tests
.env.example                  every variable, with placeholder values
tsconfig.base.json            compiler options every workspace extends
```

### Target layout

Later milestones add these. Don't create them before their milestone:

| Path | What | Milestone |
|---|---|---|
| `packages/widgets` | Widget-kind schemas and templates, shared by the server and the renderer | M1, M2 |
| `apps/renderer` | Headless Chrome sidecar: screenshots the page into dithered panel images | M3 |
| `integrations/openbot` | The OpenBot skill and routine recipes | M4 |
| `apps/web` | The settings UI | Later |

A new workspace gets its own `package.json` (named `@openbot-dashboard/<name>`, `private`),
a `tsconfig.json` that extends `../../tsconfig.base.json`, and `dev`, `build`, `typecheck` and
`test` scripts, so the root scripts pick it up. `integrations/` holds content rather than
code, so it isn't a workspace.

## Server conventions

- **Routes live in plugins.** Each route group is a folder in `src/routes/` whose
  `index.ts` default-exports an async plugin (`FastifyPluginAsyncZod`). `app.ts` registers it
  with the folder name as the prefix: `app.register(widgets, { prefix: "/widgets" })`. Don't
  wrap route plugins with fastify-plugin: they stay encapsulated.
- **Every route declares zod schemas** for what it accepts (`params`, `querystring`, `body`,
  `headers`) and for every status code it sends (`response`). fastify-type-provider-zod
  validates requests and serializes responses with them, and they type the handler. The
  same schemas produce `/openapi.json`, which agents and scripts read. Add a `summary` and
  `tags`, and `.describe()` fields whose meaning isn't obvious.
- **Infrastructure is a plugin in `src/plugins/`.** To add one: write `src/plugins/<name>.ts`
  default-exporting `fp(async (app, opts) => { ... }, { name: "<name>", fastify: "5.x" })`.
  Wrap it with fastify-plugin when its decorators or hooks must reach the rest of the app.
  Declare decorators with `declare module "fastify"`, and release resources in an
  `onClose` hook. Then register it in `app.ts` before the routes.
- **Explicit registration, not @fastify/autoload.** autoload works with Node's type
  stripping, but under Vitest it imports `.ts` files with Node's own loader, outside Vitest's
  module graph. A plugin then gets a second copy of every module it imports, which Vitest
  can't mock or measure. Explicit imports in `app.ts` also keep plugin options typed and the
  order visible.
- **`src/lib/`** holds plain TypeScript with no Fastify import, testable on its own.
- **Logging** uses Fastify's pino logger: `request.log` in handlers, `app.log` elsewhere.
  Lines are JSON in production; `npm run dev` pipes them through pino-pretty, a dev dependency.
  Authorization headers and database URLs are redacted (`REDACTED_LOG_PATHS` in `app.ts`).
  Still never log secrets, tokens or `DATABASE_URL`.
- **Errors:** throw, or use `reply.code(...)` with a declared response schema. The error
  handler keeps Fastify's `{ statusCode, error, message }` shape, but hides the message of
  any 5xx error.
- **Configuration** comes only from environment variables, validated in `src/config.ts`. A new
  variable goes in the zod schema, the `Config` type, `.env.example` (with a safe placeholder)
  and, if compose needs it, `docker-compose.yml`. Don't read `process.env` anywhere else.
- **Lifecycle:** `main.ts` runs `app.ready()`, then migrations, then `app.listen()`.
  close-with-grace calls `app.close()` on SIGTERM or SIGINT, which drains requests and runs the
  plugins' `onClose` hooks, all within 8 s, inside compose's 10 s grace period.

## General conventions

- **TypeScript on Node 26, ESM.** Relative imports end in `.ts`: Node runs `src/` as is in
  development, and `tsc` rewrites the extensions to `.js` in `dist/`. Use only syntax Node can
  strip (`erasableSyntaxOnly`): no enums, namespaces or constructor parameter properties.
- **Migrations** are plain SQL in `apps/server/migrations/`, named `NNNN_short_name.sql` with
  the next free number. Never edit a migration that has been merged: the runner checks
  checksums and refuses to start. Don't write `BEGIN` or `COMMIT`; the runner wraps all
  pending files in one transaction. If another branch took your number first, renumber yours:
  the runner rejects two files with the same number.
- **Tests** run against a real Postgres, not mocks. Use `testApp()` and `testDatabase()` from
  `test/helpers/app.ts`: each test gets its own database, and both are cleaned up afterwards.
  Call the app with `app.inject()`; open a port only to test `main.ts` itself.
- **Formatting** is Biome's: 2 spaces, double quotes, 100 columns. Run `npm run format`.
- **Commits** are small and conventional (`feat:`, `fix:`, `chore:`, `docs:`, `test:`,
  `refactor:`, `build:`, `ci:`). Work on a branch and open a pull request against `main`
  using the template; never push to `main` and never merge. See CONTRIBUTING.md.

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
