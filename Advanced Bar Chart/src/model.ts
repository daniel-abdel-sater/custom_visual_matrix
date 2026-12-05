"use strict";

import powerbi from "powerbi-visuals-api";
import { Cell, FxColors, FxTarget, ParsedData, ParsedRow, ParsedSegment, ROW_LIMIT } from "./dataParser";
import { Settings } from "./settings";
import {
    AxisType, Formatter, axisSortKey, columnFormatter, compareAxisKeys, detectAxisType, percentFormatter, toNumber
} from "./format";
import { Direction, indicatorMark, indicatorShowsDirection } from "./indicators";
import { textOn } from "./contrast";

/** A badge around a value: its shape, and the colours this row resolved for it. */
export interface ViewPill {
    shape: "pill" | "square";
    solid: boolean;
    fill: string;
    /** "" keeps the text colour the column already has (a tinted pill). */
    text: string;
}

/** One Extra fields cell as drawn. */
export interface ViewExtra {
    text: string;
    /** fx colour for this row, when the author set one. */
    color: string;
    pill: ViewPill | null;
}

export type DetailState = "good" | "bad" | "neutral" | "plain";

export interface ViewSeries {
    key: string;
    label: string;
    color: string;
    headerColor: string;
    isOther: boolean;
    /** Keys of the members folded into the "Other" series. */
    memberKeys: string[];
}

export interface ViewSegment {
    seriesKey: string;
    /** Member position is odd: drawn as an outline in high contrast so neighbours stay distinguishable. */
    alt: boolean;
    /** Share of the bar (0–1). */
    frac: number;
    /** Clustered geometry as fractions of the common track scale. */
    left: number;
    width: number;
    color: string;
    /** Highlighted share of the segment while another visual cross-highlights this one. */
    highlight: number | null;
    /** Built on hover only (formatting every row up front is the main cost with thousands of rows). */
    tooltip: () => TooltipLine[];
}

export interface ViewDetail {
    text: string;
    glyph: string;
    svg: string | null;
    state: DetailState;
}

export interface ViewRow {
    key: string;
    label: string;
    rank: number | null;
    isOther: boolean;
    /** Keys of the rows folded into "Other" (empty for normal rows). */
    memberKeys: string[];
    /** Axis level (0 = top), retained in both Grouped and Flat display. */
    depth: number;
    /** A parent of the expanded hierarchy (Grouped display). */
    isGroup: boolean;
    /** A parent Power BI sent no total for: drawn as a header (label only). */
    blank: boolean;
    /** Grouped display: this row opens a new group (Group gap goes above it). */
    groupStart: boolean;
    valueText: string;
    percentText: string;
    /** Target and Compare to as their own text, each in its own format string; "" when the column is off. */
    targetText: string;
    compareText: string;
    /** One cell per bound Extra field, in well order. */
    extras: ViewExtra[];
    /** Formatted values for the visible Legend members, in the same order as ViewModel.legendCols. */
    legendValues: string[];
    /** The badge around the category label; null when Category → Pill shape is None. */
    catPill: ViewPill | null;
    detail: ViewDetail | null;
    /** Bar geometry as fractions of the track width. */
    barLeft: number;
    barWidth: number;
    barColor: string;
    /** Zero baseline of this row's scale (each level of a grouped hierarchy has its own). */
    zero: number;
    targetPos: number | null;
    /** Highlighted share of the bar (0–1) while another visual cross-highlights this one; null otherwise. */
    highlight: number | null;
    ariaLabel: string;
    /** Built on hover only (formatting every row up front is the main cost with thousands of rows). */
    tooltip: () => TooltipLine[];
    /** Per-row text colours from fx (CSS variable overrides on the row). */
    textColors: { cat?: string; val?: string; pct?: string; plain?: string };
    /** Stacked segments when a Legend field is bound; null otherwise. */
    segments: ViewSegment[] | null;
    /** Places moved against the ranking by Compare to (▲2 / ▼1 / =); null without Compare to. */
    rankMove: { text: string; state: "good" | "bad" | "neutral" } | null;
    /** Dashed outline at the Compare to value, as fractions of the track width. */
    outline: { left: number; width: number } | null;
}

export interface TooltipLine {
    displayName: string;
    value: string;
}

export interface ViewModel {
    rows: ViewRow[];
    /** Value is used without an Axis, so the row label is the measure name. */
    singleBar: boolean;
    /** Grouped display of an expanded Axis hierarchy: rows carry depth, parents have their own bars. */
    grouped: boolean;
    /** A Detail field is bound (keeps the detail column even on rows without a value). */
    hasDetail: boolean;
    hasTarget: boolean;
    hasCompare: boolean;
    /** Extra fields as drawn: header, and whether every value is a number (Auto alignment). */
    extraCols: { header: string; headerColor: string; numeric: boolean }[];
    /** One value-column header per visible legend member (Top N plus Other). */
    legendCols: { header: string; headerColor: string; color: string; seriesKey: string; isOther: boolean }[];
    /** Header per label column: the author's text, else the field name. */
    columnHeaders: { value: string; percent: string; detail: string; target: string; compare: string };
    columnHeaderColors: { value: string; percent: string; detail: string; target: string; compare: string };
    title: string;
    subtitle: string;
    footerLeft: string;
    footerRight: string;
    legend: { label: string; color: string; seriesKey?: string; alt?: boolean }[];
    notice: string;
    hasHighlights: boolean;
    /** Legend members as drawn (kept members in Power BI's order, then "Other"). */
    series: ViewSeries[];
    /** Average line position (fraction of the track) and label; null when off. */
    average: { pos: number; text: string } | null;
    /** "Show all" link under the bars; null when Top N cuts nothing or the link is off. */
    more: { expanded: boolean; label: string } | null;
}

