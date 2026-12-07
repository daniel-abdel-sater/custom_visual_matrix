"use strict";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService, formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import { valueFormatter } from "powerbi-visuals-utils-formattingutils";
import "./../style/visual.less";

import { buildColumnsCard, ColumnSource, dropdownValue, sanitizeSettings, VisualSettings } from "./settings";
import { buildColumns, buildModel, BuiltModel, dropNullColumns, SourceColumn } from "./dataModel";
import { cellSignature, sameRows } from "./modelCache";
import { cssVars, resolveTheme, Theme } from "./themes";
import { ColumnModel, RowModel, SearchKind, TotalKind } from "./types";
import { TableOptions, TableView } from "./render/table";
import { SortDir } from "./sorting";
import { toNumber, trueMinus } from "./format";
import { SizingMode } from "./layout";

import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import ISelectionId = powerbi.visuals.ISelectionId;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import DataView = powerbi.DataView;
import DataViewTable = powerbi.DataViewTable;

type Row = RowModel<ISelectionId>;
const VERSION = "2.6.1.0";

export class Visual implements IVisual {
    private host: IVisualHost;
    private root: HTMLElement;
    private selectionManager: ISelectionManager;
    private formattingSettingsService: FormattingSettingsService;
    private settings: VisualSettings = new VisualSettings();
    private view: TableView<ISelectionId>;
    private selected: ISelectionId[] = [];
    private model: BuiltModel<ISelectionId> | null = null;
    private table: DataViewTable | null = null;
    private ids = new Map<number, ISelectionId>();
    private lastDataView: DataView | undefined;
    private lastOptions: VisualUpdateOptions | null = null;
    private columnSources: ColumnSource[] = [];
    private seenSort: string | null = null;
    private tooltipFormatters: Array<(v: unknown) => string> = [];
    private rawRows: unknown[][] | null = null;
    private cellSig = "";
    private tipCache: { row: number; items: powerbi.extensibility.VisualTooltipDataItem[] } | null = null;
    /** v2.1 on-demand loading: more rows exist in Power BI / a fetch is running / "Load all" was clicked. */
    private hasMore = false;
    private fetching = false;
    private loadAll = false;
    /** A sort was sent to Power BI; its fresh query keeps "Load all". */
    private sortPending = false;
    private serverSortSent = "";
    /** v2.2: full row count from the optional "Total rows" measure (Power BI never sends it), or null. */
    private knownTotal: number | null = null;
    private exportTheme: Theme = resolveTheme();

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.root = document.createElement("div");
        this.root.className = "wpt-root";
        options.element.appendChild(this.root);
        this.selectionManager = this.host.createSelectionManager();
        this.formattingSettingsService = new FormattingSettingsService(this.host.createLocalizationManager());
        this.view = new TableView<ISelectionId>(this.root, {
            select: (row, multi) => this.select(row, multi),
            clearSelection: () => { void this.selectionManager.clear().then(() => { this.selected = []; this.view.refreshSelection(); }); this.selected = []; this.view.refreshSelection(); },
            isSelected: row => this.selected.length > 0 && this.selected.some(s => s.equals(this.idFor(row))),
            hostContextMenu: (row, x, y) => { void this.selectionManager.showContextMenu(row ? this.idFor(row) : <ISelectionId>{}, { x, y }); },
            showTooltip: (row, e) => this.tooltip(row, e, false),
            moveTooltip: (row, e) => this.tooltip(row, e, true),
            hideTooltip: () => this.host.tooltipService.hide({ immediately: true, isTouchEvent: false }),
            launchUrl: url => this.host.launchUrl(url),
            persistSort: (key, dir) => this.persistSort(key, dir),
            loadMore: () => this.loadMore(false),
            loadAll: () => this.loadMore(true),
            persistWidth: (key, width) => this.host.persistProperties({
                merge: [{ objectName: "columnFormat", selector: { metadata: key }, properties: { width } }]
            }),
            exportFile: (kind, content, fileName) => this.exportFile(kind, content, fileName),
            persistWrap: (key, wrap) => this.host.persistProperties({
                merge: [{ objectName: "columnFormat", selector: { metadata: key }, properties: { wrap } }]
            })
        });
        // Keeps the selected-row bar in sync with bookmarks / other visuals.
        this.selectionManager.registerOnSelectCallback((ids: ISelectionId[]) => { this.selected = ids; this.view.refreshSelection(); });
    }

    public update(options: VisualUpdateOptions): void {
        this.lastOptions = options;
        try {
            this.host.eventService?.renderingStarted(options);
            this.render(options);
            this.host.eventService?.renderingFinished(options);
        } catch (e) {
            const reason = e instanceof Error ? e.message : String(e);
            this.host.eventService?.renderingFailed(options, reason);
            this.view.renderError(`Something in the data or the settings couldn't be drawn (${reason}).`, () => {
                if (this.lastOptions) { this.model = null; this.update(this.lastOptions); }
            });
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const s = this.settings;
        const numberCols = this.model?.allColumns.filter(c => c.kind === "number" && c.type !== "delta") ?? [];
        const cards: formattingSettings.Cards[] = [s.theme, s.header];
        if (this.columnSources.length) cards.push(buildColumnsCard(this.columnSources, numberCols, this.sizing(), this.frozen()));
        cards.push(s.headerRow, s.search, s.copy, s.rows, s.totals, s.data, s.cardFrame);
        const model = new VisualSettings();
        Object.assign(model, s);
        model.cards = cards;
        return this.formattingSettingsService.buildFormattingModel(model);
    }

    /* ------------------------------------------------------------------ */

    private render(options: VisualUpdateOptions): void {
        const dataView = options.dataViews?.[0];
        this.settings = sanitizeSettings(this.formattingSettingsService.populateFormattingSettingsModel(VisualSettings, dataView));
        const s = this.settings;
        const theme = this.applyTheme();

        const table = dropNullColumns(dataView?.table);
        const valueCols = table?.columns.filter(c => c.roles?.["values"]) ?? [];
        if (!table || valueCols.length === 0) {
            this.model = null;
            this.columnSources = [];
            this.view.renderLanding();
            return;
        }

        // v2.1: Power BI sends 500 rows per query (capabilities window). More rows only on demand:
        // scrolling near the bottom loads the next 500, the "Load all" button keeps loading to the row limit.
        const rowLimit = Math.max(30000, Math.round(s.data.rowLimit.value));
        const allRows = table.rows ?? [];
        const isData = (options.type & powerbi.VisualUpdateType.Data) !== 0;
        if (isData) {
            this.fetching = false;
            // A fresh query (slicer, filter, ...) starts again at 500 rows — except one we caused by sorting.
            if (options.operationKind === undefined || options.operationKind === 0 /* Create */) {
                if (this.sortPending) this.sortPending = false; else this.loadAll = false;
            }
        }
        this.hasMore = !!dataView.metadata.segment && allRows.length < rowLimit;
        if (isData && this.loadAll && this.hasMore) this.fetching = this.host.fetchMoreData(true);
        const loading = this.fetching;
        const limitReached = allRows.length >= rowLimit && (dataView.metadata.segment || allRows.length > rowLimit) ? rowLimit : null;

        // Quick win 1: rebuild the rows only when the data or a cell-affecting setting changed.
        // Display-only changes (sort / width / wrap / sizing / frozen / alignment / totals / groups / links / theme)
        // come back from Power BI as a new dataView with identical rows: reuse the built rows, refresh columns only.
        const rowsForModel = allRows.length > rowLimit ? allRows.slice(0, rowLimit) : allRows;
        const cellSig = cellSignature(<SourceColumn[]>table.columns, dataView.metadata?.objects, rowLimit);
        // v2.1.1: fetchMoreData appends into the SAME dataView / rows array, so a row-count change must force a rebuild.
        const grown = !!this.model && rowsForModel.length !== this.model.rows.length;
        const reuseRows = !!this.model && !grown && dataView !== this.lastDataView && cellSig === this.cellSig
            && sameRows(this.rawRows, rowsForModel);
        if (reuseRows) {
            this.lastDataView = dataView;
            this.table = table;
            this.ids.clear();
            this.rawRows = rowsForModel;
            const cols = buildColumns<ISelectionId>({
                columns: <SourceColumn[]>table.columns, rows: [], visualObjects: dataView.metadata?.objects,
                numberFormatter: () => (v: number) => String(v), dateFormatter: () => (d: Date) => String(d)
            });
            this.model = { columns: cols.columns.filter(c => c.visible), allColumns: cols.columns, tooltipColumns: cols.tooltipColumns,
                fxColumns: cols.fxColumns, rows: this.model!.rows };
            this.columnSources = this.sourcesFor(this.model, table);
        }
        const dataChanged = !reuseRows && (dataView !== this.lastDataView || !this.model || grown);
        if (dataChanged) {
            this.cellSig = cellSig;
            this.rawRows = rowsForModel;
            this.lastDataView = dataView;
            this.table = table;
            this.ids.clear();
            const rows = allRows.length > rowLimit ? allRows.slice(0, rowLimit) : allRows;
            const locale = this.host.locale || undefined;
            const numberFormatter = (format: string | undefined): ((v: number) => string) => {
                const f = valueFormatter.create({ format: format ?? "#,0.##", cultureSelector: locale });
                return v => f.format(v);
            };
            const dateFormatter = (format: string): ((d: Date) => string) => {
                const f = valueFormatter.create({ format, cultureSelector: locale });
                return d => f.format(d);
            };
            this.model = buildModel<ISelectionId>({
                columns: <SourceColumn[]>table.columns,
                rows: rows,
                visualObjects: dataView.metadata?.objects,
                numberFormatter,
                dateFormatter
            });
            this.columnSources = this.sourcesFor(this.model, table);
            this.tooltipFormatters = table.columns.map(c => {
                if (c.type?.dateTime) {
                    const f = valueFormatter.create({ format: c.format, cultureSelector: locale });
                    return (v: unknown) => v === null || v === undefined ? "–" : f.format(v);
                }
                const f = valueFormatter.create({ format: c.format, cultureSelector: locale });
                return (v: unknown) => v === null || v === undefined || v === "" ? "–" : trueMinus(f.format(v));
            });
        }

        if (this.model!.columns.length === 0) { this.view.renderLanding(true); return; }
        // Same value on every row (the measure ignores the row grouping), so row 0 is enough.
        const totalIdx = table.columns.findIndex(c => c.roles?.["totalRows"]);
        this.knownTotal = totalIdx >= 0 ? toNumber(allRows[0]?.[totalIdx]) : null;
        const persisted = this.readPersisted(dataView);
        const opts = this.tableOptions(theme, loading, allRows.length, limitReached);
        this.view.setData(this.model!.columns, this.model!.rows, opts, persisted, dataChanged);
        this.syncServerSort(dataView);
    }

    private sourcesFor(model: BuiltModel<ISelectionId>, table: DataViewTable): ColumnSource[] {
        return model.allColumns.map((m, position) => ({
            model: m,
            objects: table.columns[m.index].objects,
            position,
            firstVisible: m === model.columns[0],
            numericSource: !!(table.columns[m.index].type?.numeric || table.columns[m.index].type?.integer)
        }));
    }

    /** Format › Columns › Column sizing (whole-table, no selector). */
    /**
     * Power BI file download API (ExportContent privilege). Needs the tenant admin switch
     * "allow downloads from custom visuals"; works in Desktop and the Service only; 30 MB limit.
     */
    private async exportFile(kind: "xlsx" | "csv", content: string, fileName: string): Promise<string | null> {
        const ds = this.host.downloadService;
        if (!ds) return "This Power BI host doesn't offer downloads from custom visuals (Desktop and the Service only).";
        try {
            const status = await ds.exportStatus();
            if (status === powerbi.PrivilegeStatus.DisabledByAdmin) {
                return "Your Power BI admin has turned off downloads from custom visuals (tenant setting). Ask them to enable it, or use Copy table.";
            }
            if (status === powerbi.PrivilegeStatus.NotSupported) {
                return "Downloads from custom visuals aren't supported here (Desktop and the Service only).";
            }
            if (status === powerbi.PrivilegeStatus.NotDeclared) {
                return "This version of the visual doesn't declare the export permission.";
            }
            const ok = await ds.exportVisualsContent(content, fileName, kind === "xlsx" ? "base64" : "csv",
                kind === "xlsx" ? "Excel workbook" : "CSV file");
            return ok ? null : "The download was cancelled.";
        } catch (e) {
            return `The export failed (${e instanceof Error ? e.message : String(e)}).`;
        }
    }

    /** Format › Columns › Frozen columns (whole-table, no selector). */
    private frozen(): number {
        const v = Number(this.lastDataView?.metadata?.objects?.["columnFormat"]?.["frozen"] ?? 0);
        return isFinite(v) ? Math.max(0, Math.min(5, Math.round(v))) : 0;
    }

    private sizing(): SizingMode {
        const v = String(this.lastDataView?.metadata?.objects?.["columnFormat"]?.["sizing"] ?? "grow");
        return v === "equal" || v === "content" ? v : "grow";
    }

    /** fx chain report: slots → extra columns (relatedObjects) → row values → applied colours. */
    private diagnosticsText(): string {
        const m = this.model, t = this.table;
        if (!m || !t) return "fx diagnostics: no data";
        const L: string[] = [];
        const show = (v: unknown): string => v === null || v === undefined ? "∅" : typeof v === "object" ? JSON.stringify(v) : String(v);
        L.push("FX DIAGNOSTICS · Advanced Table " + VERSION);
        L.push(`hidden columns: ${m.allColumns.filter(c => !c.visible).map(c => c.name).join(", ") || "(none)"}`);
        L.push(`table.columns: ${t.columns.length} (visible ${m.columns.length}, tooltips ${m.tooltipColumns.length}, fx-output ${m.fxColumns.length}) · rows: ${t.rows?.length ?? 0}`);
        const cf = (this.lastDataView?.metadata?.objects?.["columnFormat"] ?? {}) as Record<string, unknown>;
        const slotKeys = Object.keys(cf).filter(k => /^c\d+_/.test(k));
        L.push(`1) metadata.objects.columnFormat slot keys: ${slotKeys.length ? slotKeys.map(k => `${k}=${show(cf[k])}`).join(" · ") : "(none)"}`);
        L.push("2) columns with relatedObjects (any object):");
        let anyRel = false;
        t.columns.forEach((c, i) => {
            const rel = (c as unknown as { relatedObjects?: Record<string, unknown> }).relatedObjects;
            if (!rel) return;
            anyRel = true;
            L.push(`   [${i}] "${c.displayName}" query=${c.queryName ?? "?"} roles=${Object.keys(c.roles ?? {}).join(",") || "-"} relatedObjects=${JSON.stringify(rel)}`);
            const vals = (t.rows ?? []).slice(0, 5).map(r => show(r[i]));
            L.push(`       rows[0..4][${i}] = ${vals.join(" | ")}`);
        });
        if (!anyRel) L.push("   (none) → Power BI returned no fx-output column. Check: fx rule applied? capability rule block loaded (re-add the visual)?");
        L.push("2b) per-row objects (rows[0..2].objects):");
        const rowObjs = (t.rows ?? []).slice(0, 3).map(r => (r as unknown as { objects?: unknown }).objects);
        L.push(rowObjs.some(o => o) ? rowObjs.map((o, i) => `   row ${i}: ${JSON.stringify(o)?.slice(0, 600)}`).join("\n") : "   (none)");
        L.push("2c) column objects (table.columns[i].objects, non-empty):");
        let anyColObj = false;
        t.columns.forEach((c, i) => {
            if (!c.objects) return;
            anyColObj = true;
            L.push(`   [${i}] "${c.displayName}": ${JSON.stringify(c.objects).slice(0, 500)}`);
        });
        if (!anyColObj) L.push("   (none)");
        L.push(`2d) metadata.objects: ${JSON.stringify(this.lastDataView?.metadata?.objects ?? {}).slice(0, 900)}`);
        L.push("3) visible column → slot → fx column index (font / bg / accent):");
        m.columns.forEach(c => {
            L.push(`   ${c.slot >= 0 ? "c" + c.slot : "--"}  ${c.name}  font=${c.fx.font} bg=${c.fx.bg} accent=${c.fx.accent}  const font=${c.constFont ?? "-"} bg=${c.constBg ?? "-"} accent=${c.constAccent ?? "-"}`);
        });
        L.push("4) colours applied to the first 5 source rows (font / bg / accent):");
        m.columns.filter(c => c.fx.font >= 0 || c.fx.bg >= 0 || c.fx.accent >= 0 || c.constFont || c.constBg || c.constAccent).forEach(c => {
            const cells = m.rows.slice(0, 5).map(r => { const x = r.cells[c.index]; return `${x?.font ?? "-"}/${x?.bg ?? "-"}/${x?.accent ?? "-"}`; });
            L.push(`   ${c.name}: ${cells.join(" | ")}`);
        });
        return L.join("\n");
    }

    private applyTheme(): Theme {
        const s = this.settings;
        const hex = (c: formattingSettings.ColorPicker): string => c.value?.value ?? "";
        const overrides = {
            primary: hex(s.theme.primary), primaryHover: hex(s.theme.primaryHover), teal: hex(s.theme.teal),
            headerBg: hex(s.headerRow.background), headerFont: hex(s.headerRow.fontColor)
        };
        let theme = resolveTheme(overrides, dropdownValue(s.theme.mode));
        // Excel is always a white sheet: export with the Light palette whatever the Mode.
        this.exportTheme = resolveTheme(overrides, "light");
        const p = this.host.colorPalette;
        if (p.isHighContrast) {
            const fg = p.foreground?.value ?? "#000000";
            const bg = p.background?.value ?? "#FFFFFF";
            const sel = p.foregroundSelected?.value ?? fg;
            const st = { solid: fg, tint: bg, text: fg };
            theme = {
                ...theme, primary: fg, primaryHover: sel, teal: fg, ink: fg, text: fg, muted: fg,
                mode: "light", hdrBg: fg, hdrFg: bg, lineStrong: fg, border: fg, gridline: fg, canvas: bg, surface: bg, card: bg, onPrimary: bg,
                status: { positive: st, warning: st, negative: st, neutral: st, notDefined: st },
                seq: theme.seq.map(() => ({ solid: fg, tint: bg }))
            };
        }
        const vars = cssVars(theme);
        for (const [k, v] of Object.entries(vars)) this.root.style.setProperty(k, v);
        this.root.style.colorScheme = theme.mode === "light" || p.isHighContrast ? "light" : "dark";
        if (p.isHighContrast) this.root.style.setProperty("--selected", p.foregroundSelected?.value ?? "#000");
        else this.root.style.removeProperty("--selected");
        return theme;
    }

    private tableOptions(theme: Theme, loading: boolean, loadedRows: number, limitReached: number | null): TableOptions {
        const s = this.settings;
        const locale = this.host.locale || "en-US";
        const intFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
        const totalFormatters = new Map<string, (v: number) => string>();
        return {
            theme,
            exportTheme: this.exportTheme,
            highContrast: !!this.host.colorPalette.isHighContrast,
            header: {
                show: s.header.show.value,
                eyebrow: s.header.eyebrow.value,
                title: s.header.title.value,
                context: s.header.context.value,
                showCopy: s.header.showCopy.value,
                showClear: s.header.showClear.value,
                showExport: s.header.showExport.value
            },
            search: {
                show: s.search.show.value,
                defaultType: <SearchKind>(dropdownValue(s.search.defaultType) || "contains"),
                showTypeButton: s.search.showTypeButton.value,
                bulk: s.search.bulk.value,
                hint: s.search.hint.value,
                hintText: s.search.hintText.value
            },
            copy: {
                value: s.copy.copyValue.value,
                column: s.copy.copyColumn.value,
                table: s.copy.copyTable.value,
                threshold: s.copy.threshold.value
            },
            density: dropdownValue(s.rows.density) === "compact" ? "compact" : "comfortable",
            valueFontSize: s.rows.fontSize.value,
            headerFontSize: s.headerRow.fontSize.value,
            sizing: this.sizing(),
            allColumns: this.model?.allColumns ?? [],
            sourceFormat: (col: ColumnModel) => this.table?.columns[col.index]?.format,
            sheetName: s.header.title.value || "Advanced Table",
            frozen: this.frozen(),
            dividers: s.rows.dividers.value,
            gridlines: s.rows.gridlines.value,
            totals: { show: s.totals.show.value, label: s.totals.label.value },
            frame: s.cardFrame.show.value,
            loading: { active: loading, rows: loadedRows },
            paging: { hasMore: this.hasMore, all: this.loadAll },
            diagnostics: s.data.diagnostics.value ? this.diagnosticsText() : null,
            limitReached,
            knownTotal: this.knownTotal,
            allowInteractions: this.host.hostCapabilities?.allowInteractions !== false,
            formatCount: n => intFmt.format(n),
            formatTotal: (col: ColumnModel, v: number, kind: TotalKind) => {
                if (kind === "count") return intFmt.format(v);
                let f = totalFormatters.get(col.key);
                if (!f) {
                    const src = this.table?.columns[col.index];
                    const vf = valueFormatter.create({ format: src?.format ?? "#,0.##", cultureSelector: locale });
                    f = (x: number) => trueMinus(vf.format(x));
                    totalFormatters.set(col.key, f);
                }
                return f(v);
            }
        };
    }

    /** Sort from the hidden "state" object (widths live in each column's Width setting); only handed over when they changed (no update loops). */
    private readPersisted(dataView: DataView): { sort?: { key: string; dir: SortDir } | null; widths?: Record<string, number> | null } {
        const st = dataView.metadata?.objects?.["state"] ?? {};
        const out: { sort?: { key: string; dir: SortDir } | null; widths?: Record<string, number> | null } = {};
        const sortStr = `${st["sortKey"] ?? ""}|${st["sortDir"] ?? ""}`;
        if (sortStr !== this.seenSort) {
            this.seenSort = sortStr;
            const key = String(st["sortKey"] ?? "");
            out.sort = key ? { key, dir: st["sortDir"] === "desc" ? "desc" : "asc" } : null;
        }
        return out;
    }

    /** Next 500 rows (scroll) or everything up to the row limit ("Load all"). */
    private loadMore(all: boolean): void {
        if (!this.hasMore) return;
        if (all) this.loadAll = true;
        if (!this.fetching) this.fetching = this.host.fetchMoreData(true);
        this.rerender();
    }

    /** Redraw with the current dataView (loading state changed, no new data yet). */
    private rerender(): void {
        if (!this.model) return;
        const opts = this.tableOptions(this.applyTheme(), this.fetching, this.table?.rows?.length ?? 0, null);
        this.view.setData(this.model.columns, this.model.rows, opts, {}, false);
    }

    /**
     * v2.1: the sort runs in Power BI's query, so the first 500 rows are the real top rows of the sort.
     * Also catches reports saved with a local-only sort (v2.0 and older): sent once when the query isn't sorted that way.
     */
    private syncServerSort(dataView: DataView): void {
        const st = dataView.metadata?.objects?.["state"] ?? {};
        const key = String(st["sortKey"] ?? "");
        const dir: SortDir = st["sortDir"] === "desc" ? "desc" : "asc";
        const want = key ? `${key}|${dir}` : "";
        const col = key ? this.model?.allColumns.find(c => c.key === key) : undefined;
        const src = col ? this.table?.columns[col.index] : undefined;
        const queried = src?.sort === (dir === "desc" ? 2 : 1);
        if (!want || queried || want === this.serverSortSent) return;
        this.applyServerSort(key, dir);
    }

    private applyServerSort(key: string | null, dir: SortDir): void {
        const host = <IVisualHost & { applyCustomSort?: (a: powerbi.extensibility.visual.CustomVisualApplyCustomSortArgs) => void }>this.host;
        this.serverSortSent = key ? `${key}|${dir}` : "";
        if (typeof host.applyCustomSort !== "function") return;
        const col = key ? this.model?.allColumns.find(c => c.key === key) : undefined;
        const queryName = col ? this.table?.columns[col.index]?.queryName : undefined;
        if (key && !queryName) return;
        try {
            host.applyCustomSort({
                sortDescriptors: queryName
                    ? [{ queryName, sortDirection: dir === "desc" ? 2 /* Descending */ : 1 /* Ascending */ }]
                    : []
            });
            this.sortPending = this.loadAll;
        } catch { /* older hosts: local sort only */ }
    }

    private persistSort(key: string | null, dir: SortDir): void {
        this.applyServerSort(key, dir);
        this.seenSort = `${key ?? ""}|${key ? dir : ""}`;
        this.host.persistProperties({
            merge: [{ objectName: "state", selector: null, properties: { sortKey: key ?? "", sortDir: key ? dir : "" } }]
        });
    }

    private idFor(row: Row): ISelectionId {
        let id = this.ids.get(row.index);
        if (!id && this.table) {
            id = this.host.createSelectionIdBuilder().withTable(this.table, row.index).createSelectionId();
            this.ids.set(row.index, id);
        }
        return id!;
    }

    private select(row: Row, multi: boolean): void {
        const id = this.idFor(row);
        if (!multi && this.selected.length === 1 && this.selected[0].equals(id)) {
            void this.selectionManager.clear().then(() => { this.selected = []; this.view.refreshSelection(); });
            this.selected = [];
        } else {
            void this.selectionManager.select(id, multi).then(ids => { this.selected = <ISelectionId[]>ids; this.view.refreshSelection(); });
            this.selected = multi ? (this.selected.some(s => s.equals(id)) ? this.selected.filter(s => !s.equals(id)) : [...this.selected, id]) : [id];
        }
        this.view.refreshSelection();
    }

    private tooltip(row: Row, e: MouseEvent, move: boolean): void {
        if (!this.model || !this.table) return;
        const r = this.root.getBoundingClientRect();
        const coordinates = [e.clientX - r.left, e.clientY - r.top];
        const base = { coordinates, isTouchEvent: false, identities: [this.idFor(row)] };
        // Quick win 6: build the tooltip items once per hovered row, reuse them while the mouse moves.
        if (!this.tipCache || this.tipCache.row !== row.index || !move) this.tipCache = { row: row.index, items: this.tooltipItems(row) };
        const dataItems = this.tipCache.items;
        if (move) { this.host.tooltipService.move({ ...base, dataItems }); return; }
        this.host.tooltipService.show({ ...base, dataItems });
    }

    private tooltipItems(row: Row): powerbi.extensibility.VisualTooltipDataItem[] {
        const m = this.model!;
        const items: powerbi.extensibility.VisualTooltipDataItem[] = m.columns.map(c => {
            const cell = row.cells[c.index];
            return { displayName: c.name, value: cell && !cell.blank ? cell.text : "–" };
        });
        for (const i of m.tooltipColumns) {
            const src = this.table!.columns[i];
            items.push({ displayName: src.displayName, value: this.tooltipFormatters[i](row.cells[i]?.raw) });
        }
        return items;
    }
}
