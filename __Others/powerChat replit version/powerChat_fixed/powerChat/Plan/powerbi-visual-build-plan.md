# Power BI Custom Visual — Full Build Plan for Claude

## What You Are Building

A Power BI custom visual (`.pbiviz` file) that embeds a messaging/notification
interface directly inside a Power BI report. The visual:

- Shows **two icon buttons** in the report canvas: a bell (notifications) and an
  envelope (compose message).
- Clicking the bell slides open a panel listing messages from the bound dataset.
- Double-clicking any unread message calls a **Power Automate HTTP trigger flow**
  that marks it as read in the source database. The visual then updates the
  unread badge immediately without waiting for a dataset refresh.
- Clicking the envelope slides open a compose panel with To / Subject / Message
  fields. Submitting calls a second **Power Automate HTTP trigger flow** that
  inserts the new message into the source database.
- All colors (text, backgrounds, icons, badge) are **configurable in the Format
  pane** so the report author can match their report theme.
- The two Power Automate flow URLs are also set in the Format pane under a group
  called **"Power Automate Triggers"** — there is no gear icon in the visual
  canvas itself.
- The visual **reads Power BI's host theme** (`host.colorPalette.isDark`) to
  default to light or dark styling automatically.

A working UI mockup of the full interaction already exists. Use it as the
reference for all component behaviour, animation, and layout. The mockup file is:

```
artifacts/mockup-sandbox/src/components/mockups/powerbi-visual/PowerBIVisual.tsx
```

Read it in full before starting. The component logic, slide animations, unread
dot, double-click flow call, compose validation, and success screen are all
already correct — your job is to port them into the Power BI visual shell and
wire up the Format pane.

---

## Part 1 — Prerequisites & Scaffolding

### 1.1 Install the toolchain

```bash
npm install -g powerbi-visuals-tools   # installs the "pbiviz" CLI
```

Verify: `pbiviz --version` should print a version number.

### 1.2 Generate the project

```bash
pbiviz new messaging-visual --template react
cd messaging-visual
```

This creates a folder with the following relevant files:

```
messaging-visual/
  capabilities.json       ← data roles, data view mappings, format pane
  pbiviz.json             ← visual metadata (name, guid, version)
  src/
    visual.ts             ← IVisual class, entry point
    settings.ts           ← format pane settings model
    components/
      App.tsx             ← root React component (rename/replace with your UI)
  style/
    visual.less           ← global CSS (keep minimal — use inline styles)
  assets/
    icon.png              ← 20×20 icon shown in the visuals pane
  package.json
  tsconfig.json
```

### 1.3 Install extra dependencies

The visual needs no extra packages beyond what the template ships with.
React and ReactDOM are already included. Do **not** add Tailwind — use inline
styles throughout, exactly as the mockup does.

---

## Part 2 — capabilities.json (read this carefully)

`capabilities.json` is the most Power-BI-specific file. Every field matters.
Replace the generated file entirely with the following structure. Explanations
follow each section.

```json
{
  "dataRoles": [
    {
      "name": "messages",
      "kind": "GroupingOrMeasure",
      "displayName": "Messages"
    }
  ],

  "dataViewMappings": [
    {
      "table": {
        "rows": {
          "select": [
            { "for": { "in": "messages" } }
          ]
        }
      }
    }
  ],

  "objects": {
    "colorSettings": {
      "displayName": "Colors",
      "properties": {
        "panelBackground": {
          "displayName": "Panel background",
          "type": { "fill": { "solid": { "color": true } } }
        },
        "panelBorder": {
          "displayName": "Panel border",
          "type": { "fill": { "solid": { "color": true } } }
        },
        "pageBackground": {
          "displayName": "Page / widget background",
          "type": { "fill": { "solid": { "color": true } } }
        },
        "titleText": {
          "displayName": "Title text",
          "type": { "fill": { "solid": { "color": true } } }
        },
        "bodyText": {
          "displayName": "Body text",
          "type": { "fill": { "solid": { "color": true } } }
        },
        "mutedText": {
          "displayName": "Muted / timestamp text",
          "type": { "fill": { "solid": { "color": true } } }
        },
        "iconColor": {
          "displayName": "Icon color",
          "type": { "fill": { "solid": { "color": true } } }
        },
        "badgeBackground": {
          "displayName": "Badge background",
          "type": { "fill": { "solid": { "color": true } } }
        },
        "badgeText": {
          "displayName": "Badge text",
          "type": { "fill": { "solid": { "color": true } } }
        },
        "accentColor": {
          "displayName": "Accent (active icon, Send button)",
          "type": { "fill": { "solid": { "color": true } } }
        },
        "inputBackground": {
          "displayName": "Input background",
          "type": { "fill": { "solid": { "color": true } } }
        },
        "inputBorder": {
          "displayName": "Input border",
          "type": { "fill": { "solid": { "color": true } } }
        },
        "inputText": {
          "displayName": "Input text",
          "type": { "fill": { "solid": { "color": true } } }
        }
      }
    },

    "flowTriggers": {
      "displayName": "Power Automate Triggers",
      "properties": {
        "sendMessageUrl": {
          "displayName": "Send Message flow URL",
          "description": "HTTP trigger URL of the Power Automate flow that inserts a new message. Called on Send.",
          "type": { "text": true }
        },
        "markReadUrl": {
          "displayName": "Mark Read flow URL",
          "description": "HTTP trigger URL of the Power Automate flow that sets is_read=true. Called on double-click.",
          "type": { "text": true }
        }
      }
    }
  },

  "privileges": [
    {
      "name": "ExternalLink",
      "essential": true,
      "parameters": ["https://*.logic.azure.com/*"]
    }
  ],

  "supportsHighlight": false,
  "supportsSortingByGroups": false,
  "sorting": { "default": {} }
}
```

