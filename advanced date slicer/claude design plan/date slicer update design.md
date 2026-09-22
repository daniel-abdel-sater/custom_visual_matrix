# Histogram-bar Date Slider — Implementation Spec

A horizontal date-range slider where each bar represents a bucketed measure value across the visible time window. The slider doubles as a navigation control AND a preview of the data — users instinctively drag toward the spike.

---

## 01 · Anatomy

| Part | Purpose |
|---|---|
| **Track** | The full available time domain (e.g. 4 years). Fixed width, fixed scale. Always visible. |
| **Bars** | One per *bucket* across the track. Height = bucket's measure value, normalized to the largest bucket in the visible domain. |
| **Selection band** | Translucent fill spanning the active range. Same accent as the bars-in-window state. |
| **Handles (×2)** | Drag start/end. 2px stems with knobs at top and bottom for a recognizable affordance even at small sizes. |
| **Year ticks** | Small marks under the baseline at Jan 1 of each visible year. Provide context without crowding. |
| **Read-out** | From / To labels and a primary "N days selected" stat. Optional: aggregated measure for the selection. |

---

## 02 · Bar height — the measure

Bars are **not decorative**. Each bar's height encodes a single scalar from the underlying dataset.

### Pick one measure per slider

The slider sits inside a dashboard with one or many measures. Choose *one* to drive bar height — typically the same measure the dashboard's primary chart is showing, OR a fixed "activity" proxy (e.g. `count(events)`) so the slider stays stable while the user changes the active analysis measure.

**Option A — Active measure**
Bars track whatever the dashboard is currently analyzing (revenue, sessions, errors). Most informative, but bars rescale every time the user switches measures, which can be disorienting.

**Option B — Stable activity proxy** *(recommended default)*
Bars always show `count(rows)` or `count(events)`. Spikes mean "lots happened here", regardless of the analysis. Predictable, cheap to query, rarely misleading.

### Bucketing

- **Bucket count:** ~60 bars total. Enough to see shape; few enough that each bar is at least 4–6px wide.
- **Bucket width:** derived from total domain ÷ 60. For 4 years that's ~24 days/bucket; for 90 days that's ~1.5 days/bucket.
- **Aggregation:** `SUM` for additive measures (revenue, count); `AVG` for rates (CTR, latency). Caller specifies.
- **Empty buckets:** render as 1–2px stub bars in the dim color, so they remain clickable and the rhythm of the timeline is preserved.

### Normalization

- Find the max bucket value across the full domain. Each bar's height = `(value / max) × trackHeight`.
- **Min visible height:** 12% — even tiny non-zero buckets show a sliver, so users can tell empty from low.
- **Outlier cap:** optional. Cap heights at the 95th percentile so one massive day doesn't flatten everything else.
- Recompute on domain change, NOT on selection change. Selection only changes which bars are *lit*, never their height.

```js
// Pseudocode — bucketize a dataset into N bars across [minD, maxD]
function bucketize(rows, minD, maxD, n = 60, agg = 'sum') {
  const totalDays = daysBetween(minD, maxD);
  const bucketDays = totalDays / n;
  const buckets = Array(n).fill(0);
  const counts  = Array(n).fill(0);
  for (const r of rows) {
    const i = Math.floor(daysBetween(minD, r.date) / bucketDays);
    if (i < 0 || i >= n) continue;
    buckets[i] += r.value;
    counts[i]  += 1;
  }
  if (agg === 'avg') {
    for (let i = 0; i < n; i++) buckets[i] = counts[i] ? buckets[i] / counts[i] : 0;
  }
  const max = Math.max(...buckets, 1);
  return buckets.map(v => Math.max(0.12, v / max));
}
```

---

## 03 · Interaction

