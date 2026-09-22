## 1. Build & Configuration

### 1.1 Build Errors

| Symptom | Root Cause | Fix |
|---|---|---|
| `Cannot read properties of undefined (reading '0')` | `tsconfig.json` missing `"files"` array | Add `"files": ["src/visual.ts"]` |
| `must have required property 'privileges'` | `"privileges": []` missing from `capabilities.json` | Add empty array even if no web access needed |
| `must NOT have additional properties` | Invalid capability property (e.g. `supportsInteractivity`, `allowMultipleDataRoleInstances`) | Remove — these were removed in API 5.x |
| Tiles work on Desktop, blank on Service | Missing `WebAccess` privilege | Add `"privileges": [{"name":"WebAccess","essential":true,"parameters":[...urls...]}]` in `capabilities.json` |
| `pwsh` not found on `pbiviz package` | Cert warning, harmless | Ignore — packaging still succeeds |
| `selector: null` not assignable | Strict mode TypeScript | Use `selector: {}` (empty object) |
| `VisualConstructorOptions | undefined` | Auto-generated plugin passes optional | `constructor(options?: VisualConstructorOptions) { if (!options) throw ... }` |
| `dependencies.json` missing | pbiviz expects a dependency manifest | Create `{ "JavaScript": [], "CSS": [] }` next to `pbiviz.json` |
| `style` does not exist on `Element` | Generic `Element` type has no `style` | Cast: `element as HTMLElement` or specific SVG type |
| `DataView[]` not assignable to `DataView` | Passed array instead of single item | Use `options.dataViews?.[0]` not `options.dataViews` |

### 1.2 capabilities.json Rules (API 5.5+)

```json
{
  "privileges": [],
  "supportsKeyboardFocus": true,
  "supportsLandingPage": true,
  "supportsMultiVisualSelection": true
}
```

- `"privileges": []` is REQUIRED — omitting causes schema error
- `supportsInteractivity` was REMOVED in API 5.x — do not include
- `allowMultipleDataRoleInstances` is INVALID on tooltip roles in v5
- Every `dataRole` name must appear in BOTH `conditions` AND its matching `select` array
- Data roles: `"kind": "Grouping"` → goes in `categories`; `"kind": "Measure"` → goes in `values`; `"kind": "GroupingOrMeasure"` → for optional fields that can be either dimension or DAX measure

### 1.3 pbiviz.json Checklist

```json
{
  "apiVersion": "5.9.0",
  "supportUrl": "",
  "gitHubUrl": ""
}
```
- Clear `supportUrl` / `gitHubUrl` if they contain email addresses (causes packaging errors)
- `apiVersion` must match `package.json` → `powerbi-visuals-api` version

### 1.4 TypeScript Import Pattern

```typescript
"use strict";
import "core-js/stable";
import "./../style/visual.less";
import powerbi from "powerbi-visuals-api";
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;
import ITooltipService = powerbi.extensibility.ITooltipService;
```