**Key points:**

- `dataRoles` declares one role called `"messages"`. The report author drags the
  fields (id, subject, message, sender_name, sender_email, is_read, created_at)
  onto this role in Power BI Desktop.
- `dataViewMappings` → `table` means Power BI delivers all rows as a flat table.
  This is the simplest mapping and the easiest to read in code.
- `objects` declares two Format pane groups: `colorSettings` and `flowTriggers`.
  Every property inside `objects` becomes a control in the Format pane.
- Color properties use `"fill": { "solid": { "color": true } }` — this renders
  as a color-picker in the Format pane.
- Text properties use `"text": true` — this renders as a text input.
- `privileges` → `ExternalLink` is **required** for `fetch()` calls to work.
  Without it, the browser sandbox silently blocks all outbound requests. The
  `parameters` array is a list of allowed URL patterns; `*.logic.azure.com`
  covers all Power Automate HTTP trigger URLs.

---

## Part 3 — settings.ts (Format pane defaults)

This file defines a TypeScript class that mirrors the `objects` block in
`capabilities.json` and provides default values.

```typescript
// src/settings.ts
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

export class ColorSettings extends formattingSettings.SimpleCard {
  name = "colorSettings";
  displayName = "Colors";

  panelBackground = new formattingSettings.ColorPicker({
    name: "panelBackground",
    displayName: "Panel background",
    value: { value: "#ffffff" },
  });

  panelBorder = new formattingSettings.ColorPicker({
    name: "panelBorder",
    displayName: "Panel border",
    value: { value: "#e5e7eb" },
  });

  pageBackground = new formattingSettings.ColorPicker({
    name: "pageBackground",
    displayName: "Page / widget background",
    value: { value: "#f3f4f6" },
  });

  titleText = new formattingSettings.ColorPicker({
    name: "titleText",
    displayName: "Title text",
    value: { value: "#111827" },
  });

  bodyText = new formattingSettings.ColorPicker({
    name: "bodyText",
    displayName: "Body text",
    value: { value: "#6b7280" },
  });

  mutedText = new formattingSettings.ColorPicker({
    name: "mutedText",
    displayName: "Muted / timestamp text",
    value: { value: "#9ca3af" },
  });

  iconColor = new formattingSettings.ColorPicker({
    name: "iconColor",
    displayName: "Icon color",
    value: { value: "#4b5563" },
  });

  badgeBackground = new formattingSettings.ColorPicker({
    name: "badgeBackground",
    displayName: "Badge background",
    value: { value: "#3b82f6" },
  });

  badgeText = new formattingSettings.ColorPicker({
    name: "badgeText",
    displayName: "Badge text",
    value: { value: "#ffffff" },
  });

  accentColor = new formattingSettings.ColorPicker({
    name: "accentColor",
    displayName: "Accent (active icon, Send button)",
    value: { value: "#2563eb" },
  });

  inputBackground = new formattingSettings.ColorPicker({
    name: "inputBackground",
    displayName: "Input background",
    value: { value: "#ffffff" },
  });

  inputBorder = new formattingSettings.ColorPicker({
    name: "inputBorder",
    displayName: "Input border",
    value: { value: "#e5e7eb" },
  });

  inputText = new formattingSettings.ColorPicker({
    name: "inputText",
    displayName: "Input text",
    value: { value: "#374151" },
  });

  slices = [
    this.panelBackground, this.panelBorder, this.pageBackground,
    this.titleText, this.bodyText, this.mutedText,
    this.iconColor, this.badgeBackground, this.badgeText,
    this.accentColor, this.inputBackground, this.inputBorder, this.inputText,
  ];
}

export class FlowTriggerSettings extends formattingSettings.SimpleCard {
  name = "flowTriggers";
  displayName = "Power Automate Triggers";

  sendMessageUrl = new formattingSettings.TextInput({
    name: "sendMessageUrl",
    displayName: "Send Message flow URL",
    value: "",
    placeholder: "https://prod-xx.logic.azure.com/workflows/...",
  });

  markReadUrl = new formattingSettings.TextInput({
    name: "markReadUrl",
    displayName: "Mark Read flow URL",
    value: "",
    placeholder: "https://prod-xx.logic.azure.com/workflows/...",
  });

  slices = [this.sendMessageUrl, this.markReadUrl];
}

export class VisualFormattingSettingsModel extends formattingSettings.Model {
  colorSettings = new ColorSettings();
  flowTriggers = new FlowTriggerSettings();
  cards = [this.colorSettings, this.flowTriggers];
}
```

