# §1.7 — PBIP with an embedded custom visual: keep the project root short (260-char path limit)
[date: 2026-12-05] [scope: PBI]

**Context**: Embedding a custom visual in a PBIR report by unpacking its `.pbiviz` into `<Name>.Report/CustomVisuals/<guid>/` (package.json + `resources/<guid>.pbiviz.json`), so no manual import is needed.

**Problem**: Power BI Desktop refused to open the .pbip: "The specified path, file name, or both are too long. The fully qualified file name must be less than 260 characters" (Error Reading StorageSection: CustomVisuals). The report JSON was fine.

**Root Cause**: The visual GUID (often 40–47 chars) appears twice in the path: `CustomVisuals\<guid>\resources\<guid>.pbiviz.json` — ~110 chars before the project root and report name are counted. Desktop enforces the classic MAX_PATH limit even when Windows long paths are enabled. A deep root (`...\POWER BI CUSTOM VISUALS\POWER BI CUSTOM VISUALS POC\`) plus a long report name (written twice: folder + `.Report`) pushed it to 261–281.

**Solution**: Budget the path before building: `len(root) + 2*len(reportName) + 2*len(guid) + ~45 < 260`. Keep PBIP projects that embed custom visuals in a short root (e.g. `PROJECTS\PBI POC`), keep report names short, and check the longest file path after generating.

**Impact**: Any PBIP that embeds a custom visual — including ones saved by Desktop itself after an import — breaks on open if moved into a deep folder.
