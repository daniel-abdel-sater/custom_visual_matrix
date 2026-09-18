"use strict";

import powerbi from "powerbi-visuals-api";
import { Cell, FxColors, ParsedData, ParsedSegment, ROW_LIMIT } from "./dataParser";
import { Settings } from "./settings";
import {
    AxisType, Formatter, axisSortKey, columnFormatter, compareAxisKeys, detectAxisType, percentFormatter, toNumber
} from "./format";
import { Direction, indicatorMark, indicatorShowsDirection } from "./indicators";

export type DetailState = "good" | "bad" | "neutral" | "plain";

/** Legend members beyond this many (ranked by grand total) fold into one "Other" series. */
export const MAX_SERIES = 8;

export interface ViewSeries {
    key: string;
    label: string;
    color: string;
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
    valueText: string;
    percentText: string;
    detail: ViewDetail | null;
    /** Bar geometry as fractions of the track width. */
    barLeft: number;
    barWidth: number;
    barColor: string;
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
    /** Position of the zero baseline (0 when there are no negative values). */
    zero: number;
    /** A Detail field is bound (keeps the detail column even on rows without a value). */
    hasDetail: boolean;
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
    /** Position in Power BI's row order. */
    order: number;
    value: number;
    compare: number | null;
    /** Rank by Compare to (same direction as the ranking). */
    prevRank: number | null;
    rankKey: number | null;
    rank: number | null;
    isOther: boolean;
    memberKeys: string[];
    label: Cell;
    percent: number | null;
    detail: number | null;
    target: number | null;
    sortValue: Cell;
    highlight: number | null;
    tooltips: Cell[];
    memberLabels: string[];
    fx: FxColors;
    /** Value per drawn series (negatives count as 0: they can't be stacked). */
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

    /* ── Legend members: keep the MAX_SERIES largest by grand total (in Power BI's order), fold the rest into "Other" ── */
    const hasLegend = data.series.length > 0;
    const biggest = new Set(data.series.map((sr, i) => ({ i, size: Math.abs(toNumber(sr.total) ?? 0) }))
        .sort((a, b) => b.size - a.size).slice(0, MAX_SERIES).map(x => x.i));
    const kept = data.series.map((_, i) => i).filter(i => biggest.has(i));
    const folded = data.series.map((_, i) => i).filter(i => !biggest.has(i));
    const seriesCount = kept.length + (folded.length ? 1 : 0);
    const stackValues = (segs: ParsedSegment[], pick: (sg: ParsedSegment) => Cell): number[] => {
        const positive = (i: number): number => Math.max(0, toNumber(pick(segs[i])) ?? 0);
        const out = kept.map(positive);
        if (folded.length) out.push(sum(folded.map(positive)));
        return out;
    };

    const all: WorkRow[] = [];
    for (const [order, r] of data.rows.entries()) {
        const value = toNumber(r.cells.value);
        if (value === null) continue; // blank Value → no bar, like Power BI's own bar chart
        const compare = m.compare ? toNumber(r.cells.compare) : null;
        all.push({
            key: r.key, raw: r.raw, path: r.path, order, value, compare, prevRank: null,
            rankKey: hasSortBy ? toNumber(r.cells.sortBy) : value, rank: null, isOther: false, memberKeys: [],
            label: m.dataLabel ? r.cells.dataLabel : value,
            percent: m.percent ? toNumber(r.cells.percent) : null,
            detail: m.detail ? toNumber(r.cells.detail) : autoDetail ? change(value, compare) : null,
            target: m.target ? toNumber(r.cells.target) : null,
            sortValue: r.cells.sortBy,
            highlight: data.hasHighlights ? (toNumber(r.highlight) ?? 0) : null,
            tooltips: r.tooltips,
            memberLabels: [],
            fx: s.highContrast ? {} : r.fx, // high contrast uses the Power BI palette only
            segments: hasLegend ? stackValues(r.segments, sg => sg.value) : [],
            hasNegativeSegment: r.segments.some(sg => (toNumber(sg.value) ?? 0) < 0),
            segmentHighlights: hasLegend && data.hasHighlights ? stackValues(r.segments, sg => sg.highlight) : null
        });
    }
    if (!all.length) return null;

