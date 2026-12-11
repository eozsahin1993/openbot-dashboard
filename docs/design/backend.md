# Backend design (proposal)

> **Status:** proposal for review (task D1). No feature code depends on it yet.
>
> **How to review:** every real choice has an ID, **B1** to **B28**. Reply "B7: yes" or
> "B7: option B", or comment on the line. The text limits come from the e-ink design
> (`docs/design/eink.md`, PR #3).

This document covers M1 (data and ingest), M4 (MCP) and M5 (query widgets) in detail. For
M2 (page events) and M3 (renderer and TRMNL BYOS) it fixes only the contracts. It builds on
[PLAN.md](../PLAN.md) and the M0 scaffold: Fastify, postgres.js, zod, pino and plain SQL
migrations.

## Decisions at a glance

| ID | Topic | Recommendation | Main alternatives |
|---|---|---|---|
| B1 | Schemas | Internal tables go in schema `app`. Anything query widgets may read goes in schema `data` (views and user tables). | Everything in `public`, guarded by grants |
| B2 | Keys | Dotted lowercase keys (`calendar.today`), at most 128 characters. Pushed and query widgets share one namespace. | Free-form strings |
| B3 | Source | The server sets the source to the token's name. Writers may add a self-reported `actor`. | Client-declared source header |
| B4 | History | Changes only. A write whose payload hash matches the stored one only moves `written_at`: no history row, no notify. | Every write; content-addressed payloads |
| B5 | Retention | Raw history for 30 days. Metric values also roll up to hourly buckets (kept 180 days) and daily buckets (kept 5 years). Per-key overrides in settings; an in-process job. | Keep every raw row; partitions; pg_cron |
| B6 | Kind versions | An integer version per kind. Writes default to the latest; older versions are upgraded on write. | Version in the kind name (`chart@2`); additive changes only |
| B7 | Text limits | Soft limits per slot size, from the e-ink design. A write is accepted and stored as written, warned about per slot, and cut at a word at render. Only hard caps (500 characters, 100 items) give a 422. | A 422 at the largest slot's limit; truncate on write |
| B8 | Write semantics | `PUT` replaces the whole payload and is naturally idempotent. Optional `If-Match`, and `as_of` for ordering. | `PATCH` merge; `Idempotency-Key` header |
| B9 | Errors | RFC 9457 `application/problem+json`, with `errors[]` carrying JSON Pointer paths | Ad-hoc `{error}` |
| B10 | Tokens | Made with a CLI, shown once, stored as SHA-256, revocable. Scopes keep writing data apart from editing and publishing the dashboard. | Tokens in `.env`; one all-powerful token |
| B11 | Key ownership | Any token may write any key, unless the token has `key_prefixes` | The first writer owns a key |
| B12 | MCP | Stateless Streamable HTTP at `/mcp` (spec 2026-07-28), with the same bearer tokens | OAuth 2.1; token in the URL path |
| B13 | Change events | A row trigger calls `pg_notify` with ids only. One LISTEN connection, catch-up on reconnect. | Notify from app code; payload in the notification |
| B14 | Browser transport | SSE, one stream per tab, carrying slot fragments rendered once on the server. Polling as a fallback. | WebSockets; polling only |
| B15 | Message queue | None. Postgres already is the log and the fan-out. If a queue is ever needed, it is a Postgres-backed one. | Kafka, NATS, Redis Streams |
| B16 | Analytics | Plain Postgres (indexes, views, `date_bin`). Add rollups only when a query is slow. | TimescaleDB; ClickHouse |
| B17 | Query isolation | A separate LOGIN role and pool (`dashboard_reader`), never `SET ROLE` | `SET ROLE` on the main pool |
| B18 | Query results | Stored in `widget_data` under the widget's key, with the same validation and events | Run at render time |
| B19 | Query re-runs | Statement-level triggers on `data` tables, plus a periodic re-run. Unchanged results are skipped by hash. | Interval polling only |
| B20 | Dashboard authoring | Agents create and arrange screens through MCP tools (`create_screen`, `place_widget`, `assign_screen_to_device`, …). **`preview_screen` returns the panel's PNG as MCP image content**, so the agent sees exactly what the wall will show. The HTTP API offers the same operations. | Agents push data only; you edit the layout by hand |
| B21 | Rendering | Changes mark a screen dirty and are coalesced into one render (2 s debounce, at most one render per screen per 30 s). An input hash skips Chromium; the output hash is the device `filename`. | One render per write; time-based re-render |
| B22 | Device setup | Only registered MACs get a key, and you register them (CLI or yaml import), never an agent. Each setup call issues a new key. | Auto-register; pairing window |
| B23 | Dashboard state | Screens, slots and device assignment live in the DB as one versioned document. `dashboard.yaml` is an optional seed, import and export: it seeds an empty DB, after which the DB wins. Operator settings stay in env or the file. | The yaml as the source of truth |
| B24 | Page access | Open on the LAN by default, with an optional `VIEW_TOKEN` | Always require a login |
| B25 | Panel refresh | Event-aware: every `/api/display` picks the next wake from the base interval, upcoming times in the data and quiet hours, clamped per device. The image for that wake is rendered ahead. | A fixed interval per device |
| B26 | Draft and publish | Agent edits go to one shared draft. `publish_dashboard` makes them live. Previews render the draft. | Edits go live at once, with undo only |
| B27 | Revisions and limits | Every draft edit and publish is a revision, with `undo` and `restore_revision`. Per-source caps on screens, keys, edits and previews. | No layout history |
| B28 | Raw rows into `data` | Both, phased. First `POST /api/v1/data/{table}/rows` and the `write_rows` tool (bearer tokens, validated, the same change events), with tables declared through the API. Later an opt-in `dashboard_ingest` role for tools that speak Postgres. | API only; a database role only |

## Overview

```mermaid
flowchart LR
  agents["OpenBot agents"] -- "MCP POST /mcp" --> mcp["MCP tools"]
  scripts["scripts, curl"] -- "PUT /api/v1/widgets/:key" --> api["ingest API"]
  mcp --> svc["WidgetService: auth, validate, upsert"]
  mcp -- "authoring tools" --> dash["DashboardService: draft, publish, revisions"]
  dash --> pg
  api --> svc
  svc --> pg[("Postgres 17")]
  pg -. "NOTIFY widget_changed, table_changed" .-> listen["one LISTEN connection"]
  listen --> bus["in-process change bus"]
  bus --> sse["SSE hub"]
  bus --> render["render scheduler"]
  bus --> runner["query runner"]
  runner -- "reader pool, read-only role" --> pg
  runner --> svc
  render --> cache[("render cache")]
  sse --> tabs["browser tabs and kiosks"]
  panel["TRMNL panel"] -- "polls GET /api/display" --> byos["BYOS endpoints"]
  byos --> cache
```

- **Every write goes through `WidgetService.write()`**: the HTTP API, MCP tools and the query
  runner all use it. So validation, history and events behave the same whatever the writer.
- **Every layout change goes through `DashboardService`**: MCP authoring tools, the same
  operations over HTTP, the CLI and yaml import (§4.4, §9).
- **Consumers react to the bus, never to the request that caused the change.** A write
  from `psql` or a second app instance causes the same updates.
- **Devices only read the render cache.** A poll never waits for Chromium, except on a
  cache miss.

### HTTP layer (Fastify)

Versions were checked on npm on 2026-12-10.

- **Repo layout: npm workspaces.**

  | Workspace | What it is |
  |---|---|
  | `apps/server` | This document: the Fastify app, in the fastify-cli layout. `src/plugins` holds the shared decorators (sql, bus, services), `src/routes` the autoloaded route plugins (one folder per area), `src/lib` the services. |
  | `apps/renderer` (later) | The headless Chrome sidecar (§8.1) |
  | `apps/web` (later) | The settings UI. It uses the same HTTP routes as the MCP tools (§4.4). |
  | `packages/widgets` (later) | Kind schemas, templates and fixtures, shared by the server and the renderer (§2) |
  | `integrations/openbot` (later) | The OpenBot skill and routine recipes (M4) |

- **[Fastify](https://github.com/fastify/fastify) 5** (5.12.8).
  - Each area is an **encapsulated plugin** under its own prefix: widgets API, dashboard
    API, MCP, BYOS, page and SSE.
  - Shared services (`sql`, the change bus, `WidgetService`, `DashboardService`) are
    decorated on the root instance through `fastify-plugin`.
  - Tests call `app.inject()` and never open a port.
- **zod reaches Fastify through
  [fastify-type-provider-zod](https://github.com/turkerdev/fastify-type-provider-zod)
  7** (Fastify 5, zod 4).
  - Its `validatorCompiler` and `serializerCompiler` let each route declare
    `params`, `querystring`, `body` and `response` with the same zod schemas the MCP
    tools use.
  - The error handler turns its validation errors into our 422 problem+json (§3.4).
    Fastify's default would be a 400.
- **[@fastify/swagger](https://github.com/fastify/fastify-swagger) 9 generates OpenAPI
  3.1 at `GET /openapi.json`.** A route returns `app.swagger()`, which is built from the
  same schemas through the provider's `jsonSchemaTransform`.
  - So scripts and agents get **a machine-readable API alongside MCP**: the widget kinds,
    the ingest routes and the dashboard routes.
  - Because both come from one set of zod schemas, they can't drift apart.
- **Logging is [pino](https://github.com/pinojs/pino), Fastify's built-in logger:** JSON
  lines. Its `redact` option enforces the never-log rules for headers (§10).
- **SSE uses [@fastify/sse](https://github.com/fastify/sse),** Fastify's official plugin.
  It handles heartbeats, `onClose` and streaming from async iterables.
  - It is still 0.x (0.6.3), so we pin the minor version.
  - The fallback is `reply.hijack()` and writing to `reply.raw` ourselves, about 40
    lines.
- **MCP uses the official SDK's Fastify adapter,
  [@modelcontextprotocol/fastify](https://github.com/modelcontextprotocol/typescript-sdk/tree/main/packages/middleware/fastify)
  2** (it validates the Host header).
  - `NodeStreamableHTTPServerTransport`, from `@modelcontextprotocol/node`, is mounted
    on `POST /mcp` and runs stateless (`sessionIdGenerator: undefined`).
  - The route passes `request.raw`, `reply.raw` and `request.body` to
    `transport.handleRequest`.
  - `GET` and `DELETE` routes answer 405.

## 1. Data model

### 1.1 Schemas (B1)

| Schema | Holds | Who reads it |
|---|---|---|
| `app` | All internal tables: tokens, widget data, history, devices, renders | The app's own role only |
| `data` | Views over `app` that expose only safe columns, plus raw tables for query widgets (for example `data.homelab_disk`), declared through the API or made by an ingest tool (§3.5) | The app and the read-only `dashboard_reader` role (§7) |
| `public` | Only `schema_migrations` (the scaffold's runner) | The app |

The views are a **stable contract** for SQL that an agent writes once and saves. Internal
tables can change underneath them without breaking saved widgets.

### 1.2 Tables

The DDL below is a sketch. The real DDL lives in migrations.

```sql
create schema app;
create schema data;

-- Who writes: one row per token (B3, B10). Reserved rows 'system' and 'query' have no token.
create table app.sources (
  id            bigint generated always as identity primary key,
  name          text not null unique check (name ~ '^[a-z0-9][a-z0-9_-]{0,62}$'),
  description   text,
  token_hash    bytea unique,                    -- sha256(token); null for reserved sources
  token_hint    text,                            -- first 8 characters, e.g. 'obd_7Kq2', for listings
  scopes        text[] not null default '{widgets:read,widgets:write}',
  key_prefixes  text[],                          -- null = any key (B11)
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,                     -- updated at most once a minute
  revoked_at    timestamptz
);

-- The current value of every widget, upserted by key.
create table app.widget_data (
  key           text primary key
                check (length(key) <= 128 and key ~ '^[a-z0-9][a-z0-9_-]*(\.[a-z0-9][a-z0-9_-]*)*$'),
  kind          text not null,
  kind_version  smallint not null,               -- always the kind's latest version (B6)
  payload       jsonb not null,
  payload_hash  bytea not null,                  -- sha256 of the RFC 8785 canonical JSON, computed by the app
  source_id     bigint not null references app.sources (id),
  actor         text check (length(actor) <= 64),
  revision      bigint not null default 1,       -- +1 per content change; the ETag
  as_of         timestamptz,                     -- the writer's "data as of" time (B8)
  stale_after   interval,                        -- per-write override of the slot's value
  next_update_at timestamptz,                    -- the writer's next planned push (B25)
  created_at    timestamptz not null default now(),
  changed_at    timestamptz not null default now(),  -- last content change
  written_at    timestamptz not null default now()   -- last accepted write, no-ops too (the heartbeat)
);

-- Append-only history of every change (B4). No-op writes add no row.
create table app.widget_history (
  id            bigint generated always as identity,
  written_at    timestamptz not null,
  key           text not null,                   -- no FK: history outlives deletes
  op            text not null check (op in ('put', 'delete')),
  kind          text not null,
  kind_version  smallint not null,
  payload       jsonb,                           -- null when op = 'delete'
  source_id     bigint not null references app.sources (id),
  actor         text,
  revision      bigint not null,
  primary key (written_at, id)                   -- time first: ready for partitions or a hypertable
);
create index widget_history_key_time on app.widget_history (key, written_at desc);
```

**Trigger on `widget_data`.** It fires on insert, on delete, and on an update only
`when (old.kind, old.payload_hash) is distinct from (new.kind, new.payload_hash)`. So a
no-op write is a single in-place update of `written_at`, and fires nothing. When it does
fire:

- It appends the history row.
- It calls `pg_notify('widget_changed', …)`, as described in §5.
- A delete takes the deleting source from the transaction-local setting `app.source_id`.
- Writes by the reserved `query` source skip history: their source data keeps its own.

**The upsert** is one statement. Its `where` clause gives the `as_of` ordering rule:

```sql
insert into app.widget_data as w
  (key, kind, kind_version, payload, payload_hash, source_id, actor, as_of, stale_after)
values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
on conflict (key) do update set
  kind = excluded.kind, kind_version = excluded.kind_version,
  payload = excluded.payload, payload_hash = excluded.payload_hash,
  source_id = excluded.source_id, actor = excluded.actor,
  as_of = excluded.as_of, stale_after = excluded.stale_after,
  written_at = now(),
  changed_at = case when (w.kind, w.payload_hash) is distinct from (excluded.kind, excluded.payload_hash)
                    then now() else w.changed_at end,
  revision   = w.revision + case when (w.kind, w.payload_hash) is distinct from (excluded.kind, excluded.payload_hash)
                    then 1 else 0 end
where excluded.as_of is null or w.as_of is null or excluded.as_of >= w.as_of
returning revision, changed_at = written_at as changed, created_at = written_at as created;
-- No row returned = the write is older than the stored one, so the API answers 409 out_of_order.
```

The tables below arrive with later milestones.

```sql
-- M3: devices. Identity and telemetry live here; assignment lives in the dashboard document (B23).
create table app.devices (
  id               bigint generated always as identity primary key,
  name             text not null unique,         -- the device's name in the dashboard document
  mac              macaddr not null unique,
  api_key_hash     bytea unique,                 -- null until /api/setup (B22)
  friendly_id      text unique,                  -- 6 characters, shown on the panel at setup
  model            text,                         -- from the Model header, e.g. 'og'
  fw_version       text,
  battery_voltage  numeric(4, 2),
  rssi             smallint,
  width            smallint,
  height           smallint,
  last_seen_at     timestamptz,
  last_filename    text,                         -- what the panel was last told to show
  removed_at       timestamptz,                  -- unregistered; the row stays for history
  created_at       timestamptz not null default now()
);
create table app.device_checkins (               -- one row per /api/display call
  device_id        bigint not null references app.devices (id),
  at               timestamptz not null default now(),
  battery_voltage  numeric(4, 2),
  rssi             smallint,
  fw_version       text,
  filename         text,
  primary key (device_id, at)
);
create table app.device_logs (
  id         bigint generated always as identity primary key,
  device_id  bigint not null references app.devices (id),
  at         timestamptz not null default now(),
  entry      jsonb not null
);

-- M3: rendered images (B21). PNGs for TRMNL OG are at most 90,000 bytes, so bytea is fine.
create table app.renders (
  input_hash    bytea primary key,
  image_hash    bytea not null,
  screen        text not null,
  profile       text not null,                   -- e.g. 'og:800x480:bw:png'
  content_type  text not null,
  image         bytea not null,
  created_at    timestamptz not null default now()
);
create index renders_image_hash on app.renders (image_hash);

-- M5: saved query widgets (B18). Their results land in app.widget_data under the same key.
create table app.query_widgets (
  key               text primary key,
  kind              text not null,
  sql               text not null check (length(sql) <= 10000),
  static            jsonb not null default '{}', -- fixed payload parts, e.g. {"type": "bar"}
  refresh           interval not null default '15 minutes',
  depends_on        text[] not null default '{}', -- relations found by EXPLAIN at save time
  created_by        bigint references app.sources (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  last_run_at       timestamptz,
  last_result_hash  bytea,
  last_error        text,
  last_duration_ms  integer
);

-- M2: the dashboard document, versioned (B23, B26, B27). Each row is a full snapshot (a few KB).
create table app.dashboard_revisions (
  id          bigint generated always as identity primary key,
  parent_id   bigint references app.dashboard_revisions (id),
  doc         jsonb not null,                    -- a DashboardDoc (§9.1), validated with zod
  op          text not null,                     -- 'place_widget', 'publish', 'import', 'undo', …
  summary     text not null,                     -- one line: "morning: slot 3 = metrics homelab.disk"
  source_id   bigint not null references app.sources (id),
  actor       text,
  created_at  timestamptz not null default now()
);
create table app.dashboard_state (               -- exactly one row
  id            boolean primary key default true check (id),
  draft_id      bigint not null references app.dashboard_revisions (id),
  published_id  bigint not null references app.dashboard_revisions (id),
  published_at  timestamptz not null
);
```

**Views in `data`** (owned by the app, so the reader needs no grant on `app`):

```sql
create view data.widget_history as             -- pushed history, without internal ids
  select h.written_at, h.key, h.kind, h.payload, s.name as source, h.actor
  from app.widget_history h join app.sources s on s.id = h.source_id
  where h.op = 'put';

create view data.metric_points as              -- raw: one row per metric per change
  select h.written_at, h.key, m->>'id' as metric, m->>'label' as label,
         (m->>'value')::double precision as value, m->>'unit' as unit
  from app.widget_history h, jsonb_array_elements(h.payload->'metrics') m
  where h.kind = 'metrics' and h.op = 'put';

-- Evenly spaced series for charts (B5), filled by the rollup job (§1.5).
-- data.metric_hourly and data.metric_daily are views over it, one per bucket_width.
create table app.metric_rollups (
  bucket_width  interval not null check (bucket_width in ('1 hour', '1 day')),
  bucket_start  timestamptz not null,
  key           text not null,
  metric        text not null,                   -- the metric's id, else its label
  last          double precision,                -- value at bucket end, carried forward when unchanged
  min           double precision,
  max           double precision,
  changes       integer not null,                -- raw rows that fell in the bucket
  primary key (bucket_width, key, metric, bucket_start)
);

create view data.device_checkins as            -- M3: a battery chart comes for free
  select d.name as device, c.at, c.battery_voltage, c.rssi
  from app.device_checkins c join app.devices d on d.id = c.device_id;
```

### 1.3 History: what to store (B4)

Some sources write every 5 minutes or faster, and scripts may push more often still. Many
of those writes repeat the last payload: the calendar didn't change, the disk is still at
71%.

| Option | Rows | Charts |
|---|---|---|
| **A. Changes only (recommended)** | One per content change. A no-op write moves `widget_data.written_at` (the heartbeat that keeps "updated 2m ago" true) and nothing else: no history row, no notify, no render. | Raw rows are change points. The rollup job (§1.5) carries values forward, so `data.metric_hourly` and `data.metric_daily` are evenly spaced and saved SQL stays simple. |
| B. Every write, with a `changed` flag | One per write: 8,640 a day for 30 widgets at 5 minutes, even when nothing changes | Every point is a row, but most rows are duplicates |
| C. Every write, with payloads deduplicated by hash | One small row per write | One extra join, and garbage collection on retention |

The no-op check compares `payload_hash`: the app computes SHA-256 over the validated
payload's canonical JSON (RFC 8785).

### 1.4 Migrations

- Plain SQL files in `apps/server/migrations/`, as in the scaffold (`NNNN_name.sql`, checksummed, all pending files in
  one transaction). Planned files:

  | Milestone | Migration contents |
  |---|---|
  | M1 | Schemas, `sources` (with the reserved rows), `widget_data`, `widget_history`, the trigger, `metric_rollups`, and the views `data.widget_history`, `data.metric_points`, `data.metric_hourly` and `data.metric_daily` |
  | M2 | `dashboard_revisions`, `dashboard_state` |
  | M3 | `devices`, `device_checkins`, `device_logs`, `renders`, `data.device_checkins` |
  | M5 | `query_widgets`, `data_tables`, the `dashboard_reader` and `dashboard_ingest` roles (NOLOGIN) and their grants, `app.notify_table_changed()` |

  Numbers are taken at merge time; the scaffold's rule is to renumber on a clash.
- **No secrets in migrations.** A migration creates `dashboard_reader` as NOLOGIN. At
  startup the app runs `alter role … login password …` from `QUERY_DB_PASSWORD`, and never
  logs that statement.
- Kind version bumps that change stored payloads ship as a migration plus the TS upgrade
  function (§2.4).
- `create index concurrently` can't run inside the runner's transaction. That's fine at
  this scale. If it's ever needed, add a non-transactional migration flag.

### 1.5 Retention and downsampling (B5)

| Data | Kept for | How |
|---|---|---|
| `widget_history` (raw changes) | 30 days. Per key glob in settings, e.g. `homelab.*: 3d` for a chatty script, or `calendar.*: 365d` | The in-process job, under an advisory lock, deleting in batches of 10,000 by `written_at` |
| `metric_rollups`, hourly | 180 days | Every hour, the job buckets the last hour's metric changes with `date_bin()` and carries values forward. Only `metrics` widgets roll up, because their values are numbers; text kinds have nothing to average. |
| `metric_rollups`, daily | 5 years | Built from the hourly rows once a day |
| `data` tables with a declared `retain` | As declared, by their time column | The same job |
| `device_checkins` | 90 days | The same job |
| `device_logs` | 30 days | The same job |
| `renders` | The latest 10 per screen and profile, plus every image a device currently shows | The same job |
| `dashboard_revisions` | The latest 500, plus the current draft and published ones | The same job |
| `widget_data`, `query_widgets` | Until deleted | n/a |
| `sources` | For good, revoked ones too: history refers to them | n/a |

**Worked numbers, worst case.** Take 30 `metrics` widgets with 4 values each (120
series), written every 5 minutes, each write a real change. That is 360 writes an hour,
or 0.1 a second.

| Tier | Rows a day | Kept | Rows held | Size (rough) |
|---|---|---|---|---|
| Raw history (about 1 KB a row) | 8,640 | 30 days | 259,000 | 260 MB |
| Hourly rollups (about 100 B a row) | 2,880 | 180 days | 518,000 | 50 MB |
| Daily rollups | 120 | 5 years | 219,000 | 20 MB |
| *For comparison: raw rows for a year, no rollups* | 8,640 | 365 days | 3.2 million | 3 GB |

Real use is far smaller, because no-op writes add nothing. A script writing every 10
seconds adds 8,640 rows a day on its own: the same as all 30 widgets above. That is what
the per-glob raw retention is for.

- **No pg_cron.** The official `postgres:17` image has none, so the jobs run in the app.
- **Partitioning threshold.** Switch `widget_history` to monthly range partitions only
  when it passes about 20 million rows, or when the daily delete takes longer than a
  second. The primary key already starts with `written_at`, so the switch needs no
  schema change.

## 2. Widget kinds

Each kind is one folder, `packages/widgets/src/<kind>/`, shared by the server and the renderer. It holds:

- `schema.ts`: zod schemas per version, plus upgrade functions.
- `rows.ts`: query rows to payload (M5).
- `template.liquid` (M2).
- `fixtures/*.json`: synthetic data.

The JSON Schema that `list_widget_kinds` returns is generated from the zod schema
(`z.toJSONSchema`). That keeps a single source of truth.

### 2.1 The write envelope

```ts
// Body of PUT /api/v1/widgets/{key}, and update_widget's input (plus key).
type WidgetWrite = {
  kind: "text" | "list" | "agenda" | "digest" | "metrics" | "chart";
  version?: number;        // kind schema version; default: the latest (B6)
  payload: Payload;        // validated by that kind and version's schema
  stale_after?: Duration;  // overrides the slot's value for this write
  as_of?: DateTime;        // an older as_of than the stored one → 409 out_of_order (B8)
  next_update_at?: DateTime; // when the writer plans its next push; panels wake just after (B25)
  actor?: string;          // ≤ 64 characters, self-reported: agent or routine name (B3)
};
type Duration = string;    // "90s" | "15m" | "2h" | "1d": /^\d+[smhd]$/, the same format everywhere
type DateTime = string;    // ISO 8601 with an offset: "2026-12-11T09:30:00-05:00" or "...Z"
type IsoDate = string;     // "2026-12-11"
type DateOrDateTime = IsoDate | DateTime;
type Priority = "low" | "normal" | "high";   // high renders with the `alert` color role
```

These rules hold for every kind:

- **Objects are strict.** An unknown field gets a 422, so typos like `subtitle` show up.
- **Text is plain:** no HTML, no Markdown. Strings are NFC-normalized and trimmed. Control
  characters are rejected, except `\n` where a field allows it. Lengths count grapheme
  clusters (`Intl.Segmenter`), so "é" or an emoji counts as 1. Templates escape all output.
- **Times** show in the `timezone` setting. A date without a time means all day.
- **Every payload may have a `title`** (at most `L.title`). The slot's `title` is the
  fallback.

### 2.2 Text limits (B7)

The numbers come from the e-ink design: [eink.md §4](eink.md#4-text-limits), in PR #3.
Each is the count that always fits a field at that slot size, measured with a 10% margin.
The slots are full (800x480), half-h (800x240), half-v (400x480) and quadrant (400x240).

**Enforcement: soft limits per slot, hard caps only for bugs.** This combines my first
draft (a 422 at the largest slot's limit) with the e-ink doc's soft limits.

- **Hard caps reject with 422:**
  - any string over 500 characters;
  - any list over 100 items;
  - the usual type, format and unknown-field errors.

  These catch bugs, not long prose.
- **Everything in the table below is soft.**
  - The write is accepted and **stored as written**.
  - For each slot that shows the key, `warnings[]` names every field over that slot's
    limit. Example:
    `{"path": "/payload/items/0/text", "code": "clipped", "slot": "morning/1 (quadrant)", "limit": 25, "actual": 31}`.
  - The renderer cuts at the last whole word that fits the measured width and adds `…`.
    Extra items become a `+N more` row.
- **Cut at render, not at write.** The e-ink doc truncates in the schema. Keeping the
  original instead leaves history whole, and lets one key sit in slots of different sizes.
- **Why not a 422 at the largest slot:**
  - a script would lose its whole write over a few characters, and the widget would go
    stale;
  - "the largest slot" isn't a single number: a text headline fits 43 characters at
    full but 44 at half-v;
  - agents still get the signal, because MCP results carry the same warnings and
    `preview_screen` shows the cut.

| Limit | Field | full | half-h | half-v | quadrant |
|---|---|---|---|---|---|
| `L.title` | header title (caps) | 40 | 40 | 16 | 16 |
| `L.source` | header source name | 12 | 12 | 12 | 12 |
| `L.headline` | text: headline, characters per line × lines (total) | 17 × 3 (43) | 28 × 1 (28) | 13 × 4 (44) | 21 × 2 (35) |
| `L.body` | text: body | 60 × 3 (153) | 74 × 2 (125) | 35 × 4 (119) | 35 × 2 (59) |
| `L.list_items` | list: rows, items plus group headings | 28 (2 columns × 14) | 12 (2 × 6) | 14 | 6 |
| `L.list_item` | list: item text | 25 | 25 | 25 | 25 |
| `L.agenda_events` | agenda: events (days shown) | 20: hero + 10 a day (today, tomorrow) | 10: 5 a day (today, tomorrow) | 12 (today, tomorrow) | 6 (today) |
| `L.event_title` | agenda: event title (23 on the "now" row) | 27; hero 22 | 27 | 27 | 27 |
| `L.digest_items` | digest: items | 7 | 3 | 6 | 3 |
| `L.digest_text` | digest: the one-liner (`summary` in eink.md) | 50 | 73 | 34 | 34 |
| `L.digest_source` | digest: source tag (caps) | 8 | 8 | 8 | 8 |
| `L.digest_sender` | digest: sender (new, see below) | 40 | 40 | 24 | 24 |
| `L.metrics` | metrics: tiles | 6 (3 × 2) | 3 | 4 | 2 |
| `L.metric_label` | metrics: label (caps) | 20 | 20 | 16 | 14 |
| `L.metric_value` | metrics: value after compaction (12,900 → "12.9k") | 6 | 6 | 4 | 4 |
| `L.metric_unit` | metrics: unit | 3 | 3 | 3 | 3 |
| `L.metric_delta` | metrics: delta text ("▲ 12% vs yesterday") | 28 | 28 | 18 | 18 |
| `L.chart_points` | chart: points or rows, by form | sparkline 7–90 | bar 14; heatmap 53 weeks | top-N 12 rows | sparkline 7–60; bar 7; top-N 5 rows; heatmap 26 weeks |
| `L.chart_label` | chart: labels | n/a | bar x 1 | top-N 24 | bar x 3; top-N 24 |

- **Chart forms exist only at their designed sizes.**

  | Form | Designed sizes |
  |---|---|
  | sparkline | quadrant, full |
  | bar | quadrant, half-h |
  | top-N (`hbar`) | quadrant, half-v |
  | heatmap | quadrant, half-h |

  - The form is in the payload, not the slot. So a chart whose form isn't drawn for its
    slot gets a warning on write and on `place_widget`, and renders a "not designed for
    this size" placeholder.
  - Whether to design the rest is e-ink open question 7.
  - Charts are single-series in the mockups, so `L.chart_series` is 1 for now.
- **Fields to align in M1.**
  - The mockups show three fields v1 lacks: a digest `sender` (separate from the source
    tag), list group headings, and a metrics `footnote` (28 / 28 / 20 / 20). M1 adds them
    as optional fields.
  - They don't draw two fields v1 has: the agenda event `location` and the digest
    `summary` line. M1 drops those unless the e-ink design adds them.
- **The header shows the writer's source name, cut to 12.** Sources get an optional
  `label` (at most 12 characters) for it.
- **Times are formatted by the server** from timestamps: list due ("10:00", "Fri"), agenda
  "HH:MM" or "all day", digest at most 5 characters.

### 2.3 Payloads, version 1

```ts
type TextV1 = {
  title?: string;
  headline: string;               // ≤ L.headline
  body?: string;                  // ≤ L.body; "\n" separates paragraphs
  tone?: "normal" | "alert";      // alert → the `alert` color role
};

type ListV1 = {
  title?: string;
  items: {                        // 0..L.list_items; an empty list renders "Nothing here"
    text: string;                 // ≤ L.list_item
    done?: boolean;               // default false
    due?: DateOrDateTime;
    priority?: Priority;
  }[];
  hide_done?: boolean;            // default false
};

type AgendaV1 = {
  title?: string;
  range?: { from: IsoDate; to: IsoDate };   // days covered; empty days render "No events"
  events: {                       // 0..L.agenda_events; grouped by day in the timezone setting
    title: string;                // ≤ L.event_title
    start: DateOrDateTime;        // a date alone = all-day
    end?: DateOrDateTime;
    location?: string;            // not drawn on the panel yet (§2.2)
    status?: "confirmed" | "tentative" | "cancelled";
  }[];
};

type DigestV1 = {
  title?: string;
  summary?: string;               // one line above the items; not drawn on the panel yet (§2.2)
  total?: number;                 // e.g. 23 unread when items holds the top 5
  items: {                        // 0..L.digest_items
    source: string;               // ≤ L.digest_source: the tag, e.g. "MAIL" or "NEWS"
    text: string;                 // ≤ L.digest_text: the one-liner
    priority?: Priority;
    at?: DateTime;
    count?: number;               // e.g. messages in the thread
  }[];
};

type MetricsV1 = {
  title?: string;
  metrics: {                      // 1..L.metrics; one metric = the "big number with delta" tile
    id?: string;                  // stable id for charts from history: /^[a-z0-9_]{1,32}$/
    label: string;                // ≤ L.metric_label
    value: number | null;         // null = unknown, renders "—"
    unit?: string;                // ≤ L.metric_unit: "%", "GB", "ms"
    precision?: 0 | 1 | 2 | 3;    // decimals shown
    delta?: number;               // change against the previous period, same unit
    delta_label?: string;         // "vs yesterday"; with the delta, ≤ L.metric_delta
    good?: "up" | "down";         // default "up"; sets arrow emphasis and threshold direction
    warn_at?: number;             // crossing it in the bad direction → warn
    alert_at?: number;            // → alert
    state?: "ok" | "warn" | "alert" | "unknown";   // overrides the thresholds
  }[];
};

type ChartV1 = {
  title?: string;
  type: "sparkline" | "line" | "bar" | "hbar" | "heatmap";
  // sparkline, line, bar: x is a time or a category.
  // hbar: a ranked top-N list, where x is the label. heatmap: a calendar grid, where x is a date.
  series: {                       // 1..L.chart_series; hbar and heatmap take exactly 1
    name?: string;                // ≤ L.chart_label; legend when there are 2 or more series
    points: { x: string | number; y: number | null }[];   // 1..L.chart_points
  }[];
  y?: { min?: number; max?: number; unit?: string };
  annotate?: "none" | "last" | "min_max";   // default "last"
};
```

Here is how the zod side looks, using `list` as the example:

```ts
const ListItem = z.strictObject({
  text: text(),                     // helper: NFC, trim, control chars; hard cap 500 graphemes
  done: z.boolean().optional(),
  due: dateOrDateTime.optional(),
  priority: priority.optional(),
});
export const ListV1 = z.strictObject({
  title: text().optional(),
  items: z.array(ListItem).max(100),   // hard cap; soft limits are checked per slot afterwards
  hide_done: z.boolean().optional(),
});
export default defineKind({
  kind: "list",
  description: "Reminders and todos, with an optional due time and done flag.",
  versions: { 1: ListV1 },
  soft: { "/title": L.title, "/items": L.list_items, "/items/*/text": L.list_item },  // §2.2, per slot size
  upgrades: {},                     // e.g. { 1: (v1) => v2 } once v2 exists
  rows: listFromRows,               // M5
});
```

### 2.4 Versioning (B6)

1. **Each kind has an integer version, starting at 1.** Within a version, changes are
   backward-compatible only: new optional fields, new enum values that older templates
   ignore, or looser limits.
2. **A breaking change makes version N+1**, along with `upgrade(N → N+1)`. Writers may
   keep sending N: the server upgrades on write and stores only the latest version. So
   templates and query views only ever handle one shape. History keeps what was written,
   with its `kind_version`.
3. **When the version is bumped, a migration upgrades stored `widget_data` rows.**
4. **`version` is optional and defaults to the latest.** A version above the latest, or a
   retired one, gets a 422. If a payload fails the latest version but passes an older one,
   the error says so ("this looks like v1; send `version: 1`").
5. **`list_widget_kinds` reports `version` (the latest) and `accepted_versions`.**
   Limits may change without a version bump (they come from the mockups). Tightening one
   goes in the changelog.

| Versioning option | Verdict |
|---|---|
| **Integer per kind, upgraded on write (recommended)** | One stored shape; old writers keep working |
| Version in the kind name (`chart@2`) | Keys would change kind on an upgrade; every slot would need an edit |
| Additive changes only, never break | Fine until the first real redesign, then there is no way out |

## 3. Ingest HTTP API

### 3.1 Endpoints

| Method and path | Scope | Purpose |
|---|---|---|
| `PUT /api/v1/widgets/{key}` | `widgets:write` | Create or replace a widget's data |
| `GET /api/v1/widgets/{key}` | `widgets:read` | The current value plus metadata. `ETag` is the revision. |
| `GET /api/v1/widgets?prefix=calendar.` | `widgets:read` | Keys with metadata, no payloads |
| `DELETE /api/v1/widgets/{key}` | `widgets:write` | 204 if deleted, 404 if absent. Bound slots show the empty state. |
| `GET /api/v1/widgets/{key}/history?since=&limit=` | `widgets:read` | Past writes. Cheap, and useful for debugging. |
| `GET /api/v1/widget-kinds` | none | Kinds, JSON Schemas, limits and row shapes (the same as `list_widget_kinds`) |
| `GET /openapi.json` | none | OpenAPI 3.1 for every route, generated from the same zod schemas |
| Dashboard authoring | `dashboard:*` | One route per MCP authoring tool (§4.4) |
| Later: `POST /api/v1/widgets:batch` | `widgets:write` | Several keys in one transaction |

`/api/setup`, `/api/display` and `/api/log` are TRMNL's fixed paths (§8.2). The `/api/v1/`
prefix keeps ours apart from them.

### 3.2 Auth and what "source" means (B3, B10, B11)

- **Tokens.** Each one is `Authorization: Bearer obd_<32 base62 characters>`, about 190
  bits of randomness. The `obd_` prefix lets secret scanners spot a leaked token.
- **Storage.** The server stores only `sha256(token)` and looks a token up by its hash.
  Plain SHA-256 is enough because the tokens are random, not passwords.
- **Failures.** A missing, unknown or revoked token gets a 401 with
  `WWW-Authenticate: Bearer`. A missing scope, or a key outside the token's
  `key_prefixes`, gets a 403.
- **A source is a named writer identity: one token, one source.** Examples are
  `openbot-mail`, `openbot-calendar` and `backup-script`.
  - The server derives the source from the token, so a writer can't claim to be another.
    Every `widget_data` row and history row records `source_id`.
  - Writers may add `actor`, a self-reported label such as an agent or routine name. It is
    stored and shown, but marked as self-reported. It helps when several agents share one
    token.
  - Reserved sources: `query` (saved query widgets) and `system` (maintenance).
- **Scopes** decide what a token can do. A new token gets `widgets:read` and
  `widgets:write`.

  | Scope | Allows | Typical holder |
  |---|---|---|
  | `widgets:read` | `get_widget`, `list_widgets`, `list_widget_kinds` | Any agent |
  | `widgets:write` | `update_widget`, `delete_widget` (widget data) | Data agents, scripts |
  | `data:write` | `write_rows`: append or upsert raw rows (§3.5) | Pipelines, exporters, routines |
  | `data:define` | `define_table`: create a `data` table or add columns | You, or a trusted agent |
  | `queries:write` | `preview_query`, `save_query_widget` (M5) | An analytics agent |
  | `dashboard:read` | `list_layouts`, `list_screens`, `preview_screen`, `list_revisions` | Any agent |
  | `dashboard:edit` | Draft edits, `undo`, `restore_revision`, `discard_draft` (dashboard-admin) | A "designer" agent |
  | `dashboard:publish` | `publish_dashboard`, and `publish: true` on edits (dashboard-admin) | You, or an agent you trust |

  If you want to approve every change, give agents `dashboard:edit` without `publish`
  and publish with `cli dashboard publish` (later, the settings page).
- **Token management** is a CLI in `apps/server` (`src/cli.ts`), run with
  `docker compose exec app node dist/cli.js token <create|list|rotate|revoke> <name>`.
  - `create` and `rotate` print the token once.
  - Options: `--scopes widgets:write,dashboard:edit` and
    `--key-prefix mail. --key-prefix calendar.`.
  - Tokens never sit in `.env` or `dashboard.yaml`. So the file has no secrets, and revoking a
    token needs no restart.
- **Key ownership (B11).** Any token may overwrite any key by default: you can see who
  wrote what, and the setup is simple. To fence off a writer, restrict its token with
  `key_prefixes`.

### 3.3 Write semantics (B8)

- **`PUT` replaces the whole payload.** It answers 201 when the key is new and 200 when it
  already existed. The body is `{key, revision, created, changed, written_at, warnings}`
  and `ETag: "<revision>"`.
- **It is idempotent without an `Idempotency-Key`.** The same body twice leaves the same
  state.
  - The second write returns `changed: false`, and `revision` stays the same.
  - It adds no history row, sends no notify and causes no render (B4).
  - `written_at` still moves forward. It works as a heartbeat: "updated 5m ago" stays
    true, and the widget doesn't go stale while its routine keeps running.
- **Optional `If-Match: "<revision>"`** answers 412 if someone else wrote in between. Use
  it for read-modify-write, for example when an agent ticks off one list item.
- **Optional `as_of`** protects against reordering. A late retry carrying older data gets
  409 `out_of_order`, and the newer data stays.
- **Guards:**
  - If a published slot binds the key to another kind: 422 `kind_mismatch`.
  - If a saved query feeds the key: 409 `key_owned_by_query`.
  - A body over 64 KiB: 413. A body that isn't JSON: 415.
- **There is no `PATCH` in v1.** Full replacement keeps retries and history trivial.
  Agents read and write when they need to.

Example (synthetic data):

```http
PUT /api/v1/widgets/reminders.today HTTP/1.1
Authorization: Bearer obd_EXAMPLEEXAMPLEEXAMPLEEXAMPLEEXAM
Content-Type: application/json

{
  "kind": "list",
  "payload": {
    "title": "Today",
    "items": [
      { "text": "Water the plants", "due": "2026-12-11T18:00:00Z" },
      { "text": "Return library books", "priority": "high" },
      { "text": "Book a haircut", "done": true }
    ]
  },
  "stale_after": "6h",
  "actor": "morning-routine"
}
```

```http
HTTP/1.1 201 Created
ETag: "1"

{
  "key": "reminders.today", "revision": 1, "created": true, "changed": true,
  "written_at": "2026-12-11T07:00:02Z",
  "warnings": [
    { "path": "", "code": "unbound_key", "message": "No screen shows 'reminders.today' yet." }
  ]
}
```

### 3.4 Errors (B9)

All errors use RFC 9457 `application/problem+json`. A validation error lists every
problem with a JSON Pointer (RFC 6901) path into the request body. That lets an agent fix
everything in one retry. The numbers below are illustrative.

```http
HTTP/1.1 422 Unprocessable Content
Content-Type: application/problem+json

{
  "type": "/errors/validation_failed",
  "title": "The payload does not match widget kind 'list' v1",
  "status": 422,
  "errors": [
    { "path": "/payload/items/3/text", "code": "too_long",
      "message": "Must be at most 500 characters; got 812.", "limit": 500, "actual": 812 },
    { "path": "/payload/items/5/due", "code": "invalid_date",
      "message": "Must be an ISO 8601 date (2026-12-11) or a date-time with an offset." },
    { "path": "/payload/color", "code": "unknown_field",
      "message": "'color' is not a field of list v1. Fields: title, items, hide_done." }
  ]
}
```

| Status | `type` | When |
|---|---|---|
| 400 | `bad_request` | Malformed JSON, or a bad key |
| 401 | `unauthorized` | Missing, unknown or revoked token |
| 403 | `forbidden` | Missing scope, or a key outside `key_prefixes` |
| 404 | `not_found` | Unknown key on GET or DELETE |
| 409 | `out_of_order`, `key_owned_by_query` | See §3.3 |
| 412 | `revision_mismatch` | `If-Match` failed |
| 413 / 415 | `too_large` / `unsupported_media_type` | Body over 64 KiB, or not JSON |
| 422 | `validation_failed`, `kind_mismatch`, `unknown_kind` | Schema problems; `errors[]` is always present |
| 429 | `rate_limited` | Comes with `Retry-After` (§10) |
| 503 | `unavailable` | Postgres is down |

### 3.5 Raw rows into `data` (B28)

Query widgets read tables in `data`. Outside pipelines need a way to fill those tables: a
cron job, a homelab exporter, an OpenBot routine holding raw numbers.

| Option | For | Against |
|---|---|---|
| (a) An HTTP endpoint and an MCP tool | No database credentials. Rows are validated and get problem+json errors. The same tokens, limits and change events. Works from curl and agents. | Tools that only speak Postgres need a small adapter, though Telegraf's HTTP output can post JSON. |
| (b) A `dashboard_ingest` LOGIN role, write-only to `data` | Point Telegraf, a Python script or dbt straight at Postgres | Postgres must be published on the LAN (compose keeps it private today). No validation beyond column types. One more password. |
| **(c) Both, phased (recommended)** | (a) is the default path. (b) is opt-in for tools that only speak Postgres. | Two paths to document |

The reason for (c): without (b), people who want direct SQL writes would point their tools
at the compose superuser. A narrow role is safer than that. (b) stays off unless
`INGEST_DB_PASSWORD` is set and a compose override publishes the Postgres port.

**(a) The endpoint.** Its MCP counterparts are `define_table` and `write_rows` (§4.3).

- **Declare a table** with `PUT /api/v1/data/{table}` (scope `data:define`):

  ```json
  { "columns": { "host": "text", "used_pct": "double", "free_gb": "double" },
    "primary_key": ["host"], "time_column": null, "retain": "90d",
    "comment": "Disk use per host, from the nightly exporter" }
  ```

  - **Types:** `text`, `integer`, `bigint`, `double`, `numeric`, `boolean`,
    `timestamptz`, `date` and `jsonb`.
  - **Time column.** Without a `time_column`, the server adds
    `ingested_at timestamptz not null default now()` and uses it.
  - **What the server does:** it generates the DDL (no SQL from the caller), adds the
    `table_changed` trigger (§7.4) and grants `select` to `dashboard_reader`. Comments
    become what `describe_data` shows.
  - **Repeat calls are additive only:** a new column must be nullable. Dropping or
    retyping a column is a CLI or by-hand job.
- **Write rows** with `POST /api/v1/data/{table}/rows` (scope `data:write`):

  ```json
  { "mode": "upsert", "rows": [ { "host": "host-a", "used_pct": 71.5, "free_gb": 812 } ] }
  ```

  - `mode: "append"` inserts the rows. `mode: "upsert"` needs a primary key.
  - **Validation:** rows are checked against the table's columns, read from the catalog.
    An unknown column or a wrong type gets a 422 at a path like `/rows/3/used_pct`.
  - **Limits:** at most 1,000 rows and 1 MiB a request.
  - **One transaction per request,** so it causes one change event, and only the query
    widgets that read that table re-run.
  - **The response** is `{inserted, updated, warnings}`.
- **`GET /api/v1/data`** lists the tables with their columns, the same as `describe_data`
  without sample rows.

**(b) The role.** Its migration (no secret) looks like this:

```sql
create role dashboard_ingest nologin noinherit connection limit 5;   -- LOGIN + password at startup, only if INGEST_DB_PASSWORD is set
grant usage, create on schema data to dashboard_ingest;
grant select, insert, update, delete on all tables in schema data to dashboard_ingest;
alter default privileges in schema data grant select, insert, update, delete on tables to dashboard_ingest;
alter default privileges for role dashboard_ingest in schema data grant select on tables to dashboard_reader;
alter role dashboard_ingest set statement_timeout = '30s';
-- no rights on app, and no rights on the data views (they are owned by the app and stay read-only)
```

**How `data` tables get created, and who owns them.** `app.data_tables` keeps one row per
table: name, origin, time column, `retain`, `created_by` and `created_at`.

| How it was created | Owner role | Who changes it |
|---|---|---|
| Declared through the API or `define_table` (origin `declared`) | The app's role | The API, additively; the CLI for drops |
| By hand, or by a tool over (b) (origin `external`) | `dashboard_ingest`, or whoever created it | That tool. The app finds such tables in the catalog, adds its `table_changed` trigger, and the API can write to them too, validated against the catalog. |
| The app's views (`data.widget_history`, `data.metric_points`, …) | The app's role, through migrations | Migrations only. Writes get 409 `read_only_table`. |

## 4. MCP server for OpenBot agents (M4)

### 4.1 Transport (B12)

- **The endpoint is `POST /mcp`**, using Streamable HTTP as defined in MCP spec
  **2026-07-28** ([transport][mcp-http]).
  - That revision removed protocol-level sessions and the GET stream. So `GET` and
    `DELETE` on `/mcp` answer 405, and `Mcp-Session-Id` is ignored.
  - That suits us: each tool call is a request and a response, and the server never
    starts a message.
- **Headers.** Every POST must carry `MCP-Protocol-Version`. A mismatch or an unsupported
  version gets the spec's 400.
- **Origin.** The spec says servers "MUST validate the `Origin` header"
  ([transport][mcp-http]). We answer 403 when it is present and not in `ALLOWED_ORIGINS`.
  Agents aren't browsers, so they normally send none.
- **Response format.** Responses are `application/json`: our tools are fast, so nothing
  needs streaming.
- **Library.** Use the official TypeScript SDK v2: `@modelcontextprotocol/server` (2.5),
  mounted through `@modelcontextprotocol/fastify` and `@modelcontextprotocol/node` (see
  "HTTP layer"). M4 confirms that the SDK still answers clients on the 2025-11-25
  revision, which OpenBot may still use (§11). If it doesn't, v1
  (`@modelcontextprotocol/sdk` 1.32) still gets fixes.

### 4.2 Auth (B12)

The spec makes authorization optional ("Authorization is **OPTIONAL** for MCP
implementations", [authorization][mcp-auth]). Its HTTP flow is OAuth 2.1, and it says
nothing about static keys.

| Option | How it works | For | Against |
|---|---|---|---|
| **A. Static bearer token (recommended)** | `Authorization: Bearer obd_…` in OpenBot's MCP server settings | The same tokens and sources as HTTP; trivial to set up | Outside the spec's OAuth flow, which is fine on a LAN. The client must be able to send a header. |
| B. Token in the path (`/mcp/t/<token>`) | For clients that can't set headers | Works with any client | The token lands in URLs and logs, so it needs redaction |
| C. OAuth 2.1 with RFC 9728 metadata | The spec's flow | Standard | Needs an authorization server and a login UI; heavy for a homelab |

Under option A, each OpenBot agent (or all of them together) gets its own source token.
MCP tool calls need the scope `mcp`, plus `widgets:*` or `queries:write`. We never forward
tokens anywhere, which satisfies the spec's rule that servers "MUST NOT accept or transit
any other tokens" ([authorization][mcp-auth]).

### 4.3 Tools

Every tool declares an `inputSchema` and an `outputSchema`. Results come back as
`structuredContent`, with the same JSON in a text block for older clients.

**Errors.** Validation problems come back as a tool result with `isError: true` and the
same `errors[]` as the HTTP 422, so the model can read them and retry. Malformed calls and
unknown tools stay JSON-RPC errors.

| Tool | Input | Output | Annotations |
|---|---|---|---|
| `list_widget_kinds` | `{ kind?, key? }` | `{ kinds: [{ kind, version, accepted_versions, description, input_schema, limits, row_shape, example }] }`. With `key`: also `slots: [{screen, slot, size}]` and that key's effective limits | readOnly |
| `list_widgets` *(proposed addition)* | `{ prefix? }` | `{ widgets: [{ key, kind, bound_to: [{screen, slot, size}], has_data, written_at, source, stale }] }`: how an agent learns which keys the screens expect | readOnly |
| `update_widget` | `WidgetWrite & { key }` | `{ key, revision, created, changed, written_at, warnings[] }` | idempotent |
| `get_widget` | `{ key }` | `{ key, kind, version, payload, source, actor, revision, written_at, changed_at, stale }` | readOnly |
| `delete_widget` | `{ key }` | `{ key, deleted: boolean }` | destructive, idempotent |
| `define_table` *(M5)* | `{ table, columns, primary_key?, time_column?, retain?, comment? }` | `{ table, created, added_columns[] }` (§3.5) | idempotent |
| `write_rows` *(M5)* | `{ table, mode: "append" \| "upsert", rows }` | `{ inserted, updated, warnings[] }` (§3.5) | idempotent when upserting |
| `describe_data` *(M5)* | `{ table? }` | `{ tables: [{ name, comment, row_estimate, columns: [{name, type, comment}], sample_rows? }] }`: only what `dashboard_reader` can see | readOnly |
| `preview_query` *(M5)* | `{ sql, kind, static? }` | `{ columns, rows (first 20), row_count, truncated, duration_ms, payload?, errors?, preview_url? }` | readOnly |
| `save_query_widget` *(M5)* | `{ key, kind, sql, static?, refresh?, place?: {screen, slot} }` | `{ key, depends_on, revision, placed, warnings[] }` | idempotent |

Tool descriptions double as guidance for the agent, for example: "Keep text short. The
limits per slot size are in list_widget_kinds. If the result has clipped warnings, shorten
those fields and write again."
The OpenBot skill (M4, `integrations/openbot`) repeats this guidance with examples.

### 4.4 Dashboard authoring (B20, B26, B27)

Agents can build the dashboard, not just feed it.

**Defined once, reachable two ways.** Each operation is defined once in
`apps/server/src/lib/dashboard/operations.ts`: name, scope, zod input and output,
handler.

- The MCP tools and the HTTP routes are both generated from that table, and a test checks
  that every operation is reachable both ways.
- So the later settings UI (`apps/web`) uses exactly the routes an agent's tools use, and
  `/openapi.json` describes them (§3.1).
- Every edit returns `{revision, summary, warnings[]}`.
- Every edit accepts `base_revision`, which gives 409 if the draft has moved on.
- Every edit accepts `publish: true`, which edits and publishes in one call (needs
  `dashboard:publish`).

| MCP tool | HTTP | Scope | Does |
|---|---|---|---|
| `list_layouts` | `GET /api/v1/layouts` | `dashboard:read` | Built-in layouts: slot count and each slot's size class (full, half wide, half tall, quadrant) |
| `list_screens` | `GET /api/v1/screens?state=draft\|published` | `dashboard:read` | Screens, their slots, which devices show them, and whether the draft differs from what is live |
| `create_screen` | `POST /api/v1/screens` | `dashboard:edit` | `{name, layout, title?}` adds an empty screen to the draft |
| `update_screen` | `PATCH /api/v1/screens/{screen}` | `dashboard:edit` | Change `layout`, `title`, or all `slots` at once. A layout with fewer slots needs `drop_extra: true`. |
| `delete_screen` | `DELETE /api/v1/screens/{screen}` | `dashboard:edit` | Gives 409 while a device in the draft still shows it |
| `place_widget` | `PUT /api/v1/screens/{screen}/slots/{n}` | `dashboard:edit` | Puts a `Slot` (§9.1) in slot `n`. Warns if the key has no data yet; 422 if the data is another kind. |
| `remove_widget` | `DELETE /api/v1/screens/{screen}/slots/{n}` | `dashboard:edit` | Empties the slot |
| `assign_screen_to_device` | `PUT /api/v1/devices/{device}/assignment` | `dashboard:edit` | `{screen, palette?, refresh?, power?, lead?, quiet_hours?}` for a **registered** device |
| `preview_screen` | `GET /api/v1/screens/{screen}/preview.png` | `dashboard:read` | The panel image (below) |
| `publish_dashboard` | `POST /api/v1/dashboard/publish` | `dashboard:publish` | Draft to live. `expect_revision` gives 409 if the draft changed since you looked. Returns the diff. |
| `discard_draft` | `POST /api/v1/dashboard/discard` | `dashboard:edit` | Resets the draft to what is live |
| `list_revisions` | `GET /api/v1/dashboard/revisions` | `dashboard:read` | Id, op, summary, source, actor and time |
| `undo` | `POST /api/v1/dashboard/undo` | `dashboard:edit` | Steps the draft back one revision |
| `restore_revision` | `POST /api/v1/dashboard/revisions/{id}/restore` | `dashboard:edit` | Copies any old revision into the draft. Publish it to roll back the wall. |
| (CLI and HTTP only) | `GET /api/v1/dashboard/export`, `POST /api/v1/dashboard/import` | `dashboard:read`, `dashboard:edit` | YAML out of the live dashboard, or into the draft (§9.3) |

**`preview_screen`: the agent sees the wall.**

- **Input:** `{screen, device?, draft = true, sample = false, dither = true}`.
- **Output:** MCP `image` content (base64 `image/png`) holding **the exact bytes the panel
  would get**: the same renderer, device profile and dithering, at most 90 KB. With it
  comes `structuredContent`:
  `{revision, profile, image_hash, overflow: [{slot, field, shown, total}], empty_slots}`.
- **The loop** is place, preview, look, fix, publish. The agent catches clipped text, a
  crowded quadrant or an empty slot before anyone sees it on the wall.
  - `sample: true` fills slots with no data yet from the kind's example payload, so a new
    layout can be judged.
  - `dither: false` returns the undithered grayscale, which is easier for a vision model
    to read.
- **Cost:** each preview is a Chromium render. Previews are hash-cached and rate-limited
  (§10), and `overflow` comes from the renderer (§8.1).

**Draft and publish (B26).** All edits go to one shared draft. Previews render the draft.
Only a publish changes what the page and the panels show.

| Option | Verdict |
|---|---|
| **One draft, then publish (recommended)** | An agent's five tries don't flicker the live page or reach the wall, and you can look at a preview before it goes live. It is cheap, because revisions are snapshots anyway. |
| Edits go live at once, with undo | Simpler, and the panel lags 15 minutes anyway. But the browser page is live, so every try shows. |
| A draft per agent (branches) | Merging layouts is overkill for one household |

A publish takes everything pending, including another agent's edits. That is why it
returns the diff and accepts `expect_revision`.

**Revisions and undo (B27).**

- Every edit, publish, import and undo writes a row in `app.dashboard_revisions`: a full
  snapshot of a few KB, with op, summary, source and actor.
- `undo` steps the draft back. `restore_revision` and then `publish_dashboard` roll back
  the wall.
- The latest 500 revisions are kept.

**Limits (B27).** These are settings; the defaults are below. Going over one gives 422
`limit_reached`, naming the limit.

| Limit | Default |
|---|---|
| Screens | 20 |
| Slots per screen | The layout's slot count, 8 at most |
| Distinct keys placed | 100 |
| Query widgets per source | 20 |
| Dashboard edits per source | 60 a minute |
| `preview_screen` calls per source | 10 a minute |

Some things stay out of agents' reach:

- **Registering a device** (its MAC): CLI or import only (B22).
- **Settings** (§9.2): `query.schemas` is the read boundary of §7.
- **Deleting a screen a device shows:** 409 until the device is reassigned.

## 5. Change propagation and realtime

### 5.1 The notification (B13)

- **Channels.** `widget_changed` comes from the `widget_data` trigger. It fires only on
  real changes: no-op writes are skipped by payload hash (B4). `table_changed` comes from
  statement-level triggers on watched `data` tables (§7.4).
- **The payload is ids only, never data:**

  ```json
  {"op": "put", "key": "calendar.today", "rev": 42}
  ```

  `pg_notify` caps payloads near 8,000 bytes, and subscribers read the row anyway. For
  `table_changed` the payload is just `data.homelab_disk`.
- **NOTIFY is transactional.** It is delivered at commit, and identical notifications in
  one transaction collapse into one, so a bulk insert into a watched table gives one event.
- **One LISTEN connection per app process.** postgres.js `sql.listen()` keeps a dedicated
  connection and reconnects by itself. Its `onlisten` callback fires on every
  (re)connect, and that drives catch-up (§5.2).

### 5.2 Do we need a message queue like Kafka? (B15)

**No, not at this scale.** We checked the argument, and it holds:

- **Volume.** Writes run from a few dozen an hour (hourly agents) to a few hundred.
  - 30 widgets every 5 minutes is 360 writes an hour, or 0.1 a second.
  - A chatty script or a burst from one routine can reach a few a second. Even 10 a
    second is trivial for Postgres, which handles thousands of small upserts a second on
    homelab hardware.
  - Kafka is built for millions of messages a second.
- **Bursts and growth are handled downstream, not by a broker.**
  - No-op writes stop at the upsert (B4).
  - Renders are coalesced per screen (§5.3).
  - Raw history expires into rollups (§1.5).
  - The panel's own `refresh_rate` caps how fresh it can be anyway (§5.5).
- **Postgres already has both pieces.**
  - `widget_history` is a durable, ordered, queryable log of every change. Kafka's main
    feature, replay from an offset, is a `where written_at > $t` query here.
  - LISTEN/NOTIFY gives low-latency fan-out to one process, and the in-process bus spreads
    it to many subscribers.
- **Kafka would cost us.** It is one more stateful JVM service (KRaft mode) to run, back
  up, upgrade and secure. It would also bring a second source of truth that can drift
  from Postgres. We would get nothing for it.

**The real gap: NOTIFY isn't durable.** If the app is down, restarting, or between
LISTEN reconnects, the notifications from that window are gone. The cheap fix uses state
we already have:

- **On LISTEN reconnect.** The bus remembers the highest `changed_at` it has seen. When
  `onlisten` fires again, it reads
  `select key, revision from app.widget_data where changed_at > $last`, plus the delete
  rows in `widget_history` since `$last`. It emits those as normal events, and SSE clients
  get a fresh snapshot.
- **On startup and on reconnect, for screens.** For every screen a device shows, the
  render scheduler recomputes the input hash (§8.1) and compares it with the newest
  `app.renders` row for that screen.
  - This is the "changed since the last render" check (`changed_at` against a
    last-rendered marker), done precisely: the hash also covers layout changes and
    staleness flips.
  - Only screens whose hash differs are rendered again. Computing a hash takes
    milliseconds; Chromium runs only for real changes.
- **On startup and on reconnect, for queries.** The query runner re-runs saved queries
  whose `last_run_at` is older than their `refresh`, or that depend on a table changed in
  the gap.

So a missed notification delays an update until the next reconnect or restart catch-up.
It never loses one.

**When we would need a real queue, and which one.**

| Trigger | What we would use |
|---|---|
| Several renderer containers pulling work. One `apps/renderer` sidecar, called by the server's scheduler, needs no queue. | A Postgres-backed queue: **pg-boss** or **graphile-worker** (both Node; graphile-worker also wakes on LISTEN), or our own table drained with `select … for update skip locked` |
| Outgoing webhooks or other side effects that need retries, backoff and a dead-letter list | The same |
| Several app instances behind a load balancer | Nothing new: each instance LISTENs. Jobs that must run once (retention, query re-runs) take an advisory lock, as the migration runner already does. |
| Leaving Postgres as the hub, or cross-site fan-out | Only then NATS (JetStream) or Redis Streams; Kafka last |

A Postgres-backed queue keeps one database to back up, makes jobs transactional with the
writes that create them, and scales well past anything a homelab produces.

### 5.3 In-process fan-out

```ts
type ChangeEvent =
  | { type: "widget"; op: "put" | "delete"; key: string; rev: number }   // real changes only
  | { type: "table"; table: string }
  | { type: "dashboard"; revision: number };   // a publish
interface ChangeBus {
  subscribe(filter: (e: ChangeEvent) => boolean, handler: (e: ChangeEvent) => void): () => void;
}
```

| Subscriber | Reacts to | Does |
|---|---|---|
| SSE hub | `widget` for keys shown on a screen that has open tabs; `dashboard` | Renders the slot fragment **once**, then writes it to every tab on that screen. At most one fragment per slot per second: a fast script's writes fold into the latest. |
| Render scheduler (M3) | `widget` and `dashboard` events, but only for screens some device shows | Marks the screen dirty. It renders after 2 s without further writes, and at most once per 30 s per screen; later writes fold into the next render. So a routine that updates four widgets in a few seconds causes one render per affected screen, not four. Renders only if the input hash is new. |
| Query runner (M5) | `table`, and `widget` (history views count as `app.widget_history`) | Waits 5 s per query widget and runs it at most every 10 s |
| Devices | nothing | Panels poll; there is nothing to push to them |

**Timers instead of events, for time.** Heartbeats (no-op writes) send no notify, so
time-based state runs on timers:

- **Browsers.** Every 60 s the SSE hub reads
  `select key, written_at from app.widget_data where written_at > $last_tick` (a tiny
  table). It sends `seen` to the tabs showing those keys.
- **Device screens.** Panel text uses absolute times only, so there are no ticking
  labels. Stale flips and other time-based changes are known in advance, and the wake
  planner renders ahead for them (§8.3).

A tab whose socket buffer passes 1 MB is dropped. It reconnects and gets a snapshot. On
shutdown the hub ends every stream, because a graceful close would otherwise wait out
its 5 s timeout.

### 5.4 SSE contract for the page (M2)

`GET /screens/{screen}/events`:

```text
retry: 3000

event: snapshot
data: {"slots":[{"slot":0,"key":"calendar.today","rev":42,"html":"<section …>"}, …]}

event: slot
data: {"slot":0,"key":"calendar.today","rev":43,"html":"<section …>"}

event: seen
data: {"calendar.today":"2026-12-11T07:05:01Z"}

event: reload
data: {}

: ping
```

- Every connect gets a full `snapshot`: a screen has 8 slots at most, so there is no
  replay buffer and no `Last-Event-ID` bookkeeping.
- `seen` carries heartbeat times, at most once a minute (§5.3).
- `reload` follows a publish.
- A `: ping` comment every 25 s keeps proxies from closing an idle stream.
- "Updated 5m ago" labels are computed in the browser from a `data-written-at`
  attribute, which `seen` updates. Time passing needs no events.

### 5.5 SSE, WebSockets or polling (B14)

You asked how this performs with many endpoints, and whether to use WebSockets. **Use
SSE for browsers. WebSockets add nothing here. The TRMNL panel polls whatever we pick.**

| | **SSE (recommended)** | WebSockets | Polling with ETag |
|---|---|---|---|
| Direction | Server to client, which is all the page needs | Both ways | The client asks |
| Latency | Immediate | Immediate | Up to the poll interval |
| Reconnect | Built into `EventSource` (`retry:`) | You write it: backoff, heartbeats, resubscribe | n/a |
| Proxies (Caddy, nginx) | A plain HTTP response; needs pings and no buffering | Needs Upgrade support configured | Always works |
| Fastify | `@fastify/sse` (official), or `reply.raw` | `@fastify/websocket`, a separate upgrade path | Trivial |
| Cost per client | One open response, a few KB | One socket, a few KB | One request per interval (a 304 when nothing changed) |
| Catch | Over plain HTTP/1.1, a browser allows 6 connections per host, so a 7th tab of the dashboard in one browser stalls | Everything bidirectional you must build | Wasted requests; the page is stale between polls |

- **WebSockets would only pay off for client-to-server traffic.** The later settings page
  can send ordinary `POST`s.
- **Polling is the fallback.** `?refresh=60` serves the page with a meta refresh and an
  ETag, for kiosk browsers without `EventSource`, such as old e-reader browsers.
- **The 6-connection limit** goes away with HTTP/2, for example behind a TLS reverse
  proxy. If it ever matters without one, tabs can share one stream through a
  `BroadcastChannel`.

**The TRMNL panel can only poll.** It wakes on its timer and calls `GET /api/display`.
It sleeps for the `refresh_rate` seconds we return, with the radio off, so nothing can
push to it.

- **Latency** is therefore at most one refresh interval.
- **We can tune that interval.** We can shorten `refresh_rate` (for example on USB power,
  or in the daytime) or lengthen it (quiet hours, M6).
- **An unchanged `filename` means no download and no redraw** (§8.2). That is what makes
  short intervals cheap.
- **Ingest frequency and panel refresh are independent settings.**
  - A writer pushes on its own schedule. The slot's `stale_after` should follow that
    schedule.
  - The device's `refresh` setting sets how often the panel looks.
  - Writing every 10 s for a panel that wakes every 15 minutes is harmless: the writes
    coalesce, and the panel shows the latest at its next wake. It just can't be fresher
    than its refresh interval.

**Expected load at homelab scale** (estimates):

| Path | Expected | Cost each | Headroom |
|---|---|---|---|
| Writes | A few dozen to a few hundred an hour (30 widgets every 5 min = 360 an hour, 0.1 a second); bursts of a few a second | A change costs one upsert, a history insert and a notify: a few ms. A no-op costs one in-place update of `written_at`. | Thousands a second; 10 a second would still be trivial |
| Browser tabs on SSE | 1 to 20 | An open response, a few KB of memory; one fragment render per change, shared by every tab on the screen | Thousands per Node process |
| Panels | 1 to 5, each polling every 15 to 30 minutes (1 to 5 minutes at the fastest) | Send cached PNG bytes (at most 90 KB) | Effectively unlimited |
| Renders (M3) | At most one per screen per 30 s, and only when the input hash is new | Headless Chromium: hundreds of ms of CPU, a few hundred MB of RAM | **The only real bottleneck.** It is bounded by coalescing, the hash cache, and rendering only screens a device shows: at most 2 renders a minute per screen, whatever the write rate. |
| Query re-runs (M5) | A few a minute | At most 3 s each (statement timeout), with a row cap | A reader pool of 2 caps the concurrency |
| Postgres connections | The app pool (10), LISTEN (1), the reader pool (2) | n/a | The default `max_connections` is 100 |

## 6. Analytics and time series (B16)

Agents push **summaries**: a daily KPI snapshot, a metrics tile every 5 to 15 minutes, a
digest every hour.

- **History volume.** Even the worst case in §1.5 (30 metrics widgets changing every 5
  minutes) holds about 260,000 raw rows and half a million hourly rollup rows.
- **Query speed.** Plain Postgres answers "30 daily points for this key" from the
  `(key, written_at)` index, or from the rollups, in milliseconds.

| | **Plain Postgres 17 (recommended)** | TimescaleDB | ClickHouse |
|---|---|---|---|
| What it is | What we already run | A Postgres extension: hypertables (automatic time partitions), continuous aggregates, compression, retention policies | A separate columnar OLAP database |
| Running it | Nothing new | Swap `postgres:17` for Timescale's image and upgrade the extension with each Postgres release. Compression and continuous aggregates are under the Timescale License: free to self-host, but not OSI open source. | A second stateful service with its own memory floor, a different SQL dialect, a sync pipeline from Postgres, and two query paths for widgets |
| Tools | Indexes, `date_bin()`, `generate_series()` to fill gaps, views; materialized views or rollup tables when needed | The same, plus `time_bucket()`, compression and automatic downsampling | Columnar scans over billions of rows |
| Worth it when | Now, and up to tens of millions of history rows | Raw high-frequency samples arrive (many hosts every 10 s, about 100 million rows), or hand-made rollups get tedious | Raw product-analytics events at scale. Even then, Umami or PostHog already store them, and we would read their summaries. |

**What we do now to keep options open:**

- **History's primary key starts with `written_at`.** Native partitioning or a hypertable
  needs no schema change.
- **Saved SQL goes through the `data` views.** Storage can change underneath them.
- **Metric values already roll up hourly and daily** (§1.5). That is the hand-made
  version of Timescale's continuous aggregates.
- **Other rollups come later, if needed.** If a widget query passes about 100 ms, add
  one: a `materialized view` refreshed `concurrently` by the query runner after relevant
  writes, or a rollup table kept up to date by a trigger.

## 7. Query-bound widgets and safety (M5)

### 7.1 Read-only role (B17)

Saved SQL comes from an LLM, so it is **untrusted**. It runs on its own connection pool
that **logs in** as `dashboard_reader`.

It never runs under `SET ROLE` on the app's pool. A `SELECT` can call
`set_config('role', …)` and switch back to the session user, so `SET ROLE` is no boundary.

```sql
-- Migration (no secret):
create role dashboard_reader nologin noinherit nocreatedb nocreaterole connection limit 3;
revoke all on schema app, public from public;
grant usage on schema data to dashboard_reader;
grant select on all tables in schema data to dashboard_reader;
alter default privileges in schema data grant select on tables to dashboard_reader;
-- run via format() with current_database():  revoke temporary on database <db> from public;
alter role dashboard_reader set default_transaction_read_only = on;
alter role dashboard_reader set statement_timeout = '3s';
alter role dashboard_reader set idle_in_transaction_session_timeout = '5s';
alter role dashboard_reader set temp_file_limit = '64MB';   -- the role can't raise this one
alter role dashboard_reader set work_mem = '16MB';
-- Startup (secret from the environment):  alter role dashboard_reader login password $QUERY_DB_PASSWORD
```

- **Allowed schemas.** The `query.schemas` setting lists them (default `[data]`). The app
  grants `usage` and `select` on each one.
- **Never allowed:** `app`. The views in `data` expose what is safe, and they run with the
  owner's rights.
- **Table comments matter.** `describe_data` returns `comment on` text, which is the
  agent's documentation, so encourage users to comment their `data` tables.

### 7.2 Running a query, every time

1. **Parse.** `libpg-query` (Postgres's real parser, compiled to WASM) must find exactly
   one `SelectStmt`. Otherwise the agent gets a clear error: "only a single SELECT or WITH
   … SELECT".
2. **Begin.** `begin read only; set local statement_timeout = '3s'`.
3. **Execute.** Use the extended protocol, which rejects multiple statements, through a
   cursor that fetches `max_rows + 1` rows. The default `max_rows` is 500 (enough for a
   year-long heatmap). Results are capped at 256 KiB.
4. **Cancel from the client.** The app also cancels at 5 s, so SQL that resets its own
   timeout still ends.
5. **Commit and validate.** Commit, map rows to a payload (§7.3), merge in `static`, then
   validate with the kind's schema.
6. **Write.** If the result hash differs from `last_result_hash`, write it through
   `WidgetService` as source `query`. Otherwise only refresh `written_at`, so the widget
   doesn't go stale.
7. **On failure** the widget keeps its last good payload. The run records `last_error`,
   and the widget goes stale visibly if failures continue.

Data-modifying CTEs fail twice over: the transaction is read-only, and the role has no
write grants.

### 7.3 Rows to payload

The column names follow each kind's row shape. `list_widget_kinds` returns these shapes,
so the agent knows what to `select`.

| Kind | Columns (`?` = optional) | One payload is built from |
|---|---|---|
| text | `headline`, `body?` | The first row |
| list | `text`, `due?`, `done?`, `priority?` | Each row is an item |
| agenda | `title`, `start`, `end?`, `location?`, `status?` | Each row is an event |
| digest | `source`, `text`, `priority?`, `at?`, `count?` | Each row is an item |
| metrics | `label`, `value`, `unit?`, `delta?`, `id?`, `good?`, `warn_at?`, `alert_at?` | Each row is a tile |
| chart | `x`, `y`, `series?` | Rows grouped by `series` into series |

Fixed parts such as `title`, chart `type` and `y.unit` come from `static`.

### 7.4 Re-running when the data changes (B19)

- **Dependencies.** At save time, `EXPLAIN (FORMAT JSON)`, run as the reader, lists the
  base relations the query reads. Views are expanded, so `data.widget_history` resolves
  to `app.widget_history`. The result is stored in `depends_on`.
- **Change triggers.** For each `data` table in `depends_on`, the app makes sure this
  trigger exists, wherever it has the right to create it:

  ```sql
  create trigger notify_changed
    after insert or update or delete or truncate on data.homelab_disk
    for each statement execute function app.notify_table_changed();  -- pg_notify('table_changed', 'data.homelab_disk')
  ```

  Changes to `app.widget_history` come from `widget_changed`, so no extra trigger is
  needed.
- **Periodic re-run.** Every query widget also re-runs on its `refresh` (default 15
  minutes). That covers SQL that depends on time (`now()`, `current_date`) and tables the
  app can't put triggers on.
- **Throttling.** Each widget waits 5 s after a change and runs at most every 10 s. The
  result hash in step 6 keeps unchanged results from causing renders.

### 7.5 Placing a query widget

`save_query_widget` with `place: {screen, slot}` saves the query, then calls
`place_widget` on the draft (§4.4). The same scopes, limits and draft rules apply.

## 8. Contracts for later milestones

### 8.1 Renderer (M3): the contract only

```ts
type Palette = "bw" | "gray4" | "bwr" | "bwy";
interface DeviceProfile {
  width: number; height: number;          // from the device's Width/Height headers, else its settings
  palette: Palette;
  format: "png" | "bmp";                  // bmp: 1-bit only, for old firmware
  maxBytes: number;                       // TRMNL OG: 90,000
}
interface RenderInput { screen: string; profile: DeviceProfile; revision?: number; sample?: boolean; }
// revision: a dashboard revision to render (the draft, for previews); default: the published one
interface RenderResult {
  inputHash: string;                      // sha256, hex
  imageHash: string;                      // sha256 of the bytes, hex
  contentType: "image/png" | "image/bmp";
  bytes: Uint8Array;
  overflow: { slot: number; field: string; shown: number; total: number }[];  // clipped text or items
}
interface Renderer { render(input: RenderInput): Promise<RenderResult>; }
```

- **Determinism.** The same `inputHash` always gives the same bytes. A test asserts it.
- **What the input hash covers:**
  - the renderer version and the screen's definition in that revision: layout, slots, palette;
  - for each slot, the key, `revision` and stale state;
  - the "as of HH:MM" stamp (§8.3). Panel text has no relative times, so nothing else
    depends on the clock. If relative age buckets win (§11, question 10), their text joins
    the hash.
  - the date if the screen shows one;
  - the device profile.
- **Caching in two levels.** The input hash skips Chromium when nothing visible changed.
  The image hash becomes the device `filename` (§8.2), so identical bytes never cause a
  redraw.
- **Where it runs.** The renderer is `apps/renderer`, a headless Chrome sidecar. The
  server's render scheduler calls it through this interface. How it drives Chrome is the
  renderer's own design.
- **Render mode.** The renderer loads
  `/render/screens/{screen}?w=800&h=480&palette=bw&at=<iso>`. That URL serves a static
  page with no SSE, no animation, local fonts and no requests outside the server's origin.
  The renderer blocks every other request.
- **Size check.** The PNG must fit `maxBytes`.
  - A 1-bit 800x480 image is 48,000 bytes uncompressed, so it always fits.
  - A 2-bit image is 96,000 bytes before compression, so a heavily dithered `gray4`
    screen can exceed 90,000. The renderer must check the size, fall back to 1-bit, and
    log it.

### 8.2 TRMNL BYOS endpoints (M3)

These were checked against TRMNL's docs on 2026-12-10:

- [BYOS] https://docs.trmnl.com/go/diy/byos
- [BYOD/S] https://docs.trmnl.com/go/diy/byod-s
- [IM] https://docs.trmnl.com/go/diy/imagemagick-guide
- [Screens] https://docs.trmnl.com/go/private-api/screens (the hosted API, for contrast)
- [FW] https://github.com/usetrmnl/trmnl-firmware (README)

[BYOS] says the full header list is in https://trmnl.com/api-docs/openapi.json. M3 checks
that file.

| Device call | Request headers | Our response |
|---|---|---|
| `GET /api/setup` (once, after Wi-Fi setup) | `ID` (MAC), `FW-Version`, `Model` (`og`) [BYOS] | `{"status": 200, "api_key", "friendly_id", "image_url", "message"}` [BYOS]. A MAC that isn't registered gets `{"status": 404}`, which the firmware shows as "not registered" [FW]. |
| `GET /api/display` (every wake) | `ID`, `Access-Token` (the `api_key`), `FW-Version` [BYOS]; also `Battery-Voltage`, `RSSI`, `Width`, `Height`, `Refresh-Rate` ("and more") [BYOS] | The fields below; telemetry goes to `devices` and `device_checkins` |
| `POST /api/log` | `ID`, `Access-Token`; body `{"logs": [{"message": "…"}]}` [BYOS] | Stored in `device_logs`. M3 confirms the reply the firmware expects; plan on 204. |
| `GET <image_url>` | none documented | The bytes from `app.renders` |

`/api/display` response fields [BYOS]:

| Field | Type | We send |
|---|---|---|
| `status` | number | `0` = show `image_url`. `202` = "not registered yet", and the device polls again in a few seconds. |
| `image_url` | string | `<base>/api/images/<32 hex of image sha256>.png`: an unguessable capability URL, since the image fetch carries no documented auth header. Never logged in full. |
| `filename` | string | `<16 hex of image sha256>-<10-digit unix time of that image's first render>`, 27 characters. See the notes below. |
| `refresh_rate` | **number**, seconds | Chosen by the wake planner (§8.3) from the device's `refresh`, **default 900** (15 minutes). It must be a JSON number: "a string such as `"900"` is read as 0" [BYOS]. |
| `reset_firmware` | bool | Always `false`. `true` erases the panel's Wi-Fi credentials and key [BYOS]. |
| `update_firmware`, `firmware_url` | bool, string | `false`, `null`. We don't host firmware. |
| `special_function` | string | `"none"` |
| `maximum_compatibility`, `temperature_profile` | optional | Omitted (they default) |

Notes on `filename`:

- **It is the panel's cache key.** "When a response names a file it already has, it shows
  that copy and downloads nothing" [BYOS]. So the same bytes mean no download and no
  redraw.
- **It is at most 31 characters, in the suggested `<name>-<id>-<unix time>` shape**
  [BYOS]. We keep that shape because the page also mentions cleaning up saved images by a
  10-digit timestamp suffix. That sentence is unclear, so following the shape is the safe
  choice.

Image formats [BYOS], [IM]:

| Model | Size | Formats | Grays | Largest file |
|---|---|---|---|---|
| TRMNL OG (`og`) | 800x480 | PNG, JPEG, 1-bit BMP [BYOS] | 2 or 4 [BYOS]; 2-bit PNG needs firmware 1.6.0 or later [IM] | 90,000 bytes. "Our firmware won't draw anything larger" [IM]. |
| TRMNL X (`x`) | 1872x1404 | PNG, JPEG | 16 | 750,000 bytes |

- **How the device decodes.** The decoder follows the `Content-Type`: `image/png` is PNG,
  `image/jpeg` is JPEG, anything else is read as BMP. A BMP must be exactly 800x480 at 1
  bit per pixel [BYOS].
- **Firmware versions.** BMP3 and PNG are native from firmware 1.5.2 [IM].
- **A conflict.** [BYOD/S] says "BMP for the legacy OG model". That conflicts with the
  more specific [BYOS] and [IM], which we follow.
- **Our plan:**
  - `bw`: a 1-bit PNG (the default);
  - `format: bmp` per device, for old firmware;
  - `gray4`: a 2-bit PNG, which needs firmware 1.6.0 or later.
- **Image size.** Render at the `Width` x `Height` the device sends: "Render each image at
  the size the device sends in its `Width` + `Height` headers" [BYOS].

Other rules:

- **Pointing a panel at us.** Set the base URL to our server in the Wi-Fi captive portal
  [BYOD/S].
  - Plain HTTP is normal for BYOS; for TLS, put a reverse proxy such as Caddy in front
    [BYOS].
  - `image_url` must be absolute and reachable from the panel. The base comes from
    `PUBLIC_BASE_URL`, falling back to the request's `Host`.
- **Refresh interval.** The default is 900 s (15 minutes); 15 to 30 minutes is typical.
  - On battery, TRMNL gives "4–5 months on a charge at the default 15-minute refresh"
    ([TRMNL OG](https://trmnl.com/og)).
  - On USB power, 60 to 300 s is fine. That is our guidance, not a TRMNL figure: TRMNL's
    hosted service offers "anywhere from 5 minutes to 24 hours"
    ([how it works](https://docs.trmnl.com/go/how-it-works)), but a BYOS server sets
    `refresh_rate` itself.
- **Device auth.** `Access-Token` is looked up by SHA-256, and `ID` must match that
  device's MAC.
- **Unknown or invalid token.** The hosted API answers
  `{"status": 500, "error": "Device not found", "reset_firmware": true}` [Screens]. We
  send the same **with `reset_firmware: false`**, so a misconfiguration never wipes a
  panel. But the firmware fast-polls after a 202 or 500 (§8.3). So when the `ID` matches
  a known device, we answer `status: 0` with a "re-pair this panel" image and a long
  `refresh_rate` instead. M3 checks this with the curl simulator.
- **Setup (B22).** Only registered MACs get a key. You register a device with
  `cli device add <name> <mac>` or a yaml import; no agent tool can. Each
  `/api/setup` call issues a new key and invalidates the old one. Unknown MACs are logged
  by `friendly_id` with a hint to add them.
  - The alternative is a pairing window: setup is accepted only for N minutes after
    `cli device pair <name>`. That is stricter against a LAN host faking a MAC, at the
    cost of one more step.

### 8.3 Event-aware refresh (B25, M6)

`/api/display` returns `refresh_rate` on every call, so the server chooses each panel's
next wake rather than using a fixed interval. M3 returns the base interval through the
same function. M6 adds the rest, alongside quiet hours.

**Inputs:**

- **The base interval:** the device's `refresh`, default 900 s.
- **Upcoming times from the data on the device's screen:**
  - agenda event starts, minus `lead` (default 5 minutes);
  - reminder `due` times;
  - stale flips (`written_at + stale_after`);
  - midnight, if the screen shows the date;
  - a widget's `next_update_at` plus about 2 minutes, so the new push has landed and been
    rendered.
- **Quiet hours:** inside them, sleep until they end.
- **Floor and ceiling per device:**
  - The floor is 300 s on battery and 60 s on USB (`power`).
  - The ceiling is the base interval, or the length of quiet hours while inside them.

**The rule:**

```text
next_wake = clamp(min(now + base, earliest upcoming time > now), now + floor, now + ceiling)
```

The render scheduler makes sure the image for `next_wake` exists before then. It renders
about 30 s ahead when the screen's input at that moment differs from the cached image. So
the panel never wakes into a render.

**Design rules that follow:**

- **Absolute times only on the panel.** Write "09:30" or "due 18:00", never "in 12 min"
  or "2h ago". An image stays up for a whole interval, and relative text goes wrong while
  it hangs there. The per-widget freshness label on the panel becomes "updated 07:05".
  The live browser page may keep relative times. **Open:** this conflicts with the e-ink
  mockups (§11, question 10).
- **Every screen shows an "as of HH:MM" stamp** with the render time.
  - A screen re-renders when something visible changes, or when its stamp would be more
    than 1 hour old. So a quiet screen costs one extra redraw an hour.
  - A stamp much older than that means the panel itself has stopped checking in.
    `data.device_checkins` shows when, and an OpenBot routine can alert on it.
- **Urgent alerts go to the phone through OpenBot messaging, not to the panel.** A
  sleeping panel can't be woken, so the dashboard sends no notifications of its own.

**Firmware limits**, from the firmware source and [BYOS], checked 2026-12-10:

- **No clamp.** `RefreshInterval::applyServerRate` stores the value as given
  ([refresh_interval.cpp](https://github.com/usetrmnl/trmnl-firmware/blob/main/lib/trmnl/src/refresh_interval.cpp)). Our floor is the only floor.
  - 0 means wake at once, and a string is read as 0 [BYOS].
  - The value is an unsigned 32-bit count of seconds.
- **The value persists.** It is saved in flash and reused until the next successful
  response replaces it.
- **The firmware picks its own interval on failures** (same file):
  - an API error: 300 s;
  - a Wi-Fi failure: 300 s, then 900 s after 12 tries;
  - status 202 or 500: fast polling at 5 s for the first 50 tries, then 60 s, 900 s and
    3600 s.

  So we answer `status: 0` whenever we can.
- **"5 minutes to 24 hours" is the hosted service's setting** ([how it works](https://docs.trmnl.com/go/how-it-works)),
  not a firmware limit.
- **There is no "wake at a time" option.** We send `target − now`. The deep-sleep timer
  isn't precise, so long sleeps (quiet hours) aim a few minutes early.

## 9. Config and dashboard state (B23)

### 9.1 The dashboard document

The dashboard is one JSON document per revision in `app.dashboard_revisions`. It is
validated with zod on every edit, and the draft and the published revision are pointers
to it.

```ts
type DashboardDoc = {
  version: 1;
  palettes?: Record<string, {                 // extends the built-ins: bw, gray4, bwr, bwy
    base: "bw" | "gray4" | "bwr" | "bwy";
    roles?: Partial<Record<"ink" | "paper" | "accent" | "alert",
      { color: "black" | "white" | "gray1" | "gray2" | "red" | "yellow";
        pattern?: "solid" | "dots" | "hatch" | "checker"; weight?: "normal" | "bold" }>>;
  }>;
  screens: Record<string, {                   // name: /^[a-z0-9][a-z0-9_-]{0,31}$/
    layout: "full" | "halves_horizontal" | "halves_vertical" | "quadrants";  // more from the e-ink design
    title?: string;
    slots: (Slot | null)[];                   // reading order; length = the layout's slot count
  }>;
  devices: Record<string, {                   // registered devices only, by name
    screen: string;                           // M6: or a playlist
    palette?: string;                         // default "bw"
    format?: "png" | "bmp";                   // default "png"
    refresh?: Duration;                       // default 15m → refresh_rate 900
    power?: "battery" | "usb";                // default battery: floor 300 s; usb: floor 60 s
    lead?: Duration;                          // default 5m: wake this long before an event
    quiet_hours?: { from: string; to: string };  // M6: the panel sleeps until `to` (B25)
  }>;
};
type Slot = {
  kind: Kind;
  key: string;                                // pushed data, or a saved query widget's key
  title?: string;
  stale_after?: Duration;
  options?: Record<string, unknown>;          // kind-specific display options, e.g. hide_done
};
```

Query widgets keep their own table (`app.query_widgets`, §7). A slot binds them by key,
like any other data.

### 9.2 Settings (operator only)

Settings come from env vars, or from the `settings:` section of `dashboard.yaml`. They are
reloaded when the file changes. No token can change them: they decide what the read-only
role sees and how much is stored.

```ts
type Settings = {
  timezone?: string;                          // IANA; default "UTC"
  query?: { schemas?: string[]; max_rows?: number; statement_timeout?: Duration; samples?: boolean };
  retention?: { history?: Duration; rules?: { keys: string; keep: Duration }[] };
  limits?: { screens?: number; keys?: number; query_widgets_per_source?: number;
             edits_per_minute?: number; previews_per_minute?: number };
  dashboard_source?: "db" | "file";           // default "db" (§9.3)
};
```

### 9.3 `dashboard.yaml`: optional seed, import and export

The file has up to three sections:

- `settings` (§9.2);
- `dashboard`, a DashboardDoc in YAML, whose devices may carry a `mac` so an import
  registers them;
- `queries`, query widgets by key.

The repo ships `dashboard.example.yaml`. The real file is gitignored, and nothing needs it.

**When both the file and the DB have a dashboard:**

| Option | Verdict |
|---|---|
| **Seed once, then the DB wins; import and export on demand (recommended)** | See below |
| File-managed (`dashboard_source: file`) | For config in git: the file is applied on every change, as a publish revision, and the authoring tools answer 409 `managed_by_file`. Agents still push data. |
| Merge the file and the DB | Two writers to one layout, and conflicts nobody sees. No. |

How the recommended option works:

- **Seeding.** On first start with an empty DB, the file's `dashboard` becomes revision 1
  and is published.
- **After that, the file is not applied by itself.** If it differs from the published
  dashboard, the app logs a warning and the page shows a notice.
- **Import and export are explicit.** `cli dashboard import` loads the file into the
  draft as a revision, so it can be undone; then you publish. `cli dashboard export`
  writes out the live dashboard. YAML comments are not kept.

```yaml
# dashboard.example.yaml (synthetic)
settings:
  timezone: UTC
dashboard:
  version: 1
  screens:
    morning:
      layout: quadrants
      slots:
        - { kind: agenda,  key: calendar.today,  title: Today, stale_after: 2h }
        - { kind: list,    key: reminders.today, stale_after: 6h }
        - { kind: digest,  key: mail.digest,     stale_after: 90m }
        - { kind: metrics, key: homelab.disk,    stale_after: 30m }
  devices:
    kitchen:
      mac: "00:00:5E:00:53:01"     # RFC 7042 documentation range; an import registers it
      screen: morning
queries:
  homelab.disk:
    kind: metrics
    sql: >-
      select host as label, used_pct as value, '%' as unit, 'down' as good,
             80 as warn_at, 90 as alert_at
      from data.homelab_disk order by host
    static: { title: Disks }
```

### 9.4 What lives where

| Thing | Who changes it | Where |
|---|---|---|
| Screens, layouts, slots, palettes, device assignment | Agents (`dashboard:edit`, `dashboard:publish`); you, through the CLI or an import | DB: `dashboard_revisions` (draft and published) |
| Widget data and its history | Writers | DB |
| Query widgets | Agents (`queries:write`); an import | DB: `query_widgets` |
| Tokens and their scopes | You, with the CLI | DB (hashed) |
| Device registration (MAC), `api_key`, telemetry, logs | You (CLI or import); the server | DB: `devices` |
| Timezone, query schemas, retention, limits | You | Env, or `settings:` in the file |
| Rendered images | The server | DB cache |

- **A slot can bind a key that has no data yet.** It renders "waiting for data".
- **Data no slot shows is kept**, and `list_widgets` reports it as unbound.
- **A publish emits a `dashboard` event.** Tabs reload, and device screens get new input
  hashes.

## 10. Security

**The threat model.** This is a LAN service. The realistic risks:

- **Other devices on the LAN.**
- **Agents that are semi-trusted.** An agent summarising mail can be prompt-injected.
- **SQL written by an LLM**, which is untrusted.
- **Personal data in payloads:** calendar entries, mail subjects.

The design answers these as follows:

- **Tokens.** Writer tokens and device keys are 32 random bytes or more. Only their
  SHA-256 is stored, and they are shown once.
  - `.env` holds only the Postgres passwords: the app's, and `QUERY_DB_PASSWORD`.
  - Postgres is not published on a host port (the scaffold already does this).
- **Escaping.** Every payload string is escaped in templates. LiquidJS doesn't escape by
  default, so M2 must set `outputEscape: "escape"`. An injected agent can therefore only
  put odd text on the wall, never markup or requests. Strict schemas refuse unknown
  fields.
- **Query widgets** run under the boundary in §7.
- **Raw rows (§3.5).** The API path needs no database credentials. The opt-in
  `dashboard_ingest` role can write only to `data`, and Postgres stays unpublished
  unless you turn that role on.
- **Sample rows.** `describe_data` sample rows go to whatever model provider the agent
  uses, so `query.samples: false` turns them off.
- **The page (B24).** It is open on the LAN by default. If `VIEW_TOKEN` is set, the page,
  the SSE stream and fragments need it, once per browser through a cookie.
  - Exposing the page outside the LAN is the reverse proxy's job (auth plus TLS), and the
    docs say so.
  - `ALLOWED_HOSTS` blocks DNS-rebinding requests from browsers.
  - The ingest API uses bearer tokens and no cookies, so it isn't open to CSRF.
- **MCP.** The `Origin` check and per-source tokens (§4).
- **Dashboard authoring (§4.4).**
  - Scopes keep data writing apart from dashboard editing and publishing.
  - Edits land in a draft, and every change is a revision you can undo.
  - Caps limit screens, keys, edits and previews.
  - No agent can register a device or change settings.

**Rate limits.** These live in an in-memory token bucket (there is one process). Every
number is configurable.

| What | Limit | Over it |
|---|---|---|
| Writes per source (HTTP and MCP) | 120 a minute, bursts of 30 | 429 and `Retry-After` |
| Failed auth per client IP | 10 a minute | 429. Mostly to keep logs quiet: 190-bit tokens can't be guessed. |
| `preview_query` and `save_query_widget` per source | 10 a minute | 429 |
| `write_rows` per source | 120 requests a minute, at most 1,000 rows each | 429 |
| Dashboard edits per source | 60 a minute | 429 |
| `preview_screen` per source | 10 a minute (each one may start Chromium) | 429 |
| `/api/display` per device | 1 every 10 s | Serve the last response |
| SSE connections | 50 in total | 503 |
| Request body | 64 KiB | 413 |

**Never log.** pino's `redact` paths enforce the header rows, so a stray
`log.info({ req })` can't leak them.

| Never | Log instead |
|---|---|
| `Authorization` and `Access-Token` headers, tokens, `api_key` in setup responses | The source name, the device name |
| `DATABASE_URL`, passwords, the `alter role … password` statement | n/a |
| Payload contents (mail subjects, calendar titles) | Key, kind, size and revision |
| Rows returned by queries, `describe_data` samples | Row count and duration |
| Full `image_url`s and image paths (they are capability URLs) | The first 8 characters of the hash |
| MAC addresses at `info` level | The device name; the MAC only on an unknown-MAC setup |
| The query-string `token` if option B12-B is ever used | A redacted path |

Saved SQL text is logged only at `debug`: it can contain literals the user considers
private.

## 11. Open questions for you

1. **MCP auth (B12).** Can OpenBot's MCP server settings send a custom `Authorization`
   header? If not, we need option B (a token in the path). Also, which MCP protocol
   version does OpenBot speak (2025-11-25 or 2026-07-28)? M4 checks both on your
   machine, but you may already know.
2. **Source granularity (B3).** One token per OpenBot agent (clear provenance, more
   setup), or one shared `openbot` token with `actor` telling agents apart?
3. **Page access (B24).** Is "open on the LAN, with an optional `VIEW_TOKEN`" right? Or
   should the page always need a token, since it shows personal data?
4. **History (B4, B5).** Are these defaults right: raw changes for 30 days, hourly
   metric rollups for 180 days, daily ones for 5 years?
5. **Other databases.** Should query widgets read other databases on the same Postgres
   server, such as a self-hosted Umami? That needs `postgres_fdw` or a per-source
   connection, and is not in this design yet.
6. **Publishing (B26).** Should agents get `dashboard:publish`, or do you want to approve
   each publish yourself (`cli dashboard publish` now, the settings page later)?
7. **Device setup (B22).** Open setup for listed MACs, or a pairing window you start from
   the CLI?
8. **Emoji and non-Latin text (§2.2).** This depends on font coverage on a 1-bit panel.
   It is the e-ink design's open question 8.
9. **Timezone.** Is one global `timezone` enough, or do you want it per screen?
10. **Relative or absolute ages on the panel?** This is a conflict between the two docs.
    - The e-ink mockups show "updated 6m ago" and "! STALE · 9h ago" in coarse buckets,
      and e-ink open question 1 recommends buckets.
    - §8.3 says absolute times only ("updated 07:05"). A panel image stays up for 15 to 30
      minutes, so "6m ago" can be wrong by that much.

    | Option | For | Against |
    |---|---|---|
    | Absolute times ("updated 07:05", "! STALE · since 22:10") | Never wrong; no re-renders for ticking labels | Takes a moment of arithmetic to read |
    | Coarse buckets, as in the mockups | Easiest to read at a glance | A re-render at each bucket change; off by up to one refresh interval |
    | Mixed: absolute under an hour, buckets from 1h up | "9h ago" barely changes in 30 minutes | Two formats to learn |

    I lean to mixed: it keeps the mockups' look for stale data, where it matters most.

[mcp-http]: https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
[mcp-auth]: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