**Important:** The `formattingSettings` utilities come from the package
`powerbi-visuals-utils-formattingmodel`, which the React template includes.
Do not try to use the old `DataViewObjectsParser` approach — it is deprecated.

---

## Part 4 — visual.ts (the IVisual shell)

This is the Power BI entry point. It creates and updates the React app.

```typescript
// src/visual.ts
import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import * as React from "react";
import * as ReactDOM from "react-dom";
import { VisualFormattingSettingsModel } from "./settings";
import { App } from "./components/App";

export class Visual implements powerbi.extensibility.visual.IVisual {
  private target: HTMLElement;
  private formattingSettings: VisualFormattingSettingsModel;
  private formattingSettingsService: FormattingSettingsService;
  private host: powerbi.extensibility.visual.IVisualHost;

  constructor(options: powerbi.extensibility.visual.VisualConstructorOptions) {
    this.target = options.element;
    this.host = options.host;
    this.formattingSettingsService = new FormattingSettingsService();
    this.formattingSettings = new VisualFormattingSettingsModel();
  }

  public update(options: powerbi.extensibility.visual.VisualUpdateOptions) {
    // Parse latest format pane values
    this.formattingSettings = this.formattingSettingsService.populateFormattingSettingsModel(
      VisualFormattingSettingsModel,
      options.dataViews[0]
    );

    // Read messages from the data view
    const messages = this.extractMessages(options.dataViews);

    // Detect host theme
    const isDark = this.host.colorPalette.isDark;

    // Extract settings as plain objects to pass as React props
    const colors = this.extractColors(isDark);
    const flowUrls = {
      sendMessageUrl: this.formattingSettings.flowTriggers.sendMessageUrl.value,
      markReadUrl: this.formattingSettings.flowTriggers.markReadUrl.value,
    };

    ReactDOM.render(
      React.createElement(App, { messages, colors, flowUrls }),
      this.target
    );
  }

  private extractMessages(dataViews: powerbi.DataView[]): Message[] {
    // See Part 5 for the full implementation of this method
  }

  private extractColors(isDark: boolean): Colors {
    // See Part 6 for the full implementation of this method
  }

  public getFormattingModel(): powerbi.visuals.FormattingModel {
    return this.formattingSettingsService.buildFormattingModel(this.formattingSettings);
  }

  public destroy() {
    ReactDOM.unmountComponentAtNode(this.target);
  }
}
```

---

## Part 5 — Reading the DataView (the trickiest part)

When the report author binds columns to the `messages` data role, Power BI
delivers the data through `options.dataViews[0].table`. This is a flat table
with named columns.

The column names in the DataView are **whatever the field is named in the
dataset** — they are NOT guaranteed to match your interface. You must locate
columns by their `roles` property, not by name.

Here is the full `extractMessages` method. Add a `Message` interface to
`visual.ts` above the class:

