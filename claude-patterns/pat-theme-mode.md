## §7.9 Multi-Theme Mode (Dark / Light / Transparent)
[date: 2026-05-14] [scope: PBI]

**Context**: A PBI visual needs a 3-way theme selector in the format pane: Dark (dark gradient bg), Light (light gradient bg), Transparent (no backgrounds — blends into the report canvas). All three modes allow the user to override any background via color pickers.

---

### Settings declaration (`settings.ts`)

Replace `darkMode: ToggleSwitch` with a 3-way `ItemDropdown`:

```typescript
themeMode = new formattingSettings.ItemDropdown({
    name: "themeMode",
    displayName: "Theme",
    description: "Dark: dark background. Light: light background. Transparent: no backgrounds — blends into the report canvas.",
    value: { value: "dark", displayName: "Dark" },
    items: [
        { value: "dark",        displayName: "Dark" },
        { value: "light",       displayName: "Light" },
        { value: "transparent", displayName: "Transparent" },
    ]
});
```

Capability (`capabilities.json`): `"themeMode": { "type": { "text": true } }`.

`themeMode` is a STATIC dropdown — items fixed at build time, not computed from data. The formattingSettings service binds it correctly for both live changes and page reloads. No §11.0c override needed.

---

### `applySettings()` — background variables per mode

Background CSS variables (`--ov-bg`, `--ov-card`, `--ov-toolbar`, `--ov-pill`) are handled differently for transparent mode vs dark/light:

```typescript
const _isTransparent = (s.general.themeMode.value?.value ?? "dark") === "transparent";

// In transparent mode: ALWAYS remove background variables so the CSS
// `transparent` fallback fires unconditionally.  Stale values from a
// previous dark/light session stored in metadata.objects would otherwise
// override the fallback even when the user never explicitly set a color
// while in transparent mode.  Border + text pickers still honored everywhere.
if (_isTransparent) {
    root.style.removeProperty("--ov-bg");
    root.style.removeProperty("--ov-card");
    root.style.removeProperty("--ov-toolbar");
    root.style.removeProperty("--ov-pill");
} else {
    setOrClear("--ov-bg",      s.colors.bgColor.value?.value ?? "");
    setOrClear("--ov-card",    s.colors.cardBgColor.value?.value ?? "");
    setOrClear("--ov-toolbar", s.colors.toolbarBgColor.value?.value ?? "");
    setOrClear("--ov-pill",    s.colors.pillBgColor.value?.value ?? "");
}
// Border + text — honored in all modes
setOrClear("--ov-card-border",    s.colors.cardBorderColor.value?.value ?? "");
setOrClear("--ov-toolbar-border", s.colors.toolbarBorderColor.value?.value ?? "");
```

**Why transparent mode force-clears backgrounds**: `populateFormattingSettingsModel` reads persisted `metadata.objects` values. If the user had set a dark background color while in dark mode (or if the PBI theme auto-populated those pickers), those non-empty values persist when the user switches to transparent. The CSS `var(--ov-card, transparent)` fallback only fires when the variable is NOT set — a persisted dark color overrides it silently. Force-clearing removes this cross-theme pollution.

**Anti-patterns** (do NOT do these):
```typescript
// WRONG A — setProperty("transparent") blocks the CSS fallback and the
//   same removal is needed, but now you've added a redundant property.
root.style.setProperty("--ov-card", "transparent");

// WRONG B — unified setOrClear without mode check — stale dark values
//   from metadata.objects bleed into transparent mode.
setOrClear("--ov-card", s.colors.cardBgColor.value?.value ?? "");

// WRONG C — !important in LESS — blocks color picker overrides for dark/light.
background: transparent !important;
```

---

### LESS structure — three mode blocks

Each mode block uses `var(--ov-*, fallback)`. The fallback is the mode's default appearance. Color pickers write to the CSS variable and override the fallback:

