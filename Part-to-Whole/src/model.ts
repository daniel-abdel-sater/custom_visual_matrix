import type powerbi from "powerbi-visuals-api";
type DataViewCategorical = powerbi.DataViewCategorical;
type DataViewValueColumn = powerbi.DataViewValueColumn;
type PrimitiveValue = powerbi.PrimitiveValue;
type ISelectionId = powerbi.visuals.ISelectionId;

export type SortMode = "valueDesc" | "valueAsc" | "dataOrder";

export interface Item {
    key: string;
    name: string;
    value: number;
    comparison?: number;
    target?: number;
    share: number;
    color: string;
    index: number;                 // category index (0 with no legend)
    selectionId: ISelectionId;
    highlighted: boolean | null;
    tooltipExtras: { displayName: string; value: string }[];
}

export interface ViewModel {
    items: Item[];
    total: number;
    totalComparison?: number;
    target?: number;
    hasLegend: boolean;
    hasHighlights: boolean;
    hasComparison: boolean;
    hasTarget: boolean;
    legendFieldName: string;
    valueFieldName: string;
    truncated: boolean;
    shownCount: number;
    skipped: number;
    valueFormat?: string;
}

export interface ModelOptions {
    sort: SortMode;
    maxItems: number;              // 0 = all
    reduced: boolean;              // the query itself was cut (dataReduction / more segments)
    idFor: (index: number | null, queryName: string) => ISelectionId;
    colorFor: (index: number | null, key: string) => string;
    formatCategory: (v: PrimitiveValue) => string;
    formatColumn: (col: DataViewValueColumn, v: PrimitiveValue) => string;
}

/** Blank is not zero (parent §2.15). */
export function num(v: unknown): number {
    return v == null || v === "" ? NaN : Number(v);
}

const byRole = (cols: DataViewValueColumn[], role: string) => cols.find(c => c.source.roles?.[role]);

/** dataView.categorical → ViewModel; null when no Values measure is bound. */
export function buildModel(cat: DataViewCategorical | undefined, o: ModelOptions): ViewModel | null {
    const cols: DataViewValueColumn[] = cat?.values ? Array.from(cat.values) : [];
    const vCol = byRole(cols, "values");
    if (!vCol) return null;
    const cCol = byRole(cols, "comparison");
    const tCol = byRole(cols, "target");
    const tipCols = cols.filter(c => c.source.roles?.["tooltips"]);
    const catCol = cat?.categories?.[0];
    const hasLegend = !!catCol;
    const n = hasLegend ? catCol.values.length : (vCol.values.length ? 1 : 0);
    const hl = vCol.highlights;

    const items: Item[] = [];
    let skipped = 0;
    for (let i = 0; i < n; i++) {
        const v = num(vCol.values[i]);
        if (!(v > 0)) {                      // part-to-whole cannot show negatives or blanks
            if (v !== 0) skipped++;
            continue;
        }
        const raw = hasLegend ? catCol.values[i] : null;
        const key = hasLegend ? (raw == null ? "(Blank)" : String(raw)) : "__total";
        const cmp = cCol ? num(cCol.values[i]) : NaN;
        const tgt = tCol ? num(tCol.values[i]) : NaN;
        items.push({
            key,
            name: hasLegend ? (raw == null ? "(Blank)" : o.formatCategory(raw)) : vCol.source.displayName,
            value: v,
            comparison: Number.isFinite(cmp) ? cmp : undefined,
            target: Number.isFinite(tgt) ? tgt : undefined,
            share: 0,
            color: o.colorFor(hasLegend ? i : null, key),
            index: i,
            selectionId: o.idFor(hasLegend ? i : null, vCol.source.queryName ?? ""),
            highlighted: hl ? (hl[i] != null && hl[i] !== 0) : null,
            tooltipExtras: tipCols.map(c => ({ displayName: c.source.displayName, value: o.formatColumn(c, c.values[i]) }))
        });
    }

    let shown = items;
    let truncated = o.reduced;
    if (o.maxItems > 0 && items.length > o.maxItems) {
        shown = items.slice().sort((a, b) => b.value - a.value).slice(0, o.maxItems);
        truncated = true;
    }
    shown = sortItems(shown, o.sort);
    const total = shown.reduce((a, it) => a + it.value, 0);
    for (const it of shown) it.share = total > 0 ? it.value / total : 0;
    const cmpItems = shown.filter(it => it.comparison != null);

    return {
        items: shown,
        total,
        totalComparison: cCol && cmpItems.length ? cmpItems.reduce((a, it) => a + (it.comparison ?? 0), 0) : undefined,
        target: !hasLegend && shown[0]?.target != null ? shown[0].target : undefined,
        hasLegend,
        hasHighlights: !!hl,
        hasComparison: !!cCol,
        hasTarget: !!tCol,
        legendFieldName: catCol?.source.displayName ?? "",
        valueFieldName: vCol.source.displayName,
        truncated,
        shownCount: shown.length,
        skipped,
        valueFormat: vCol.source.format
    };
}

export function sortItems(items: Item[], sort: SortMode): Item[] {
    const s = items.slice();
    if (sort === "valueAsc") s.sort((a, b) => a.value - b.value || a.index - b.index);
    else if (sort === "dataOrder") s.sort((a, b) => a.index - b.index);
    else s.sort((a, b) => b.value - a.value || a.index - b.index);
    return s;
}

/** Sum and comparison of the selected items, or the totals when nothing is selected. */
export function indicatorValues(vm: ViewModel, selectedKeys: Set<string>, useSelection: boolean):
    { value: number; comparison?: number; names: string[] } {
    const sel = useSelection ? vm.items.filter(it => selectedKeys.has(it.key)) : [];
    if (!sel.length) return { value: vm.total, comparison: vm.totalComparison, names: [] };
    const withCmp = sel.filter(it => it.comparison != null);
    return {
        value: sel.reduce((a, it) => a + it.value, 0),
        comparison: vm.hasComparison && withCmp.length ? withCmp.reduce((a, it) => a + (it.comparison ?? 0), 0) : undefined,
        names: sel.map(it => it.name)
    };
}
