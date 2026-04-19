# Heatmap Visual \u2014 Power BI custom visual

Row \u00d7 Column heatmap with severity-driven animations, per-cell blink, smart search, outliers, row-max outline, new-cell dot, alerts side panel, theme-aware background.

## Build

```bash
npm install
pbiviz start      # dev server with live reload
pbiviz package    # produces .pbiviz
```

> Icon: `assets/icon.svg` is provided. Run the `create-pbi-icon` skill (or any SVG\u2192PNG rasterizer) to generate `assets/icon.png` before packaging.

## Data roles

| Role | Kind | Max | Purpose |
|---|---|---|---|
| Row | Grouping | 1 | Y-axis category (required) |
| Column | Grouping | 1 | X-axis category (required) |
| Value | Measure | 1 | Cell magnitude \u2192 drives color (required) |
| Severity | Grouping\|Measure | 1 | Cell severity; drives animation preset + color |
| Alert reason | Grouping\|Measure | 1 | Text shown in tooltip + side panel |
| New flag | Measure | 1 | 0/1 flag \u2192 green dot |
| Outlier flag | Grouping\|Measure | 1 | `"top"` \| `"bottom"` \u2192 corner marker (fallback: p10/p90 auto) |
| Prior value | Measure | 1 | Enables Compare mode delta badge |
| Color override | Grouping\|Measure | 1 | Per-cell hex override |
| Animation style | Grouping\|Measure | 1 | Per-cell animation name (wins over severity) |
| Animation speed | Measure | 1 | Per-cell speed 0-100 |
| Search fields | Grouping | many | Additional columns to search across |
| Tooltips | Measure | many | Native Power BI tooltip rows |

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
