/* Virtualised DOM table: header strip, sticky header + filter row + total row, footer (spec §4, §7, §8, §11, §12). */

import { contrastText, headerVars, Theme } from "../themes";
import { ColumnFilter, ColumnModel, DateOp, emptyFilter, NumOp, RowModel, SearchKind, TotalKind } from "../types";
import {
    CHOICE_NONE, CHOICE_NOTHING, DATE_OPS, filterRows, isFilterActive, isNoInputKind, NUM_OPS_FULL, parseTerms,
    pasteAsList, SEARCH_KINDS, termCount, valueCounts
} from "../filtering";
import { columnMax, computeTotal, SortDir, sortIndices } from "../sorting";
import { buildColumnText, buildTsv, plural } from "../copyText";
import { fillTemplate } from "../format";
import { CellContext, renderCell } from "./cells";
import { button, el, icon } from "./dom";
import { Layers, MenuEntry, zoomOf } from "./menus";
import { copyText } from "../clipboard";
import { layoutColumnWidths, SizingMode } from "../layout";
import { buildLinkUrl, distinctValues, groupSpans, hasGroups } from "../layoutHelpers";
import { buildCsv, buildXlsx, ExportInput, MAX_EXPORT_BYTES, toBase64 } from "../exporter";

export interface TableOptions {
    theme: Theme;
    /** Light palette used for the Excel export (a white sheet), whatever the Mode. */
    exportTheme?: Theme;
    highContrast: boolean;
    header: { show: boolean; eyebrow: string; title: string; context: string; showCopy: boolean; showClear: boolean; showExport: boolean };
    search: { show: boolean; defaultType: SearchKind; showTypeButton: boolean; bulk: boolean; hint: boolean; hintText: string };
    copy: { value: boolean; column: boolean; table: boolean; threshold: number };
    density: "comfortable" | "compact";
    /** Unified text sizes (px); a column's own size overrides. Defaults 14 / 13. */
    valueFontSize?: number;
    headerFontSize?: number;
    sizing: SizingMode;
    /** Number of leading visible columns kept in place while scrolling sideways. */
    frozen: number;
    /** Every Columns-well field incl. hidden ones (Link URL placeholders). */
    allColumns: ColumnModel[];
    /** Model format string of a column (Excel number formats). */
    sourceFormat: (col: ColumnModel) => string | undefined;
    /** Workbook / file base name (header title or "Table"). */
    sheetName: string;
    dividers: boolean;
    gridlines: boolean;
    totals: { show: boolean; label: string };
    frame: boolean;
    loading: { active: boolean; rows: number };
    /** v2.1: more rows exist in Power BI; all = "Load all" is running. */
    paging?: { hasMore: boolean; all: boolean };
    limitReached: number | null;
    /** Full row count from the optional "Total rows" measure; null/absent = unknown. */
    knownTotal?: number | null;
    allowInteractions: boolean;
    /** Format › Data › Show fx diagnostics: text for the overlay panel, or null. */
    diagnostics: string | null;
    formatTotal: (col: ColumnModel, value: number, kind: TotalKind) => string;
    formatCount: (n: number) => string;
}

export interface TableCallbacks<Id> {
    select(row: RowModel<Id>, multi: boolean): void;
    clearSelection(): void;
    isSelected(row: RowModel<Id>): boolean;
    hostContextMenu(row: RowModel<Id> | null, x: number, y: number): void;
    showTooltip(row: RowModel<Id>, e: MouseEvent): void;
    moveTooltip(row: RowModel<Id>, e: MouseEvent): void;
    hideTooltip(): void;
    launchUrl(url: string): void;
    persistSort(key: string | null, dir: SortDir): void;
    /** Saves a column width into the column's format-pane Width (0 = auto). */
    persistWidth(key: string, width: number): void;
    /** Hands a built file to Power BI's download API. Resolves null on success, else a message for the user. */
    exportFile(kind: "xlsx" | "csv", content: string, fileName: string): Promise<string | null>;
    persistWrap(key: string, wrap: boolean): void;
    /** v2.1: next 500 rows (scroll near the bottom). */
    loadMore?(): void;
    /** v2.1: keep loading until every row (up to the row limit) is here. */
    loadAll?(): void;
}

interface Sort { key: string; dir: SortDir; }

const HEADER_H = 40;
const GROUP_H = 28;
const MIN_W = 60;
const BUFFER = 20;

export class TableView<Id> {
    private layers: Layers;
    private card: HTMLElement;
    private cols: ColumnModel[] = [];
    private rows: RowModel<Id>[] = [];
    private opts!: TableOptions;

    // Local (non-persisted) state.
    private filters: Record<string, ColumnFilter> = {};
    private sort: Sort | null = null;
    private userW: Record<string, number> = {};
    private defaultW: Record<string, number> = {};
    private contentW: Record<string, number> = {};
    private filterRowOpen = false;
    private view: number[] = [];
    private focus = { r: 0, c: 0 };
    private hoverRow = -1;

    // DOM refs for partial refresh.
    private scroll: HTMLElement | null = null;
    private table: HTMLTableElement | null = null;
    private colEls: HTMLTableColElement[] = [];
    private tbody: HTMLTableSectionElement | null = null;
    private tfoot: HTMLTableSectionElement | null = null;
    private footEl: HTMLElement | null = null;
    private ctxEl: HTMLElement | null = null;
    private thEls: HTMLTableCellElement[] = [];
    private filterEls: Record<string, { sync: () => void }> = {};

    // Virtualisation.
    private heights: number[] = [];
    private tops: number[] = [0];
    private range: [number, number] = [-1, -1];
    private rafPending = false;
    private applyTimer = 0;
    private widthTimer = 0;
    private dataKey = "";
    private lastAvail = 0;
    private barMaxCache = new Map<string, number>();
    private frozenLeft: number[] = [];           // left offset (px) per frozen visible column
    private viewKey = "";                        // quick win 2: memoised filtered + sorted order
    private viewRows: RowModel<Id>[] | null = null;
    private viewVersion = 0;
    private totalsCache = new Map<string, number | null>();
    private layoutSig = "";                      // quick win 3: light update when only the viewport changed
    private breakpoint = "";
    private wasLoading = false;
    private tipRaf = 0;
    private tipEvent: MouseEvent | null = null;
    private filterThs: HTMLTableCellElement[] = [];
    private groupThs: HTMLTableCellElement[] = [];

    constructor(private root: HTMLElement, private cb: TableCallbacks<Id>) {
        this.card = el("div", "wpt-card");
        root.appendChild(this.card);
        this.layers = new Layers(root);
    }

    /* ------------------------------------------------------------------ public */

    setData(cols: ColumnModel[], rows: RowModel<Id>[], opts: TableOptions, persisted: { sort?: Sort | null; widths?: Record<string, number> | null }, dataChanged: boolean): void {
        const prevKeys = this.cols.map(c => c.key).join("|");
        if (rows !== this.rows || cols !== this.cols) this.barMaxCache.clear();
        this.cols = cols;
        this.rows = rows;
        this.opts = opts;
        const keys = cols.map(c => c.key).join("|");
        if (keys !== prevKeys) {
            // Drop searches for columns that left the field well.
            for (const k of Object.keys(this.filters)) if (!cols.some(c => c.key === k)) delete this.filters[k];
            this.focus = { r: 0, c: 0 };
        }
        if (persisted.sort !== undefined) this.sort = persisted.sort && cols.some(c => c.key === persisted.sort!.key) ? persisted.sort : null;
        // Pending drag widths: drop them once Power BI hands the saved Width back in the column settings.
        for (const k of Object.keys(this.userW)) {
            const c = cols.find(x => x.key === k);
            if (!c || c.width === this.userW[k]) delete this.userW[k];
        }
        // Quick win 4: estimate widths when the columns change or new data arrives, but not for every
        // fetchMoreData segment (widths would jump while loading).
        const colKey = cols.map(c => `${c.key}:${c.type}:${c.display}`).join("|");
        if (colKey !== this.dataKey || (dataChanged && !this.wasLoading)) {
            this.defaultW = this.estimateWidths();
            this.dataKey = colKey;
        }
        this.wasLoading = opts.loading.active;
        // Quick win 3: same rows, same settings, same breakpoint → only re-fit widths and redraw the body.
        const sig = this.signature();
        const bp = this.currentBreakpoint();
        if (this.scroll && this.table && rows === this.viewRows && persisted.sort === undefined
            && sig === this.layoutSig && bp === this.breakpoint) {
            this.relayout();
            return;
        }
        this.layoutSig = sig;
        this.breakpoint = bp;
        this.render();
    }

    /** Settings fingerprint (columns + options, functions excluded). */
    private signature(): string {
        const o = this.opts;
        const plain = {
            header: o.header, search: o.search, copy: o.copy, density: o.density, dividers: o.dividers, gridlines: o.gridlines,
            totals: o.totals, frame: o.frame, loading: o.loading, paging: o.paging, limitReached: o.limitReached, known: o.knownTotal, sizing: o.sizing, frozen: o.frozen,
            theme: o.theme, hc: o.highContrast, ai: o.allowInteractions, diag: o.diagnostics, sheet: o.sheetName,
            all: o.allColumns.map(c => `${c.key}:${c.name}:${c.visible}`), userW: this.userW, sort: this.sort
        };
        return JSON.stringify([plain, this.cols], (k, v) => k === "weightCol" ? (v ? (<ColumnModel>v).key : null) : v);
    }