    const ranked = [...all].sort(byRankKey);
    ranked.forEach((r, i) => { r.rank = r.rankKey === null ? null : i + 1; });
    // Ranking by Compare to, in the same (descending) direction: the difference is the rank movement.
    all.filter(r => r.compare !== null).sort((a, b) => (b.compare ?? 0) - (a.compare ?? 0)).forEach((r, i) => { r.prevRank = i + 1; });

    // "Show all" only counts while its link can be used (link on, clicks reach the visual).
    const expanded = view.expanded && s.category.showAll && view.interactive;
    const topN = expanded ? 0 : s.category.topN;
    const keep = topN > 0 ? ranked.slice(0, topN) : ranked;
    const rest = topN > 0 ? ranked.slice(topN) : [];

    const axisType: AxisType = detectAxisType(data.axis, all.slice(0, 200).map(r => r.raw));
    const dir = s.category.sortDirection === "asc" ? 1 : -1;
    const sortField = s.category.sortBy === "sortBy" && !hasSortBy ? "value" : s.category.sortBy;
    const list = [...keep].sort((a, b) => {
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
    });

    const axisFmts = [...data.axisPath, data.axis].map(col => columnFormatter(col, culture));
    const blankOr = (raw: Cell, fmt: Formatter): string => (raw === null || raw === undefined || raw === "" ? "(Blank)" : fmt(raw));
    /** Category label; an expanded hierarchy shows the whole path ("Europe › France"). */
    const axisLabel = (r: WorkRow): string => [...r.path, r.raw].map((v, i) => blankOr(v, axisFmts[i])).join(" › ");

    if (rest.length && s.category.showOther) {
        const labels = rest.map(r => toNumber(r.label));
        const value = sum(rest.map(r => r.value));
        const compare = m.compare ? sum(rest.map(r => r.compare)) : null;
        list.push({
            key: "other", raw: null, path: [], order: -1, value, compare, prevRank: null, rankKey: null, rank: null,
            isOther: true, memberKeys: rest.map(r => r.key),
            label: labels.every(v => v !== null) ? sum(labels) : null,
            percent: m.percent ? sum(rest.map(r => r.percent)) : null,
            // A Detail measure may not be additive; the change from Compare to is (both sums are drawn).
            detail: autoDetail ? change(value, compare) : null, target: null, sortValue: null,
            highlight: data.hasHighlights ? sum(rest.map(r => r.highlight)) : null,
            tooltips: [], // tooltip measures may not be additive, so "Other" lists its members instead
            memberLabels: rest.map(axisLabel),
            fx: sharedFx(rest.map(r => r.fx)),
            segments: sumVectors(rest.map(r => r.segments), seriesCount),
            hasNegativeSegment: rest.some(r => r.hasNegativeSegment),
            segmentHighlights: hasLegend && data.hasHighlights ? sumVectors(rest.map(r => r.segmentHighlights ?? []), seriesCount) : null
        });
    }

