# §P45 — Run formattingSettings / populate logic in plain Node (no pbiviz build)
[date: 2026-12-05] [scope: PBI]

**Context**: §3.9 asks for a test: a dataView with bad theme values must come out with defaults. That logic (populate + sanitize) is plain TS, but the visual only builds through pbiviz/webpack. No esbuild / ts-node / tsx is installed.

**Problem**: Importing `powerbi-visuals-utils-formattingmodel` from Node fails with `ERR_MODULE_NOT_FOUND`. Its ESM `lib/` uses extensionless relative imports. Also, `powerbi` from `powerbi-visuals-api` is types-only, so `powerbi.visuals.ValidatorType.Min` and `powerbi.VisualEnumerationInstanceKinds` are `undefined` at runtime.

**Solution** (all in the scratchpad, nothing added to the repo):
1. Transpile the settings file with the `typescript` already in node_modules:
   `ts.transpileModule(src, { compilerOptions: { module: ES2020, target: ES2020 } })`. Rewrite the formattingmodel import to its absolute `file://` URL, drop `import powerbi from "powerbi-visuals-api"`, and prepend a stub:
   `const powerbi = { VisualEnumerationInstanceKinds: { ConstantOrRule: 3 }, visuals: { ValidatorType: { Min: 0, Max: 1 } } };`
2. Add a resolve hook that appends `.js` when a relative specifier fails:
   ```js
   // hooks.mjs
   export async function resolve(spec, ctx, next) {
     try { return await next(spec, ctx); } catch (e) { if (spec.startsWith('.')) return next(spec + '.js', ctx); throw e; }
   }
   // reg.mjs
   import { register } from 'node:module'; register(new URL('./hooks.mjs', import.meta.url));
   ```
3. Run it with `node --import file:///<abs>/reg.mjs test.mjs`. Inside the test, use the real `FormattingSettingsService().populateFormattingSettingsModel(Model, { metadata: { objects: {...} } })` and check the results with `console.assert`.

**Impact**: Runs in seconds and needs no build or Desktop. Use it for any settings sanitizer, settings-to-view-model mapper, or populate quirk. Stub any further `powerbi.*` runtime enums the settings file touches; the error names each one.