/** In-visual state that isn't a format setting. */
export interface ViewState {
    /** The user clicked "Show all": Top N is lifted until they click "Show top N". */
    expanded: boolean;
    /** Clicks reach the visual (false in dashboard tiles and some embeds). */
    interactive: boolean;
}

interface WorkRow {
    key: string;
    raw: Cell;
    path: Cell[];
    depth: number;
    parentKey: string | null;
    isGroup: boolean;
    blank: boolean;
    /** Position in Power BI's row order. */
    order: number;
    value: number;
    compare: number | null;
    /** Rank by Compare to among the same siblings (same direction as the ranking). */
    prevRank: number | null;
    rankKey: number | null;
    rank: number | null;
    isOther: boolean;
    memberKeys: string[];
    label: Cell;
    percent: number | null;
    /** The Percent cell as it arrived: a measure that returns text (FORMAT(...)) is shown as-is. */
    percentRaw: Cell;
    detail: number | null;
    extras: Cell[];
    target: number | null;
    sortValue: Cell;
    highlight: number | null;
    tooltips: Cell[];
    memberLabels: string[];
    fx: FxColors;
    /** Value per drawn series. Stacked mode falls back to the total bar when any member is negative. */
    segments: number[];
    segmentHighlights: number[] | null;
    /** A Legend member of this row is negative: the row is drawn as one bar instead of a stack. */
    hasNegativeSegment: boolean;
}

const sum = (values: (number | null)[]): number => values.reduce<number>((a, v) => a + (v ?? 0), 0);
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
/** Change from Compare to, as a fraction (0.084 = +8.4 %); null when there is nothing to compare with. */
const change = (value: number, base: number | null): number | null => (base ? (value - base) / Math.abs(base) : null);
const sumVectors = (vectors: number[][], length: number): number[] =>
    Array.from({ length }, (_, j) => sum(vectors.map(v => v[j] ?? 0)));

function maxAbs(values: (number | null)[]): number {
    return values.reduce<number>((m, v) => (v === null ? m : Math.max(m, Math.abs(v))), 0);
}

/** "Other" has no row of its own: it keeps an fx colour only when every folded row has the same one. */
function sharedFx(all: FxColors[]): FxColors {
    const out: FxColors = {};
    for (const target of ["cat", "val", "pct", "detail"] as const) {
        const first = all[0]?.[target];
        if (first && all.every(fx => fx[target] === first)) out[target] = first;
    }
    return out;
}

/** Descending rank order; rows without a rank key go last in their original order. */
function byRankKey(a: WorkRow, b: WorkRow): number {
    if (a.rankKey === null && b.rankKey === null) return 0;
    if (a.rankKey === null) return 1;
    if (b.rankKey === null) return -1;
    return b.rankKey - a.rankKey;
}