```typescript
export interface Message {
  id: number;
  subject: string;
  message: string;
  sender_name: string;
  sender_email: string;
  is_read: boolean;
  created_at: Date;
}
```

And the method itself:

```typescript
private extractMessages(dataViews: powerbi.DataView[]): Message[] {
  if (
    !dataViews ||
    !dataViews[0] ||
    !dataViews[0].table ||
    !dataViews[0].table.rows
  ) {
    return [];
  }

  const table = dataViews[0].table;
  const columns = table.columns;
  const rows = table.rows;

  // Build a column-name-to-index map using the queryName (original field name)
  // The queryName is the most reliable identifier.
  const colIndex: Record<string, number> = {};
  columns.forEach((col, i) => {
    // col.queryName is "TableName.FieldName" — take the part after the dot
    const shortName = col.queryName.split(".").pop()?.toLowerCase() ?? "";
    colIndex[shortName] = i;
  });

  // Helper: safely get a value from a row by short column name
  const get = (row: powerbi.DataViewTableRow, name: string) =>
    colIndex[name] !== undefined ? row[colIndex[name]] : null;

  return rows.map((row) => {
    const rawDate = get(row, "created_at");
    return {
      id: Number(get(row, "id") ?? 0),
      subject: String(get(row, "subject") ?? ""),
      message: String(get(row, "message") ?? ""),
      sender_name: String(get(row, "sender_name") ?? ""),
      sender_email: String(get(row, "sender_email") ?? ""),
      // Power BI delivers booleans as booleans for bit/boolean columns
      is_read: Boolean(get(row, "is_read")),
      // Dates arrive as JavaScript Date objects or ISO strings
      created_at: rawDate instanceof Date
        ? rawDate
        : new Date(String(rawDate ?? Date.now())),
    };
  });
}
```

**Critical note on `is_read` updates:** When the user double-clicks a message,
the visual POSTs to the Mark Read flow and immediately flips `is_read` to `true`
in its local React state — it does NOT wait for Power BI to refresh the dataset.
This is intentional and correct UX. The dataset will catch up on the next
scheduled refresh. Store the list of locally-marked IDs in a `Set<number>` in
the visual's React state and merge it with the DataView on each `update()` call:

```typescript
// In App.tsx, maintain a local override set:
const [localReadIds, setLocalReadIds] = useState<Set<number>>(new Set());

// Merge with incoming messages prop on each render:
const displayMessages = messages.map((m) => ({
  ...m,
  is_read: m.is_read || localReadIds.has(m.id),
}));
```

Pass `localReadIds` and `setLocalReadIds` through to `NotificationPanel`.
When `onMarkRead(id)` is called, add `id` to the set — this is separate from
the fetch call, which happens in parallel.

---

## Part 6 — Color extraction with host-theme fallback

The `extractColors` method reads values from the Format pane settings but falls
back to sensible defaults based on whether Power BI is in dark mode:

```typescript
private extractColors(isDark: boolean): Colors {
  const s = this.formattingSettings.colorSettings;

  // For each color property, use the user-set value if it differs from the
  // default, otherwise use the theme-aware default.
  const light = {
    panelBg:     "#ffffff",
    panelBorder: "#e5e7eb",
    pageBg:      "#f3f4f6",
    titleText:   "#111827",
    bodyText:    "#6b7280",
    mutedText:   "#9ca3af",
    iconColor:   "#4b5563",
    badgeBg:     "#3b82f6",
    badgeText:   "#ffffff",
    accent:      "#2563eb",
    inputBg:     "#ffffff",
    inputBorder: "#e5e7eb",
    inputText:   "#374151",
  };

  const dark = {
    panelBg:     "#1c1f27",
    panelBorder: "#2a2d3a",
    pageBg:      "#111318",
    titleText:   "#f1f5f9",
    bodyText:    "#8b92a5",
    mutedText:   "#4a5060",
    iconColor:   "#8b92a5",
    badgeBg:     "#3b82f6",
    badgeText:   "#ffffff",
    accent:      "#2563eb",
    inputBg:     "#0f1117",
    inputBorder: "#343748",
    inputText:   "#d1d5db",
  };

  const base = isDark ? dark : light;

  // The color picker value is an object like { value: "#rrggbb" }
  return {
    panelBg:     s.panelBackground.value.value   || base.panelBg,
    panelBorder: s.panelBorder.value.value        || base.panelBorder,
    pageBg:      s.pageBackground.value.value     || base.pageBg,
    titleText:   s.titleText.value.value          || base.titleText,
    bodyText:    s.bodyText.value.value           || base.bodyText,
    mutedText:   s.mutedText.value.value          || base.mutedText,
    iconColor:   s.iconColor.value.value          || base.iconColor,
    badgeBg:     s.badgeBackground.value.value    || base.badgeBg,
    badgeText:   s.badgeText.value.value          || base.badgeText,
    accent:      s.accentColor.value.value        || base.accent,
    inputBg:     s.inputBackground.value.value    || base.inputBg,
    inputBorder: s.inputBorder.value.value        || base.inputBorder,
    inputText:   s.inputText.value.value          || base.inputText,
  };
}
```