    private currentBreakpoint(): string {
        const w = this.root.clientWidth, h = this.root.clientHeight;
        return `${w < 720}|${w < 400 || h < 240}|${w >= 720}`;
    }

    /** Viewport-only update: re-fit widths, redraw the visible rows, keep everything else. */
    private relayout(): void {
        this.layoutWidths();
        this.range = [-1, -1];
        this.renderBody(true);
        if (this.scroll && Math.abs(this.scroll.clientWidth - this.lastAvail) > 0.5) { this.layoutWidths(); this.renderBody(true); }
    }

    /** Re-applies selection styling (selection changed from outside, e.g. a bookmark). */
    refreshSelection(): void {
        if (!this.tbody) return;
        this.tbody.querySelectorAll<HTMLTableRowElement>("tr.wpt-tr").forEach(tr => {
            const row = this.rows[this.view[Number(tr.dataset.i)]];
            const sel = !!row && this.cb.isSelected(row);
            tr.classList.toggle("sel", sel);
            tr.setAttribute("aria-selected", String(sel));
        });
    }

    clearAll(): void {
        this.filters = {};
        if (this.sort) this.cb.persistSort(null, "asc");     // quick win 8: no persist round-trip when there was no sort
        this.sort = null;
        this.cb.clearSelection();
        this.render();
    }

    renderError(reason: string, retry: () => void): void {
        this.layers.closeMenu();
        this.card.replaceChildren();
        this.card.className = "wpt-card" + (this.opts?.frame ? " framed" : "");
        const p = el("div", "wpt-error");
        p.setAttribute("role", "alert");
        const ic = el("span", "wpt-error-ic", "!");
        p.appendChild(ic);
        const body = el("div", "wpt-error-b");
        body.appendChild(el("div", "wpt-error-t", "Couldn't load this table"));
        body.appendChild(el("div", "wpt-error-r", reason));
        body.appendChild(el("div", "wpt-error-c", `Reference: WPT-${Date.now().toString(36).toUpperCase()}`));
        body.appendChild(button("wpt-btn wpt-retry", "Retry", retry));
        p.appendChild(body);
        this.card.appendChild(p);
    }

    renderLanding(allHidden = false): void {
        this.card.replaceChildren();
        this.card.className = "wpt-card";
        const l = el("div", "wpt-landing");
        if (allHidden) {
            l.append("All columns are hidden. Turn one on in ");
            l.appendChild(el("b", "", "Format › Columns › Show column"));
            l.append(".");
        } else {
            l.append("Add fields to ");
            l.appendChild(el("b", "", "Columns"));
            l.append(" to build the table.");
        }
        this.card.appendChild(l);
    }

    /* ------------------------------------------------------------------ render */

    private valueFs(col: ColumnModel): number { return col.valueFontSize ?? this.opts.valueFontSize ?? 14; }
    private headerFs(col: ColumnModel): number { return col.headerFontSize ?? this.opts.headerFontSize ?? 13; }
    /** Row / header heights grow 2 px per px of text above the defaults (14 values, 13 headers); never shrink below the density. */
    private get rowH(): number {
        const base = this.opts.density === "compact" ? 32 : 40;
        return base + Math.max(0, Math.round((Math.max(14, ...this.cols.map(c => this.valueFs(c))) - 14) * 2));
    }
    private get hdrH(): number {
        return HEADER_H + Math.max(0, Math.round((Math.max(13, ...this.cols.map(c => this.headerFs(c))) - 13) * 2));
    }
    private get hasWrap(): boolean { return this.cols.some(c => c.wrap); }

    private render(): void {
        const o = this.opts;
        // Keep focus / caret in a filter input across re-renders.
        const active = <HTMLElement | null>this.root.ownerDocument.activeElement;
        const focusKey = active?.dataset?.fk;
        const caret = active instanceof HTMLInputElement ? [active.selectionStart, active.selectionEnd] : null;
        const prevScroll = this.scroll ? [this.scroll.scrollTop, this.scroll.scrollLeft] : [0, 0];

        this.layers.closeMenu();
        this.card.replaceChildren();
        const w = this.root.clientWidth, h = this.root.clientHeight;
        const narrow = w < 720;
        const tiny = w < 400 || h < 240;
        this.card.className = "wpt-card"
            + (o.frame ? " framed" : "")
            + (narrow ? " narrow" : "")
            + (o.density === "compact" ? " compact" : "")
            + (o.dividers ? "" : " no-div")
            + (o.gridlines ? " grid" : "")
            + (o.highContrast ? " wpt-hc" : "");
        this.card.style.setProperty("--valFs", `${o.valueFontSize ?? 14}px`);
        this.card.style.setProperty("--hdrFs", `${o.headerFontSize ?? 13}px`);
        this.card.style.setProperty("--rowH", `${this.rowH}px`);
        this.card.style.setProperty("--hdrH", `${this.hdrH}px`);

        const showFilterRow = o.search.show && (!tiny || this.filterRowOpen);
        if (o.header.show) this.card.appendChild(this.renderStrip(narrow, tiny && o.search.show));

        const frame = el("div", "wpt-frame");
        const scroll = el("div", "wpt-scroll");
        frame.appendChild(scroll);
        this.card.appendChild(frame);
        this.scroll = scroll;

        const table = el("table", "wpt-table");
        this.table = table;
        const cg = el("colgroup");
        this.colEls = this.cols.map(() => { const c = el("col"); cg.appendChild(c); return c; });
        table.appendChild(cg);

        const thead = el("thead");
        const headerRow = this.renderHeaderRow();
        const groups = hasGroups(this.cols) ? groupSpans(this.cols) : null;
        this.groupThs = [];
        if (groups) {
            // Group band row: grouped columns share a band; solo columns take both header rows (rowSpan 2).
            const gr = el("tr", "wpt-gr");
            for (const g of groups) {
                if (g.label) {
                    const th = el("th", "wpt-gth", g.label);
                    th.colSpan = g.span;
                    th.scope = "colgroup";
                    th.title = g.label;
                    th.dataset.gs = String(g.start);
                    th.dataset.ge = String(g.start + g.span - 1);
                    gr.appendChild(th);
                    this.groupThs.push(th);
                } else {
                    const th = this.thEls[g.start];
                    th.rowSpan = 2;
                    th.classList.add("wpt-th-solo");
                    gr.appendChild(th);                 // moves it out of the lower header row
                }
            }
            thead.appendChild(gr);
            headerRow.querySelectorAll<HTMLElement>("th.wpt-th").forEach(th => { th.style.top = `${GROUP_H}px`; });
        }
        thead.appendChild(headerRow);
        const headTop = (groups ? GROUP_H : 0) + this.hdrH;
        if (showFilterRow) {
            const fr = this.renderFilterRow();
            this.filterThs.forEach(th => { th.style.top = `${headTop}px`; });
            thead.appendChild(fr);
        } else this.filterThs = [];
        table.appendChild(thead);
        this.tbody = el("tbody");
        table.appendChild(this.tbody);
        this.tfoot = el("tfoot");
        table.appendChild(this.tfoot);
        scroll.appendChild(table);

        if (o.diagnostics) {
            const d = el("div", "wpt-diag");
            d.setAttribute("role", "region");
            d.setAttribute("aria-label", "fx diagnostics");
            const pre = el("pre", "", o.diagnostics);
            d.appendChild(pre);
            d.addEventListener("mousedown", e => e.stopPropagation());
            d.addEventListener("click", e => e.stopPropagation());
            d.addEventListener("contextmenu", e => e.stopPropagation());
            this.card.appendChild(d);
        }
        this.footEl = el("div", "wpt-foot");
        this.card.appendChild(this.footEl);

        this.layoutWidths();
        this.wireBody();
        this.computeView();
        this.resetHeights();
        this.renderBody(true);
        this.renderTotals();
        this.renderFooter();
        // The vertical scrollbar appears once the body is drawn: re-fit the columns to the new width.
        if (Math.abs(scroll.clientWidth - this.lastAvail) > 0.5) this.layoutWidths();

        scroll.scrollTop = prevScroll[0];
        scroll.scrollLeft = prevScroll[1];
        if (prevScroll[0]) this.renderBody(true);
        scroll.addEventListener("scroll", () => this.onScroll(), { passive: true });

        if (focusKey) {
            const t = <HTMLElement | null>this.card.querySelector(`[data-fk="${CSS.escape(focusKey)}"]`);
            if (t) {
                t.focus({ preventScroll: true });
                if (t instanceof HTMLInputElement && caret) { try { t.setSelectionRange(caret[0], caret[1]); } catch { /* not a text input */ } }
            }
        }
    }