    const legendFmt = columnFormatter(data.legend ?? undefined, culture);
    const series: ViewSeries[] = kept.map(i => {
        const sr = data.series[i];
        return {
            key: sr.key,
            label: sr.raw === null || sr.raw === "" ? "(Blank)" : legendFmt(sr.raw),
            color: s.highContrast ? paletteColor(sr.key) : (sr.color ?? paletteColor(`legend|${sr.key}`)),
            isOther: false, memberKeys: []
        };
    });
    if (folded.length) {
        series.push({ key: "series-other", label: `${s.category.otherLabel} (${folded.length})`, color: "var(--rb-other)", isOther: true,
            memberKeys: folded.map(i => data.series[i].key) });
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

    /* ── Percent base ── */
    const grandTotal = toNumber(data.total?.value ?? null);
    const base = s.percentLabel.base === "visible" ? sum(list.map(r => r.value)) : grandTotal;
    const shareOf = (r: WorkRow): number | null => (m.percent ? r.percent : base ? r.value / base : null);

    /* ── Scale (negative values mirror from a zero baseline) ── */
    const showTarget = !!m.target && s.target.show && !fullWidth; // a target means nothing on 100 % bars
    const targetOf = (r: WorkRow): number => (showTarget && r.target !== null ? r.target : 0);
    const showOutline = !!m.compare && s.compare.showOutline && !fullWidth;
    const outlineOf = (r: WorkRow): number => (showOutline && r.compare !== null ? r.compare : 0);
    const maxPos = Math.max(0, ...list.map(r => Math.max(r.value, targetOf(r), outlineOf(r))));
    const minNeg = Math.min(0, ...list.map(r => Math.min(r.value, targetOf(r), outlineOf(r))));
    const top = s.bars.scale === "total" && grandTotal !== null ? Math.max(Math.abs(grandTotal), maxPos) : maxPos;
    const span = top - minNeg || 1;
    const zero = fullWidth ? 0 : -minNeg / span;

    const detailShowsDirection = indicatorShowsDirection(s.detail.indicator);
    const rows: ViewRow[] = list.map(r => {
        const label = r.isOther ? `${s.category.otherLabel} (${r.memberKeys.length})` : axisLabel(r);
        // 100 % stacked: every bar starts at the left edge; a row that cannot stack keeps its real length there.
        const fullRow = fullWidth && !r.hasNegativeSegment;
        const width = fullRow ? 1 : Math.abs(r.value) / span;
        const share = shareOf(r);
        const percentText = share === null ? "" : pctFmt(share);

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

        const tooltip = (): TooltipLine[] => {
            const lines: TooltipLine[] = [
                { displayName: data.axis.displayName ?? "", value: label },
                { displayName: m.value?.displayName ?? "", value: tipValue(r.value) }
            ];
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
            r.tooltips.forEach((v, i) => { if (v !== null) lines.push({ displayName: data.tooltipColumns[i].displayName ?? "", value: tipExtra[i](v) }); });
            if (r.isOther) {
                const shown = r.memberLabels.slice(0, 5).join(", ");
                lines.push({ displayName: "Includes", value: r.memberLabels.length > 5 ? `${shown} +${r.memberLabels.length - 5} more` : shown });
            }
            return lines;
        };

        let segments: ViewSegment[] | null = null;
        if (hasLegend && !r.hasNegativeSegment) {
            const stackTotal = sum(r.segments);
            segments = series.map((sr, j) => {
                const v = r.segments[j] ?? 0;
                const lit = r.segmentHighlights ? r.segmentHighlights[j] ?? 0 : null;
                const frac = stackTotal ? v / stackTotal : 0;
                const segmentTooltip = (): TooltipLine[] => {
                    const rowTip = tooltip();
                    const lines: TooltipLine[] = [
                        rowTip[0],
                        { displayName: data.legend?.displayName ?? "", value: sr.label },
                        { displayName: m.value?.displayName ?? "", value: tipValue(v) },
                        { displayName: "Share of bar", value: gapFmt(frac) }
                    ];
                    if (lit !== null) lines.push({ displayName: "Highlighted", value: tipValue(lit) });
                    lines.push({ displayName: `${m.value?.displayName ?? ""} (bar total)`, value: tipValue(r.value) },
                        ...rowTip.slice(2).filter(line => line.displayName !== "Highlighted"));
                    return lines;
                };
                return { seriesKey: sr.key, alt: j % 2 === 1, frac, color: sr.color, highlight: lit === null ? null : (v ? clamp01(lit / v) : 0), tooltip: segmentTooltip };
            }).filter(sg => sg.frac > 0);
        }

        const moveBy = s.compare.rankMovement && r.rank !== null && r.prevRank !== null ? r.prevRank - r.rank : null;
        const rankMove = moveBy === null ? null
            : { text: moveBy > 0 ? `▲${moveBy}` : moveBy < 0 ? `▼${-moveBy}` : "=", state: moveBy > 0 ? "good" as const : moveBy < 0 ? "bad" as const : "neutral" as const };
        const outlineWidth = showOutline && r.compare !== null ? Math.abs(r.compare) / span : null;

        return {
            segments, rankMove,
            outline: outlineWidth === null ? null : { left: (r.compare ?? 0) >= 0 ? zero : zero - outlineWidth, width: outlineWidth },
            key: r.key, label, rank: r.rank, isOther: r.isOther, memberKeys: r.memberKeys,
            valueText, percentText, detail,
            barLeft: fullWidth || r.value >= 0 ? zero : zero - width, barWidth: width, barColor,
            targetPos: showTarget && r.target !== null ? zero + r.target / span : null,
            highlight: r.highlight === null ? null : (r.value ? Math.max(0, Math.min(1, r.highlight / r.value)) : 0),
            tooltip,
            textColors: { cat: r.fx.cat, val: r.fx.val, pct: r.fx.pct, plain: s.detail.colorBySign ? undefined : r.fx.detail },
            // Screen readers get the signed Detail value: the visual chip may show it unsigned next to ▲ / ▼.
            ariaLabel: [s.category.rankStyle !== "off" && r.rank !== null && `Rank ${r.rank}`, label, valueText, percentText && `${percentText} of total`,
                r.detail !== null && `${detailName}: ${detailFmt(r.detail)}`,
                rankMove && moveBy && `${moveBy > 0 ? "up" : "down"} ${Math.abs(moveBy)} vs ${m.compare?.displayName ?? ""}`]
                .filter(Boolean).join(", ")
        };
    });

    /* ── Tokens for title, subtitle and footer ── */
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
        n: () => String(list.filter(r => !r.isOther).length),
        count: () => String(all.length),
        total: () => (grandTotal === null ? "" : totalFmt(grandTotal)),
        m1: () => footerFmt("footer1"),
        m2: () => footerFmt("footer2"),
        top: k => ranked.slice(0, k).map(axisLabel).join(" + "),
        topShare: k => (base ? percentFormatter(s.percentLabel.decimals, culture)(sum(ranked.slice(0, k).map(r => r.value)) / base) : "")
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

    /* ── Average line (bars shown, "Other" excluded) and the "Show all" link ── */
    const shown = list.filter(r => !r.isOther);
    const average = s.bars.averageLine && !fullWidth && shown.length ? sum(shown.map(r => r.value)) / shown.length : null;
    const averageFmt = columnFormatter(m.value, culture, s.valueLabel.displayUnits, s.valueLabel.decimals, maxAbs(shown.map(r => r.value)));
    const topNCuts = s.category.topN > 0 && all.length > s.category.topN;
    const more = s.category.showAll && view.interactive && topNCuts
        ? { expanded, label: expanded ? `Show top ${s.category.topN} ↑` : `Show all ${all.length.toLocaleString(culture)} ↓` }
        : null;

    return {
        rows, zero, hasDetail: detailBound, hasHighlights: data.hasHighlights, series,
        average: average === null ? null : { pos: zero + average / span, text: `Avg ${averageFmt(average)}` },
        more,
        title: fill(s.title), subtitle: fill(s.subtitle),
        footerLeft: fill(s.footer.left), footerRight: fill(s.footer.right),
        legend,
        notice: data.truncated ? `Showing the first ${ROW_LIMIT.toLocaleString(culture)} values. Use Top N or a filter to narrow the axis.` : ""
    };
}