```less
.mg-root.mg-dark {
    background: var(--ov-bg, linear-gradient(135deg, #0f1923, #1a202c));
    .mg-card    { background: var(--ov-card, rgba(26,32,44,0.85)); }
    .mg-toolbar { background: var(--ov-toolbar, rgba(26,32,44,0.7)); }
    .mg-pill    { background: var(--ov-pill, rgba(26,32,44,0.6)); }
}

.mg-root.mg-light {
    background: var(--ov-bg, linear-gradient(135deg, #f0f4f8, #e8edf4));
    .mg-card    { background: var(--ov-card, rgba(255,255,255,0.9)); }
    .mg-toolbar { background: var(--ov-toolbar, rgba(241,245,249,0.8)); }
    .mg-pill    { background: var(--ov-pill, rgba(255,255,255,0.8)); }
}

.mg-root.mg-transparent {
    /* Fallback is transparent — no !important needed.
       Color picker overrides the fallback just like dark/light modes. */
    background: var(--ov-bg, transparent);
    .mg-card    { background: var(--ov-card, transparent); }
    .mg-toolbar { background: var(--ov-toolbar, transparent); }
    .mg-pill    { background: var(--ov-pill, transparent); }
}
```

**Critical**: transparent mode uses `var(--ov-*, transparent)` — NOT `background: transparent !important`. The `!important` blocks color picker overrides. Without `!important`, the CSS variable value wins over the fallback when the user picks a color.

---

### CSS class toggle placement (§P33)

The class toggle (`mg-dark` / `mg-light` / `mg-transparent`) MUST run before the hash gate, not inside the fast-path branch. See §P33 for the full rule.

```typescript
// BEFORE if (dataHash === this._dataHash) { ... }
const _theme = this.formattingSettings.general.themeMode.value?.value ?? "dark";
this.container.classList.toggle("mg-dark",        _theme === "dark");
this.container.classList.toggle("mg-light",       _theme === "light");
this.container.classList.toggle("mg-transparent", _theme === "transparent");
```

---

### `isDark` convention for SVG / component colors

Many SVG and component colors depend on whether the visual is in "dark" context:

```typescript
const _theme = s.general.themeMode.value?.value ?? "dark";
const isDark  = _theme !== "light";  // transparent maps to dark palette
```

Transparent mode uses dark-palette text/border colors since the report canvas behind it is typically dark or neutral.

---

### Source

Chart Multiplier visual, 2026-05-14 / 2026-05-18. Four rounds of debugging:
1. Theme changes required page switch → CSS class toggle was inside fast-path branch; moved before hash gate (§P33).
2. Live update still broken for dark/light → §11.0c override was overwriting service's correctly-bound value with stale metadata. Fix: remove override entirely for static dropdowns.
3. Transparent broken → `background: transparent !important` blocked color picker overrides. Fix: `var(--ov-*, transparent)` without `!important`.
4. Transparent showed dark backgrounds (stale values) → `populateFormattingSettingsModel` returned a persisted dark value from a previous dark-mode session; `setOrClear` set the variable, overriding the CSS fallback. Fix: force-remove background variables in transparent mode instead of using `setOrClear`.

---

### Migrating an existing `darkMode` bool to `themeMode` (added 2026-12-05, Beeswarm Chart 1.3.0.0)

Reports saved before the switch only hold `general.darkMode` (true / false). To keep them on their theme:

1. **Keep `darkMode` declared in `capabilities.json`** (drop only its format-pane slice). If the property disappears from capabilities, Power BI stops passing the saved value.
2. **Resolve from `dv.metadata.objects`, not the populated model**: the dropdown's default ("dark") is indistinguishable from "never saved".
   ```typescript
   function resolveThemeMode(dv: DataView | undefined): ThemeMode {
       const g = (dv?.metadata?.objects as any)?.general;
       if (THEME_ITEMS.some(i => i.value === g?.themeMode)) return g.themeMode;   // saved choice wins
       return g?.darkMode === false ? "light" : "dark";                           // legacy bool
   }
   ```
   The `some()` check also absorbs report-theme wildcard junk (§3.9).
3. **Write the resolved item back into the dropdown** after populate (`settings.general.themeMode.value = THEME_ITEMS.find(...)`) so the pane shows the effective theme. Display only: the persisted value changes only when the user picks one.
4. **No colour pickers for backgrounds?** Then transparent mode is just CSS: `.root.dark.transparent { --bg: transparent; --panel: transparent; --lane-alt: transparent; }` with every surface reading those vars. Hover states that used `var(--bg)` need a translucent value instead (`rgba(255,255,255,0.06)`), or they vanish. Lock overlays, tooltips and menus keep their own opaque fills.