Add a `Colors` interface at the top of `visual.ts`:

```typescript
export interface Colors {
  panelBg: string;
  panelBorder: string;
  pageBg: string;
  titleText: string;
  bodyText: string;
  mutedText: string;
  iconColor: string;
  badgeBg: string;
  badgeText: string;
  accent: string;
  inputBg: string;
  inputBorder: string;
  inputText: string;
}
```

---

## Part 7 — React Component Structure

### App.tsx props

```typescript
interface AppProps {
  messages: Message[];         // from DataView, already merged with local reads
  colors: Colors;              // from Format pane + host theme
  flowUrls: {
    sendMessageUrl: string;
    markReadUrl: string;
  };
}
```

The `App` component:

1. Holds state: `localReadIds: Set<number>`, `showNotifications: boolean`,
   `showCompose: boolean`.
2. Computes `displayMessages` by merging `messages` with `localReadIds`.
3. Renders two icon buttons (bell + envelope) using `colors.iconColor` and
   `colors.accent` for the active state.
4. Renders `NotificationPanel` or `ComposePanel` based on state — both slide in
   with the keyframe animation from the mockup.
5. **There is no gear icon.** The settings are in the Power BI Format pane.
6. **There is no theme toggle button.** Theme is read from `host.colorPalette.isDark`
   by `visual.ts` and passed as `colors`.

### Copying from the mockup

Copy these components verbatim from the mockup file, replacing hardcoded color
strings with values from the `colors` prop:

- `NotificationPanel` — all `cv(C.xxx, theme)` calls become `colors.xxx`
- `ComposePanel` — same pattern
- The slide keyframe CSS string — copy unchanged
- `relativeTime()` — copy unchanged

**Remove from the mockup:**
- The `Theme` type and `C` color map (replaced by `Colors` interface and `colors` prop)
- The `SettingsPanel` component entirely (moved to Power BI Format pane)
- The moon/sun toggle button
- The `cv()` helper function
- `DEFAULT_SETTINGS` / `VisualSettings` (replaced by `FlowTriggerSettings`)

**The double-click mark-read fetch call stays exactly as-is.** The
`markReadFlowUrl` comes from `flowUrls.markReadUrl` instead of settings state.

---

## Part 8 — Double-click → Power Automate (fetch)

This is already implemented correctly in the mockup. The only change is the
URL source. In `NotificationPanel`:

```typescript
const handleDoubleClick = async (msg: Message) => {
  if (msg.is_read || callingFlow !== null) return;
  setCallingFlow(msg.id);

  if (markReadUrl) {
    try {
      await fetch(markReadUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message_id: msg.id }),
      });
    } catch {
      // Swallow — the local state update still happens
    }
  } else {
    // No URL configured — just simulate delay in dev
    await new Promise((r) => setTimeout(r, 700));
  }

  onMarkRead(msg.id);   // updates localReadIds in App
  setCallingFlow(null);
};
```

The compose `handleSend` works identically — POSTs to `sendMessageUrl`:

```typescript
body: JSON.stringify({
  sender_email: "current-user@corp.com",  // see note below
  receiver_emails: recipients.split(",").map((e) => e.trim()),
  subject,
  message,
}),
```

**Note on `sender_email`:** Power BI does not expose the current user's email
to custom visuals by default. Use `this.host.instanceId` as a session ID
fallback, or leave `sender_email` blank and let the Power Automate flow resolve
the sender from the HTTP trigger context (the flow can read `triggerOutputs()`
to get caller metadata if your tenant allows it). Document this limitation
clearly in comments.

---

## Part 9 — Local Development

### 9.1 Generate the dev certificate (one-time)

```bash
pbiviz certificate      # generates and trusts a self-signed cert
```

