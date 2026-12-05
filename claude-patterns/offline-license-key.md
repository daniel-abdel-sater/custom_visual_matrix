# §P43 — [PBI] Offline license key: hashed key list unlocks the freemium gate
[date: 2026-12-05] [scope: PBI]

**Context**: Demo / POC reports open in Power BI Desktop, where there is no AppSource plan (`host.licenseManager` returns nothing active), so any visual past its free-tier caps shows its lock overlay. Shipped in Chart Multiplier (`CM-`) and Beeswarm Chart (`BS-`).

**Problem**: Need an unlock that works offline, isn't an "any string passes" bypass or a committed `DEV_BYPASS = true`, and doesn't put the key in the bundle (anyone can unzip a `.pbiviz` and read `visual.js`).

**Solution** (4 pieces):
1. `capabilities.json` object `license` → property `licenseKey` (`{ "text": true }`). Keep these exact names across visuals — report/POC generators write `visual.objects.license[0].properties.licenseKey` into visual.json.
2. A `LicenseCard` (SimpleCard, `name = "license"`) with a `TextInput` `licenseKey`, added to the settings model's `cards`.
3. In the gate, read the key straight from `dataView.metadata.objects.license.licenseKey` (§11.0c), not from the populated settings model.
4. `verifyLicenseOffline(key, tenantId)`: trim + upper-case → test `/^XX(-[A-Z2-9]{4}){4}$/` (XX = visual prefix) → `KEY_HASHES.has(sha256Hex(key))`. Only SHA-256 hex strings ship. `sha256Hex` is a small sync implementation (copy from `chart multiplier/src/license.ts`) because `update()` can't await `crypto.subtle`. Keep the function signature so the AppSource / Phase-B path drops in next to it.

**Issue a key**: CSPRNG, alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (32 chars → `byte % 32` is unbiased, no I/O/0/1 confusion), format `XX-XXXX-XXXX-XXXX-XXXX` (80 bits). Add `sha256(key)` to `KEY_HASHES` with a dated comment, bump the version, rebuild.
```
node -e 'const c=require("crypto"),A="ABCDEFGHJKLMNPQRSTUVWXYZ23456789",b=c.randomBytes(16);let s="XX";for(let g=0;g<4;g++){s+="-";for(let i=0;i<4;i++)s+=A[b[g*4+i]%32]}console.log(s,c.createHash("sha256").update(s).digest("hex"))'
```

**Check**: after packaging, `unzip -p dist/*.pbiviz | grep -c <part of key>` must be 0, and the hash must be present. Unit-check `verifyLicenseOffline`: no key → locked; demo key (any case / spaces) → valid; one char off → locked; another visual's prefix → locked.

**Impact**: Ceiling: an issued key can be shared freely (no tenant binding, no expiry). If that matters, move to signed keys (tenant + expiry payload, Ed25519 public key in the bundle).

**AppSource submission**: `KEY_HASHES` is not a dev override. Keep it if issued keys should keep working in the store build; it never appears as a plain string. A plain-text key in the source is a bypass string: delete it (generic-pbi-appsource-readiness, pre-submission cleanup).

**Privacy policy**: name the key field. Say the key is saved in the report file and checked offline against hashes in the bundle, never sent anywhere (generic-pbi-privacy-policy).

**Skills that carry this**: backdoor-licensing-key (Layer 3b), generic-pbi-freemium-gate (§1.1 note), generic-pbi-appsource-readiness, generic-pbi-privacy-policy.
