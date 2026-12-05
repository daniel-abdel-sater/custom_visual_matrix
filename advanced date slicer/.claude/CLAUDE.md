# Advanced Date Slicer — Project Knowledge

> Patterns folder: see claude-patterns/

## Quick Reference
- Stack: TypeScript + pbiviz (API 5.11), categorical dataView, LESS. guid `dateSlicer6345522D`.
- Build: `npx pbiviz package` ("Can't run lint validation" is harmless). Copy the `.pbiviz` to `1.BI\Custom Visuals Pbiviz\`.
- Critical constraints:
  - Settings pass through `sanitizeSettings` right after populate (parent §3.9).
  - No license gate. Theme: dark / light / transparent (`container.theme`); transparent forces the fills in `TRANSPARENT_FILLS` to transparent.
  - Only `date` (Grouping) is required; everything else optional.

## Lesson Index
| ID | Topic | File | Relevant when... |
|----|-------|------|-----------------|
