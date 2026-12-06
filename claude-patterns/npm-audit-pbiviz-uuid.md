# §1.6 — `npm audit` moderate warnings from pbiviz tooling (uuid via sockjs)
[date: 2026-09-18] [scope: PBI]

**Context**: AppSource certification asks for `npm audit` with no moderate or high warnings. A fresh visual on powerbi-visuals-tools 7.2.1 reports 4 moderate advisories.

**Problem**: all 4 are one chain in Microsoft's build tooling, not in the shipped visual: `powerbi-visuals-tools → webpack-dev-server → sockjs → uuid@8.3.2` (GHSA-w5hq-g745-h8pq, missing buffer bounds check). `npm audit --omit=dev` is already clean. npm's suggested fix (`npm audit fix --force`) downgrades powerbi-visuals-tools to 1.7.2, which is not an option.

**Root Cause**: sockjs 0.3.24 pins uuid ^8; the patched uuid is 11.1.1+.

**Solution**: override only uuid in `package.json`, then `npm install`:
```json
"overrides": { "uuid": "^11.1.1" }
```
sockjs only calls `uuid.v4()`, which uuid 11 still exports for CommonJS. Verify: `node -e "require('sockjs'); console.log(require('uuid').v4())"`, then `npm audit` (0 vulnerabilities) and `npx pbiviz package`.

**Impact**: certification's audit step passes without touching Microsoft's tool versions. Re-check when powerbi-visuals-tools updates webpack-dev-server; drop the override once the chain ships a patched uuid.

**Update 2026-12-06 (DanBI Dumbbell)**: the same chain now also reports `websocket-driver` <= 0.8.2 (3 high, 1 critical: `sockjs → faye-websocket / websocket-driver@0.7.5`, e.g. GHSA-c4gv-fww2-jp3r). Patched in 0.8.3. Override both:
```json
"overrides": { "uuid": "^11.1.1", "websocket-driver": "^0.8.3" }
```
Verify: `node -e "require('sockjs'); require('faye-websocket')"`, `npm audit` (0 vulnerabilities), `npx pbiviz package`. Existing visuals with only the uuid override will show these 4 new advisories on their next `npm audit`.