    private renderStrip(narrow: boolean, filterToggle: boolean): HTMLElement {
        const o = this.opts;
        const strip = el("div", "wpt-strip");
        const left = el("div", "wpt-strip-l");
        if (o.header.eyebrow) left.appendChild(el("div", "wpt-eyebrow", o.header.eyebrow));
        const line = el("div", "wpt-titleline");
        if (o.header.title) line.appendChild(el("span", "wpt-title", o.header.title));
        this.ctxEl = el("span", "wpt-context");
        line.appendChild(this.ctxEl);
        left.appendChild(line);
        strip.appendChild(left);

        const right = el("div", "wpt-strip-r");
        const mk = (ic: string, label: string, fn: () => void, extra = ""): HTMLButtonElement => {
            const b = button(`wpt-btn ${narrow ? "wpt-icon-btn" : "wpt-ghost"} ${extra}`, "", fn, label);
            b.appendChild(icon(ic));
            if (!narrow) b.appendChild(el("span", "", label));
            b.title = label;
            return b;
        };
        if (filterToggle) {
            const t = mk("funnel", this.filterRowOpen ? "Hide column search" : "Show column search", () => { this.filterRowOpen = !this.filterRowOpen; this.render(); }, "wpt-icon-btn");
            t.setAttribute("aria-pressed", String(this.filterRowOpen));
            right.appendChild(t);
        }
        if (o.header.showCopy && o.copy.table) right.appendChild(mk("copy", "Copy table", () => this.copyTable()));
        if (o.header.showExport) {
            const exp: HTMLButtonElement = mk("download", "Export", () => this.openExportMenu(exp));
            exp.setAttribute("aria-haspopup", "menu");
            right.appendChild(exp);
        }
        if (o.header.showClear) right.appendChild(mk("clear", "Clear all", () => this.clearAll()));
        if (o.paging?.hasMore && this.cb.loadAll) {
            const busy = o.paging.all;
            const la = mk("rows", busy ? "Loading all…" : "Load all", () => this.cb.loadAll!(), "wpt-loadall");
            la.disabled = busy;
            la.title = busy ? "Loading every row…" : "Load every row (Power BI sends 500 at a time; more load as you scroll)";
            right.insertBefore(la, right.firstChild);
        }
        strip.appendChild(right);
        if (!o.header.eyebrow && !o.header.title && !o.header.context && !right.childElementCount) strip.classList.add("empty");
        return strip;
    }

    /* ------------------------------------------------------------------ header */

    private renderHeaderRow(): HTMLTableRowElement {
        const tr = el("tr", "wpt-hr");
        this.thEls = this.cols.map((col, ci) => {
            const th = el("th", `wpt-th wpt-a-${col.align}`);
            th.scope = "col";
            if (col.headerFontSize) th.style.fontSize = `${col.headerFontSize}px`;
            if ((col.headerBg || col.headerFont) && !this.opts.highContrast) {
                const t = this.opts.theme;
                const bg = col.headerBg ?? t.hdrBg;
                const vars = headerVars(bg, col.headerFont ?? (col.headerBg ? contrastText(bg) : t.hdrFg));
                for (const [k, v] of Object.entries(vars)) th.style.setProperty(k, v);
            }
            const sorted = this.sort?.key === col.key ? this.sort.dir : null;
            th.setAttribute("aria-sort", sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none");
            if (sorted) th.classList.add("sorted");
            const inner = el("div", "wpt-th-in");
            // name · sort, ⋯ menu on hover (always on the right)
            const sb = button("wpt-sortbtn", "", () => this.cycleSort(col), `Sort by ${col.name}`);
            sb.appendChild(el("span", "wpt-th-l", col.name));
            sb.title = col.name;
            const si = el("span", "wpt-sorti");
            si.appendChild(icon(sorted === "asc" ? "sortAsc" : sorted === "desc" ? "sortDesc" : "sortBoth", undefined, 14));
            sb.appendChild(si);
            inner.appendChild(sb);
            const mb = button("wpt-th-menu", "", e => this.openColumnMenu(col, <HTMLElement>e.currentTarget), `${col.name} column menu`);
            mb.appendChild(icon("dots"));
            mb.setAttribute("aria-haspopup", "menu");
            inner.appendChild(mb);
            th.appendChild(inner);
            th.appendChild(this.resizeHandle(col, ci));
            tr.appendChild(th);
            return th;
        });
        return tr;
    }

    private valuesLabel(v: string[]): string {
        if (v[0] === CHOICE_NOTHING) return "none selected";
        if (v.length === 1) return v[0] === CHOICE_NONE ? "(Blank)" : v[0];
        return `${v.length} values`;
    }

    /** Header filter icon reflects the checklist state without a full re-render. */
    private syncHeaderFilter(col: ColumnModel): void {
        const fb = <HTMLElement | null>this.card.querySelector(`[data-fk="${CSS.escape(col.key + "::dd")}"]`);
        const v = this.filters[col.key]?.values;
        if (!fb) return;
        fb.classList.toggle("on", !!v?.length);
        fb.title = v?.length ? `${col.name}: ${this.valuesLabel(v)}` : `Filter ${col.name} by value`;
    }

    private cycleSort(col: ColumnModel): void {
        const dir: SortDir = this.sort?.key === col.key && this.sort.dir === "asc" ? "desc" : "asc";
        this.setSort(col.key, dir);
    }

    private setSort(key: string | null, dir: SortDir): void {
        this.sort = key ? { key, dir } : null;
        this.cb.persistSort(key, dir);
        this.render();
    }

    private openColumnMenu(col: ColumnModel, anchor: HTMLElement): void {
        const r = anchor.getBoundingClientRect();
        const entries: MenuEntry[] = [
            { kind: "heading", label: "Sort" },
            { label: "Sort ascending", icon: "sortAsc", checked: this.sort?.key === col.key && this.sort.dir === "asc" ? true : undefined, onSelect: () => this.setSort(col.key, "asc") },
            { label: "Sort descending", icon: "sortDesc", checked: this.sort?.key === col.key && this.sort.dir === "desc" ? true : undefined, onSelect: () => this.setSort(col.key, "desc") },
            { label: "Clear sort", icon: "close", disabled: this.sort?.key !== col.key, onSelect: () => this.setSort(null, "asc") }
        ];
        if (this.opts.copy.column) {
            entries.push({ kind: "heading", label: "Copy" }, { label: "Copy column", icon: "copy", onSelect: () => this.copyColumn(col) },
                { label: "Copy distinct values", icon: "copy", onSelect: () => this.copyDistinct(col) });
        }
        entries.push(
            { kind: "heading", label: "Layout" },
            { label: "Wrap text", icon: "wrap", checkbox: true, checked: col.wrap, onSelect: () => this.cb.persistWrap(col.key, !col.wrap) },
            { label: "Reset column width", icon: "width", disabled: !(col.width > 0) && !(this.userW[col.key] > 0), onSelect: () => this.resetWidth(col) },
            { kind: "divider" },
            { label: "Clear all sorting and filters", icon: "clear", onSelect: () => this.clearAll() }
        );
        this.cb.hideTooltip();
        anchor.closest("th")?.classList.add("menu-open");
        this.layers.openMenu(entries, r.left, r.bottom + 4, anchor, () => anchor.closest("th")?.classList.remove("menu-open"), `${col.name} column menu`);
    }

    /* ------------------------------------------------------------------ widths */

    private estimateWidths(): Record<string, number> {
        const ctx = document.createElement("canvas").getContext("2d");
        const measure = (t: string, font: string): number => {
            if (!ctx) return t.length * 7.5;
            ctx.font = font;
            return ctx.measureText(t).width;
        };
        const out: Record<string, number> = {};
        this.contentW = {};
        // Quick win 7: an even sample of up to 500 rows across the whole data (not the first 2,000).
        const N = this.rows.length, S = 500;
        const sample = N <= S ? this.rows : Array.from({ length: S }, (_v, i) => this.rows[Math.floor(i * N / S)]);
        for (const col of this.cols) {
            const hfs = this.headerFs(col), vfs = this.valueFs(col);
            const head = measure(col.name, `500 ${hfs}px Roboto, Arial, sans-serif`) + 24 + 22 + 22; // padding + sort + menu
            const lens = sample.map(r => {
                const c = r.cells[col.index];
                return c && !c.blank ? measure(c.text, `${col.type === "link" ? 500 : 400} ${col.display === "pill" ? Math.round(vfs * 12 / 14) : vfs}px Roboto, Arial, sans-serif`) : 10;
            }).sort((a, b) => a - b);
            const p90 = lens.length ? lens[Math.min(lens.length - 1, Math.floor(lens.length * 0.9))] : 40;
            let extra = 24;
            if (col.display === "pill") extra += 30;
            if (col.display === "bar") extra += 110;
            if (col.type === "url") extra += 22;
            if (col.type === "delta") extra += 16;
            if (col.type === "date") extra += 20;
            const filterMin = col.kind === "date" ? 170 : col.kind === "number" ? 120 : 150;
            const cap = col.type === "text" ? 420 : 300;
            out[col.key] = Math.round(Math.max(MIN_W, Math.min(cap, Math.max(head, p90 + extra, this.opts.search.show ? filterMin : 0))));
            // Fit to content: header or widest value (cap 600), and room for a usable search box.
            const widest = lens.length ? lens[lens.length - 1] : 40;
            const searchMin = !this.opts.search.show ? 0 : col.kind === "date" ? 150 : 100;
            this.contentW[col.key] = Math.round(Math.max(MIN_W, Math.min(600, Math.max(head, widest + extra, searchMin))));
        }
        return out;
    }

    private layoutWidths(): void {
        if (!this.table) return;
        const avail = Math.max(0, (this.scroll?.clientWidth || this.root.clientWidth - 32));
        this.lastAvail = avail;
        const ws = layoutColumnWidths(this.cols.map(c => {
            const u = this.userW[c.key];
            const set = u !== undefined ? (u > 0 ? u : null) : (c.width > 0 ? c.width : null);
            return {
                set,
                est: this.defaultW[c.key] ?? 120,
                content: this.contentW[c.key] ?? this.defaultW[c.key] ?? 120,
                shrinkable: c.type === "text"
            };
        }), avail, this.opts.sizing);
        const sum = ws.reduce((x, y) => x + y, 0);
        ws.forEach((w, i) => { this.colEls[i].style.width = `${w}px`; });
        this.table.style.width = `${sum}px`;
        this.table.style.minWidth = this.opts.sizing === "content" ? "0" : "";
        this.computeFrozen(ws);
    }

    private resizeHandle(col: ColumnModel, ci: number): HTMLElement {
        const h = el("div", "wpt-rs");
        h.setAttribute("role", "separator");
        h.setAttribute("aria-orientation", "vertical");
        h.setAttribute("aria-label", `Resize ${col.name} column`);
        h.tabIndex = 0;
        h.addEventListener("click", e => e.stopPropagation());
        h.addEventListener("mousedown", e => {
            if (e.button !== 0) return;
            e.preventDefault(); e.stopPropagation();
            const th = this.thEls[ci];
            const startX = e.clientX;
            const startW = this.colEls[ci].getBoundingClientRect().width / zoomOf(this.root);
            const z = zoomOf(this.root);
            th.classList.add("resizing");
            this.card.classList.add("is-resizing");
            const move = (ev: MouseEvent): void => {
                const w = Math.max(MIN_W, Math.round(startW + (ev.clientX - startX) / z));
                this.userW[col.key] = w;
                this.applyWidthLive(ci, w);
            };
            const up = (): void => {
                window.removeEventListener("mousemove", move);
                window.removeEventListener("mouseup", up);
                th.classList.remove("resizing");
                this.card.classList.remove("is-resizing");
                if (this.userW[col.key] > 0) this.cb.persistWidth(col.key, this.userW[col.key]);
                this.layoutWidths();
                this.measureAfterLayout();
            };
            window.addEventListener("mousemove", move);
            window.addEventListener("mouseup", up);
        });
        h.addEventListener("dblclick", e => { e.stopPropagation(); this.resetWidth(col); });
        h.addEventListener("keydown", e => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault(); e.stopPropagation();
            const cur = this.colEls[ci].getBoundingClientRect().width / zoomOf(this.root);
            const w = Math.max(MIN_W, Math.round(cur + (e.key === "ArrowRight" ? 10 : -10)));
            this.userW[col.key] = w;
            this.applyWidthLive(ci, w);
            window.clearTimeout(this.widthTimer);
            this.widthTimer = window.setTimeout(() => { this.cb.persistWidth(col.key, w); this.measureAfterLayout(); }, 400);
        });
        return h;
    }

