# Wheel Date Picker — Component Spec

A compact 3-pill date picker (Year · Month · Day) for use inside slicer popovers.
Each pill supports **three input modes simultaneously**:

1. **Scroll wheel** — step ±1 (Shift = ±5)
2. **Click + vertical drag** — continuous spin
3. **Click → type** — direct keyboard entry

Adjacent values flash as ghosts above/below the active row while spinning, so the user can see what they're moving past without the pill growing taller.

---

## Anatomy

```
┌─────── popover (white / ink-900) ────────────────────────┐
│  HEADER: "EDIT END DATE"           hint: scroll·drag·type │
│  ─────────────────────────────────────────────────────── │
│  ┌──────────┐  ┌──────────────────┐  ┌──────────┐        │
│  │   2026   │  │    SEPTEMBER     │  │    07    │  pills │
│  └──────────┘  └──────────────────┘  └──────────┘        │
│  ─────────────────────────────────────────────────────── │
│  ↑↓ nudge · ⇧+wheel ×5            [ Today ] [ Apply ]    │
└──────────────────────────────────────────────────────────┘
```

| Element | Role |
|---|---|
| **Popover** | Floating container, anchored to the chip that opened it (12 px below; 7 px square notch arrow on top edge). |
| **Pill** | Single-row, fixed height (56 px), rounded 14 px. Three pills in a CSS grid `1fr 1.4fr 1fr` (month is wider for full month names). |
| **Display** | The visible value, centered. `contenteditable` so it doubles as the text input — no separate `<input>`. |
| **Ghost (prev/next)** | Same typography as display, dimmed. Translated +/-56 px outside the pill. Briefly opacity 1 while spinning, fade 0 after 700 ms. |
| **Chevrons** | 10×6 SVG, vertical pair on right edge. Hidden by default, fade to 55 % on hover/focus. Pure affordance hint — not interactive. |

---

## Light mode tokens

```css
/* Popover */
--popover-bg:        #ffffff;
--popover-border:    rgba(15, 20, 40, 0.08);          /* hairline */
--popover-shadow:    0 1px 2px rgba(15,20,40,.04),
                     0 24px 48px rgba(15,20,40,.18);
--popover-divider:   rgba(15, 20, 40, 0.08);

/* Pill */
--pill-bg-top:       #eef2fb;                          /* same as slicer track top */
--pill-bg-bot:       #e3eaf7;                          /* same as slicer track bot */
--pill-border:       rgba(58, 95, 230, 0.25);
--pill-border-hover: rgba(58, 95, 230, 0.50);
--pill-border-focus: #3a5fe6;                          /* brand blue */
--pill-focus-ring:   0 0 0 3px rgba(58, 95, 230, 0.18);

/* Display text */
--display-color:     #0d1330;                          /* ink-100 */
--display-invalid:   #c0392b;                          /* flash on bad input */
--display-caret:     #3a5fe6;

/* Ghost (adjacent values) */
--ghost-color:       rgba(13, 19, 48, 0.28);

/* Chevrons */
--chev-color:        #6b7388;                          /* ink-50 */
--chev-opacity-hi:   0.55;

/* Buttons */
--btn-ghost-bg:      #ffffff;
--btn-ghost-border:  rgba(15, 20, 40, 0.08);
--btn-ghost-text:    #6b7388;
--btn-primary-bg:    #3a5fe6;
--btn-primary-bg-hover: #2a4ad0;
--btn-primary-text:  #ffffff;
--btn-primary-shadow: 0 4px 12px rgba(58,95,230,.28),
                      0 0 0 1px rgba(40,60,160,.2);

/* Hint kbd chips */
--kbd-bg:            #f0f2f7;
--kbd-border:        rgba(15, 20, 40, 0.08);
--kbd-text:          #3d445a;
```

---

## Dark mode tokens

```css
/* Popover */
--popover-bg:        #0e1219;                          /* deepest surface */
--popover-border:    rgba(255, 255, 255, 0.06);
--popover-shadow:    0 1px 2px rgba(0,0,0,.5),
                     0 24px 48px rgba(0,0,0,.55);
--popover-divider:   rgba(255, 255, 255, 0.06);

/* Pill */
--pill-bg-top:       #131a26;
--pill-bg-bot:       #0c1220;
--pill-border:       rgba(120, 170, 255, 0.22);
--pill-border-hover: rgba(140, 180, 255, 0.45);
--pill-border-focus: #5a7dff;                          /* brand blue (dark) */
--pill-focus-ring:   0 0 0 3px rgba(80, 140, 255, 0.20);

/* Display text */
--display-color:     #eaf1ff;                          /* ink-100 dark */
--display-invalid:   #ff7a6c;
--display-caret:     #8caaff;

/* Ghost */
--ghost-color:       rgba(190, 200, 220, 0.28);

/* Chevrons */
--chev-color:        rgba(190, 200, 220, 0.55);
--chev-opacity-hi:   0.65;

/* Buttons */
--btn-ghost-bg:      #131a26;
--btn-ghost-border:  rgba(255, 255, 255, 0.06);
--btn-ghost-text:    rgba(190, 200, 220, 0.65);
--btn-primary-bg:    #3a5fe6;
--btn-primary-bg-hover: #5a7dff;
--btn-primary-text:  #ffffff;
--btn-primary-shadow: 0 4px 14px rgba(58,95,230,.45),
                      0 0 0 1px rgba(120,170,255,.30);

/* Hint kbd chips */
--kbd-bg:            #131a26;
--kbd-border:        rgba(255, 255, 255, 0.06);
--kbd-text:          rgba(190, 200, 220, 0.75);
```

