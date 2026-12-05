# Smart Search — Project Knowledge

> Patterns folder: see claude-patterns/

## Quick Reference
- Stack: TypeScript + pbiviz, `powerbi-visuals-api` 5.11.0, `powerbi-visuals-utils-formattingmodel` 6.0.4, LESS, fuse.js. Table dataView (one row per Search Fields combination).
- Build: `npx pbiviz package` (uses local devDependency `powerbi-visuals-tools` ^7.2.1 → `dist/*.pbiviz`). The `pwsh` certificate error is harmless. Tools 5.4.0 can't read the flat `eslint.config.mjs`; stay on 7.x.
- Type check: run `npx tsc --noEmit -p . --skipLibCheck`. Plain `tsc` fails inside `node_modules/@types/node` (v26, pulled in by powerbi-visuals-tools) under TS 5.5.4; `src/` itself has 0 errors.
- Page blanking: `applyNoMatchFilter(value)` + `jsonFilterValue` track which hidden value filters the page (`NO_MATCH_SENTINEL` or `IMPLICIT_SELECTION` for Require Selection). All "nothing selected" paths go through `clearAllFilters()`.
- Lint baseline: 4 pre-existing eslint errors in `src/visual.ts` (http `$schema` URL, one `innerHTML`, missing `no-unused-expressions` rule definition). Compare against this count, don't expect zero.
- Selection = chips. Every path that adds a chip (Enter, paste, suggestion click) must call `enforceSingleSelect()`; format-pane Single select trims to the newest chip.
- Text-typed settings (`searchSettings.defaultMode`, `pro.licenseKey`) are read from `dv.metadata.objects`, not formattingSettings (parent §11.0c).
- Pro reject pass in `update()` persists with `merge`, never `replace` (replace wipes `licenseKey`).
- Owner backdoor key lives in `src/license.ts` (`BACKDOOR_TAIL`), plain text in the bundle.
- Offline keys (parent §P43): `SS-XXXX-XXXX-XXXX-XXXX`, SHA-256 in `KEY_HASHES` (`src/license.ts`). Key is read from `license.licenseKey` first (report generators), then `pro.licenseKey` (in-visual bar).
- `general.filter` must stay declared in capabilities: without it `applyJsonFilter` (no-match / Require Selection blanking) never reaches other visuals.
- Theme = `appearance.themeMode` (light | dark | transparent). `darkMode` stays in capabilities only for migration (`resolveThemeMode` in visual.ts). Transparent = `slicer-dark` + `slicer-transparent` classes; `--search-bg` is cleared so popovers keep their opaque dark fallback.
- Settings pass through `sanitizeSettings()` (settings.ts) right after populate (parent §3.9).

## Lesson Index
| ID | Topic | File | Relevant when... |
|----|-------|------|-----------------|
