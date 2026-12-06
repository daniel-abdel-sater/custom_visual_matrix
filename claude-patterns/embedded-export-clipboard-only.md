# §6.8 — Export from a custom visual in an embedded report: clipboard works, file download doesn't
[date: 2026-10-15] [scope: PBI]

**Context**: Report in the Power BI service, embedded in a SaaS app (app owns data, service principal + embed token). Need an "export the matrix as it looks to Excel" button, and only the custom visual can be changed (no access to the host app).

**Problem**: The native "Data with current layout" export is unavailable when RLS is on. The JS SDK `exportData` returns flat CSV only and doesn't support custom visuals. Paginated report + ExportTo API works but is heavy to build.

**Measured inside the embedded host** (probe button, API 5.11, `ExportContent` privilege declared, Chrome):
| Path | Embedded result |
|---|---|
| `downloadService.exportStatus()` | `NotSupported` (works in service + Desktop: file downloads there) |
| `exportVisualsContentExtended` | `downloadCompleted=false` |
| `navigator.clipboard.writeText` | `NotAllowedError`: blocked by permissions policy (host iframe has no `clipboard-write`) |
| `document.execCommand("copy")` on a selected offscreen textarea | `true` |
| `document.execCommand("copy")` on a selected offscreen `<table>` (HTML) | `true` |

**Solution**: In embedded hosts, export = **copy an HTML `<table>` to the clipboard via selection + `execCommand("copy")` inside the click handler** (before any `await`, since it needs the click's user activation), then the user pastes into Excel. `colspan`/`rowspan`, inline `background`, and `mso-number-format` carry the layout and formatting. Use `downloadService` only when `exportStatus()` returns `Allowed` (service / Desktop), and fall back to clipboard otherwise.

**Impact**: Don't spend time on downloadService, Blob/anchor downloads, or `navigator.clipboard` for embedded reports. Probe first with a temporary button: one embedded click answers what docs and forums can't.
