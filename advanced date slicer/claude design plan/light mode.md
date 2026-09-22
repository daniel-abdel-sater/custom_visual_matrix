* ─────────────────────────────────────────────────────────────────
   Date Range Slicer — Light Mode color tokens
   Drop these into :root (or a [data-theme="light"] scope).
   No granularity-picker tokens included.
   ───────────────────────────────────────────────────────────────── */

:root {
  /* ── Surface ─────────────────────────────────────────────────── */
  --bg:                #F6F7FB;                  /* page background        */
  --surface:           #FFFFFF;                  /* slicer shell           */
  --hairline:          rgba(15, 20, 40, 0.08);   /* 1px borders / dividers */
  --shell-shadow-1:    rgba(15, 20, 40, 0.04);   /* soft base shadow       */
  --shell-shadow-2:    rgba(15, 20, 40, 0.06);   /* lift shadow            */

  /* ── Track ───────────────────────────────────────────────────── */
  --track-top:         #EEF2FB;                  /* gradient stop · top    */
  --track-bot:         #E3EAF7;                  /* gradient stop · bottom */
  --track-edge:        rgba(60, 90, 160, 0.12);  /* track inner border     */
  --track-inset:       rgba(60, 90, 160, 0.10);  /* track inner shadow     */

  /* ── Ink (type) ──────────────────────────────────────────────── */
  --ink-100:           #0D1330;                  /* primary text           */
  --ink-70:            #3D445A;                  /* secondary text         */
  --ink-50:            #6B7388;                  /* muted / labels         */
  --ink-30:            #A3A9BD;                  /* disabled               */

  /* ── Brand blue ramp ─────────────────────────────────────────── */
  --blue-100:          #EAF0FF;                  /* lift / tint            */
  --blue-300:          #8AA4FF;                  /* hover wash             */
  --blue-400:          #5A7DFF;                  /* fill gradient · light  */
  --blue-500:          #3A5FE6;                  /* CORE · selection       */
  --blue-600:          #2A4AD0;                  /* press / focus deep     */
  --blue-glow:         rgba(58, 95, 230, 0.35);  /* selection glow         */

  /* ── Selection fill (active range) ───────────────────────────── */
  --fill-grad:         linear-gradient(
                         90deg,
                         var(--blue-400) 0%,
                         var(--blue-500) 50%,
                         var(--blue-400) 100%
                       );
  --fill-glow-shadow:  0 0 14px var(--blue-glow),
                       0 0 2px rgba(58, 95, 230, 0.60);

  /* ── Thumb ───────────────────────────────────────────────────── */
  --thumb-fill:        #FFFFFF;
  --thumb-ring:        #4A6FE0;                  /* default ring           */
  --thumb-ring-focus:  #3A5FE6;                  /* focus ring             */
  --thumb-shadow:      rgba(50, 80, 180, 0.22);  /* drop shadow            */
  --thumb-shadow-soft: rgba(50, 80, 180, 0.12);  /* contact shadow         */
  --thumb-focus-halo:  rgba(58, 95, 230, 0.18);  /* outer focus halo       */

  --thumb-shadow-default:
    0 0 0 1.5px var(--thumb-ring),
    0 4px 12px var(--thumb-shadow),
    0 1px 2px  var(--thumb-shadow-soft);
  --thumb-shadow-focus:
    0 0 0 2px   var(--thumb-ring-focus),
    0 0 0 6px   var(--thumb-focus-halo),
    0 6px 16px  rgba(50, 80, 180, 0.28);

  /* ── Ticks ───────────────────────────────────────────────────── */
  --tick-minor:        rgba(60, 70, 95, 0.18);
  --tick-major:        rgba(40, 60, 140, 0.55);

  /* ── Tooltip / value chip ────────────────────────────────────── */
  --chip-bg:           #0D1330;
  --chip-text:         #EEF2FF;
  --chip-border:       rgba(58, 95, 230, 0.55);
  --chip-shadow:       0 6px 16px rgba(15, 20, 40, 0.18),
                       0 0 0 1px  rgba(15, 20, 40, 0.04);
}


/* ─────────────────────────────────────────────────────────────────
   Suggested element-level usage
   ───────────────────────────────────────────────────────────────── */

.slicer-shell {
  background: var(--surface);
  border: 1px solid var(--hairline);
  box-shadow:
    0 1px 2px  var(--shell-shadow-1),
    0 12px 32px var(--shell-shadow-2);
  color: var(--ink-100);
}

.slicer-track {
  background: linear-gradient(180deg, var(--track-top), var(--track-bot));
  box-shadow:
    inset 0 1px 2px var(--track-inset),
    inset 0 0 0 1px var(--track-edge);
}

.slicer-fill {
  background: var(--fill-grad);
  box-shadow: var(--fill-glow-shadow);
}

.slicer-thumb               { background: var(--thumb-fill); box-shadow: var(--thumb-shadow-default); }
.slicer-thumb:focus-visible { box-shadow: var(--thumb-shadow-focus); outline: none; }

.slicer-tick--minor { background: var(--tick-minor); }
.slicer-tick--major { background: var(--tick-major); }

.slicer-tooltip {
  background: var(--chip-bg);
  color:      var(--chip-text);
  border:     1px solid var(--chip-border);
  box-shadow: var(--chip-shadow);
}

/* Type roles */
.slicer-label   { color: var(--ink-50); }
.slicer-readout { color: var(--ink-100); }
.slicer-axis    { color: var(--ink-50); }
.slicer-muted   { color: var(--ink-30); }
