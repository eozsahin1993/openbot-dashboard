# Web dashboard: design

Status: design for review. No feature code until this doc and the mockups are approved.
Mockups live in the Paper file `openbot-dashboard`, pages **Web 1** to **Web 7** (list at the end).
All names, amounts and messages in the mockups are made up.

![Findings board, desktop, Daylight](img/web-board.png)

## What it is

A dashboard for your personal automation agents: what they found, did and need from you. Not a tool for coding agents or agent developers.

Your agents keep running where they already run: OpenBot, OpenClaw, n8n, Home Assistant,
Apple Shortcuts, or a plain script. Each one gets a connector URL once. After that, every run can
post **findings** (a short message: "Garage door has been open for 25 minutes") and keep
**widgets** up to date (a chart of mail per day, a parcel's progress). The dashboard shows what
needs you first, everything else second, and keeps a searchable history. It also watches the
agents themselves: it tells you when one is failing or has gone quiet, without the agent having
to report it.

It should feel calm and dense, like a well-kept notebook: grays first, colour only for status,
real numbers, no marketing chrome.

## The core loop

```
 agent runs ──▶ posts findings and widgets ──▶ you act ──▶ agent sees it next run
     ▲                                          Done                    │
     │                                          Snooze                  │
     │                                          Dismiss                 │
     │                                          Not useful              │
     └──────────────────────────────────────────────────────────────────┘
```

1. **The agent runs** on its own schedule, in its own tool.
2. **It posts** findings through the connector (MCP for OpenBot and OpenClaw, an HTTP step for
   n8n, Home Assistant and Shortcuts). Posting the same finding again updates it instead of
   adding a duplicate.
3. **You act** on the web, the phone or the tablet: Done, Snooze, Dismiss, Pin, or Not useful.
   The kiosk only shows.
4. **The agent sees your actions** on its next run and adjusts: it stops nagging about what is
   done, comes back after a snooze, and posts less of what you marked Not useful.

The dashboard adds one loop of its own: if an agent stops running or keeps failing, it posts a
finding about the agent ("bill-watch can't sign in to your bank").

## Screens

Desktop at 1440 is the reference size. Phone (390) and tablet (834) cover the key screens. The
kiosk is one frame.

| Screen | Paper page | Image |
|---|---|---|
| Findings board (home) | Web 1 | [web-board.png](img/web-board.png) |
| Finding detail (side panel) | Web 1 | [web-finding-detail.png](img/web-finding-detail.png) |
| Board with widgets (about 10 around the feed) | Web 5 | [web-board-with-widgets.png](img/web-board-with-widgets.png) |
| Agents | Web 3 | [web-agents.png](img/web-agents.png) |
| Agent detail | Web 3 | [web-agent-detail.png](img/web-agent-detail.png) |
| Runs (day timeline and log) | Web 3 | [web-runs.png](img/web-runs.png) |
| History and search | Web 3 | [web-history.png](img/web-history.png) |
| First run 1 · empty board, pick where the agent runs | Web 4 | [web-onboarding-1-empty.png](img/web-onboarding-1-empty.png) |
| First run 2 · connect, tell the agent, listening | Web 4 | [web-onboarding-2-connect.png](img/web-onboarding-2-connect.png) |
| First run 3 · first finding arrived | Web 4 | [web-onboarding-3-first-finding.png](img/web-onboarding-3-first-finding.png) |
| Edit layout | Web 4 | [web-edit-layout.png](img/web-edit-layout.png) |
| Phone · Findings with swipe | Web 2 | [web-phone-findings.png](img/web-phone-findings.png) |
| Phone · Finding detail with action bar | Web 2 | [web-phone-detail.png](img/web-phone-detail.png) |
| Tablet · Findings | Web 2 | [web-tablet-findings.png](img/web-tablet-findings.png) |
| Kiosk · wall display, Night | Web 2 | [web-kiosk-night.png](img/web-kiosk-night.png) |

### Findings board (home)

- **Needs you** first: alerts and failing agents, then the rest oldest first. Each card has the
  agent, its runner, a severity tag, the time, a one-line title, two lines of summary, an
  evidence link, a topic tag and the actions.
- **New**: everything else since you last looked, newest first. A finding that arrives while the
  page is open slides in at the top with a short tint (see Motion).
- **Earlier today**: done and snoozed findings as compact rows with Undo and Wake.
- **Right rail** (336 px): pinned widgets. Agent health is pinned by default.
- **Filters**: agent and topic menus in the header. "Live · updated 40 s ago" sits next to them.

![Board with widgets](img/web-board-with-widgets.png)

### Finding detail

Opens as a side panel on desktop (the feed stays visible, ↑/↓ move between findings) and as a
full screen on phone. It shows the whole message, the evidence the agent attached, a short
"What happened" trail (posted, opened, next run), and the actions. A note says when the agent
will see your choice. Replying to the agent ("Yes, it's mine") is drawn as a later feature.

![Finding detail](img/web-finding-detail.png)

### Agents, agent detail, runs, history

- **Agents** is a table sorted by health: schedule, last run, health, findings and reported cost
  for 7 days. Quiet means "no run when the schedule expected one".
- **Agent detail** leads with the problem when there is one, then a 14-day run strip, what the
  agent posted, the widgets it keeps up to date, how it connects (connector URL, what you told
  it, rotate key, disconnect) and Mute and Pause.
  - **Mute**: keep its posts in History, never in Needs you. It keeps running.
  - **Pause**: refuse its posts and stop quiet or failing warnings, for example while you are
    away.
- **Runs** is a day timeline (one row per agent, a now line, done, posted, failed, missed and
  scheduled marks) above a run log. Runs that posted nothing are folded.
- **History** searches everything kept for 12 months, in plain words ("what did price-watch say
  last week"), with filter chips and a side panel that shows how one finding changed over time.

![Agents](img/web-agents.png)
![Agent detail](img/web-agent-detail.png)
![Runs](img/web-runs.png)
![History](img/web-history.png)

### First run: no code needed

1. **Pick where the agent runs**: OpenBot, OpenClaw, n8n, Home Assistant, Apple Shortcuts.
   Scripts and curl sit behind "For scripts and developers".
2. **Copy the connector URL.** The connection key is already inside it. The page shows the three
   clicks to make in that tool.
3. **Tell the agent in plain words**, with a ready sentence to paste: "After each run, post what
   you found to my dashboard. Put anything I need to act on in Needs you, and keep the rest
   short." More examples are one click away.
4. **Listening…** The page shows when the agent first reaches the dashboard and waits for the
   first finding. You can leave the page; the board shows it when it lands.

The UI always says "connection key", never "token".

![Connect](img/web-onboarding-2-connect.png)

### Edit layout

Widgets are dragged by a handle and snap to the grid. The findings feed always stays first and
can't be moved. Each widget has S, M and L, pin to the rail, and hide. Hidden widgets wait in a
"Hidden" tray. "Add widget" lists widgets your agents already post but you haven't placed.

![Edit layout](img/web-edit-layout.png)

### Phone, tablet, kiosk

- **Phone**: bottom tabs (Findings, Agents, Runs, History, Settings), with Needs you as the
  first filter chip and the badge on Findings. Cards sit in one column. Swipe right for Done, left for Snooze. Detail has a fixed action bar: Done, Snooze,
  Dismiss, and "Not useful? Tell mail-triage".
- **Tablet**: an icon rail instead of the sidebar, Needs you in two columns, widgets in two
  columns under the feed.
- **Kiosk**: read-only, large type, Night by default (`/kiosk?theme=night`). Clock, Needs you,
  the three newest findings, and a few widgets. "Act on these from your phone or laptop."

<p>
<img src="img/web-phone-findings.png" width="260" alt="Phone findings">
<img src="img/web-phone-detail.png" width="260" alt="Phone detail">
</p>

![Tablet](img/web-tablet-findings.png)
![Kiosk](img/web-kiosk-night.png)

## Navigation

| Item | What it is |
|---|---|
| **Needs you** | Findings waiting for you, with a count badge. Also the first group on Findings. |
| **Findings** | Home. The feed, the rail and the widget grid. |
| **Agents** | Health of every agent, and where you connect a new one. A red dot when one is failing. |
| **Runs** | What ran when, today or this week. |
| **History** | Search and filter everything kept. |
| **Settings** | Connections, appearance (theme), notifications, retention. Bottom of the sidebar. |

Under the main items the sidebar lists agents by health (failing and quiet first, "+5 healthy"
folded). The theme switch sits at the very bottom.

Keyboard: `⌘K` search, `J`/`K` next and previous finding, `E` done, `S` snooze, `P` pin,
`X` dismiss, `Esc` closes a panel. Hints show on hover.

## Findings

| Field | Notes |
|---|---|
| Severity | `alert` (something is wrong), `needs_you` (a decision or a task), `notable` (worth a look), `info`. The dashboard adds `agent_failing` and `quiet` about agents. |
| Title | One line, about 90 characters. Plain words, the fact first. |
| Summary | Up to two lines on the card, the full text in detail. |
| Links | Evidence the agent attached (a mail, a camera, a listing) and optional action links. |
| Topic | A short gray tag (money, home, travel). Never coloured. |
| Due | Optional. Shows as a "Due 12:00" tag and moves the card up when it gets close. |
| Status | new → seen → done, snoozed, dismissed. Pinned is separate. Not useful is a dismiss with a reason. |

- **Unseen**: a blue dot until you open the finding or scroll past it (setting).
- **Updates**: posting again with the same key updates the card and adds a line to its history;
  it does not create a second card.
- **Undo**: every action shows an undo bar for a few seconds and can be undone later from
  Earlier today or History.
- **Failing and quiet** are posted by the dashboard: failing after 3 failed runs in a row or an
  auth error; quiet when no run arrives within the quiet threshold (default 1.5× the expected
  interval, so 36 h for a daily agent).

## Data the backend needs

What the screens above read. Field names are suggestions for the backend doc.

| Thing | Fields | Used by |
|---|---|---|
| **Agent** | `id`, `name`, `runner` (openbot · openclaw · n8n · home_assistant · shortcuts · script), `purpose` (one line), `schedule` (cron, interval or "on change"), `quiet_after` (default 1.5× interval), `muted`, `paused`, `connected_at`, `last_run_at`, `last_post_at` | Sidebar health, Agents, quiet warnings |
| **Connection key** | `id`, `agent_id`, `prefix` (shown, e.g. `obd_3Fh9`), `hash`, `created_at`, `last_used_at`, `revoked_at` | Connector URL, rotate, disconnect, "OpenBot reached the dashboard at 09:41" |
| **Run** | `id`, `agent_id`, `started_at`, `finished_at`, `result` (running · done · failed · missed), `error` (one line), `posted` (finding ids, widget keys), `cost` (optional amount and currency) | Runs timeline and log, agent detail strip, failing detection, cost column |
| **Finding** | `id`, `agent_id`, `run_id`, `dedupe_key`, `title`, `summary`, `severity`, `topic`, `links[]` (label, url, kind), `due_at`, `created_at`, `updated_at` | Cards, detail, History |
| **Finding state** | `status` (new · seen · done · snoozed · dismissed), `snoozed_until`, `pinned`, `not_useful` (+ optional reason), `seen_at`, `acted_at` | Actions, undo, and what the agent reads on its next run |
| **Finding event** | `finding_id`, `at`, `actor` (agent · you · dashboard), `type` (posted · updated · seen · done · snoozed · dismissed · reopened), `note` | "What happened", History "How it changed" |
| **Widget** | `key`, `kind`, `payload`, `agent_id`, `updated_at`, `stale_after`, `error` | Widget cards and their stale and error states |
| **Layout** | Per screen size: ordered `{widget_key, size (S · M · L), place (rail · grid), hidden}` | Board, Edit layout |
| **Preferences** | Sound, mark seen on scroll, retention. The theme is kept in the browser, not here. | Settings |
| **Live events** (SSE) | `finding.created`, `finding.updated`, `finding.state`, `run.started`, `run.finished`, `agent.health`, `widget.updated` | Live board, toasts, Runs, kiosk |

Tools an agent calls through the connector (MCP; the same as HTTP for scripts):

- `post_finding` (upsert by `dedupe_key`), `report_run` (start, finish, fail, with optional cost),
  `update_widget` and `list_widget_kinds` (as in [PLAN.md](../PLAN.md)).
- `list_my_findings(since)`: the agent's own findings with your actions on them. This is how
  the agent "sees it next run".

## Widget catalog

Widgets live in `components/widgets` in the app. Each one is a schema plus a view, like the
widget kinds in PLAN.md. **The backend's widget kind list has to grow** from the six in PLAN.md
(`text`, `list`, `agenda`, `digest`, `metrics`, `chart`) to the sixteen below.

![Widgets gallery](img/web-widgets-gallery.png)

**Every widget** has the same envelope and header: title on the left, agent and time on the
right ("mail-triage · 08:13").

| Envelope field | Type | |
|---|---|---|
| `key` | string | required; one widget per key, writes are upserts |
| `kind` | string | required |
| `title` | string | required |
| `agent` | from the connection key | set by the server |
| `updated_at` | datetime | set by the server |
| `stale_after` | duration | optional; default 2× the agent's interval |
| `status` | ok · warn · alert | optional; tints the value, always with a word or icon |
| `caption` | string | optional; one line under the content |
| `link` | {label, url} | optional; the header becomes a link |
| `actions` | {label, type: link · reply}[] | optional, up to 2 buttons |

In the table, `?` marks an optional field and `[]` a list. Sizes: **S** = 3 of 12 columns,
**M** = 6, **L** = 6 columns × 2 rows. Charts follow the dataviz rules: one hue per series in a
fixed order, no dual axes, a legend for 2+ series, a hover tooltip on every mark, and every chart
has "Show as table" in its menu.

| Widget | Purpose | Data fields | Sizes | Interactions | Backend kind |
|---|---|---|---|---|---|
| **Stat** | One number that matters, with its trend | `value: number`, `label: string`, `unit?: string`, `delta?: number`, `delta_label?: string`, `series?: number[]` (≤30), `target?: number` | S | Sparkline tooltip; click opens History | extends `metrics` |
| **KPI row** | 2–4 numbers side by side | `items: Stat[]` (2–4) | M | Click a tile | extends `metrics` |
| **Gauge** | A reading against warn and alert bands (disk, battery) | `value: number`, `min: number`, `max: number`, `unit?: string`, `warn_at?: number`, `alert_at?: number` | S | Tooltip names the band | extends `metrics` |
| **Progress ring** | Done against a total (km this month) | `value: number`, `max: number`, `unit?: string`, `caption?: string` | S | Tooltip | new `progress` |
| **Goal** | Saving or spending toward a target | `current: number`, `target: number`, `unit?: string`, `by?: date` | S | Tooltip | new `progress` |
| **Percentage** | One share (phone data used) | `percent: number` (0–100) or `used: number` + `total: number`, `label: string` | S | Tooltip | new `progress` |
| **Stacked share** | How a whole splits (NAS disk) | `parts: {label: string, value: number}[]` (≤5), `total?: number`, `unit?: string` | S, M | Segment tooltip | new `progress` |
| **Donut** | Share of a total by category (spending) | `slices: {label: string, value: number}[]` (≤6, the rest folds into Other), `unit?: string`, `center?: string` | M | Slice tooltip; the legend is a table | new `breakdown` |
| **Countdown** | Days until a date | `at: datetime`, `label: string`, `note?: string` | S | None | new `countdown` |
| **Area** | One measure over time, with an average line | `points: {t: datetime, v: number}[]`, `unit?: string`, `reference?: {label: string, value: number}` | M, L | Crosshair tooltip | extends `chart` |
| **Lines** | Up to 4 series over time (room temperatures) | `series: {name: string, points: {t, v}[]}[]` (≤4), `unit?: string` | M, L | Crosshair tooltip with all series; legend toggles a series | extends `chart` |
| **Bars** | A value per period, today highlighted (mail per day) | `bars: {label: string, value: number}[]` (≤14), `highlight?: number`, `reference?: {label, value}` | M | Bar tooltip | extends `chart` |
| **Horizontal bars** | Ranked categories (meetings per day) | `bars: {label: string, value: number}[]` (≤8), `unit?: string` | S, M | Bar tooltip | extends `chart` |
| **Stacked bars** | Totals split by category (groceries by week) | `categories: string[]` (≤5), `bars: {label: string, values: number[]}[]` (≤12), `unit?: string` | M | Segment tooltip; legend | extends `chart` |
| **Heatmap** | One value per day over weeks (steps) | `days: {date: date, value: number}[]` (≤26 weeks), `thresholds?: number[]` (4) | M, L | Cell tooltip | extends `chart` |
| **Sparkline list** | Several watched values, each with a trend (prices) | `rows: {label: string, value: number, unit?: string, series: number[]}[]` (≤6) | S, M | Row opens its link | extends `metrics` |
| **Checklist** | Todos and reminders agents found | `items: {id: string, text: string, done: boolean, due?: datetime, from?: string}[]` | M | Tick off; the owning agent sees it next run | extends `list` |
| **Ranked list** | Top N with values (who mails you most) | `items: {label: string, value: number, delta?: number}[]` (≤10) | S | None | extends `list` |
| **Key-value** | Facts about one thing (pi-02) | `rows: {key: string, value: string, status?: ok · warn · alert}[]` (≤8) | S | Copy a value | new `facts` |
| **Table** | Rows to scan and sort (subscriptions) | `columns: {key: string, label: string, type: text · number · money · date}[]`, `rows: object[]` (≤50), `sort?: {key, dir}` | M, L | Sort by column; row link | new `table` |
| **Agenda** | Today's events with a now line | `events: {start: datetime, end?: datetime, title: string, note?: string, all_day?: boolean}[]` | M | Event link | `agenda` (adds note) |
| **News card** | One article worth your time | `headline: string`, `source: string`, `url: string`, `summary?: string`, `image_url?: url`, `published_at?: datetime` | S | Open | extends `digest` |
| **Digest** | What is worth reading, and how much was skipped | `items: {title: string, source: string, one_liner: string, url?: url, priority?: high · normal}[]` (≤5), `skipped?: number` | M | Open item; skipped opens History | `digest` (adds skipped) |
| **Note** | A few lines of text | `body: string` (bold, links, lists) | S | None | `text` |
| **Quote** | A saved line | `text: string`, `by?: string`, `url?: url` | S | None | `text` |
| **Bookmark** | A link to come back to | `url: url`, `title: string`, `description?: string` | S | Open | `text` |
| **Image** | A picture an agent took or found (front door) | `image_url: url`, `alt: string`, `caption?: string`, `taken_at?: datetime` | S, M | Click to enlarge | new `image` |
| **Forecast** | Today and the next days | `days: {date: date, condition: string, high: number, low: number, rain_pct?: number}[]` (≤5), `now?: {temp: number, condition: string}` | S, M | None | new `forecast` |
| **Price** | A watched price against your target | `item: string`, `price: number`, `currency: string`, `target?: number`, `shop?: string`, `series?: number[]`, `url?: url` | S | Open shop · Keep watching | extends `metrics` |
| **Package** | Where a delivery is | `item: string`, `step: ordered · shipped · out_for_delivery · delivered`, `eta?: {from: datetime, to: datetime}`, `note?: string` | S | None | new `tracker` |
| **Timeline** | Steps of a process with dates (insurance renewal) | `steps: {label: string, at?: date, done: boolean}[]` (≤6) | S | None | new `tracker` |
| **Streak** | A habit's run of days | `days: {date: date, done: boolean}[]` (≥14), `streak: number`, `today_done: boolean` | S | Day tooltip | extends `chart` |
| **Status grid** | Up or down per hour for a few things (homelab) | `rows: {name: string, cells: (up · warn · down · off)[]}[]` (≤8 × 24), `start: datetime`, `step: duration` | M | Cell tooltip | new `status` |
| **Compare** | Two options side by side (energy contracts) | `a: {label: string, value: number, note?: string}`, `b: {…}`, `unit: string`, `verdict?: string` | M | Action link | new `compare` |

**States**, the same for every widget:

| State | When | Looks like |
|---|---|---|
| Loading | No data yet after connecting | Gray skeleton of the widget's shape |
| Empty | The agent posted, but there is nothing to show | One plain sentence from the agent ("No parcels on the way") |
| Stale | `updated_at` is older than `stale_after` | Value dimmed, "Stale · 3 days" tag, the reason when known |
| Error | The payload failed validation or the agent reported an error | Last good value stays, an alert line says what went wrong |

The backend kinds in one list:

| Kind | Status | Widgets |
|---|---|---|
| `text` | keep | Note, Quote, Bookmark |
| `list` | extend (item `id`, `from`) | Checklist, Ranked list |
| `agenda` | extend (`note`) | Agenda |
| `digest` | extend (`skipped`) | Digest, News card |
| `metrics` | extend (`series`, `target`, `items`) | Stat, KPI row, Gauge, Sparkline list, Price |
| `chart` | extend (lines, stacked, heatmap, streak) | Area, Lines, Bars, Horizontal bars, Stacked bars, Heatmap, Streak |
| `progress` | new | Progress ring, Goal, Percentage, Stacked share |
| `breakdown` | new | Donut |
| `countdown` | new | Countdown |
| `facts` | new | Key-value |
| `table` | new | Table |
| `image` | new | Image |
| `forecast` | new | Forecast |
| `tracker` | new | Package, Timeline |
| `status` | new | Status grid |
| `compare` | new | Compare |

## Layout and grid

- **12 columns**, 16 px gutters. Widgets come in **S** (3 columns), **M** (6) and **L** (6 × 2 rows).
- **Desktop** (≥ 1024): sidebar 232, feed about 774, rail 336. The rail holds one column of
  pinned widgets; an M widget pinned there uses its compact layout. M and L widgets sit in a
  full-width grid under the feed.
- **Tablet** (640–1023): icon rail 76, widgets in two columns.
- **Phone** (< 640): one column; every size is full width; bottom tabs.
- **Kiosk**: any size, read-only, larger type scale.

Type: Inter for text (body 14–16 px, titles 15–16 px semibold, page titles 26–28), JetBrains Mono
for keys and code. Numbers use tabular figures.

## Components

All of them use only the `--color-ui-*` tokens, so every theme works without extra work.

![Components](img/web-components.png)

1. **Finding card** in every state: needs you, hover, focus-visible, alert unseen, agent
   failing, notable just arrived, info, compact done and snoozed rows.
2. **Buttons**: primary, secondary, quiet, link and icon, each in default, hover,
   focus-visible, pressed and disabled. Hit areas are at least 32 px on desktop, 44 px on touch.
3. **Tags, navigation and inputs**: severity tags, time and state tags, agent health, topic tags,
   counts, sidebar items, filter menu, theme switch, search, connector URL with copy, switches.
4. **Live updates, feedback and motion**: live indicator (live, reconnecting, offline), toast,
   undo bar, chart tooltip, arrival motion, skeleton, empty and error.

Widgets have their own gallery (above).

## Themes

| Theme | When | Notes |
|---|---|---|
| **Daylight** | Default | Warm grays, blue accent. |
| **Night** | Automatic when the system is in dark mode (`prefers-color-scheme`) | Its own steps, not an inverted Daylight. No pure white. |
| **Blueprint** | Toggle | Deep blue, cream ink, yellow for alerts and focus. Square corners. For a wall tablet that stays on. |
| **E-ink** | Toggle, optional | 1-bit black and white, patterns instead of colour, no motion. Matches the panel appendix. |

The switch is in Settings › Appearance and at the foot of the sidebar: Auto (Daylight or Night),
Daylight, Night, Blueprint, E-ink. It is saved per browser. A kiosk URL can force one with
`?theme=`. Only tokens change between themes (`data-theme` on `<html>`).

![Theme toggle](img/web-theme-toggle.png)
![Themes](img/web-themes.png)

### Tokens

| Role | Daylight | Night | Blueprint | E-ink |
|---|---|---|---|---|
| canvas | `#F6F5F2` | `#0B0C0E` | `#0E2C4E` | `#FFFFFF` |
| surface | `#FFFFFF` | `#15171A` | `#133962` | `#FFFFFF` |
| subtle | `#F0EEE9` | `#212429` | `#1C4878` | `#FFFFFF` |
| ink | `#1A1C20` | `#ECE7DD` | `#F5F1E6` | `#000000` |
| muted | `#5C626D` | `#A39E93` | `#B3C6DC` | `#000000` |
| border | `#E4E1DB` | `#2A2D32` | `#2F5782` | `#000000` |
| rule | `#CFCAC1` | `#3D4148` | `#4A709B` | `#000000` |
| accent (link, focus) | `#3451D1` | `#8EA4FF` | `#F5F1E6` (focus `#FFD23F`) | `#000000` |
| accent-soft | `#EEF1FC` | `#1B2240` | `#1E4A7A` | `#FFFFFF` |
| alert | `#C42B1C` | `#FF6B5F` | `#FFD23F` | `#000000` |
| alert-soft | `#FCEEEC` | `#371816` | `#34465A` | `#FFFFFF` |
| warn | `#FFC53D` | `#FFB224` | `#11335A` | `#FFFFFF` |
| warn-line | `#A86400` | `#FFB224` | `#FFD23F` | `#000000` |
| warn-soft | `#FFF5DC` | `#33260D` | `#1E4A7A` | `#FFFFFF` |
| ok | `#1B7841` | `#4CC38A` | `#9FE0C0` | `#000000` |
| ok-soft | `#E9F5EE` | `#122D1F` | `#1E4A6E` | `#FFFFFF` |
| hist (past data) | `#7A8CC8` | `#5E6880` | `#6E89B5` | `#000000` |
| radius / small | 8 / 6 | 8 / 6 | 0 / 0 | 0 / 0 |

Chart series, in fixed order (never cycled; a sixth series folds into Other). E-ink uses
patterns: solid, outline, vertical hatch, horizontal hatch, dots.

| Series | Daylight | Night | Blueprint |
|---|---|---|---|
| 1 | `#3451D1` | `#7B93F5` | `#C98C26` |
| 2 | `#E5732E` | `#E76624` | `#2FA090` |
| 3 | `#0FA68A` | `#00A888` | `#D96655` |
| 4 | `#D9A200` | `#D28E05` | `#9381E8` |
| 5 | `#D96AA0` | `#E24D8B` | `#B3C6DC` |

Status colours (alert, warn, ok) are never used as series colours, and text never takes a series
colour.

### Contrast

WCAG contrast ratios, computed from the tokens above. Every pair meets its target.

| Pair | Needs | Daylight | Night | Blueprint | E-ink |
|---|---|---|---|---|---|
| ink on surface | 4.5:1 | 17.06 | 14.57 | 10.40 | 21.00 |
| ink on canvas | 4.5:1 | 15.65 | 15.88 | 12.50 | 21.00 |
| ink on subtle | 4.5:1 | 14.71 | 12.63 | 8.28 | 21.00 |
| muted on surface | 4.5:1 | 6.14 | 6.73 | 6.72 | 21.00 |
| muted on canvas | 4.5:1 | 5.63 | 7.33 | 8.08 | 21.00 |
| muted on subtle | 4.5:1 | 5.29 | 5.83 | 5.35 | 21.00 |
| accent (link, focus) on surface | 4.5:1 | 6.47 | 7.61 | 10.40 | 21.00 |
| on-accent on accent | 4.5:1 | 6.47 | 8.30 | 11.31 | 21.00 |
| ink on accent-soft | 4.5:1 | 15.13 | 12.63 | 8.04 | 21.00 |
| accent on accent-soft | 4.5:1 | 5.74 | 6.60 | 8.04 | 21.00 |
| alert on surface | 4.5:1 | 5.66 | 6.43 | 8.13 | 21.00 |
| on-alert on alert | 4.5:1 | 5.66 | 7.01 | 8.84 | 21.00 |
| alert on alert-soft | 4.5:1 | 5.01 | 5.76 | 6.70 | 21.00 |
| warn-line on surface | 3:1 | 4.68 | 9.96 | 8.13 | 21.00 |
| on-warn on warn | 4.5:1 | 10.81 | 10.85 | 8.84 | 21.00 |
| ink on warn-soft | 4.5:1 | 15.72 | 11.97 | 8.04 | 21.00 |
| ok on surface | 4.5:1 | 5.51 | 8.11 | 7.77 | 21.00 |
| ok on ok-soft | 4.5:1 | 4.92 | 6.67 | 6.15 | 21.00 |
| focus on canvas | 3:1 | 5.94 | 8.30 | 9.77 | 21.00 |
| rule on surface | 1.5:1 | 1.63 | 1.75 | 2.28 | 21.00 |
| hist on surface | 1.8:1 | 3.27 | 3.22 | 3.30 | 21.00 |

The Night widget check (same widgets, Night tokens) is in [web-widgets-night.png](img/web-widgets-night.png).

## Live updates and motion

- The page keeps one SSE connection. The header shows Live, Reconnecting… or Offline (with the
  time of the data you are looking at). Nothing is lost while offline: agents keep posting and
  the page catches up.
- **A finding arrives**: it fades in and moves 8 px down into place in 180 ms (ease-out), with an
  accent-soft tint that fades over 2 s. The unseen dot stays.
- **More than three at once**: one "5 new findings" bar instead of five animations.
- **Never** reorder what is under the pointer or keyboard focus; new items wait above it.
- **Toast** only when the new finding is off screen. Needs you can also play a soft sound
  (setting, off by default).
- **`prefers-reduced-motion: reduce`**: no slide and no fade. The card appears with the tint
  already on. Skeleton shimmer becomes flat gray. E-ink has no motion at all.

## Accessibility

- Every text pair meets WCAG AA (table above). Focus is a 2 px accent ring with a 2 px offset.
- Colour is never the only signal: severity has a tag with a word, an edge, and an icon where it
  matters; agent health has a word; charts have labels, a legend and a table view.
- Everything works from the keyboard (shortcuts above); tooltips open on focus as well as hover.
- New findings are announced through a polite live region, at most one announcement per batch.
- Hit areas: 32 px on desktop, 44 px on touch.
- Times are absolute ("08:14", "Mon 06:03", "5 Dec"); "updated 40 s ago" is only for freshness.

## Paper pages

| Page | What is on it |
|---|---|
| Web 1 · Findings board | Board, finding detail (desktop, Daylight) |
| Web 2 · Phone, tablet, kiosk | Phone findings and detail, tablet findings, kiosk (Night) |
| Web 3 · Agents, runs, history | Agents, agent detail, runs, history |
| Web 4 · First run + edit layout | Three first-run steps, edit layout |
| Web 5 · Widgets | Gallery (Daylight), Night check, board with about 10 widgets |
| Web 6 · Components | Components sheet; optional agent-posted examples (weather, home) |
| Web 7 · Themes | Theme roles and contrast, the theme toggle comparison |
| Optional · e-ink panel | Panel layouts from the earlier exploration (appendix) |

Pages 01–04 belong to the e-ink design work on branch `docs/eink-design` and were not changed.

## Open decisions

Each has a recommendation; nothing here blocks the backend doc.

1. **Where findings live.** Recommend their own tables (finding, state, event) and MCP tools
   (`post_finding`, `list_my_findings`, `report_run`), not rows in `widget_data`. Findings have
   state and history; widgets don't.
2. **Mute and Pause.** Recommend as drawn: Mute keeps posts out of Needs you but in History;
   Pause refuses posts and silences quiet and failing warnings.
3. **Quiet threshold.** Recommend 1.5× the expected interval (36 h for a daily agent), editable
   per agent.
4. **Cost.** Recommend optional: shown only for agents that report it with `report_run`.
5. **Whose status.** Recommend one status per finding for the household now; per-person status
   when there is more than one login.
6. **Replying to an agent** ("Yes, it's mine"). Recommend later. Version one has Done, Snooze,
   Dismiss, Pin and Not useful.
7. **Widget kinds.** The backend list must grow from 6 to 16 kinds (table above). Recommend
   building `metrics`, `chart`, `list`, `agenda` and `progress` first.
8. **Time format.** Recommend absolute times everywhere, relative only for "updated … ago".
9. **Theme names and defaults.** Recommend Daylight, Night, Blueprint, E-ink; Auto (Daylight or
   Night by system setting) as the default; saved per browser.
10. **Grid and rail.** Recommend 12 columns with S, M, L. Widgets pinned to the 336 px rail use
    a compact layout, so every widget needs one.
11. **Connector URL.** Recommend the connection key inside the URL (one thing to paste), shown in
    full once, rotatable. Scripts can send it as a header instead.
12. **Not useful.** Recommend storing it with an optional reason and returning it in
    `list_my_findings`, so agents can learn from it in version one.
13. **Learning an agent's rhythm.** Recommend the declared schedule for quiet warnings, falling
    back to the median gap of the last 10 runs when there is none.
14. **Kiosk access.** Recommend a separate read-only kiosk key, so the wall screen can't act.

Notes for the reviewer:

- Pages 02 and 04 in Paper (e-ink work, not changed here) still name a real analytics product in
  sample data. This branch uses "analytics: daily signups" wherever such a source appears.
- Carrier names were removed from the package samples; they say "out for delivery" only.

## Appendix: Optional: e-ink panel

The e-ink panel from [PLAN.md](../PLAN.md) is now optional. The web app is the main design.

- The **E-ink theme** above covers a browser or kiosk next to a panel, and printing.
- The Paper page **Optional · e-ink panel** keeps the panel layouts from the earlier exploration
  (800 × 480, 1-bit, Desk density). Two of them are below for reference.
- **Agent-posted examples** (weather and a home grid) are kept on page Web 6 as examples of what
  agents could post. On the web they map to the Forecast and Status grid widgets.
- If the panel comes back: check the panel font at 1-bit, and map the 16 widget kinds to panel
  slots (most S widgets fit a quadrant).

<p>
<img src="img/panel-1-home.png" width="400" alt="Panel, home">
<img src="img/panel-3-findings.png" width="400" alt="Panel, findings">
</p>

![Agent-posted examples](img/panel-examples-weather-home.png)