export function buildViewModel(data: ParsedData, s: Settings, culture: string, paletteColor: (key: string) => string, view: ViewState): ViewModel | null {
    const m = data.measures;
    const hasSortBy = !!m.sortBy;
    // Without a Detail field, Detail can show the change from Compare to.
    const autoDetail = !m.detail && !!m.compare && s.compare.fillDetail;
    const detailBound = !!m.detail || autoDetail;
    const detailName = m.detail?.displayName ?? `vs ${m.compare?.displayName ?? ""}`;
    // An expanded hierarchy shown as a tree: parents get their own bars, children are ranked within their parent.
    const grouped = s.category.hierarchy === "grouped" && data.axisPath.length > 0;

    /* ── Legend members: Top N by grand total keep their own colour (in Power BI's order); the rest fold into "Other" ── */
    const hasLegend = data.series.length > 0;
    const members = data.series.map((_, i) => i);
    // Top N members keep their own colour, either by grand total (one set for the card) or per bar (each row its own).
    const memberCap = s.legend.topN > 0 ? s.legend.topN : data.series.length;
    const perRow = hasLegend && s.legend.topNScope === "row" && s.legend.topN > 0 && s.legend.topN < data.series.length;
    const segValue = (segs: ParsedSegment[], i: number): number => Math.abs(toNumber(segs[i]?.value) ?? 0);
    /** Members this row draws with their own colour; null when every row draws the same set. */
    const keptByRow = new Map<string, Set<number>>();
    let kept: number[];
    if (perRow) {
        const union = new Set<number>();
        for (const r of data.rows) {
            const own = [...members].sort((a, b) => segValue(r.segments, b) - segValue(r.segments, a))
                .slice(0, memberCap).filter(i => segValue(r.segments, i) > 0);
            keptByRow.set(r.key, new Set(own));
            for (const i of own) union.add(i);
        }
        kept = members.filter(i => union.has(i));     // the legend lists every member some bar draws
    } else {
        const biggest = new Set(data.series.map((sr, i) => ({ i, size: Math.abs(toNumber(sr.total) ?? 0) }))
            .sort((a, b) => b.size - a.size).slice(0, memberCap).map(x => x.i));
        kept = members.filter(i => biggest.has(i));
    }
    const keptSet = new Set(kept);
    const cut = members.filter(i => !keptSet.has(i));               // never drawn in their own colour
    const anyCut = cut.length > 0 || [...keptByRow.values()].some(set => set.size < kept.length);
    const withOther = s.legend.showOther && anyCut;
    const folded = withOther ? cut : [];
    const seriesCount = kept.length + (withOther ? 1 : 0);
    const stackValues = (row: ParsedRow | null, segs: ParsedSegment[], pick: (sg: ParsedSegment) => Cell): number[] => {
        const drawable = (i: number): number => toNumber(pick(segs[i])) ?? 0;
        const own = perRow && row ? keptByRow.get(row.key) ?? new Set<number>() : null;
        const out = kept.map(i => (own && !own.has(i) ? 0 : drawable(i)));
        if (withOther) out.push(sum(members.filter(i => (own ? !own.has(i) : !keptSet.has(i))).map(drawable)));
        return out;
    };

    const toWork = (r: ParsedRow, order: number): WorkRow | null => {
        const v = toNumber(r.cells.value);
        if (v === null && !r.isGroup) return null; // blank Value → no bar, like Power BI's own bar chart
        const value = v ?? 0;
        const compare = m.compare ? toNumber(r.cells.compare) : null;
        return {
            key: r.key, raw: r.raw, path: r.path, depth: r.depth, parentKey: r.parentKey, isGroup: r.isGroup, blank: v === null,
            order, value, compare, prevRank: null,
            rankKey: v === null ? null : hasSortBy ? toNumber(r.cells.sortBy) : value, rank: null, isOther: false, memberKeys: [],
            label: v === null ? null : m.dataLabel ? r.cells.dataLabel : value,
            percent: m.percent ? toNumber(r.cells.percent) : null,
            percentRaw: m.percent ? r.cells.percent : null,
            detail: m.detail ? toNumber(r.cells.detail) : autoDetail && v !== null ? change(value, compare) : null,
            target: m.target ? toNumber(r.cells.target) : null,
            sortValue: r.cells.sortBy,
            highlight: data.hasHighlights && v !== null ? (toNumber(r.highlight) ?? 0) : null,
            tooltips: r.tooltips,
            extras: r.extras,
            memberLabels: [],
            fx: s.highContrast ? {} : r.fx, // high contrast uses the Power BI palette only
            segments: hasLegend ? stackValues(r, r.segments, sg => sg.value) : [],
            hasNegativeSegment: r.segments.some(sg => (toNumber(sg.value) ?? 0) < 0),
            segmentHighlights: hasLegend && data.hasHighlights ? stackValues(r, r.segments, sg => sg.highlight) : null
        };
    };

    const all = data.rows.map(toWork).filter((r): r is WorkRow => r !== null);
    if (!all.length) return null;
    // Leaves ranked across the whole Axis (tokens {top:k} / {topShare:k}).
    const rankedLeaves = [...all].sort(byRankKey);

    const levelCols = [...data.axisPath, data.axis];
    const axisFmts = levelCols.map(col => columnFormatter(col, culture));
    const blankOr = (raw: Cell, fmt: Formatter): string => (raw === null || raw === undefined || raw === "" ? "(Blank)" : fmt(raw));
    /** Full category path ("Europe › France"); the plain value for one level. */
    const axisLabel = (r: WorkRow): string => [...r.path, r.raw].map((v, i) => blankOr(v, axisFmts[i])).join(" › ");
    /** What a bar is labelled with: its own value in Grouped display (the parent row sits above it), the path otherwise. */
    const rowLabel = (r: WorkRow): string => (grouped ? blankOr(r.raw, axisFmts[r.depth]) : axisLabel(r));

    // "Show all" only counts while its link can be used (link on, clicks reach the visual).
    const expanded = view.expanded && s.category.showAll && view.interactive;
    const topN = expanded ? 0 : s.category.topN;

    const axisType: AxisType = detectAxisType(data.axis, all.slice(0, 200).map(r => r.raw));
    const dir = s.category.sortDirection === "asc" ? 1 : -1;
    const sortField = s.category.sortBy === "sortBy" && !hasSortBy ? "value" : s.category.sortBy;
    const compareRows = (a: WorkRow, b: WorkRow): number => {
        // With visual-header sorting, Power BI has already ordered every matrix sibling set by the chosen field/direction.
        if (data.hostSort) return a.order - b.order;
        if (sortField === "axis") {
            // Expanded hierarchy: Power BI's own order already follows each level's sort.
            if (data.axisPath.length) return dir * (a.order - b.order);
            const ka = axisSortKey(a.raw, axisType), kb = axisSortKey(b.raw, axisType);
            if (ka === undefined || kb === undefined) return compareAxisKeys(ka, kb); // blanks stay last
            return dir * compareAxisKeys(ka, kb);
        }
        const va = sortField === "sortBy" ? a.rankKey : a.value, vb = sortField === "sortBy" ? b.rankKey : b.value;
        if (va === null || vb === null) return va === null ? (vb === null ? 0 : 1) : -1;
        return dir * (va - vb);
    };

    const makeOther = (rest: WorkRow[], key: string): WorkRow => {
        const labels = rest.map(r => toNumber(r.label));
        const value = sum(rest.map(r => r.value));
        const compare = m.compare ? sum(rest.map(r => r.compare)) : null;
        return {
            key, raw: null, path: [], depth: rest[0].depth, parentKey: rest[0].parentKey, isGroup: false, blank: false,
            order: -1, value, compare, prevRank: null, rankKey: null, rank: null,
            isOther: true, memberKeys: rest.map(r => r.key),
            label: labels.every(v => v !== null) ? sum(labels) : null,
            percent: m.percent ? sum(rest.map(r => r.percent)) : null, percentRaw: null,
            // A Detail measure may not be additive; the change from Compare to is (both sums are drawn).
            detail: autoDetail ? change(value, compare) : null, target: null, sortValue: null,
            highlight: data.hasHighlights ? sum(rest.map(r => r.highlight)) : null,
            tooltips: [], // tooltip measures may not be additive, so "Other" lists its members instead
            extras: [], // same for the Extra fields columns: they stay blank on "Other"
            memberLabels: rest.map(rowLabel),
            fx: sharedFx(rest.map(r => r.fx)),
            segments: sumVectors(rest.map(r => r.segments), seriesCount),
            hasNegativeSegment: rest.some(r => r.hasNegativeSegment),
            segmentHighlights: hasLegend && data.hasHighlights ? sumVectors(rest.map(r => r.segmentHighlights ?? []), seriesCount) : null
        };
    };

    /** With "Across all groups", the cut is made once over every bar; groups themselves are never cut. */
    const overallKeep = grouped && s.category.topNScope === "overall" && topN > 0
        ? new Set([...all].sort(byRankKey).slice(0, topN).map(r => r.key)) : null;

    /** Rank, rank by Compare to, Top N + "Other" and sort, within one set of siblings. */
    const arrange = (siblings: WorkRow[], otherKey: string): WorkRow[] => {
        const ranked = [...siblings].sort(byRankKey);
        ranked.forEach((r, i) => { r.rank = r.rankKey === null ? null : i + 1; });
        // Ranking by Compare to, in the same (descending) direction: the difference is the rank movement.
        siblings.filter(r => r.compare !== null).sort((a, b) => (b.compare ?? 0) - (a.compare ?? 0)).forEach((r, i) => { r.prevRank = i + 1; });
        let keep: WorkRow[], rest: WorkRow[];
        if (overallKeep) {
            const isGroupLevel = siblings.some(r => r.isGroup);
            keep = isGroupLevel ? ranked : ranked.filter(r => overallKeep.has(r.key));
            rest = isGroupLevel ? [] : ranked.filter(r => !overallKeep.has(r.key));
        } else {
            keep = topN > 0 ? ranked.slice(0, topN) : ranked;
            rest = topN > 0 ? ranked.slice(topN) : [];
        }
        const list = [...keep].sort(compareRows);
        if (rest.length && s.category.showOther) list.push(makeOther(rest, otherKey));
        return list;
    };

    let list: WorkRow[];
    let topNCuts: boolean;
    if (!grouped) {
        list = arrange(all, "other");
        topNCuts = all.length > s.category.topN;
    } else {
        const groupRows = data.groups.map(toWork).filter((r): r is WorkRow => r !== null);
        const groupByKey = new Map(groupRows.map(g => [g.key, g]));
        // Parents with at least one drawn leaf below them.
        const live = new Set<string>();
        for (const leaf of all) {
            let k = leaf.parentKey;
            while (k !== null && !live.has(k)) { live.add(k); k = groupByKey.get(k)?.parentKey ?? null; }
        }
        const byParent = new Map<string | null, WorkRow[]>();
        for (const r of [...groupRows.filter(g => live.has(g.key)), ...all]) {
            const siblings = byParent.get(r.parentKey);
            if (siblings) siblings.push(r); else byParent.set(r.parentKey, [r]);
        }
        list = [];
        // "Across all groups" can cut every child of a group; a parent with nothing left under it is dropped too.
        const emit = (parentKey: string | null): WorkRow[] => {
            const out: WorkRow[] = [];
            for (const r of arrange(byParent.get(parentKey) ?? [], `other|${parentKey ?? ""}`)) {
                if (!r.isGroup) { out.push(r); continue; }
                const kids = emit(r.key);
                if (kids.length) out.push(r, ...kids);
            }
            return out;
        };
        list = emit(null);
        topNCuts = s.category.topNScope === "overall"
            ? all.length > s.category.topN
            : [...byParent.values()].some(siblings => siblings.length > s.category.topN);
    }

    const legendFmt = columnFormatter(data.legend ?? undefined, culture);
    const series: ViewSeries[] = kept.map(i => {
        const sr = data.series[i];
        return {
            key: sr.key,
            label: sr.raw === null || sr.raw === "" ? "(Blank)" : legendFmt(sr.raw),
            color: s.highContrast ? paletteColor(sr.key) : (sr.color ?? paletteColor(`legend|${sr.key}`)),
            headerColor: s.highContrast ? "var(--rb-sub)" : (sr.headerColor ?? s.columns.headerColor),
            isOther: false, memberKeys: []
        };
    });
    if (withOther) {
        const otherMembers = folded.length ? folded : members;
        series.push({ key: "series-other", label: `${s.category.otherLabel} (${otherMembers.length})`, color: "var(--rb-other)",
            headerColor: s.highContrast ? "var(--rb-sub)" : s.columns.legendOtherHeaderColor, isOther: true,
            memberKeys: otherMembers.map(i => data.series[i].key) });
    }
    const fullWidth = hasLegend && s.legend.stackMode === "percent";

    /* ── Formatters ── */
    const labelCol = m.dataLabel ?? m.value;
    const valueFmt: Formatter = columnFormatter(labelCol, culture, s.valueLabel.displayUnits, s.valueLabel.decimals,
        maxAbs(list.map(r => toNumber(r.label))));
    const totalFmt = columnFormatter(m.value, culture, 0, null, Math.abs(toNumber(data.total?.value ?? null) ?? 0));
    const pctFmt: Formatter = m.percent
        ? columnFormatter(m.percent, culture, 1, s.percentLabel.decimals)
        : percentFormatter(s.percentLabel.decimals, culture);
    const detailFmt = m.detail ? columnFormatter(m.detail, culture, 1, s.detail.decimals) : percentFormatter(s.detail.decimals ?? 1, culture);
    // Tooltips show full values in each measure's own format string (no display units), like Power BI's own tooltips.
    const tipFmt = (col: powerbi.DataViewMetadataColumn | undefined): Formatter => columnFormatter(col, culture);
    const tipValue = tipFmt(m.value), tipLabel = tipFmt(m.dataLabel), tipSort = tipFmt(m.sortBy), tipTarget = tipFmt(m.target), tipCompare = tipFmt(m.compare);
    const tipExtra = data.tooltipColumns.map(tipFmt);
    const gapFmt = percentFormatter(1, culture);
    // Target / Compare columns: their own format string, display units chosen from the column's own magnitude.
    const showTargetValue = !!m.target && s.target.showValue;
    const showCompareValue = !!m.compare && s.compare.showValue;
    const targetColFmt = showTargetValue ? columnFormatter(m.target, culture, 1, null, maxAbs(list.map(r => r.target))) : null;
    // Extra fields: a measure keeps its own format string, a text column is shown as it arrives.
    const extraFmts = data.extraColumns.map((col, i) =>
        columnFormatter(col, culture, 1, null, maxAbs(list.map(r => toNumber(r.extras[i] ?? null)))));
    const extraText = (r: WorkRow): string[] => data.extraColumns.map((col, i) => {
        const raw = r.extras[i] ?? null;
        if (raw === null || raw === "") return "";
        return typeof raw === "number" || raw instanceof Date ? extraFmts[i](raw) : String(raw);
    });
    const extraNumeric = data.extraColumns.map((col, i) =>
        list.some(r => typeof r.extras[i] === "number") && !list.some(r => typeof r.extras[i] === "string" && r.extras[i] !== ""));
    const compareColFmt = showCompareValue ? columnFormatter(m.compare, culture, 1, null, maxAbs(list.map(r => r.compare))) : null;
    const legendValueFmt = columnFormatter(m.value, culture, s.columns.legendValuesDisplayUnits,
        s.columns.legendValuesDecimals, maxAbs(list.flatMap(r => r.segments)));

    /* ── Levels: one scale and one "visible rows" base per level (a single level without Grouped display) ── */
    const levelOf = (r: WorkRow): number => (grouped ? r.depth : 0);
    const leafLevel = grouped ? data.axisPath.length : 0;
    const grandTotal = toNumber(data.total?.value ?? null);
    const visibleBase = new Map<string, number>();
    const baseKey = (r: WorkRow): string => (grouped ? String(r.parentKey) : "");
    for (const r of list) if (!r.blank) visibleBase.set(baseKey(r), (visibleBase.get(baseKey(r)) ?? 0) + r.value);
    const shareOf = (r: WorkRow): number | null => {
        if (m.percent) return r.percent;
        if (r.blank) return null;
        const base = s.percentLabel.base === "visible" ? visibleBase.get(baseKey(r)) : grandTotal;
        return base ? r.value / base : null;
    };

    /* ── Scale (negative values mirror from a zero baseline) ── */
    const showTarget = !!m.target && s.target.show && !fullWidth; // a target means nothing on 100 % bars
    const targetOf = (r: WorkRow): number => (showTarget && r.target !== null ? r.target : 0);
    const showOutline = !!m.compare && s.compare.showOutline && !fullWidth;
    const outlineOf = (r: WorkRow): number => (showOutline && r.compare !== null ? r.compare : 0);
    const scales = new Map<number, { span: number; zero: number }>();
    for (const level of new Set(list.map(levelOf))) {
        const drawn = list.filter(r => levelOf(r) === level && !r.blank);
        const clustered = s.legend.stackMode === "clustered";
        const scaleValues = drawn.flatMap(r => [...(clustered ? r.segments : [r.value]), targetOf(r), outlineOf(r)]);
        const maxPos = Math.max(0, ...scaleValues);
        const minNeg = Math.min(0, ...scaleValues);
        // Percentage measures arrive as decimals (56.3% = 0.563). Fixed 100% therefore uses 1.0,
        // independently of the measure's non-additive grand-total evaluation.
        const top = s.bars.scale === "percent" ? 1
            : s.bars.scale === "total" && grandTotal !== null ? Math.max(Math.abs(grandTotal), maxPos)
                : maxPos;
        const span = top - minNeg || 1;
        scales.set(level, { span, zero: fullWidth ? 0 : -minNeg / span });
    }

    const detailShowsDirection = indicatorShowsDirection(s.detail.indicator);
    // Full path per row for screen readers. Grouped display lists every parent before its children, so each path
    // extends its parent's instead of formatting every level again (formatting dominates the cost at 10k rows).
    /**
     * One row's badge. The fill is the fx colour when the rule produced one, else the card's Pill colour; a solid
     * badge takes the author's Text on pill, or contrasts with its own fill when they never set one. A tinted badge
     * leaves the text alone — the column's Colour already drew it.
     */
    const pillOf = (p: Settings["category"]["pill"], fx: FxColors, fillKey: FxTarget, textKey: FxTarget): ViewPill | null => {
        if (p.shape === "none" || s.highContrast) return null;
        const fill = fx[fillKey] || p.color;
        const text = !p.solid ? "" : fx[textKey] || (p.textAuto ? textOn(fill) : p.textColor);
        return { shape: p.shape, solid: p.solid, fill, text };
    };

    const paths = new Map<string, string>();
    const rows: ViewRow[] = list.map((r, i) => {
        const { span, zero } = scales.get(levelOf(r)) ?? { span: 1, zero: 0 };
        const label = r.isOther ? `${s.category.otherLabel} (${r.memberKeys.length})` : rowLabel(r);
        const parentPath = grouped && r.parentKey !== null ? paths.get(r.parentKey) : undefined;
        const fullPath = parentPath === undefined || r.isOther ? label : `${parentPath} › ${label}`;
        paths.set(r.key, fullPath);
        // 100 % stacked: every bar starts at the left edge; a row that cannot stack keeps its real length there.
        const fullRow = fullWidth && !r.hasNegativeSegment;
        const width = r.blank ? 0 : fullRow ? 1 : Math.abs(r.value) / span;
        const share = shareOf(r);
        // A Percent measure that returns text (FORMAT(…)) has no number to format: show what it returned.
        const percentText = share !== null ? pctFmt(share)
            : typeof r.percentRaw === "string" && r.percentRaw.trim() !== "" ? r.percentRaw.trim() : "";

        let detail: ViewDetail | null = null;
        let sign: "good" | "bad" | "neutral" = "neutral";
        if (r.detail !== null) {
            const band = s.detail.neutralBand;
            const up = r.detail > band, down = r.detail < -band;
            const direction: Direction = up ? 0 : down ? 1 : 2;
            sign = up || down ? (up === s.detail.higherIsBetter ? "good" : "bad") : "neutral";
            const mark = indicatorMark(s.detail.indicator, direction);
            detail = {
                text: detailFmt(detailShowsDirection ? Math.abs(r.detail) : r.detail),
                glyph: mark.glyph, svg: mark.svg, state: s.detail.colorBySign ? sign : "plain"
            };
        }

        let barColor: string;
        if (hasLegend) barColor = r.value < 0 ? "var(--rb-negative)" : "var(--rb-bar)"; // only seen when a row can't stack
        else if (r.isOther) barColor = "var(--rb-other)";
        else if (s.bars.colorMode === "detailSign" && detailBound) barColor = r.detail === null ? "var(--rb-neutral)" : `var(--rb-${sign})`;
        else if (r.value < 0) barColor = "var(--rb-negative)";
        else barColor = s.bars.colorMode === "palette" ? paletteColor(r.key) : (r.fx.bar ?? "var(--rb-bar)");

        const valueText = r.label === null ? "" : valueFmt(r.label);
        const targetText = targetColFmt && r.target !== null ? targetColFmt(r.target) : "";
        // "Other" folds many rows together: summing a text column or an average would lie, so it stays blank.
        const extraCells: ViewExtra[] = (r.isOther ? data.extraColumns.map(() => "") : extraText(r)).map((value, i) => ({
            text: value,
            color: r.fx[`x${i + 1}` as FxTarget] ?? "",
            pill: value === "" ? null
                : pillOf(s.extras[i].pill, r.fx, `x${i + 1}Pill` as FxTarget, `x${i + 1}On` as FxTarget)
        }));
        const compareText = compareColFmt && r.compare !== null ? compareColFmt(r.compare) : "";

        // One line per Axis level ("Channel: Online", "Store: Contoso Asia"); "Other" names its level. Built on hover only.
        const levelLines = (): TooltipLine[] => (r.isOther
            ? [{ displayName: levelCols[r.depth]?.displayName ?? "", value: label }]
            : [...r.path, r.raw].map((v, i) => ({ displayName: levelCols[i].displayName ?? "", value: blankOr(v, axisFmts[i]) })));
        const tooltip = (): TooltipLine[] => {
            const lines: TooltipLine[] = levelLines();
            if (r.blank) return lines;
            lines.push({ displayName: m.value?.displayName ?? "", value: tipValue(r.value) });
            if (r.highlight !== null) lines.push({ displayName: "Highlighted", value: tipValue(r.highlight) });
            if (share !== null) lines.push({ displayName: m.percent?.displayName ?? "% of total", value: percentText });
            if (m.dataLabel && r.label !== null) lines.push({ displayName: m.dataLabel.displayName ?? "", value: tipLabel(r.label) });
            if (m.detail && r.detail !== null) lines.push({ displayName: m.detail.displayName ?? "", value: detailFmt(r.detail) });
            if (m.compare && r.compare !== null) {
                const diff = change(r.value, r.compare);
                lines.push({ displayName: m.compare.displayName ?? "", value: tipCompare(r.compare) + (diff === null ? "" : ` (${diff >= 0 ? "+" : ""}${gapFmt(diff)})`) });
            }
            if (r.rank !== null && r.prevRank !== null) lines.push({ displayName: `Rank by ${m.compare?.displayName ?? ""}`, value: `#${r.prevRank} → #${r.rank}` });
            if (m.target && r.target !== null) {
                const gap = r.target ? r.value / r.target - 1 : null;
                lines.push({ displayName: m.target.displayName ?? "", value: tipTarget(r.target) + (gap === null ? "" : ` (${gap >= 0 ? "+" : ""}${gapFmt(gap)} vs target)`) });
            }
            if (m.sortBy && r.sortValue !== null) lines.push({ displayName: m.sortBy.displayName ?? "", value: tipSort(r.sortValue) });
            extraText(r).forEach((v, i) => { if (v) lines.push({ displayName: data.extraColumns[i].displayName ?? "", value: v }); });
            r.tooltips.forEach((v, i) => { if (v !== null) lines.push({ displayName: data.tooltipColumns[i].displayName ?? "", value: tipExtra[i](v) }); });
            if (r.isOther) {
                const shown = r.memberLabels.slice(0, 5).join(", ");
                lines.push({ displayName: "Includes", value: r.memberLabels.length > 5 ? `${shown} +${r.memberLabels.length - 5} more` : shown });
            }
            return lines;
        };

        let segments: ViewSegment[] | null = null;
        if (hasLegend && (s.legend.stackMode === "clustered" || !r.hasNegativeSegment) && !r.blank) {
            // With "Other" off the drawn members are a share of the whole bar, so what is left out stays empty track.
            const stackTotal = withOther || !anyCut ? sum(r.segments) : Math.abs(r.value) || sum(r.segments);
            segments = series.map((sr, j) => {
                const v = r.segments[j] ?? 0;
                const lit = r.segmentHighlights ? r.segmentHighlights[j] ?? 0 : null;
                const frac = stackTotal ? Math.abs(v) / Math.abs(stackTotal) : 0;
                const clusterWidth = Math.abs(v) / span;
                const segmentTooltip = (): TooltipLine[] => {
                    const rowTip = tooltip(), head = levelLines();
                    const lines: TooltipLine[] = [
                        ...head,
                        { displayName: data.legend?.displayName ?? "", value: sr.label },
                        { displayName: m.value?.displayName ?? "", value: tipValue(v) },
                        { displayName: "Share of bar", value: gapFmt(frac) }
                    ];
                    if (lit !== null) lines.push({ displayName: "Highlighted", value: tipValue(lit) });
                    lines.push({ displayName: `${m.value?.displayName ?? ""} (bar total)`, value: tipValue(r.value) },
                        ...rowTip.slice(head.length + 1).filter(line => line.displayName !== "Highlighted"));
                    return lines;
                };
                return {
                    seriesKey: sr.key, alt: j % 2 === 1, frac,
                    left: v >= 0 ? zero : zero - clusterWidth, width: clusterWidth,
                    color: sr.color, highlight: lit === null ? null : (v ? clamp01(Math.abs(lit / v)) : 0), tooltip: segmentTooltip
                };
            }).filter(sg => s.legend.stackMode === "clustered" || sg.frac > 0);
        }

        const moveBy = s.compare.rankMovement && r.rank !== null && r.prevRank !== null ? r.prevRank - r.rank : null;
        const rankMove = moveBy === null ? null
            : { text: moveBy > 0 ? `▲${moveBy}` : moveBy < 0 ? `▼${-moveBy}` : "=", state: moveBy > 0 ? "good" as const : moveBy < 0 ? "bad" as const : "neutral" as const };
        const outlineWidth = showOutline && r.compare !== null ? Math.abs(r.compare) / span : null;

        return {
            segments, rankMove,
            outline: outlineWidth === null ? null : { left: (r.compare ?? 0) >= 0 ? zero : zero - outlineWidth, width: outlineWidth },
            key: r.key, label, rank: r.rank, isOther: r.isOther, memberKeys: r.memberKeys,
            depth: r.depth, isGroup: grouped && r.isGroup, blank: r.blank,
            // A group-level row (parent or a group-level "Other") opens a group, unless it sits right under its own parent.
            groupStart: grouped && i > 0 && r.depth < leafLevel && list[i - 1].key !== r.parentKey,
            valueText, percentText, targetText, compareText, extras: extraCells,
            legendValues: r.blank ? series.map(() => "") : r.segments.map(v => legendValueFmt(v)), detail,
            catPill: r.blank ? null : pillOf(s.category.pill, r.fx, "catPill", "catOn"),
            barLeft: fullWidth || r.value >= 0 ? zero : zero - width, barWidth: width, barColor, zero,
            targetPos: showTarget && r.target !== null && !r.blank ? zero + r.target / span : null,
            highlight: r.highlight === null ? null : (r.value ? Math.max(0, Math.min(1, r.highlight / r.value)) : 0),
            tooltip,
            textColors: { cat: r.fx.cat, val: r.fx.val, pct: r.fx.pct, plain: s.detail.colorBySign ? undefined : r.fx.detail },
            // Screen readers get the full path and the signed Detail value (the chip may show it unsigned next to ▲ / ▼).
            ariaLabel: [s.category.rankStyle !== "off" && r.rank !== null && `Rank ${r.rank}`, fullPath, valueText,
                percentText && `${percentText} of total`,
                r.detail !== null && `${detailName}: ${detailFmt(r.detail)}`,
                rankMove && moveBy && `${moveBy > 0 ? "up" : "down"} ${Math.abs(moveBy)} vs ${m.compare?.displayName ?? ""}`]
                .filter(Boolean).join(", ")
        };
    });

    /* ── Tokens for title, subtitle and footer ── */
    const leavesShown = list.filter(r => !r.isOther && levelOf(r) === leafLevel);
    const tokenBase = s.percentLabel.base === "visible"
        ? sum(list.filter(r => levelOf(r) === leafLevel && !r.blank).map(r => r.value)) : grandTotal;
    const footerFmt = (role: "footer1" | "footer2"): string => {
        const col = m[role];
        const v = data.total?.[role] ?? null;
        return col ? columnFormatter(col, culture, 0, null, Math.abs(toNumber(v) ?? 0))(v) : "";
    };
    const tokens: Record<string, (k: number) => string> = {
        axis: () => data.axis.displayName ?? "",
        value: () => m.value?.displayName ?? "",
        legend: () => data.legend?.displayName ?? "",
        compare: () => m.compare?.displayName ?? "",
        n: () => String(leavesShown.length),
        count: () => String(all.length),
        total: () => (grandTotal === null ? "" : totalFmt(grandTotal)),
        m1: () => footerFmt("footer1"),
        m2: () => footerFmt("footer2"),
        top: k => rankedLeaves.slice(0, k).map(axisLabel).join(" + "),
        topShare: k => (tokenBase ? percentFormatter(s.percentLabel.decimals, culture)(sum(rankedLeaves.slice(0, k).map(r => r.value)) / tokenBase) : "")
    };
    const fill = (template: string): string =>
        template.replace(/\{(\w+)(?::(\d+))?\}/g, (whole, name: string, arg?: string) =>
            Object.prototype.hasOwnProperty.call(tokens, name) ? tokens[name](arg ? Math.max(1, +arg) : 2) : whole).trim();

    // With a Legend field the header lists its members; without one it explains the Detail-sign colours.
    const legend = !s.legend.show ? []
        : hasLegend ? series.map((sr, j) => ({ label: sr.label, color: sr.color, seriesKey: sr.key, alt: j % 2 === 1 }))
            : s.bars.colorMode === "detailSign" && detailBound
                ? [{ label: s.legend.positiveLabel, color: "var(--rb-good)" }, { label: s.legend.negativeLabel, color: "var(--rb-bad)" }]
                : [];

    /* ── Average line (one level only, "Other" excluded) and the "Show all" link ── */
    const shown = list.filter(r => !r.isOther);
    const flatScale = scales.get(0) ?? { span: 1, zero: 0 };
    const average = s.bars.averageLine && !fullWidth && !grouped && shown.length ? sum(shown.map(r => r.value)) / shown.length : null;
    const averageFmt = columnFormatter(m.value, culture, s.valueLabel.displayUnits, s.valueLabel.decimals, maxAbs(shown.map(r => r.value)));
    // One bar for the measure: "{value} by {axis}" would name the measure twice, so the default title says less.
    const title = data.singleBar && s.titleAuto ? (data.legend ? "{value} by {legend}" : "{value}") : s.title;
    const more = s.category.showAll && view.interactive && s.category.topN > 0 && topNCuts
        ? { expanded, label: expanded ? `Show top ${s.category.topN} ↑` : `Show all ${all.length.toLocaleString(culture)} ↓` }
        : null;

    return {
        rows, singleBar: data.singleBar, grouped, hasDetail: detailBound, hasHighlights: data.hasHighlights, series,
        hasTarget: !!m.target, hasCompare: !!m.compare,
        extraCols: data.extraColumns.map((col, i) => ({
            header: (s.extras[i]?.header || col.displayName || "").trim(),
            headerColor: s.extras[i].headerColor,
            numeric: extraNumeric[i]
        })),
        legendCols: series.map(sr => ({ header: sr.label, headerColor: sr.headerColor, color: sr.color, seriesKey: sr.key, isOther: sr.isOther })),
        columnHeaders: {
            value: s.headers.value || labelCol?.displayName || "Value",
            percent: s.headers.percent || m.percent?.displayName || "%",
            detail: s.headers.detail || m.detail?.displayName || "Detail",
            target: s.headers.target || m.target?.displayName || "Target",
            compare: s.headers.compare || m.compare?.displayName || "Compare to"
        },
        columnHeaderColors: s.headers.colors,
        average: average === null ? null : { pos: flatScale.zero + average / flatScale.span, text: `Avg ${averageFmt(average)}` },
        more,
        title: fill(title), subtitle: fill(s.subtitle),
        footerLeft: fill(s.footer.left), footerRight: fill(s.footer.right),
        legend,
        notice: data.truncated ? `Showing the first ${ROW_LIMIT.toLocaleString(culture)} values. Use Top N or a filter to narrow the axis.` : ""
    };
}
