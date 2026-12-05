# Advanced Table (formerly WorkPacks Table) — Project Knowledge

> Patterns folder: see claude-patterns/

## Quick Reference
- Stack: TypeScript + pbiviz (tools 7.2.1), API 5.11.1, table dataViewMapping, plain DOM, LESS.
- Build: `npx pbiviz package` → dist/WorkPacksTable.<ver>.pbiviz. Tests: `npm test` (node:test, pure modules). Keep formattingutils ~6.1.2.
- guid `WorkPacksTable` / visualClassName must never change (saved reports break); user-visible name is "Advanced Table".
- Version lives in 3 places: pbiviz.json, package.json, `VERSION` in src/visual.ts.
- fx: per-column slot properties `columnFormat.c{k}_font|bg|accent` (k = well position, 30 slots); fx output read from extra table columns tagged `relatedObjects.columnFormat`. Format › Data › Show fx diagnostics shows the chain.
- Rows load 500 at a time; search/totals/copy act on loaded rows only.

## Lesson Index
| ID | Topic | File | Relevant when... |
|----|-------|------|-----------------|
| L1 | [PBI] Full row count while paging needs a measure role | claude-patterns/total-rows-measure.md | Footer / header counts, fetchMoreData, "of N" text |
