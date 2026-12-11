# openbot-dashboard: plan

An open-source, self-hosted, **configurable dashboard** for e-ink.

- Anything can write results into Postgres: OpenBot agents first, then any script.
- You pick widgets and lay them out in a config file.
- The dashboard is a normal web page that updates itself when the data changes.
- A TRMNL panel shows the same page.

## Does this already exist? (researched 2026-12-10)

Not as one project. Each existing option covers about half of it:

| Project | Configurable | Postgres data | Updates on change | E-ink / TRMNL | Gap |
|---|---|---|---|---|---|
| Grafana | yes | yes (SQL per panel) | polls, 5 s+ | no | Chart chrome and grays. Clumsy for text like mail or agendas. The image renderer is now a separate service. |
| Glance, Homepage, Homarr | yes (YAML/UI) | no | no, or polls APIs | no | Pull-only from known APIs. |
| Smashing (ex-Dashing) | yes | no | yes (push JSON) | no | Dated Ruby/CoffeeScript stack, unclear maintenance. |
| Terminus, LaraPaper (TRMNL BYOS) | yes (UI, Liquid recipes) | no; they poll URLs | on a schedule | yes | No typed data store, and nothing for agents to push into. |
| TRMNL cloud private plugins | yes | no | webhook | yes | 5 KB per push, 12 pushes an hour, and the data sits in their cloud. |
| Tesserae | yes (tile editor) | no | n/a | yes | AGPL, pre-1.0, no push-data API. |

The gap we fill: **widgets bound to Postgres data that agents push into, updating on change,
styled for e-ink first, and served to TRMNL panels natively.**

### Positioning: "the e-ink dashboard your agents write to"

An e-ink-first design is necessary, but on its own it doesn't set us apart: the TRMNL
ecosystem already does it well, and we borrow its CSS. What sets us apart is the
combination:

1. **Agents publish data, not pixels.** Typed widget schemas, discoverable over MCP.
   Text limits are built into each schema, so agent output fits the panel without
   anyone tuning a template.
2. **Your data stays in your Postgres, with history.** You can query it, ask an agent for
   a new widget in plain words (it writes the SQL once), and chart trends. There are no
   5 KB or 12-per-hour caps.
3. **Updates happen on change, not on a schedule.** The image re-renders only when
   data changes and is deterministic, so the panel skips a redraw when nothing changed.
4. **Information design for e-ink.** One bit of color, glanceable text, and visible
   staleness, so a dead data source shows up on the wall.

## How TRMNL fits

A TRMNL panel (or any ESP32 e-paper panel on TRMNL firmware) can't run a browser.
It wakes on a timer, downloads **an image**, shows it, and sleeps. So "TRMNL
displays the web page" works like this:

1. The dashboard page is the source of truth. You can open it in a browser, and it
   updates live.
2. When data changes, the server takes a screenshot of that page at the panel's
   resolution and dithers it to black and white.
3. The panel asks our server for its image at each wake-up (the TRMNL "BYOS"
   protocol, `GET /api/display`). Stock firmware supports this, so nothing on the
   device is custom.

Data on the panel is therefore at most one refresh interval old (for example, 5
to 15 minutes on battery; shorter on USB power). If the image hasn't changed, the
panel skips redrawing.

## Architecture

```
 OpenBot agents / scripts               homelab docker compose
 ┌──────────────┐   MCP or HTTP         ┌───────────────────────────────────────┐
 │ routines     │ ────────────────────▶ │ app (TypeScript)                      │
 └──────────────┘   update_widget       │  ingest API + MCP → validate          │
                                        │          │                            │
                                        │          ▼                            │
                                        │  Postgres (widget data, history)      │
                                        │          │ LISTEN/NOTIFY on change    │
                                        │          ▼                            │
 browser / kiosk  ◀── live page (SSE) ──│  dashboard page                       │
                                        │  (dashboard.yaml layout + widgets)    │
                                        │          │ screenshot on change       │
                                        │          ▼                            │
 TRMNL panel      ◀── GET /api/display ─│  dithered PNG per device              │
                                        └───────────────────────────────────────┘
```

### What's configurable

