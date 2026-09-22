## 13. AI Execution Rules

- Never rewrite working logic unless explicitly requested
- Prefer minimal diffs over full rewrites
- Analyze before coding — read relevant files first
- Identify root cause before applying fixes
- Do not touch unrelated modules/files
- Respect architecture and state boundaries
- If a fix fails once, diagnose why before retrying
- Patch only necessary lines — no full-file rewrites

---

## 14. Testing Checklist (After Any Change)

- [ ] Initial load renders correctly
- [ ] Selection works (click to select, click to deselect)
- [ ] Cross-filtering works with other visuals
- [ ] Drillthrough via right-click context menu
- [ ] Drillthrough return restores state (DOM heartbeat fires if needed)
- [ ] Resize redraws correctly (no white space, no misalignment)
- [ ] Format pane changes apply without full reload
- [ ] No unintended auto-actions on persistProperties round-trips
- [ ] No duplicate rendering
- [ ] Tooltips show and hide correctly
- [ ] Empty state handled (no data, no search results)
- [ ] Dark mode toggle works if implemented
- [ ] `pbiviz package` completes with zero TypeScript errors