| Gesture | Effect |
|---|---|
| **Drag handle** | Move that endpoint. Snap to bucket boundary OR to day, depending on `granularity` prop. |
| **Drag inside band** | Translate the entire window. Length stays fixed; cursor changes to `grab`. |
| **Click on bar (outside band)** | Extend the nearer endpoint to that bucket. Faster than dragging when target is far. |
| **Hover bar** | Tooltip: `{bucket label} · {measure value}`. Bar lifts to full opacity. |
| **Keyboard** | Tab to handle → ←/→ to move 1 day, Shift+←/→ to move 7. Home/End jump to track edges. |
| **Double-click handle** | Reset that endpoint to today (right) or domain start (left). |

> **Constraint:** handles cannot cross. When the dragged handle reaches the other, they "stick" — releasing creates a 1-day range, not an inverted one.

---

## 04 · States & colors

| Token | Hex / value | Used for |
|---|---|---|
| `--accent-glow` | `#6da2ff` | Bars in selection · handle stem · knobs |
| `rgba(120,150,220,0.18)` | — | Bars out of selection |
| `--accent-soft` | `rgba(91,141,239,0.16)` | Selection band fill |
| `--accent-strong` | `rgba(91,141,239,0.55)` | Band border |
| `--line-2` | `rgba(120,150,220,0.18)` | Baseline · tick marks |

**State behavior:**

- **Idle:** bars in dim color, full opacity. Selection band visible. Handles at rest.
- **Hover handle:** stem widens 2px → 3px, knobs grow 8px → 10px, glow intensifies (24px blur).
- **Dragging:** cursor changes globally to `ew-resize`; bars-in-window crossfade live; tooltip pinned to handle showing exact date + bucket value.
- **Disabled / loading:** bars at 50% opacity, dimmed band, handles non-interactive. Optional shimmer across the bar row.
- **Empty data:** render the track and ticks but no bars; show "No data in this range" centered. Slider still works.

---

## 05 · Sizing

| Property | Value |
|---|---|
| Track height | `56–64px`. 56 if read-out is below; 64 if standalone. |
| Bar gap | `1px` between bars. With 60 bars in a 700px track that's ~10.5px per bar. |
| Bar min height | `12%` of bar-row height. Stub for empty buckets. |
| Handle hit area | `14px wide` centered on the stem. Stem itself is 2px — the rest is invisible padding. |
| Knob size | `8px` circle. Up by 25% on hover. |
| Tick label | `9px monospace`, ink-3 (34% opacity). Year only. |
| Min slider width | `320px`. Below that, fall back to the dual-input variant. |

---

## 06 · Component contract

```ts
type SparklineSliderProps = {
  // Domain
  domain: [Date, Date];        // e.g. [Jan 1 2023, Dec 31 2026]

  // Selection (controlled)
  value: [Date, Date];
  onChange: (next: [Date, Date]) => void;

  // Bar data
  buckets: { date: Date; value: number }[];  // raw — component bucketizes
  measureLabel?: string;                     // "Revenue", "Events"
  aggregate?: 'sum' | 'avg';                 // default 'sum'
  bucketCount?: number;                      // default 60

  // UX
  granularity?: 'day' | 'week' | 'bucket';
  loading?: boolean;
  formatTooltip?: (b: Bucket) => string;
};
```

---

## 07 · Performance

- **Bucketing is O(rows).** Memoize on `(rows, domain, bucketCount, aggregate)`; rerun only when those change.
- **Don't rerender bars on drag.** Selection state should toggle a CSS class on each bar (or update a single CSS variable for the band edges). Keep the bar list mounted.
- **Throttle drag** to `requestAnimationFrame`. Pointer events fire faster than the screen refresh.
- **Server-side bucketing** for >100k rows. Ship pre-bucketed data; client never sees raw rows.

---

## 08 · Accessibility

- Each handle is a `role="slider"` with `aria-valuemin`, `aria-valuemax`, `aria-valuenow` (ISO date), `aria-valuetext` (human-readable).
- Whole component wraps in `role="group"` with `aria-label="Date range"`.
- Bars are `aria-hidden` — they're decoration on top of the slider semantics. Provide a separate visually-hidden table for screen-reader users to scan the data.
- Color is never the only signal: handles have shape, the band has a border, the selected bars are also brighter (luminance contrast ≥ 3:1 against dim bars).
