# E-ink design: TRMNL OG, 1-bit

The screens openbot-dashboard renders for the TRMNL OG panel: 7.5", 800 × 480, pure black and white. This doc covers the design system, the widget kinds at each slot size, the shared states, and the **text limits the backend schemas enforce**.

- Source: the Paper file **openbot-dashboard**. Pages: `01 Design system`, `02 Widgets`, `03 States`, `04 Screens`.
- Exports: `img/*.png` at 1×. Every export also has a `*-1bit.png` version, thresholded to pure black and white (see [How the 1-bit check works](#how-the-1-bit-check-works)).
- All content is synthetic: names, hosts, mail and numbers are made up.

## Screens

Three example 800 × 480 screens. On the left is the Paper export. On the right is the same image after a hard 1-bit threshold, which is what the panel shows.

| Design | After 1-bit threshold |
|---|---|
| **Morning**: agenda, reminders, mail digest | |
| ![Morning](img/screen-morning.png) | ![Morning, 1-bit](img/screen-morning-1bit.png) |
| **Product analytics**: KPI tiles, 30-day sparkline, top pages | |
| ![Product analytics](img/screen-analytics.png) | ![Product analytics, 1-bit](img/screen-analytics-1bit.png) |
| **Homelab**: hosts up/down, disk and CPU, last backup | |
| ![Homelab](img/screen-homelab.png) | ![Homelab, 1-bit](img/screen-homelab-1bit.png) |

The two columns are identical except for anti-aliased edges. That is the point: nothing in the design depends on gray.

## 1. Design system

![Design system](img/design-system.png)

[1-bit version](img/design-system-1bit.png)

### Direction

The look is a railway timetable: one typeface, tabular figures, heavy rules, and black blocks for the one thing that needs attention. It suits a display that refreshes rarely and is read at a glance from 1–2 m.

### Type

One family: **Inter** (SIL OFL), with `font-variant-numeric: tabular-nums` on every number so columns line up.

| Role | Size / line | Weight | Notes | TRMNL framework step |
|---|---|---|---|---|
| value-xl | 96 / 96 | 700, −0.02em | hero number, text headline at full size | value 96 |
| value-lg | 58 / 64 | 700, −0.02em | KPI values, half-size headlines | value 58 |
| value | 38 / 44 | 700, −0.02em | quadrant headlines, top stat | value 38 (base) |
| title | 26 / 32 | 700 | error titles, sub-heads | title 26 |
| body | 21 / 28 | 500 | list rows, events, one-liners | label 21, TRMNL21 |
| label | 16 / 20 | 700, caps, +0.06em | widget titles, tile labels, day headings | label 16, TRMNL16 |
| meta | 16 / 20 | 500 (600 for times) | source, "updated", dues, footnotes | label 16, TRMNL16 |

Rules:

- **Floor: 16 px, weight ≥ 500.** This was tested, not guessed. Inter 16/400 thresholds to 1-px stems that break up. At 500 and above the stems stay a solid 2 px.
- Every size is a step on the [TRMNL framework](https://github.com/usetrmnl/trmnl-framework) (MIT) value, label or title scale, so the framework's CSS can implement this design. Spacing is the one difference: this design uses a 4 px grid with 16 px padding, while the framework's default gap is 10 px, so the renderer overrides `--gap` or uses its own spacing. The framework's own pixel fonts (TRMNL12/16/21, NicoClean, BlockKie) are an option for ≤ 21 px text. See [open questions](#open-questions).
- Body and meta text never use italics or weights below 500.

### Spacing and slots

- 4 px base grid: 4 / 8 / 12 / 16 / 24 / 32.
- The screen is split into slots. These match the framework's mashup layouts (1Lx1R, 1Tx1B, 1Lx2R, 2x2):

| Slot | Outer | Content (16 px padding) | Body (under the header) | 28 px rows |
|---|---|---|---|---|
| full | 800 × 480 | 768 × 448 | 768 × 412 | 14 |
| half-v | 400 × 480 | 368 × 448 | 368 × 412 | 14 |
| half-h | 800 × 240 | 768 × 208 | 768 × 172 | 6 |
| quadrant | 400 × 240 | 368 × 208 | 368 × 172 | 6 |

- Every slot pads itself by 16 on all sides, so the gutter between two slots is 32 px of white. **No rules are drawn between slots**: the white gutter and each widget's header rule separate them.
- Header: a 20 px text row, a 6 px gap and a 2 px rule, so 28 px in total, plus an 8 px gap before the body.
- One body row is 28 px (21/28 text). Every row count below comes from this.

### Color roles

The panel has two colors today. A red (bwr) or yellow (bwy) panel later maps the same roles to color. Widgets ask for a **role**, never a color.

| Role | Meaning | bw (TRMNL OG) | bwr | bwy |
|---|---|---|---|---|
| ink | text, rules, marks | black | black | black |
| paper | background | white | white | white |
| accent | "look here": the current event, a bad delta, today's bar | solid black block, white text | red block, white text | yellow block, black text |
| alert | "something is wrong": overdue, down, over threshold, stale | black block + `!` + stripe pattern | red block + red stripe | black block + yellow/black caution stripe |

Accent and alert are only ever **fills** (a block behind text, or a stripe). They are never used as a text color on paper: colored text on e-ink is thin and low-contrast, and a block reads from across the room.

Tokens in Paper: `--color-ink`, `--color-paper`, `--color-accent`, `--color-on-accent`, `--color-alert`, `--color-on-alert`.

### Patterns and borders

Gray does not exist on this panel. Tone comes from 1-bit pattern tiles (`patterns/*.svg`, `shape-rendering="crispEdges"`, always `background-repeat: repeat` from `0 0`):

| Pattern | Tile | Ink | Used for |
|---|---|---|---|
| dot25 | 2 × 2 | 25% | lightest fill: heatmap level 1 |
| checker50 | 2 × 2 | 50% | history: past bars, sparkline area, heatmap level 2 |
| dot75 | 2 × 2 | 75% | heatmap level 3 |
| hatch | 4 × 4, 1 px diagonal | ~25% | targets and goal bands |
| stripe | 8 × 8, 4 px diagonal | 50% | **alert only**: the stale/error header band |

| Border | Used for |
|---|---|
| rule-1 (1 px) | table rows, metric rows |
| rule-2 (2 px) | the widget header rule |
| rule-4 (4 px) | bar-chart baselines, the high-priority bar on digest items |
| dash-2 (2 px dashed) | placeholder: no data yet (empty uses no border) |
| stripe-8 (8 px stripe band) | replaces the header rule when stale or erroring |

No radii, no shadows, no diagonals other than the stripe.

### Widget header

`TITLE ············· source · updated 15m ago`, then a 2 px rule.

- The title is in label style, left-aligned, ellipsized if too long. The meta is right-aligned and never wraps.
- If the meta doesn't fit, the renderer drops the word "updated" first ("todo-app · 5m ago"), then the source.
- **Stale or error**: the 2 px rule becomes an 8 px stripe band, still 28 px tall. The meta becomes `source` + an alert tag `! STALE · 9h ago` or `! ERROR · since 06:10`.

### Marks

| Mark | Meaning |
|---|---|
| 18 px open box, 2 px border | todo |
| solid box + strikethrough | done (done items sink to the bottom) |
| 12 px solid square | host up |
| `!` block + alert tag | host down, overdue, over threshold |
| ▲ / ▼ + value | delta; a bad delta is inverted (accent) |
| 4 px bar at the left of an item | high priority |
| inverted row | the event on now, or next |
| `+N more` in the last row | overflow |

## 2. Widget kinds

Each kind is shown at every size it supports. Slot frames are drawn on a gray sheet for the review only; the panel never shows that gray.

### text

Headline + body. Notes, a quote, the weather in words.

![text](img/widget-text.png)

[1-bit version](img/widget-text-1bit.png)

### list

Reminders and todos. Each item has a title, an optional due time and a done flag. Overdue items get the alert tag; done items sink to the bottom. The half-v and full sizes group items under headings.

![list](img/widget-list.png)

[1-bit version](img/widget-list-1bit.png)

### agenda

Calendar events by day. Each event has a start time, a title and an optional all-day flag. The event on now (or the next one) is the accent row; ended events drop off. The full size gives the current event a hero band.

![agenda](img/widget-agenda.png)

[1-bit version](img/widget-agenda-1bit.png)

### digest

Mail or news, summarised. Each item has a source, a sender, a one-liner, a time and a priority flag. The agent writes the one-liner, not the subject line. Half-v and full add counts.

![digest](img/widget-digest.png)

[1-bit version](img/widget-digest-1bit.png)

### metrics

KPI tiles. Each tile has a label, a value, a unit, a delta with its good direction, an optional threshold and an optional footnote. A bad delta is inverted; a crossed threshold gets the alert tag.

![metrics](img/widget-metrics.png)

[1-bit version](img/widget-metrics-1bit.png)

### chart

Four forms, all drawn as plain SVG with integer coordinates. **The newest point is always solid ink; history is a pattern.**

| Form | Designed sizes |
|---|---|
| sparkline (+ area, optional average line) | full, quadrant |
| bar (one bar per day) | half-h, quadrant |
| top-N table (rank, label, bar, value) | half-v, quadrant |
| calendar heatmap (5 levels: dot, 25/50/75%, solid) | half-h, quadrant |

![chart](img/widget-chart.png)

[1-bit version](img/widget-chart-1bit.png)

## 3. States

Every kind shares these states. They are shown at quadrant size, the tightest slot.

![States](img/states.png)

[1-bit version](img/states-1bit.png)

| State | Trigger | What it shows |
|---|---|---|
| stale | data is older than the widget's `stale_after` | Content stays. The header rule becomes the stripe band, with the meta `! STALE · 9h ago`. Height does not change. |
| empty | fresh data with zero items | A calm message in value style ("All clear.") and an optional `next` hint. No dashes, no alert: it is good news. |
| no data yet | the slot is configured but nothing was ever written | A dashed frame with "Waiting for first data", the widget key and kind, and the endpoint to write to. |
| error | the source or query failed | With earlier data: the earlier data stays, and the header shows `! ERROR · since 06:10` with the stripe band. With none: the error title plus one line of message, retries and next retry. |
| overflow: items | more items than rows | Show max − 1 items and a `+N more` row in the last slot. Sort first (alert, then due time, done last), then cut from the bottom. |
| overflow: text | text longer than its field | Cut at the last whole word that fits the **measured** width, add `…`. The write API returns a warning naming the field. |

## 4. Text limits

The table below is for the backend schemas. For each widget kind and size it gives the maximum items and the maximum characters per line.

How the numbers were derived:

- **Average character widths** were measured in Paper on a 62-character English sample sentence:

  | Style | Avg width per character |
  |---|---|
  | label 16/700 caps +0.06em | 10.05 px |
  | meta 16/500 | 7.27 px |
  | meta 16/600 | 7.35 px |
  | body 21/500 | 9.34 px |
  | title 26/700 | 11.39 px |
  | value 38/700 | 15.9 px |
  | value-lg 58/700 | 24.2 px |
  | value-xl 96/700 | ≈ 0.418 em (40 px) |
  | digits (bold, tabular) | ≈ 0.64 em |

- **10% safety margin**: limit = `floor(field width / (avg width × 1.1))`. A limit is the count that *always* fits. Ordinary prose usually fits a few characters more, and some mockup strings do.
- **Multi-line fields** give characters per line × lines, and a total of `floor(cpl × lines × 0.85)`. The 0.85 allows for space lost at word wraps.
- **Rows** = body height ÷ 28 (row heights differ for digest and metrics; noted below).
- Header limits apply to every kind.

**Enforcement (recommended):** the schema treats these as *soft* limits. A write over a limit is accepted, the text is truncated at a word boundary with `…`, and the response carries a `warnings[]` entry naming the field. The renderer then ellipsizes again by measured width. Only a generous *hard* cap (e.g. 500 characters for any string, 100 items for any list) rejects a write. See open question 6.

### All kinds: header

| Field | Style | quadrant 400×240 | half-h 800×240 | half-v 400×480 | full 800×480 |
|---|---|---|---|---|---|
| `title` | label caps | 16 | 40 | 16 | 40 |
| `source` | meta | 12 | 12 | 12 | 12 |

Narrow slots (368 px) fit a 16-character title next to a 12-character source with the meta shortened to "· 15m ago". The full "updated 15m ago" appears whenever it fits.

### text

| Field | quadrant | half-h | half-v | full |
|---|---|---|---|---|
| `headline` | 38 px: 21 × 2 lines (35) | 58 px: 28 × 1 line (28) | 58 px: 13 × 4 lines (44) | 96 px: 17 × 3 lines (43) |
| `body` | 21 px: 35 × 2 lines (59) | 21 px: 74 × 2 lines (125) | 21 px: 35 × 4 lines (119) | 26 px: 60 × 3 lines (153) |

Format: chars per line × lines (max total).

### list

| Field | quadrant | half-h | half-v | full |
|---|---|---|---|---|
| rows (items + group headings) | 6 | 12 (2 columns × 6) | 14 | 28 (2 columns × 14) |
| item `title` | 25 | 25 | 25 | 25 |
| group heading | — | — | 30 | 30 |
| `due` | server-formatted from a timestamp, ≤ 7 chars ("10:00", "Fri", "! Mon") | | | |

Columns are always 368 px wide, so the title limit is the same at every size. When there are more items than rows, the last row becomes `+N more`.

### agenda

| Field | quadrant | half-h | half-v | full |
|---|---|---|---|---|
| days shown | today | today + tomorrow | today + tomorrow | today + tomorrow |
| events | 6 | 5 per day (10) | 12 across both days | hero + 10 per day (20) |
| event `title` | 27 (23 on the now row) | 27 (23) | 27 (23) | 27; hero title 22 |
| time | server-formatted, `HH:MM` or "all day" | | | |

### digest

| Field | quadrant | half-h | half-v | full |
|---|---|---|---|---|
| items (48 px each, 8 px gap) | 3 | 3 | 6 | 7 |
| item `summary` (the one-liner) | 34 | 73 | 34 | 50 |
| item `source` tag | 8 caps | 8 | 8 | 8 |
| item `sender` | 24 | 40 | 24 | 40 |
| counts | — | — | 2 counts, labels ≤ 8 | 3 stats, labels ≤ 18 |
| time | server-formatted, ≤ 5 chars ("07:58", "Wed") | | | |

### metrics

| Field | quadrant | half-h | half-v | full |
|---|---|---|---|---|
| tiles | 2 | 3 | 4 rows (100 px each) | 6 (3 × 2) |
| `label` | 14 caps | 20 caps | 16 caps | 20 caps |
| `value` (58 px) | 4 chars | 6 chars | 4 chars | 6 chars |
| `unit` | 3 | 3 | 3 | 3 |
| delta text ("▲ 12% vs yesterday") | 18 | 28 | 18 | 28 |
| `footnote` | 20 | 28 | 20 | 28 |

A `value` counts digits, separators and suffixes. The server compacts larger numbers before rendering (12,900 → "12.9k", 1,240,000 → "1.2M").

### chart

| Field | quadrant | half-h | half-v | full |
|---|---|---|---|---|
| sparkline points | 7–60 | — | — | 7–90 |
| sparkline headline value | 7 chars at 38 px | — | — | 5 chars at 96 px |
| bars | 7 | 14 | — | — |
| bar x labels | 3 chars | 1 char | — | — |
| bar value labels | 4 chars | — (today only) | — | — |
| top-N rows | 5 | — | 12 | — |
| top-N `label` | 24 | — | 24 | — |
| top-N `value` | 5 chars | — | 5 chars | — |
| heatmap weeks | 26 | 53 | — | — |
| heatmap summary line | 30 | 60 | — | — |

The four chart forms only appear at their designed sizes. A config that puts a form in another slot is rejected at config load, not at render (see open question 7).

### States

| Field | narrow (368) | wide (768) |
|---|---|---|
| error title (26 px) | 29 | 61 |
| error message (21 px, 1 line) | 34 | 74 |
| empty message (38 px) | 21 | 43 |
| empty `next` hint (21 px, 2 lines) | 59 | 125 |

## 5. Rationale

- **Contrast over nuance.** The panel is read from across a room, refreshes slowly and has no gray. Every distinction uses one of four tools: weight, an inverted block, a pattern, or a rule. If it needs gray to read, it's redesigned.
- **Patterns are 1-bit by construction.** The 2 × 2 tiles are already black and white, so thresholding can't break them. The screenshots prove it: the 1-bit exports match the originals.
- **One family, tabular numbers.** Times, values and ranks line up without a table grid, which keeps rules for structure only.
- **16 px / weight 500 floor.** Measured: below this, stems go to 1 px and letters break up after thresholding.
- **Accent vs alert.** Accent means "look here" (now, today, a bad delta). Alert means "something is wrong" and always carries a `!`, so it reads without color. Both are fills, so a future red or yellow panel only swaps the fill.
- **Newest is solid, history is a pattern.** On a sparkline, bar chart or heatmap, the eye finds "today" first.
- **White gutters, no slot borders.** The 32 px gutter plus each header's rule separates widgets. Boxing them in would add ink without adding information.
- **Stale keeps its content.** Old data is often still right, so it stays, and the header says not to trust it. The height doesn't change, so the layout never jumps.
- **Placeholder is dashed; empty is calm.** "Nothing to show" is good news and shouldn't look like an error. "Nothing ever arrived" is a setup problem and looks unfinished on purpose.
- **`+N more` replaces the last row** rather than shrinking text, so row height and the limits table stay fixed.

## How the 1-bit check works

ImageMagick is not installed on the design machine, so the threshold uses **sharp 0.34.5 (libvips 8.17.3)** in `tools/threshold.js`:

1. Flatten onto white.
2. Convert to greyscale.
3. Pixels below 128 become black and the rest white.
4. Save as a 2-colour palette PNG.

A check confirmed every `*-1bit.png` holds only the values 0 and 255. This is harsher than the real pipeline (which can dither). If a design survives a hard threshold, it survives the panel.

```sh
# in any folder with sharp installed (npm i sharp@0.34)
node docs/design/tools/threshold.js docs/design/img/screen-morning.png docs/design/img/screen-morning-1bit.png 128
```

The chart drawings in `charts/` are generated by `tools/charts.js` from a fixed seed, so they are reproducible: `node docs/design/tools/charts.js docs/design/charts`. The heatmap PNGs are those SVGs rasterized by sharp at density 72, then thresholded. They are PNGs because Paper imports an SVG with hundreds of cells as hundreds of layers.

## Open questions

1. **"updated 2h ago" vs deterministic rendering.** A relative time changes the image every minute, which breaks "re-render only on change". Two options:
   - Coarse buckets ("just now", 5m, 15m, 30m, 1h, 2h, 3h, 6h, 12h, 1d, 2d…), re-rendering only when the bucket text changes (recommended).
   - An absolute time ("09:12").
2. **Inter vs TRMNL's pixel fonts for 16–21 px text.** The TRMNL12/16/21 fonts (OFL) are drawn for the panel's pixel grid and would be crisper than thresholded Inter at small sizes. The mockups use Inter because Paper could not load the pixel fonts without restarting the app. Worth an A/B on a real panel before the renderer is built.
3. **On a red (bwr) panel, should accent stay black,** so red always means "problem"? Proposed: yes. Accent is black on all panels, and only alert takes the color.
4. **12 h or 24 h time?** The mockups use 24 h. This should be a dashboard setting.
5. **Bad delta = accent, crossed threshold = alert.** Is that the right split, or should a bad delta past some size also become an alert?
6. **Soft or hard limits?** Recommended: accept, truncate and warn (soft). The alternative is rejecting writes over a limit, which is stricter and clearer for agents but loses data.
7. **Chart forms at undesigned sizes** (e.g. a bar chart at full, a sparkline at half-v). Design them now, or reject them at config load?
8. **Non-Latin text and emoji.** Inter covers Latin, Greek and Cyrillic. Do we need a CJK fallback, and should emoji be stripped or replaced?
9. **Full-size agenda on a quiet day** leaves white space at the bottom. Fill it with "later this week", or leave it calm?
