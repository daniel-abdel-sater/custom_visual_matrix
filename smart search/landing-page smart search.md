# Smart AI Slicer — Landing Page Content

## 1. Visual name + tagline
**Smart AI Slicer** — Filter Power BI reports by intent, not exact text.

## 2. Elevator pitch (2-3 sentences)
A drop-in Power BI slicer with four search modes — Contains, Exact, Fuzzy, and AI. The AI mode sends natural-language queries to a webhook you control (n8n, OpenAI, Claude, your own API), where any logic — semantic search, SQL generation, vector lookup — returns matching values that filter the report. Built for analysts and report builders who want users to query data the way they think, not the way a column was named.

## 3. Category
**Slicer**

## 4. Three problems with default Power BI this visual solves

1. **Native slicers only do exact text matching.** Type "delayed projects" and you get nothing unless a column literally contains that phrase — even if your status field has "Late" or "Overdue".
2. **Users have to know exact field values.** Typos, synonyms, regional spellings, or simply not knowing what's in the data all break the filter.
3. **No way to add intelligent filtering logic.** Every slicer is hard-wired to one column with one matching style. Combining multi-column search, semantic understanding, or external knowledge requires rebuilding the report — not just adjusting a slicer.

## 5. Three things this visual delivers

1. **Four matching modes in one slicer**: Contains (substring), Exact (strict equality), Fuzzy (typo-tolerant similarity), and AI (your own intelligent backend).
2. **Multi-term filtering with negation**: combine `cwp-001` + `!cwp-002` to mean "include this AND exclude that". Bulk paste comma- or newline-separated lists to build filters in one step.
3. **Default selection from a measure**: bind a Boolean DAX measure as "Default Selection" — rows where the measure returns 1 become pre-selected on first load, with full Pattern-39 user-override persistence.

## 6. How it works (3 steps)

1. **Drop one or more columns** into the *Search Fields* well.
2. **Pick a mode** (Contains / Exact / Fuzzy / AI). For AI, paste your webhook URL into the format pane.
3. **Type, paste, or speak**. Multi-term chips, suggestions grouped by column, and live cross-filter — done.

## 7. Benefit bullets

- 🧠 **Natural-language search** via any AI backend you wire up
- ⚡ **Live grouped suggestions** with click-to-jump column tabs
- ➕ **Multi-term + bulk paste** — comma/newline-separated lists become chips instantly
- ➖ **Negation syntax** (`!term` / `-term`) to exclude values at the row level
- ✏️ **Inline chip editing** — double-click any selected value to rename it
- 🎯 **Boolean default selection** — pre-filter the report from a DAX measure
- 🌗 **Dark mode + container-aware scaling** out of the box
- 🔌 **Bring your own backend** — n8n, OpenAI, Claude, custom API, all OpenAI-compatible

## 8. Demo description (1-2 sentences)
A user types "projects related to renewable energy" into the slicer, the visual sends the query to a configured webhook, the AI returns matching project names (e.g. *Solar Site Program*, *Green Energy Optimization*), and the entire report filters to those projects in real time — including charts, cards, and tables that previously had no shared filter context.

## 9. Real-world use case
**Construction PM tracking**: a portfolio manager types "projects late vs their forecast finish" into the AI slicer. The webhook generates a SQL `WHERE` clause comparing `Actual Finish > Forecast Finish`, returns the matching project names, and the entire dashboard — Gantt, milestone cards, status counters — filters to overdue projects without any pre-built DAX measure or filter pane setup.

## 10. Privacy

**Default: no external calls.** Contains, Exact, and Fuzzy modes run entirely client-side inside the Power BI sandbox — data never leaves the report.

**AI mode is opt-in and self-hosted.** When enabled, the visual sends only the user's typed query (and the *names* of bound columns, never the data values) to the webhook URL you configure in the format pane. You control where that webhook lives — your own n8n instance, Make.com, a private REST endpoint, or a corporate proxy. The visual itself bundles no third-party AI keys, has no telemetry, and no traffic flows to the visual author or any third party. If you don't configure a webhook, AI mode does nothing.