    /** Left offsets of the frozen columns from their widths, then pin header / filter / total / group cells. */
    private computeFrozen(ws: number[]): void {
        const n = Math.max(0, Math.min(this.opts.frozen || 0, this.cols.length));
        this.frozenLeft = [];
        let left = 0;
        for (let i = 0; i < n; i++) { this.frozenLeft.push(left); left += ws[i]; }
        const pin = (cell: HTMLElement | undefined, ci: number): void => {
            if (!cell) return;
            const on = ci < n;
            cell.classList.toggle("wpt-frozen", on);
            cell.classList.toggle("wpt-frozen-last", on && ci === n - 1);
            cell.style.left = on ? `${this.frozenLeft[ci]}px` : "";
        };
        this.thEls.forEach((th, ci) => pin(th, ci));
        this.filterThs.forEach((th, ci) => pin(th, ci));
        const tot = this.tfoot?.querySelector("tr");
        if (tot) Array.from(tot.children).forEach((td, ci) => pin(<HTMLElement>td, ci));
        for (const g of this.groupThs) {
            const st = Number(g.dataset.gs), en = Number(g.dataset.ge);
            const on = en < n;                          // a band freezes only when all its columns do
            g.classList.toggle("wpt-frozen", on);
            g.classList.toggle("wpt-frozen-last", on && en === n - 1);
            g.style.left = on ? `${this.frozenLeft[st]}px` : "";
        }
        this.tbody?.querySelectorAll<HTMLElement>("tr.wpt-tr").forEach(tr => {
            Array.from(tr.children).forEach((td, ci) => pin(<HTMLElement>td, ci));
        });
    }

    private applyWidthLive(ci: number, w: number): void {
        if (!this.table) return;
        this.colEls[ci].style.width = `${w}px`;
        const widths = this.colEls.map(c => parseFloat(c.style.width) || 0);
        const sum = widths.reduce((a, b) => a + b, 0);
        this.table.style.width = `${sum}px`;
        this.computeFrozen(widths);
    }

    private resetWidth(col: ColumnModel): void {
        this.userW[col.key] = 0;
        this.cb.persistWidth(col.key, 0);
        this.layoutWidths();
        this.measureAfterLayout();
    }

    private measureAfterLayout(): void {
        if (this.hasWrap) { this.resetHeights(); this.renderBody(true); }
    }

    /* ------------------------------------------------------------------ filter row */

    private renderFilterRow(): HTMLTableRowElement {
        const tr = el("tr", "wpt-fr");
        this.filterThs = [];
        this.filterEls = {};
        for (const col of this.cols) {
            const th = el("th", "wpt-fth");
            this.filterThs.push(th);
            th.appendChild(this.filterControl(col));
            tr.appendChild(th);
        }
        return tr;
    }

    private filterOf(col: ColumnModel): ColumnFilter {
        let f = this.filters[col.key];
        if (!f) { f = emptyFilter(this.opts.search.defaultType); this.filters[col.key] = f; }
        return f;
    }

    private filterControl(col: ColumnModel): HTMLElement {
        const f = this.filterOf(col);
        const box = el("div", "wpt-fc");
        const wrap = el("div", "wpt-inp");
        box.appendChild(wrap);
        const isNum = col.kind === "number", isDate = col.kind === "date";

        // Search-type icon inside the box (magnifier = default type; a symbol once changed).
        const typeInfo = this.typeInfo(col, f);
        let tb: HTMLButtonElement | null = null;
        if (this.opts.search.showTypeButton) {
            tb = button(`wpt-stype${typeInfo.isDefault ? "" : " alt"}`, "", e => this.openTypeMenu(col, <HTMLElement>e.currentTarget),
                `Search type: ${typeInfo.name}`);
            tb.title = `${typeInfo.name} · click to change`;
            if (typeInfo.isDefault) tb.appendChild(icon("search", undefined, 14));
            else tb.textContent = typeInfo.label;
            tb.dataset.fk = `${col.key}::type`;
            tb.setAttribute("aria-haspopup", "menu");
            wrap.appendChild(tb);
        }
        const ind = el("span", "wpt-ind");
        wrap.appendChild(ind);

        const x = button("wpt-x", "", () => { this.resetColumn(col); }, `Clear ${col.name} search`);
        x.appendChild(icon("close", undefined, 12));

        const sync = (): void => {
            const n = termCount({ ...f, values: null }, col, this.opts.search.bulk);
            wrap.classList.toggle("active", n > 0);
            box.classList.toggle("active", n > 0);
            ind.className = "wpt-ind" + (n > 1 ? " badge" : "");
            ind.textContent = n > 1 ? String(n) : "";
        };

        const rangeOpen = isDate ? f.dateOp === "between" : isNum && f.op === "between";
        const noInput = isDate ? f.dateOp === "isEmpty" || f.dateOp === "notBlank" : !isNum && isNoInputKind(f.kind);
        if (noInput) {
            const t = el("input", "wpt-in");
            t.disabled = true;
            t.placeholder = typeInfo.name;
            wrap.appendChild(t);
        } else if (rangeOpen) {
            const lo = isDate ? f.d1 : f.n1, hi = isDate ? f.d2 : f.n2;
            const show = (v: string): string => v ? (isDate ? fmtIso(v) : v) : "…";
            const b = button("wpt-rangebtn", lo || hi ? `${show(lo)} – ${show(hi)}` : (isDate ? "From – To" : "Min – Max"),
                e => this.openRange(col, <HTMLElement>e.currentTarget), `${col.name} range`);
            b.dataset.fk = `${col.key}::range`;
            if (!lo && !hi) b.classList.add("ph");
            wrap.appendChild(b);
        } else if (isDate) {
            const i = el("input", "wpt-in wpt-din");
            i.type = "date";
            i.dataset.fk = `${col.key}::d1`;
            i.setAttribute("aria-label", `${col.name}: ${typeInfo.name}`);
            i.value = f.d1;
            i.addEventListener("change", () => { f.d1 = i.value; sync(); this.applyFilters(true); });
            i.addEventListener("input", () => { f.d1 = i.value; sync(); this.applyFilters(false); });
            wrap.appendChild(i);
        } else {
            const input = el("input", "wpt-in");
            input.type = "text";
            input.dataset.fk = `${col.key}::in`;
            input.setAttribute("aria-label", `Search ${col.name}` + (this.opts.search.bulk ? " (separate values with commas)" : ""));
            input.spellcheck = false;
            input.autocomplete = "off";
            input.placeholder = isNum ? "Value…" : "Search…";
            input.value = f.text;
            input.addEventListener("input", () => { f.text = input.value; sync(); this.applyFilters(false); });
            input.addEventListener("paste", e => {
                if (!this.opts.search.bulk) return;
                const t = e.clipboardData?.getData("text") ?? "";
                if (!/[\r\n]/.test(t.trim())) return;
                e.preventDefault();
                input.value = pasteAsList(input.value, t);
                f.text = input.value;
                sync();
                this.applyFilters(true);
            });
            input.addEventListener("keydown", e => {
                if (e.key === "Escape" && input.value) { e.stopPropagation(); this.resetColumn(col); }
                if (e.key === "Enter") this.applyFilters(true);
            });
            wrap.appendChild(input);
        }
        wrap.appendChild(x);
        const fb = button("wpt-dd", "", e => this.openValuePanel(col, <HTMLElement>e.currentTarget), `Filter ${col.name} by value`);
        fb.dataset.fk = `${col.key}::dd`;
        fb.setAttribute("aria-haspopup", "dialog");
        fb.appendChild(icon("filterLines", undefined, 14));
        if (f.values?.length) { fb.classList.add("on"); fb.title = `${col.name}: ${this.valuesLabel(f.values)}`; }
        else fb.title = `Filter ${col.name} by value`;
        wrap.appendChild(fb);
        sync();
        this.filterEls[col.key] = { sync };
        return box;
    }