---

## Typography

| Role | Family | Size / weight | Letter-spacing | Tabular nums |
|---|---|---|---|---|
| Display value | JetBrains Mono | 18 px / 600 | 0.04 em | yes |
| Ghost prev/next | JetBrains Mono | 14 px / 400 | 0.04 em | yes |
| Section labels (header, hints) | JetBrains Mono | 11 px / 500 | 0.18 em (uppercase) | — |
| Buttons | JetBrains Mono | 11 px / 600 | 0.14 em (uppercase) | — |

Always use `font-variant-numeric: tabular-nums` on numeric pills so the day digits don't shift width while spinning.

---

## Geometry

```
Popover
  width:        min(520px, 96vw)
  border-radius: 18 px
  padding:       18 px
  notch arrow:   12 × 12 px square, 45° rotated, –7 px from top edge

Pill
  height:        56 px
  border-radius: 14 px
  border:        1 px
  grid columns:  1fr  1.4fr  1fr   (year · month · day)
  gap:           10 px

Display
  font-size:     18 px
  inset padding: 0 14 px

Ghost
  height:        56 px (same as pill)
  offset:        ±56 px from center (one full pill above + below)
  fade duration: 700 ms after last input

Chevrons
  size:          10 × 6 px each
  spacing:       2 px between
  position:      right 8 px, vertically centered
```

---

## Interaction reference

### Wheel
- `wheel` event → accumulate `deltaY`; once `|accum| >= 14`, step ±1 (Shift = ±5) and reset.
- Auto-reset accumulator after 120 ms idle.
- Suppress while user is typing in the same pill (display has focus).

### Drag
- `pointerdown` on pill (not on focused display) → start drag.
- During `pointermove`: every 18 px of vertical travel = 1 step. Track the last step count to emit only deltas (no double-stepping).
- Direction: dragging **down** = previous values (lower numbers); dragging **up** = next values. Mirrors the visual ghost above/below.

### Type
- Click anywhere on pill while not dragging → focus the display.
- On focus, **select all** so the user can overwrite immediately.
- Commit on `Enter` or `blur`; revert on `Escape`.
- Parse rules:
  - **Year**: integer 1900–2099.
  - **Day**: integer 1 — `daysIn(month, year)`.
  - **Month**: full name ("DECEMBER"), 3-letter ("DEC"), or 1–12.
- Invalid input: flash `--display-invalid` for 600 ms, then revert to last valid.

### Keyboard (pill focused, not editing)
- `↑` / `↓` — step ∓1 / ±1 (Shift = ×5).
- `Home` / `End` — jump to range ends (year only — for month/day, no-op or omit).
- `Tab` — move focus to next pill.

### Day auto-clamping
Whenever month or year changes, recompute `max = daysIn(month, year)` and clamp `day` to that max. Never error — silently fix.

---

## States

| State | Pill border | Pill shadow | Cursor |
|---|---|---|---|
| Idle | `--pill-border` | none | `ns-resize` |
| Hover | `--pill-border-hover` | none | `ns-resize` |
| Focus (typing) | `--pill-border-focus` | `--pill-focus-ring` | `text` |
| Spinning | `--pill-border-hover` | none | `ns-resize` + ghosts visible |

---

## Accessibility

- Each pill is a `role="spinbutton"` with `aria-valuemin`, `aria-valuemax`, `aria-valuenow`, `aria-valuetext` (e.g. "September").
- Live-region announce on every commit: "End date: September 7, 2026."
- Honor `prefers-reduced-motion`: skip ghost fade-in/out, snap value changes instantly.
- Focus ring is visible (3 px outer ring at 18 % opacity) — never rely on border color alone.
- All interactive zones at least 44 × 44 px; the 56 px pill height satisfies this.

---

## Composition with the slicer

The picker is meant to drop in as a **popover anchored to the editable date chip** in the slicer header (pattern 03 from the precision-patterns deck). Behavior:

- Chip click → popover opens, pill values pre-filled with chip's current date.
- Apply → write back to chip + slicer thumb position.
- Today → snap all three pills to system date.
- Outside click or Esc → dismiss without applying (revert to last applied date).

When picking the **end** date, the popover should refuse values earlier than the **start** date (clamp + flash invalid). Same in reverse for start date.
