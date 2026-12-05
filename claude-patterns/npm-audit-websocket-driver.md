# §1.9 — `npm audit` critical/high from pbiviz tooling (websocket-driver via sockjs)
[date: 2026-12-06] [scope: PBI]

**Context**: New visual on powerbi-visuals-tools 7.2.2. Even with the §1.6 `uuid` override, `npm audit` reports 4 vulnerabilities (3 high, 1 critical).

**Problem**: All in one dev-only chain: `powerbi-visuals-tools → webpack-dev-server → sockjs → faye-websocket → websocket-driver@0.7.5` (GHSA-c4gv-fww2-jp3r and 7 more DoS / memory advisories). `npm audit --omit=dev` is clean; `npm audit fix --force` would downgrade the tools.

**Solution**: add a second override next to uuid, then `npm install`:
```json
"overrides": { "uuid": "^11.1.1", "websocket-driver": "^0.8.3" }
```
Verify: `npm audit` → 0 vulnerabilities, `node -e "require('sockjs');require('faye-websocket')"` loads, `npx pbiviz package` builds.

**Impact**: Certification's audit step passes. Existing visuals pick this up on their next `npm install` only if they add the override. Drop it once webpack-dev-server ships a patched chain.