    private typeInfo(col: ColumnModel, f: ColumnFilter): { label: string; name: string; isDefault: boolean } {
        if (col.kind === "date") {
            const d = DATE_OPS.find(o => o.op === f.dateOp) ?? DATE_OPS[0];
            return { label: d.short, name: d.label, isDefault: d.op === "on" };
        }
        if (col.kind === "number") {
            const n = NUM_OPS_FULL.find(o => o.op === f.op) ?? NUM_OPS_FULL[0];
            return { label: n.label, name: n.name, isDefault: n.op === "eq" };
        }
        const k = SEARCH_KINDS.find(o => o.kind === f.kind) ?? SEARCH_KINDS[0];
        return { label: k.label, name: k.name, isDefault: k.kind === this.opts.search.defaultType };
    }

    /** Clears the typed / picked search of one column (keeps its value checklist) and resets the type. */
    private resetColumn(col: ColumnModel): void {
        const f = this.filterOf(col);
        f.text = ""; f.d1 = ""; f.d2 = ""; f.n1 = ""; f.n2 = "";
        f.kind = this.opts.search.defaultType; f.op = "eq"; f.dateOp = "on";
        this.applyFilters(true);
        this.render();
        this.focusFilter(col);
    }

    private focusFilter(col: ColumnModel): void {
        const t = <HTMLElement | null>this.card.querySelector(
            [`::in`, `::d1`, `::range`, `::type`].map(k => `[data-fk="${CSS.escape(col.key + k)}"]`).join(","));
        t?.focus({ preventScroll: true });
    }

    /** Search-type menu: per column kind, plus Reset. */
    private openTypeMenu(col: ColumnModel, anchor: HTMLElement): void {
        const f = this.filterOf(col);
        const r = anchor.getBoundingClientRect();
        const entries: MenuEntry[] = [{ kind: "heading", label: col.kind === "date" ? "Date condition" : "Search type" }];
        const after = (opensRange: boolean): void => {
            this.applyFilters(true);
            this.render();
            if (opensRange) (<HTMLElement | null>this.card.querySelector(`[data-fk="${CSS.escape(col.key + "::range")}"]`))?.click();
            else this.focusFilter(col);
        };
        if (col.kind === "date") {
            for (const d of DATE_OPS) entries.push({
                label: d.label, prefix: d.short, checked: f.dateOp === d.op,
                onSelect: () => { f.dateOp = d.op; if (d.op !== "between") f.d2 = ""; after(d.op === "between"); }
            });
        } else if (col.kind === "number") {
            for (const n of NUM_OPS_FULL) entries.push({
                label: n.name, prefix: n.label, checked: f.op === n.op,
                onSelect: () => { f.op = n.op; after(n.op === "between"); }
            });
        } else {
            for (const k of SEARCH_KINDS) entries.push({
                label: k.name, prefix: k.label, checked: f.kind === k.kind,
                onSelect: () => { f.kind = k.kind; if (isNoInputKind(k.kind)) f.text = ""; after(false); }
            });
        }
        entries.push({ kind: "divider" }, { label: "Reset", icon: "search", onSelect: () => this.resetColumn(col) });
        this.cb.hideTooltip();
        this.layers.openMenu(entries, r.left, r.bottom + 4, anchor, undefined, "Search type");
    }

    /** Between: From / To (dates) or Min / Max (numbers) panel. */
    private openRange(col: ColumnModel, anchor: HTMLElement): void {
        const f = this.filterOf(col);
        const isDate = col.kind === "date";
        const r = (anchor.closest(".wpt-fth") ?? anchor).getBoundingClientRect();
        const p = el("div", "wpt-dr");
        p.appendChild(el("div", "wpt-eyebrow wpt-menu-h", `${col.name} between`));
        const row = (key: "d1" | "d2" | "n1" | "n2", label: string): HTMLElement => {
            const l = el("label", "wpt-dr-row");
            l.appendChild(el("span", "wpt-dr-l", label));
            const i = el("input", `wpt-in wpt-dr-in${isDate ? " wpt-din" : ""}`);
            i.type = isDate ? "date" : "text";
            if (!isDate) { i.inputMode = "decimal"; i.placeholder = label === "Min" ? "No minimum" : "No maximum"; }
            i.value = f[key];
            i.setAttribute("aria-label", `${col.name} ${label}`);
            const upd = (): void => { f[key] = i.value; this.filterEls[col.key]?.sync(); this.applyFilters(true); };
            i.addEventListener("change", upd);
            if (!isDate) i.addEventListener("input", upd);
            i.addEventListener("keydown", e => { if (e.key === "Enter") { this.layers.closeMenu(); this.render(); } });
            l.appendChild(i);
            return l;
        };
        if (isDate) p.append(row("d1", "From"), row("d2", "To"));
        else p.append(row("n1", "Min"), row("n2", "Max"));
        const foot = el("div", "wpt-vp-foot");
        foot.appendChild(button("wpt-btn wpt-ghost wpt-sm", "Clear", () => {
            if (isDate) { f.d1 = ""; f.d2 = ""; } else { f.n1 = ""; f.n2 = ""; }
            this.layers.closeMenu(); this.applyFilters(true); this.render();
        }));
        foot.appendChild(button("wpt-btn wpt-ghost wpt-sm", "Done", () => { this.layers.closeMenu(); this.render(); }));
        p.appendChild(foot);
        this.cb.hideTooltip();
        this.layers.openPanel(p, r.left, r.bottom + 4, anchor, () => this.render(), `${col.name} range`);
        (<HTMLInputElement | null>p.querySelector("input"))?.focus();
    }

