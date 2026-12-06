# §1.8 — `eslint-disable` for a rule pbiviz's lint doesn't load = lint error
[date: 2026-12-05] [scope: PBI]

**Context**: `npx pbiviz package` prints `Linter found 2 errors and 0 warnings`, then still says `Build completed successfully`. `pbiviz lint --verbose` doesn't exist (unknown option).

**Problem**: The lint errors look like real code problems, and the package is easy to ship with them unnoticed.

**Root Cause**: Comments such as `// eslint-disable-next-line @typescript-eslint/no-explicit-any` name a rule from a plugin the project's eslint config doesn't load. ESLint reports `Definition for rule '...' was not found` as an error on each comment.

**Solution**: Run `npx eslint src` to see the errors. Delete the dangling disable comments; the rule isn't active, so nothing else changes. Don't add the plugin just to satisfy the comment. Note that plain `npx eslint src` may also list `powerbi-visuals/no-inner-outer-html` errors that pbiviz's own count doesn't include. Compare the counts before chasing those.

**Impact**: Clean lint output is part of "builds cleanly" for POC hand-off and AppSource readiness.
