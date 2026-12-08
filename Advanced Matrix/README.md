# Matrix \u2014 Power BI custom visual

Row \u00d7 Column matrix with severity-driven animations, per-cell blink, smart search, outliers, row-max outline, new-cell dot, alerts side panel, theme-aware background.

## Build

```bash
npm install
pbiviz start      # dev server with live reload
pbiviz package    # produces .pbiviz
```

> Icon: `assets/icon.svg` is provided. Run the `create-pbi-icon` skill (or any SVG\u2192PNG rasterizer) to generate `assets/icon.png` before packaging.

## Data roles

| Role (field well) | Kind | Max | Purpose |
|---|---|---|---|
| Row | Grouping | 2 | Y-axis category (required). Only the first field is drawn |
| Column | Grouping | 1 | X-axis category (required) |
| Values | Grouping\|Measure | 6 | One sub-box per bound field; drives colour (required) |
| Alerts | Grouping\|Measure | 1 | Cell alert value; drives animation preset + colour |
| Alerts Description | Grouping\|Measure | 1 | Text shown in tooltip + alerts panel |
| New flag (0/1) | Measure | 1 | 1 = new-dot marker |
| Outlier flag | Grouping\|Measure | 1 | `"top"` \| `"bottom"` → corner marker (fallback: p10/p90 auto) |
| Animation | Grouping\|Measure | 1 | Per-cell animation name (wins over Alerts) |
| Animation speed (0-100) | Measure | 1 | Per-cell speed 0-100 |
| Tooltips | Measure | many | Native Power BI tooltip rows |
| Filter target columns | Grouping\|Measure | 6 | Columns paired with Values for cross-filter and drillthrough |

Compare mode (prior-value delta badge) and per-cell colour override are not in this version: there are no field wells for them and compare is hard-coded off in `visual.ts`.

## Animation priority

1. Per-cell `Animation style` + `Animation speed` fields (highest)
2. Severity format-pane preset (color + animation + speed)
3. Ambient shimmer (format-pane toggle + intensity slider)

Allowed animation names: `blink | pulse | bounce | shake | spin | breathe | colorshift | wobble | none`.

## Severity dictionary

Option B was chosen: the visual reads **distinct severity values observed in the current filtered data** and dynamically shows one row of color/animation/speed controls in the Severity format card. Severity-to-slot mapping is persisted (`severityCard.indexMap`) so colors don't shift when a value reappears next session.

To show ALL possible severity values even if not present in the data, bind the Severity measure to a DAX expression that references an unrelated dictionary table \u2014 the distinct values will appear when any data contains them.

## Toolbar (runtime) vs Format pane (defaults)

Every on-visual toggle uses the dual-control pattern: format pane = default, toolbar click = runtime override persisted under a separate `toolbar` object. User overrides survive page navigation; resetting the format pane clears them.

## Theme

- `themeMode: auto` \u2014 follow report background (`host.colorPalette.background`)
- `themeMode: dark` \u2014 force dark
- `themeMode: light` \u2014 force light

Text/border/muted tokens recompute from background luminance.