`dashboard.yaml` (later, also a settings page) defines:
- **Screens**: a layout grid (full, half or quadrant, as in TRMNL's mashups) and
  which widget goes in each slot.
- **Widgets**: a kind and a data binding.
  - **Push binding**: the widget shows whatever was last written to its key,
    e.g. `calendar.today` written by an OpenBot routine.
  - **Query binding**: the widget shows the result of a read-only SQL query over
    Postgres, e.g. a homelab metrics table, Grafana-style.
- **Devices**: which screen or playlist each panel shows, its resolution, bit depth
  and refresh rate, and quiet hours.

### Widget kinds

Each kind is a schema plus a template. They are plugin-style, so adding one means
adding one folder.

- `text`: headline and body.
- `list`: reminders and todos (due time, done flag).
- `agenda`: calendar events by day.
- `digest`: mail or news summary (source, one-liner, priority).
- `metrics`: homelab stats (value, unit, trend, threshold).
- `chart`: a sparkline or bar chart drawn in plain black-and-white SVG.

Every widget shows "updated Xh ago" and is drawn as visibly stale after
`stale_after`, so a dead routine is noticed on the wall.

Templates use Liquid with the MIT TRMNL framework CSS. They look right on e-ink,
and TRMNL community recipes port over with little work.

### Example dashboards

Once the data is in Postgres, any of it can become a widget:

- **Morning:** today's agenda, reminders due, a mail digest, and the weather.
- **Product analytics** for your website or apps:
  - KPI tiles (visitors, signups, revenue) with the day-over-day change.
  - A 30-day sparkline.
  - Top pages or referrers.
  - Sources: Plausible, Umami, PostHog, App Store Connect, RevenueCat.
  - Each comes in one of two ways: an OpenBot routine pulls it and pushes widgets,
    or, for self-hosted Umami (which already runs on Postgres), a read-only
    query widget reads it directly.
- **Homelab:** host up/down, disk and CPU, backups' last success, container
  updates waiting.
- **Habits and streaks:** a GitHub-style contribution grid. Grids like this look
  sharp in pure black and white.

Chart kinds made for 1-bit: big number with a delta arrow, sparkline, bar, top-N
table, and calendar heatmap (using dither patterns instead of grays).

### Data model (first cut)

- `widget_data`
  - Columns: `key` (unique), `kind`, `payload jsonb`, `source`, `updated_at`.
  - Writes are upserts, so a routine that runs twice updates its row instead of adding a duplicate.
- `widget_history`: an append-only copy of every write, for trends and charts.
- `devices`: MAC, API key, assigned screen, refresh rate, and last-seen battery,
  RSSI and firmware.
- A trigger fires `pg_notify`. The server pushes the change to open browsers over
  SSE and re-renders only the screens that use that widget.

### How OpenBot publishes

- **MCP server** at `/mcp` with `list_widget_kinds` (returns the schemas), `update_widget`, `get_widget` and
  `delete_widget`. It's added to OpenBot once, and agents then find the payload
  formats on their own.
- **HTTP**: `PUT /api/v1/widgets/{key}` with a bearer token, for curl or any other script.
- **OpenBot skill and routine recipes** (`openbot/` in this repo): which widget kind fits which
  result, how short the text should be for e-ink, plus ready routines (morning agenda,
  hourly mail digest, homelab check).
- We never touch OpenBot's own SQLite file: OpenBot owns it.

### Asking for a widget in plain words

The panel has no keyboard, so questions are asked from OpenBot chat (or later, the
settings page). For example: "add a widget with emails per day this week as a bar
chart."

1. **The agent looks up what data exists.** The MCP tool `describe_data` lists the
   tables, columns and sample rows the agent may read.
2. **The agent writes a read-only SQL query.** `preview_query` runs it under a
   read-only Postgres role with a statement timeout and a row limit, and returns the
   rows plus a rendered preview of the widget.
3. **The agent saves the widget.** `save_query_widget` stores the query, the widget
   kind and the slot it goes in.
4. **It refreshes without an LLM.** From then on, the widget re-runs its saved SQL
   whenever the underlying data changes: cheap, deterministic, and it keeps working
   when no agent is running.

The LLM writes the query once and then stays out of the refresh loop.

## Milestones (each is one worker and one pull request)

| # | Work | Depends on | Done when |
|---|---|---|---|
| M0 | Scaffold: TS project, docker compose (postgres + app), SQL migrations, CI (lint, typecheck, tests against a Postgres service), `.env.example`, CLAUDE.md, Apache-2.0 license | n/a | `docker compose up` gives a healthy app; CI is green |
| M1 | Data and ingest: `widget_data` + `widget_history`, the widget-kind schemas, PUT/GET/DELETE API, bearer auth, `pg_notify` | M0 | API tests pass; an invalid payload gets a 422 that explains the problem |
| M2 | Page: `dashboard.yaml` loader, layouts, Liquid + TRMNL CSS templates for each kind, live updates over SSE | M0 (fixtures stand in for M1) | Browser screenshots of every widget kind and layout are in the PR |
| M3 | TRMNL: Chromium screenshot → dithered PNG on change, BYOS endpoints (`/api/setup`, `/api/display`, `/api/log`), `devices`, a curl device simulator | M2 | The simulator gets the image; then a real-panel check on the user's device |
| M4 | OpenBot: MCP endpoint, skill, routine recipes, setup docs | M1 | An OpenBot agent publishes a widget and it shows up on the page and the panel |
| M5 | Query-bound widgets: a read-only role, `describe_data` / `preview_query` / `save_query_widget` MCP tools, re-run on change | M2, M4 | An agent turns a plain-words request into a saved widget; screenshots |
| M6 | Playlists and rotation, quiet hours | M3 | Screenshots of each |
| Later | Three-color red and yellow panels (`bwr`/`bwy` palettes), 4-gray, high-res (TRMNL X), settings UI for layouts, direct Prometheus/Uptime Kuma sources | n/a | n/a |

M1 and M2 can run in parallel once M0 is merged.

## Constraints for every worker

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

## Open questions

- Target panel: **TRMNL OG** (7.5", 800x480). TRMNL's pages disagree on whether it
  shows 1-bit or 2-bit (4 grays). Ship 1-bit first and make grays a per-device
  setting. M3 checks the firmware docs for the image formats it accepts (PNG vs 1-bit
  BMP) and for how to point the device at a self-hosted server.
- The first widgets to build for real (suggested: agenda, reminders, mail digest).
