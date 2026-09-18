# §1.5 — formattingutils 7.0.0 breaks `pbiviz package`
[date: 2026-09-18] [scope: PBI]

**Context**: New visual scaffolded on the latest tooling (powerbi-visuals-tools 7.2.1, which bundles powerbi-visuals-webpack-plugin 5.0.3). `npm install powerbi-visuals-utils-formattingutils` without a version installs 7.0.0.

**Problem**: `npx tsc` and `eslint` pass, but `pbiviz package` fails:
```
error  Module build failed (from ./node_modules/powerbi-visuals-webpack-plugin/src/localizationLoader.js):
SyntaxError: Unexpected token 'export'
error  Package wasn't created. 1 errors found.
```

**Root Cause**: The webpack plugin's `localizationLoader.js` runs `eval(source)` on `formattingutils/lib/globalize/powerbiGlobalizeLocales.js` to strip unused locales. In 6.x that file is CommonJS (`exports.locales = {…}`); 7.0.0 ships it as ESM (`export const locales = {…}`), which `eval` cannot parse. As of 2026-09-18, 7.0.0 is the only 7.x release and 5.0.3 is the newest plugin, so no newer version fixes it.

**Solution**: Pin the 6.x line (same `valueFormatter` API):
```json
"powerbi-visuals-utils-formattingutils": "~6.1.2"
```
Re-check when a newer formattingutils or powerbi-visuals-tools / webpack plugin ships: the fix is either a CommonJS locale file or a loader that handles ESM.

**Impact**: Type-check and lint cannot catch this; only `pbiviz package` does. Always run a full package after adding or upgrading a utils dependency. Unpinned `npm install powerbi-visuals-utils-formattingutils` currently breaks every new visual.