    private openValuePanel(col: ColumnModel, anchor: HTMLElement): void {
        const f = this.filterOf(col);
        const all = valueCounts(this.rows, this.cols, this.filters, col, this.opts.search.bulk);
        const allValues = all.map(v => v.value);
        const selected = new Set<string>(f.values ?? allValues);
        const LIMIT = 500;
        const r = (anchor.closest("th") ?? anchor).getBoundingClientRect();

        const p = el("div", "wpt-vp");
        const search = el("input", "wpt-in wpt-vp-search");
        search.type = "text";
        search.placeholder = "Search values…";
        search.setAttribute("aria-label", `Search ${col.name} values`);
        const sw = el("div", "wpt-inp wpt-vp-sw");
        sw.appendChild(search);
        p.appendChild(sw);
        const allRow = el("label", "wpt-vp-i wpt-vp-all");
        const allBox = el("input");
        allBox.type = "checkbox";
        allRow.append(allBox, el("span", "wpt-vp-l", "Select all"));
        p.appendChild(allRow);
        const list = el("div", "wpt-vp-list");
        list.setAttribute("role", "listbox");
        list.setAttribute("aria-multiselectable", "true");
        p.appendChild(list);
        const note = el("div", "wpt-vp-note");
        p.appendChild(note);
        const foot = el("div", "wpt-vp-foot");
        foot.appendChild(button("wpt-btn wpt-ghost wpt-sm", "Clear", () => { selected.clear(); allValues.forEach(v => selected.add(v)); commit(); draw(); }));
        foot.appendChild(button("wpt-btn wpt-ghost wpt-sm", "Done", () => this.layers.closeMenu(true)));
        p.appendChild(foot);

        let visible: typeof all = all;
        const commit = (): void => {
            f.values = selected.size >= allValues.length && allValues.every(v => selected.has(v)) ? null : allValues.filter(v => selected.has(v));
            if (f.values && f.values.length === 0) f.values = [CHOICE_NONE + "\u0001"]; // nothing ticked → no rows
            this.syncHeaderFilter(col);
            this.applyFilters(true);
        };
        const draw = (): void => {
            const q = search.value.trim().toLowerCase();
            visible = q ? all.filter(v => v.label.toLowerCase().includes(q)) : all;
            list.replaceChildren();
            const frag = document.createDocumentFragment();
            for (const v of visible.slice(0, LIMIT)) {
                const row = el("label", "wpt-vp-i");
                row.setAttribute("role", "option");
                const cb = el("input");
                cb.type = "checkbox";
                cb.checked = selected.has(v.value);
                row.setAttribute("aria-selected", String(cb.checked));
                cb.addEventListener("change", () => {
                    if (cb.checked) selected.add(v.value); else selected.delete(v.value);
                    row.setAttribute("aria-selected", String(cb.checked));
                    syncAll();
                    commit();
                });
                const l = el("span", "wpt-vp-l" + (v.value === CHOICE_NONE ? " wpt-muted" : ""), v.label);
                l.title = v.label;
                row.append(cb, l, el("span", "wpt-vp-c", this.opts.formatCount(v.count)));
                frag.appendChild(row);
            }
            list.appendChild(frag);
            if (visible.length === 0) list.appendChild(el("div", "wpt-vp-empty", "No matching values"));
            note.textContent = visible.length > LIMIT ? `Showing the first ${this.opts.formatCount(LIMIT)} of ${this.opts.formatCount(visible.length)} values · search to narrow` : "";
            syncAll();
        };
        const syncAll = (): void => {
            const n = visible.filter(v => selected.has(v.value)).length;
            allBox.checked = n === visible.length && n > 0;
            allBox.indeterminate = n > 0 && n < visible.length;
        };
        allBox.addEventListener("change", () => {
            for (const v of visible) { if (allBox.checked) selected.add(v.value); else selected.delete(v.value); }
            draw();
            commit();
        });
        search.addEventListener("input", draw);
        search.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); allBox.click(); } });
        draw();
        this.cb.hideTooltip();
        this.layers.openPanel(p, r.left, r.bottom + 4, anchor, undefined, `${col.name} values`);
        search.focus();
    }

    private applyFilters(now: boolean): void {
        window.clearTimeout(this.applyTimer);
        const run = (): void => {
            this.computeView();
            this.resetHeights();
            if (this.scroll) this.scroll.scrollTop = Math.min(this.scroll.scrollTop, this.tops[this.view.length]);
            this.renderBody(true);
            this.renderTotals();
            this.renderFooter();
        };
        if (now) run(); else this.applyTimer = window.setTimeout(run, 150);
    }

    private anyFilter(): boolean {
        return this.cols.some(c => isFilterActive(this.filters[c.key], c));
    }

    /* ------------------------------------------------------------------ view + body */

    private computeView(): void {
        // Quick win 2: reuse the filtered + sorted order when rows, searches, sort and column kinds are unchanged.
        const key = JSON.stringify(this.filters) + "|" + (this.sort ? `${this.sort.key}:${this.sort.dir}` : "") + "|" + this.opts.search.bulk
            + "|" + this.cols.map(c => `${c.key}:${c.index}:${c.kind}:${c.type}:${c.isPercent}:${c.valueOrder.join(",")}`).join(";");
        if (this.viewRows !== this.rows || key !== this.viewKey) {
            const idx = filterRows(this.rows, this.cols, this.filters, this.opts.search.bulk);
            const col = this.sort ? this.cols.find(c => c.key === this.sort!.key) : undefined;
            this.view = col ? sortIndices(this.rows, idx, col, this.sort!.dir) : idx;
            this.viewRows = this.rows;
            this.viewKey = key;
            this.viewVersion++;
            this.totalsCache.clear();
        }
        if (this.focus.r >= this.view.length) this.focus.r = Math.max(0, this.view.length - 1);
    }

    private resetHeights(): void {
        const n = this.view.length;
        this.heights = new Array(n).fill(this.rowH);
        this.recomputeTops();
        this.range = [-1, -1];
    }

    private recomputeTops(): void {
        const n = this.heights.length;
        const tops = new Array(n + 1);
        tops[0] = 0;
        for (let i = 0; i < n; i++) tops[i + 1] = tops[i] + this.heights[i];
        this.tops = tops;
    }

    private findRow(y: number): number {
        let lo = 0, hi = this.view.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (this.tops[mid + 1] <= y) lo = mid + 1; else hi = mid; }
        return Math.min(lo, Math.max(0, this.view.length - 1));
    }

    private onScroll(): void {
        if (this.rafPending) return;
        this.rafPending = true;
        requestAnimationFrame(() => { this.rafPending = false; this.renderBody(false); this.maybeLoadMore(); });
        if (this.layers.menuOpen) this.layers.closeMenu();
    }

    /** v2.1: near the bottom (last ~10 rows) and Power BI has more → ask for the next 500. */
    private maybeLoadMore(): void {
        const sc = this.scroll, p = this.opts.paging;
        if (!sc || !p?.hasMore || p.all || this.opts.loading.active || !this.cb.loadMore) return;
        if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - this.rowH * 10) this.cb.loadMore();
    }

    private headH(): number {
        const th = this.table?.tHead;
        return th ? th.offsetHeight : this.hdrH;
    }

    private renderBody(force: boolean): void {
        const tb = this.tbody, sc = this.scroll;
        if (!tb || !sc) return;
        const n = this.view.length;
        const ncol = Math.max(1, this.cols.length);

        // Quick win 4: while more segments load, show the rows already here ("Loading…" stays in the footer).
        if (this.opts.loading.active && this.rows.length === 0) {
            this.renderSkeleton(tb, ncol);
            return;
        }
        if (n === 0) { this.renderEmpty(tb, ncol); return; }

        const y0 = Math.max(0, sc.scrollTop - this.headH());
        const y1 = y0 + sc.clientHeight;
        const vs = this.findRow(y0), ve = Math.min(n, this.findRow(y1) + 1);
        // Quick win 5: keep the drawn rows while the visible window is still inside them.
        if (!force && this.range[0] >= 0 && vs >= this.range[0] && ve <= this.range[1]) return;
        const start = Math.max(0, vs - BUFFER);
        const end = Math.min(n, ve + BUFFER);
        this.range = [start, end];

        const ctx = this.cellContext();
        const frag = document.createDocumentFragment();
        frag.appendChild(this.spacer(this.tops[start], ncol, "top"));
        for (let p = start; p < end; p++) frag.appendChild(this.renderRow(p, ctx));
        frag.appendChild(this.spacer(this.tops[n] - this.tops[end], ncol, "bottom"));
        tb.replaceChildren(frag);

        // Only short tables need the bottom spacer stretched (avoids a forced layout on every scroll frame).
        if (this.tops[n] < sc.clientHeight) this.fillFrame();
        if (this.hasWrap) {
            // Measure the drawn rows and fix the spacers (variable heights with wrap on).
            let changed = false;
            const zoom = zoomOf(this.root);
            tb.querySelectorAll<HTMLTableRowElement>("tr.wpt-tr").forEach(tr => {
                const p = Number(tr.dataset.i);
                const h = tr.getBoundingClientRect().height / zoom;
                if (h > 0 && Math.abs(h - this.heights[p]) > 0.5) { this.heights[p] = h; changed = true; }
            });
            if (changed) {
                this.recomputeTops();
                (<HTMLElement>tb.firstChild).style.height = `${this.tops[start]}px`;
                (<HTMLElement>tb.lastChild).style.height = `${this.tops[n] - this.tops[end]}px`;
                if (this.tops[n] < sc.clientHeight) this.fillFrame();
            }
        }
    }

    /** Short tables: grow the bottom spacer so the total row sits at the bottom of the frame. */
    private fillFrame(): void {
        const sc = this.scroll, tb = this.tbody, t = this.table;
        if (!sc || !tb || !t || this.view.length === 0) return;
        const last = <HTMLElement | null>tb.lastElementChild;
        if (!last?.classList.contains("wpt-spacer-bottom")) return;
        const base = this.tops[this.view.length] - this.tops[this.range[1]];
        last.style.height = `${base}px`;
        const z = zoomOf(this.root);
        const gap = sc.clientHeight - t.getBoundingClientRect().height / z;
        if (gap > 0.5) last.style.height = `${base + gap}px`;
    }

    private spacer(h: number, ncol: number, which: string): HTMLTableRowElement {
        const tr = el("tr", `wpt-spacer wpt-spacer-${which}`);
        tr.setAttribute("aria-hidden", "true");
        tr.style.height = `${h}px`;
        const td = el("td");
        td.colSpan = ncol;
        tr.appendChild(td);
        return tr;
    }

    private cellContext(): CellContext {
        const terms: CellContext["terms"] = {};
        const barMax: Record<string, number> = {};
        for (const c of this.cols) {
            const f = this.filters[c.key];
            if (f && (c.kind === "text" || c.kind === "date") && isFilterActive(f, c)) {
                terms[c.key] = { terms: parseTerms(f.text, this.opts.search.bulk), kind: f.kind };
            }
            if (c.display === "bar" && c.barMax <= 0 && !c.isPercent) {
                let m = this.barMaxCache.get(c.key);
                if (m === undefined) { m = columnMax(this.rows, c); this.barMaxCache.set(c.key, m); }
                barMax[c.key] = m;
            }
        }
        return { theme: this.opts.theme, highContrast: this.opts.highContrast, terms, barMax, launchUrl: u => this.cb.launchUrl(u) };
    }

    private renderRow(p: number, ctx: CellContext): HTMLTableRowElement {
        const row = this.rows[this.view[p]];
        const tr = el("tr", "wpt-tr");
        tr.dataset.i = String(p);
        const sel = this.cb.isSelected(row);
        if (sel) tr.classList.add("sel");
        tr.setAttribute("aria-selected", String(sel));
        tr.style.height = `${this.rowH}px`; // a minimum in tables: wrapped rows still grow
        this.cols.forEach((col, ci) => {
            const td = el("td");
            if (col.valueFontSize) td.style.fontSize = `${col.valueFontSize}px`;
            renderCell(td, col, row.cells[col.index], ctx);
            td.dataset.c = String(ci);
            td.tabIndex = p === this.focus.r && ci === this.focus.c ? 0 : -1;
            if (ci < this.frozenLeft.length) {
                td.classList.add("wpt-frozen");
                if (ci === this.frozenLeft.length - 1) td.classList.add("wpt-frozen-last");
                td.style.left = `${this.frozenLeft[ci]}px`;
            }
            if (col.linkUrl) {
                const url = buildLinkUrl(col.linkUrl, col, row, this.opts.allColumns);
                if (url) {
                    const go = button("wpt-go", "", () => this.cb.launchUrl(url), `Open ${row.cells[col.index]?.text ?? ""}`);
                    go.title = url;
                    go.tabIndex = -1;
                    go.appendChild(icon("ext", undefined, 12));
                    const first = td.firstElementChild;
                    if (first) first.classList.add("wpt-has-go");
                    td.appendChild(go);
                }
            }
            tr.appendChild(td);
        });
        return tr;
    }

    private renderSkeleton(tb: HTMLTableSectionElement, ncol: number): void {
        const frag = document.createDocumentFragment();
        for (let r = 0; r < 6; r++) {
            const tr = el("tr", "wpt-tr wpt-sk-row");
            tr.style.height = `${this.rowH}px`;
            for (let c = 0; c < ncol; c++) {
                const col = this.cols[c];
                const td = el("td", `wpt-td wpt-a-${col?.align ?? "left"}`);
                const bar = el("span", `wpt-sk${col?.display === "pill" ? " pill" : ""}`);
                bar.style.width = col?.display === "pill" ? "64px" : `${40 + ((r * 7 + c * 13) % 45)}%`;
                td.appendChild(bar);
                tr.appendChild(td);
            }
            frag.appendChild(tr);
        }
        tb.replaceChildren(frag);
    }

    private renderEmpty(tb: HTMLTableSectionElement, ncol: number): void {
        const tr = el("tr", "wpt-empty-row");
        const td = el("td");
        td.colSpan = ncol;
        const box = el("div", "wpt-empty");
        const ic = el("span", "wpt-empty-ic");
        ic.appendChild(icon("funnel", undefined, 20));
        box.appendChild(ic);
        box.appendChild(el("div", "wpt-empty-t", "No data for the current filters"));
        const local = this.anyFilter();
        box.appendChild(el("div", "wpt-empty-h", local
            ? "Try removing a column search, or reset the filters below."
            : "There are no rows for the current report filters."));
        if (local) {
            const b = button("wpt-btn wpt-ghost", "", () => { this.filters = {}; this.render(); });
            b.appendChild(icon("reset"));
            b.appendChild(el("span", "", "Reset filters"));
            box.appendChild(b);
        }
        td.appendChild(box);
        tr.appendChild(td);
        tb.replaceChildren(tr);
    }

    /* ------------------------------------------------------------------ totals + footer */

    private renderTotals(): void {
        const tf = this.tfoot;
        if (!tf) return;
        tf.replaceChildren();
        if (!this.opts.totals.show || this.view.length === 0) return;
        const has = this.cols.some(c => c.total !== "none");
        if (!has) return;
        const tr = el("tr", "wpt-total");
        this.cols.forEach((col, ci) => {
            const td = el("td", `wpt-td wpt-a-${col.align}`);
            if (col.valueFontSize) td.style.fontSize = `${col.valueFontSize}px`;
            if (ci === 0) {
                td.textContent = this.opts.totals.label || "Total";
                td.classList.add("wpt-a-left");
            } else if (col.total !== "none") {
                const w = col.total === "wavg" ? col.weightCol : undefined;   // may be a hidden column
                const tk = `${this.viewVersion}|${col.key}|${col.index}|${col.total}|${w?.key ?? ""}`;
                let v = this.totalsCache.get(tk);
                if (v === undefined) { v = computeTotal(this.rows, this.view, col, col.total, w); this.totalsCache.set(tk, v); }
                td.textContent = v === null ? "" : this.opts.formatTotal(col, v, col.total);
            }
            tr.appendChild(td);
        });
        tf.appendChild(tr);
        if (this.frozenLeft.length) Array.from(tr.children).forEach((td, ci) => {
            if (ci >= this.frozenLeft.length) return;
            (<HTMLElement>td).classList.add("wpt-frozen");
            if (ci === this.frozenLeft.length - 1) (<HTMLElement>td).classList.add("wpt-frozen-last");
            (<HTMLElement>td).style.left = `${this.frozenLeft[ci]}px`;
        });
    }

    private renderFooter(): void {
        const f = this.footEl;
        if (!f) return;
        const o = this.opts;
        f.replaceChildren();
        const left = el("div", "wpt-foot-l");
        const total = this.rows.length, shown = this.view.length;
        // Total rows measure (v2.2): the real count, which Power BI doesn't send while rows load 500 at a time.
        const known = o.knownTotal ?? null, of = known === null ? "" : ` of ${o.formatCount(known)}`;
        let msg = `Showing ${o.formatCount(shown)} of ${o.formatCount(total)}`;
        if (o.loading.active) msg = `Loading… ${o.formatCount(o.loading.rows)}${of} rows`;
        else if (o.paging?.hasMore) msg = known === null
            ? `Showing ${o.formatCount(shown)} of first ${o.formatCount(total)} rows · more on scroll`
            : `Showing ${o.formatCount(shown)}${of} rows · ${o.formatCount(total)} loaded, more on scroll`;
        else if (o.limitReached) msg += ` · Showing first ${o.formatCount(o.limitReached)}${of} rows`;
        left.appendChild(el("span", "", msg));
        if (this.anyFilter()) {
            const b = button("wpt-btn wpt-ghost wpt-sm", "", () => { this.filters = {}; this.render(); });
            b.appendChild(icon("reset", undefined, 14));
            b.appendChild(el("span", "", "Clear column filters"));
            left.appendChild(b);
        }
        f.appendChild(left);
        if (o.search.hint && o.search.hintText && this.root.clientWidth >= 720) f.appendChild(el("div", "wpt-foot-r", o.search.hintText));
        if (this.ctxEl) {
            const t = fillTemplate(o.header.context, shown, known ?? total, o.formatCount);
            this.ctxEl.textContent = t;
            this.ctxEl.style.display = t ? "" : "none";
        }
    }

    /* ------------------------------------------------------------------ interactions */

    private rowAt(target: EventTarget | null): { tr: HTMLTableRowElement; p: number; row: RowModel<Id>; ci: number } | null {
        const t = <HTMLElement>target;
        const tr = <HTMLTableRowElement | null>t?.closest?.("tr.wpt-tr");
        if (!tr || tr.classList.contains("wpt-sk-row") || !this.tbody?.contains(tr)) return null;
        const p = Number(tr.dataset.i);
        const row = this.rows[this.view[p]];
        if (!row) return null;
        const td = <HTMLElement | null>t.closest("td");
        return { tr, p, row, ci: td ? Number(td.dataset.c ?? 0) : 0 };
    }

    private wireBody(): void {
        const sc = this.scroll!, tb = this.tbody!;
        sc.addEventListener("click", e => {
            if (!this.opts.allowInteractions) return;
            const hit = this.rowAt(e.target);
            if (!hit) {
                // Empty space (not header / filter / total) clears the selection.
                const t = <HTMLElement>e.target;
                if (!t.closest("thead") && !t.closest("tfoot") && !t.closest(".wpt-empty")) this.cb.clearSelection();
                return;
            }
            this.setFocus(hit.p, hit.ci, false);
            this.cb.select(hit.row, e.ctrlKey || e.metaKey);
        });
        sc.addEventListener("contextmenu", e => {
            const t = <HTMLElement>e.target;
            if (t.closest("thead") || t.tagName === "INPUT") return;
            e.preventDefault();
            const hit = this.rowAt(e.target);
            if (e.shiftKey || !hit) { this.cb.hostContextMenu(hit?.row ?? null, e.clientX, e.clientY); return; }
            this.setFocus(hit.p, hit.ci, false);
            this.openCellMenu(hit.p, hit.ci, e.clientX, e.clientY);
        });
        tb.addEventListener("mousemove", e => {
            if (this.layers.menuOpen) return;
            const hit = this.rowAt(e.target);
            if (!hit) { if (this.hoverRow >= 0) { this.hoverRow = -1; this.cb.hideTooltip(); } return; }
            if (hit.p !== this.hoverRow) { this.hoverRow = hit.p; this.cb.showTooltip(hit.row, e); return; }
            // Quick win 6: at most one tooltip move per frame.
            this.tipEvent = e;
            if (this.tipRaf) return;
            const row = hit.row;
            this.tipRaf = requestAnimationFrame(() => {
                this.tipRaf = 0;
                if (this.tipEvent && this.hoverRow >= 0) this.cb.moveTooltip(row, this.tipEvent);
            });
        });
        tb.addEventListener("mouseleave", () => { this.hoverRow = -1; this.cb.hideTooltip(); });
        tb.addEventListener("keydown", e => this.onKey(e));
    }

    private setFocus(p: number, c: number, focusEl: boolean): void {
        this.focus = { r: Math.max(0, Math.min(this.view.length - 1, p)), c: Math.max(0, Math.min(this.cols.length - 1, c)) };
        this.tbody?.querySelectorAll<HTMLElement>("td[tabindex='0']").forEach(td => { td.tabIndex = -1; });
        if (!focusEl) {
            const td = this.cellEl(this.focus.r, this.focus.c);
            if (td) td.tabIndex = 0;
            return;
        }
        const sc = this.scroll!;
        const top = this.tops[this.focus.r], bottom = this.tops[this.focus.r + 1];
        const head = this.headH(), foot = this.tfoot?.offsetHeight ?? 0;
        const viewTop = sc.scrollTop, viewBottom = sc.scrollTop + sc.clientHeight - head - foot;
        if (top < viewTop) sc.scrollTop = top;
        else if (bottom > viewBottom) sc.scrollTop = bottom - (sc.clientHeight - head - foot);
        this.renderBody(false);
        const td = this.cellEl(this.focus.r, this.focus.c);
        if (td) { td.tabIndex = 0; td.focus({ preventScroll: true }); }
    }

    private cellEl(p: number, c: number): HTMLTableCellElement | null {
        return <HTMLTableCellElement | null>this.tbody?.querySelector(`tr.wpt-tr[data-i="${p}"] > td[data-c="${c}"]`) ?? null;
    }

    private onKey(e: KeyboardEvent): void {
        const { r, c } = this.focus;
        const page = Math.max(1, Math.floor((this.scroll?.clientHeight ?? 400) / this.rowH) - 2);
        const ctrl = e.ctrlKey || e.metaKey;
        switch (e.key) {
            case "ArrowDown": e.preventDefault(); this.setFocus(r + 1, c, true); return;
            case "ArrowUp": e.preventDefault(); this.setFocus(r - 1, c, true); return;
            case "ArrowRight": e.preventDefault(); this.setFocus(r, c + 1, true); return;
            case "ArrowLeft": e.preventDefault(); this.setFocus(r, c - 1, true); return;
            case "PageDown": e.preventDefault(); this.setFocus(r + page, c, true); return;
            case "PageUp": e.preventDefault(); this.setFocus(r - page, c, true); return;
            case "Home": e.preventDefault(); this.setFocus(ctrl ? 0 : r, 0, true); return;
            case "End": e.preventDefault(); this.setFocus(ctrl ? this.view.length - 1 : r, this.cols.length - 1, true); return;
            case "Enter":
            case " ": {
                e.preventDefault();
                const row = this.rows[this.view[r]];
                if (row && this.opts.allowInteractions) this.cb.select(row, ctrl);
                return;
            }
            case "ContextMenu":
                e.preventDefault(); this.openCellMenuAtFocus(); return;
            case "F10":
                if (e.shiftKey) { e.preventDefault(); this.openCellMenuAtFocus(); }
                return;
            default:
                if (ctrl && (e.key === "c" || e.key === "C") && this.opts.copy.value) { e.preventDefault(); this.copyValue(r, c); }
        }
    }

    private openCellMenuAtFocus(): void {
        const td = this.cellEl(this.focus.r, this.focus.c);
        if (!td) return;
        const rc = td.getBoundingClientRect();
        this.openCellMenu(this.focus.r, this.focus.c, rc.left + 8, rc.bottom);
    }

    private openCellMenu(p: number, ci: number, x: number, y: number): void {
        const o = this.opts.copy;
        const row = this.rows[this.view[p]];
        const col = this.cols[ci];
        const entries: MenuEntry[] = [];
        if (o.value) entries.push({ label: "Copy value", icon: "copy", shortcut: "Ctrl+C", onSelect: () => this.copyValue(p, ci) });
        if (o.column) {
            entries.push({ label: "Copy column", icon: "copy", onSelect: () => this.copyColumn(col) });
            entries.push({ label: "Copy distinct values", icon: "copy", onSelect: () => this.copyDistinct(col) });
        }
        if (o.table) entries.push({ label: "Copy table with headers", icon: "copy", onSelect: () => this.copyTable() });
        if (entries.length) entries.push({ kind: "divider" });
        entries.push({ label: "More options…", icon: "dots", onSelect: () => this.cb.hostContextMenu(row, x, y) });
        this.cb.hideTooltip();
        const owner = this.cellEl(p, ci) ?? undefined;
        this.layers.openMenu(entries, x, y, owner, undefined, "Cell menu");
    }

    /* ------------------------------------------------------------------ copy */

    private copy(text: string, message: string, rows: number): void {
        const go = (): void => {
            void copyText(text, this.root, t => this.layers.manualCopy(t)).then(res => {
                if (res !== "manual") this.layers.toast(message);
            });
        };
        if (rows > this.opts.copy.threshold) {
            this.layers.confirm("Copy a large table?", `You're about to copy ${plural(rows, "row", "rows")}. This can take a moment.`, "Copy", go);
        } else go();
    }

    private copyValue(p: number, ci: number): void {
        const row = this.rows[this.view[p]];
        const col = this.cols[ci];
        if (!row || !col) return;
        const c = row.cells[col.index];
        this.copy(c && !c.blank ? c.text : "", `Copied value "${truncate(c?.text || "–", 40)}"`, 1);
    }

    /** Unique non-blank values of the shown rows, in shown order, one per line (pastes into bulk search / Excel). */
    private copyDistinct(col: ColumnModel): void {
        const vals = distinctValues(this.rows, this.view, col);
        this.copy(vals.join("\r\n"), `Copied ${plural(vals.length, "distinct value", "distinct values")} from "${col.name}"`, vals.length);
    }

    /* ------------------------------------------------------------------ export */

    private openExportMenu(anchor: HTMLElement): void {
        const r = anchor.getBoundingClientRect();
        const what = `${plural(this.view.length, "row", "rows")} × ${plural(this.cols.length, "column", "columns")}`;
        this.cb.hideTooltip();
        this.layers.openMenu([
            { kind: "heading", label: `Export ${what}` },
            { label: "Excel (.xlsx), with formatting", icon: "download", onSelect: () => this.doExport("xlsx") },
            { label: "CSV (.csv), raw values", icon: "download", onSelect: () => this.doExport("csv") }
        ], r.right - 260, r.bottom + 4, anchor, undefined, "Export");
    }

    private exportInput(): ExportInput<Id> {
        const o = this.opts;
        let total: ExportInput<Id>["total"] = null;
        if (o.totals.show && this.cols.some(c => c.total !== "none")) {
            total = {
                label: o.totals.label || "Total",
                kinds: this.cols.map(c => c.total),
                values: this.cols.map((c, ci) => ci === 0 || c.total === "none" ? null
                    : computeTotal(this.rows, this.view, c, c.total, c.total === "wavg" ? c.weightCol : undefined))
            };
        }
        return {
            rows: this.rows,
            indices: this.view,
            cols: this.cols,
            theme: o.exportTheme ?? o.theme,
            groups: hasGroups(this.cols) ? groupSpans(this.cols) : null,
            frozen: o.frozen,
            widths: this.colEls.map(c => parseFloat(c.style.width) || 120),
            sourceFormats: this.cols.map(c => o.sourceFormat(c)),
            total,
            linkFor: (col, row) => buildLinkUrl(col.linkUrl, col, row, o.allColumns),
            sheetName: o.sheetName
        };
    }

    private doExport(kind: "xlsx" | "csv"): void {
        this.layers.toast(kind === "xlsx" ? "Preparing Excel file…" : "Preparing CSV file…");
        window.setTimeout(() => {
            let content: string;
            try {
                const x = this.exportInput();
                content = kind === "xlsx" ? toBase64(buildXlsx(x)) : buildCsv(x);
            } catch (e) {
                this.layers.confirm("Export failed", `The file couldn't be built (${e instanceof Error ? e.message : String(e)}).`, "OK", () => undefined);
                return;
            }
            const bytes = kind === "xlsx" ? Math.floor(content.length * 3 / 4) : content.length;
            if (bytes > MAX_EXPORT_BYTES) {
                this.layers.confirm("File too large", `This export is about ${Math.round(bytes / 1048576)} MB; Power BI allows 30 MB. Narrow the rows with a column search, or hide columns, then try again.`, "OK", () => undefined);
                return;
            }
            const d = new Date();
            const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
            const base = (this.opts.sheetName || "Advanced Table").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 60) || "Advanced Table";
            const fileName = `${base} ${stamp}.${kind}`;
            void this.cb.exportFile(kind, content, fileName).then(err => {
                if (err) this.layers.confirm("Export not available", err, "OK", () => undefined);
                else this.layers.toast(`Exported ${plural(this.view.length, "row", "rows")} to ${kind === "xlsx" ? "Excel" : "CSV"}`);
            });
        }, 30);
    }

    private copyColumn(col: ColumnModel): void {
        this.copy(buildColumnText(this.rows, this.view, col), `Copied column "${col.name}" · ${plural(this.view.length, "value", "values")}`, this.view.length);
    }

    private copyTable(): void {
        this.copy(buildTsv(this.rows, this.view, this.cols),
            `Copied table with headers · ${plural(this.view.length, "row", "rows")} × ${plural(this.cols.length, "column", "columns")}`, this.view.length);
    }
}

function truncate(s: string, n: number): string {
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

function fmtIso(iso: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return iso;
    const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1];
    return `${m[3]} ${mon} ${m[1]}`;
}