If this command fails on the machine, follow the Power BI visuals tools docs
for manual certificate installation. The cert is required because Power BI
Service loads the dev visual over HTTPS from localhost.

### 9.2 Start the dev server

```bash
pbiviz start
```

This starts a watcher on `https://localhost:8080/`.

### 9.3 Enable Developer Mode in Power BI Service

1. Open Power BI Service (app.powerbi.com).
2. Settings → Developer → Enable Power BI custom visual debugging.
3. Open any report → click the "Developer Visual" icon in the Visualizations
   pane → it loads from localhost:8080.
4. Bind your test dataset fields to the `Messages` data role.

### 9.4 Verify the Format pane

In the Format pane (paint roller icon), you should see two groups:
- **Colors** with 13 color pickers
- **Power Automate Triggers** with two text inputs

If they do not appear, the most common cause is a mismatch between the property
names in `capabilities.json` `objects` and the `name` fields in `settings.ts`.
They must be identical strings.

---

## Part 10 — Build & Package

```bash
pbiviz package
```

This creates `dist/messagingVisual.pbiviz`. The report author imports it into
Power BI Desktop via **Visualizations pane → … → Import a visual from a file**.

---

## Part 11 — Common Mistakes to Avoid

| Mistake | What happens | Fix |
|---|---|---|
| Forgetting `ExternalLink` in `privileges` | `fetch()` silently fails — no error in console | Add the privilege block to `capabilities.json` |
| Color picker value read as `s.prop.value` instead of `s.prop.value.value` | Color is always `undefined` | It's a nested object: `{ value: "#rrggbb" }` |
| `dataViews[0].table` is undefined | Visual renders empty on first load | Guard with `if (!dataViews?.[0]?.table) return []` |
| Column lookup by `col.displayName` | Breaks when field is renamed in dataset | Use `col.queryName.split(".").pop()` which uses the source field name |
| Calling `ReactDOM.render` every `update()` without unmounting | React state resets on every dataset refresh | React is smart enough — repeated `render()` on the same DOM node is an in-place update, state is preserved. This is correct. |
| Using `this.host.colorPalette.isDark` before the host is ready | Runtime error on construction | Only call it inside `update()`, never in `constructor()` |
| Putting `pbiviz start` output URL in a browser directly | Shows a JSON blob, not the visual | The dev visual only works inside Power BI Service with Developer Mode on |

---

## Part 12 — Data Schema Reference

The Power Query connector (PostgreSQL or Excel/SharePoint — report author's
choice) should expose these columns. The visual reads them by the exact field
names below (lowercased after the dot split):

| Column | Type | Description |
|---|---|---|
| `id` | integer | Unique message ID |
| `subject` | text | Message subject line |
| `message` | text | Full message body |
| `sender_name` | text | Display name of sender |
| `sender_email` | text | Email of sender |
| `is_read` | boolean | True if the current user has read it |
| `created_at` | datetime | UTC timestamp of creation |

The visual does NOT filter by recipient — the report author's query (or row-level
security) is responsible for returning only messages relevant to the current
viewer. This is intentional: it keeps the visual stateless with respect to
identity.

---

## Summary Checklist for Claude

- [ ] Scaffold with `pbiviz new messaging-visual --template react`
- [ ] Replace `capabilities.json` with the spec in Part 2
- [ ] Write `settings.ts` as in Part 3
- [ ] Write `visual.ts` shell as in Part 4
- [ ] Implement `extractMessages()` using queryName-based column lookup (Part 5)
- [ ] Implement `localReadIds` merge pattern in `App.tsx` (Part 5)
- [ ] Implement `extractColors()` with dark-mode fallback (Part 6)
- [ ] Copy `NotificationPanel` and `ComposePanel` from the mockup (Part 7)
- [ ] Replace all `cv(C.xxx, theme)` color calls with `colors.xxx` (Part 7)
- [ ] Remove `SettingsPanel`, `Theme` type, `C` map, toggle button (Part 7)
- [ ] Verify `fetch()` uses `flowUrls.markReadUrl` and `flowUrls.sendMessageUrl` (Part 8)
- [ ] Run `pbiviz certificate` and `pbiviz start` (Part 9)
- [ ] Bind test data in Power BI Service Developer Visual (Part 9)
- [ ] Confirm Format pane shows Colors and Power Automate Triggers groups (Part 9)
- [ ] Run `pbiviz package` to produce the `.pbiviz` file (Part 10)
