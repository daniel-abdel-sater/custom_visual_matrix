# Power BI Custom Visual — Master Knowledge File
> Read this at the start of every session. Ask the onboarding questions before writing any code.

---

## SESSION START PROTOCOL

When a new session begins for a Power BI custom visual project, Claude must:

1. Read this entire file
2. Ask the **Onboarding Questions** below (only the ones not already answered)
3. Use the answers to shape architecture, licensing logic, performance strategy, and rendering decisions
4. Append any new learnings at the end of this file after the session

---

## ONBOARDING QUESTIONS

Ask these before writing any code. Skip any already answered in context.

### A. Product & Business Model
1. **Is this a free or paid visual?**
   - Free → no license checks needed
   - Paid → which route: AppSource / self-hosted SaaS / direct enterprise / freemium?
2. **If freemium — what is locked vs free?**
   - Row limit? Export? Advanced formatting? Branding removal?
3. **Who is the target audience?** Internal team only, enterprise clients, broad public marketplace?
4. **Will you white-label or resell this visual?**

### B. Hosting & Distribution
5. **How will the visual be distributed?**
   - AppSource (requires certification)
   - Uploaded manually to PBI tenant (organizational visual)
   - Distributed as .pbiviz file directly
6. **Does the visual need to make external HTTP calls?** (e.g. license check, data API)
   - If yes → cannot be AppSource certified
   - If yes → confirm the endpoint is HTTPS and CORS-enabled
7. **Does it need to work on Power BI Report Server (on-prem)?**
   - If yes → no ES6+ features that PBIRS doesn't support, limit API version

### C. Scale & Performance
8. **What is the expected data volume?**
   - Small (<1K rows), Medium (1K–10K), Large (10K+)
   - Large → must use dataReductionAlgorithm in capabilities.json
9. **Will this visual be used in embedded scenarios (PBI Embedded / Publish to Web)?**
   - Affects selection/cross-filter behavior and license enforcement
10. **Is real-time / streaming data a requirement?**
    - If yes → update() will fire very frequently; rendering must be highly optimized

### D. Rendering & Interactivity
11. **What rendering library?** D3 / plain SVG / Canvas / HTML / hybrid?
    - Canvas for 10K+ data points
    - D3 SVG for <5K with interactions
12. **Is cross-filtering (click to filter other visuals) required?**
    - If yes → selectionManager + ISelectionId required from day 1
13. **Are tooltips needed?** Report page tooltips, custom tooltips, or none?
14. **Does the visual need responsive/auto-scaling behavior?**
    - If yes → apply container-aware scaling (see scaling skill)

### E. Theming & Branding
15. **Must the visual respect Power BI report themes?**
    - If yes → use `host.colorPalette` instead of hardcoded colors
16. **Is dark mode / high contrast accessibility required?**

### F. Maintenance & Longevity
17. **Is this a one-off or a maintained product?**
    - Maintained → invest in clean architecture, versioning strategy, changelog
18. **Will there be multiple visual variants (e.g. bar + line versions of same visual)?**
    - If yes → plan shared utility layer from the start

---

## FULL CREATION CHECKLIST

### 1. Scaffold & Toolchain
- [ ] `pbiviz new <name>` with correct API version
- [ ] Set correct `apiVersion` in pbiviz.json
- [ ] Configure tsconfig.json — strict mode, no implicit any
- [ ] Pin dependency versions (d3, lodash, etc.)
- [ ] .gitignore: exclude node_modules, dist, *.pbiviz
- [ ] Create/locate this knowledge .md file
- [ ] Set unique visual GUID — never reuse across visuals

### 2. Architecture & Data Model
- [ ] Define DataView mapping: categorical / matrix / single row
- [ ] Define dataRoles: which fields are required vs optional
- [ ] Plan capabilities.json: dataRoles, dataViewMappings, objects
- [ ] Define formatting objects (properties pane) upfront
- [ ] Determine if selections / highlights / drillthrough needed
- [ ] Plan state management: class-level vs local variables
- [ ] Define responsive layout strategy

### 3. Core visual.ts Logic
- [ ] `constructor()`: create root SVG/div, init services only — no render
- [ ] `update()`: guard against null/undefined dataView
- [ ] `update()`: extract → transform → render (3-phase pattern)
- [ ] Implement `getFormattingModel()` returning FormattingModel
- [ ] Handle empty state / no data gracefully
- [ ] Implement `destroy()` — remove listeners, cancel async
- [ ] Never use `document.getElementById` — scope to `this.target`

### 4. Power BI-Specific Constraints
- [ ] DataView can be undefined on first update — always check
- [ ] `update()` fires on every filter/slicer/resize — keep it fast
- [ ] Formatting: use `getValue()` helper, never direct cast
- [ ] Color properties: use IColorInfo, not raw hex
- [ ] Selections: build ISelectionId from dataView identity
- [ ] Cross-filtering: use `selectionManager.select()` correctly
- [ ] Tooltips: use ITooltipServiceWrapper
- [ ] Locale: use `host.locale` for number/date formatting
- [ ] Sandbox: no fetch(), no localStorage, no runtime external scripts
- [ ] `certifiedVisual` flag only if submitting to AppSource

### 5. Performance
- [ ] Debounce resize updates (300ms min)
- [ ] Use D3 enter/update/exit — never wipe and redraw
- [ ] Batch DOM reads before DOM writes
- [ ] Cache heavy computations outside `update()` hot path
- [ ] Set viewport/viewBox correctly to avoid per-pixel redraws
- [ ] Use `dataReductionAlgorithm` in capabilities for large datasets

### 6. QA & Edge Cases
- [ ] Test: 0 rows, 1 row, 1000+ rows
- [ ] Test: null/blank values in each role
- [ ] Test: all formatting options at min/max/default
- [ ] Test: light and dark PBI theme
- [ ] Test: resize — small (200×150) and large (2000×1200)
- [ ] Test: cross-filter selection behavior
- [ ] Test: report-level, page-level, visual-level filters
- [ ] Zero console errors in all above scenarios

### 7. Monetization (if paid)
- [ ] Decide route: AppSource / self-hosted SaaS / direct / freemium
- [ ] If AppSource: build SaaS offer in Partner Center, implement `getLicenseInfo()`
- [ ] If self-hosted: build license API, validate key/token in `update()`
- [ ] If freemium: degrade gracefully (clean prompt, not crash/broken render)
- [ ] Lock the right things: export, row-limit lift, advanced format — NOT core rendering
- [ ] If AppSource certified: remove ALL external calls except licensed SaaS endpoint
- [ ] Privacy policy URL live
- [ ] Support/docs URL live
- [ ] Demo video (2–5 min)
- [ ] Icon: 300×300 PNG, transparent bg, no Microsoft branding
- [ ] Screenshots: 1–5, 1366×768 or 1024×768

### 8. Build & Publish
- [ ] Bump version in pbiviz.json before each package
- [ ] `pbiviz package` — 0 errors, 0 warnings
- [ ] Test final .pbiviz in PBI Desktop before distributing
- [ ] Update this knowledge file with final architecture notes

---

## PROJECT-SPECIFIC KNOWLEDGE

> Append entries below after each session. Never overwrite. Follow the format:

### Entry format
**Date:** YYYY-MM-DD
**Context:** what was being worked on
**Problem:** what went wrong or what decision was made
**Root cause / Reason:**
**Solution / Decision:**
**Impact:** why it matters for future sessions

---

<!-- Entries will be appended below this line -->
