import { Item } from "../model";
import { LegendMetrics, legendHeaderHeight, legendRowHeight, Rect } from "../layout";
import { clear, el, FONT, measure } from "./dom";

export interface LegendRow { item: Item; valueText: string; pctText: string; }

export interface LegendOptions extends LegendMetrics {
    nameHeader: string;
    valueHeader: string;
    totalText: string;
    note: string;                 // "Showing top 30 · 2 items skipped…" or ""
    idPrefix: string;
}

/** Legend that doubles as a table (spec §6.3). The container is the listbox; rows are its options. */
export function renderLegend(box: HTMLElement, rows: LegendRow[], o: LegendOptions, rect: Rect, scroll: boolean): void {
    clear(box);
    Object.assign(box.style, { left: rect.x + "px", top: rect.y + "px", width: rect.w + "px", height: rect.h + "px", overflowY: scroll ? "auto" : "hidden" });
    box.classList.toggle("inline", o.inline);
    box.style.setProperty("--lg-head", o.headerFont + "px");
    box.style.setProperty("--lg-name", o.nameFont + "px");
    box.style.setProperty("--lg-pct", o.pctFont + "px");
    box.style.setProperty("--lg-val", o.valueFont + "px");
    const rowH = legendRowHeight(o);

    let template: string;
    let bar = o.shareBar, pct = o.showPercent;
    if (o.inline) template = "minmax(0,1fr) auto";
    else {
        // 120 px floor keeps values aligned, but shrinks in a narrow legend
        const valW = Math.ceil(Math.max(Math.min(120, rect.w * 0.35), ...[o.totalText, o.valueHeader, ...rows.map(r => r.valueText)]
            .map(t => measure(t, `700 ${o.valueFont}px ${FONT}`))) + 4);
        // narrow legend: drop the share bar, then the % column, before names get squeezed out
        const free = (cols: number) => rect.w - 32 - valW - (cols - 1) * 20;
        if (bar && free(pct ? 4 : 3) - (pct ? 90 : 0) < 150) bar = false;
        // % stays only if the name keeps its real minimum: min(8em, 40%) of the row content (thin scrollbar ~10 px)
        const content = rect.w - 32 - (scroll ? 10 : 0);
        if (!bar && pct && free(3) - (scroll ? 10 : 0) - 90 < Math.min(8 * o.nameFont, content * 0.4)) pct = false;
        template = ["minmax(min(8em,40%),1.4fr)", bar ? "minmax(0,2fr)" : "", pct ? "90px" : "", valW + "px"].filter(Boolean).join(" ");
    }
    box.style.setProperty("--lg-cols", template);

    if (!o.inline && o.showHeaders) {
        const h = el("div", box, "lg-head");
        h.setAttribute("aria-hidden", "true");
        h.style.height = legendHeaderHeight(o) + "px";
        el("div", h, "c-name", o.nameHeader);
        if (bar) el("div", h, "c-bar", "SHARE");
        if (pct) el("div", h, "c-pct", "%");
        el("div", h, "c-val", o.valueHeader);
    }

    rows.forEach((r, i) => {
        const row = el("div", box, "lg-row");
        row.id = o.idPrefix + i;
        row.setAttribute("role", "option");
        row.setAttribute("data-key", r.item.key);
        row.setAttribute("aria-label", `${r.item.name}, ${r.valueText}, ${r.pctText} of total`);
        row.style.height = rowH + "px";
        const name = el("div", row, "c-name");
        const dot = el("span", name, "dot");
        dot.style.background = r.item.color;
        if (o.inline) {
            const stack = el("div", name, "stack");
            el("div", stack, "nm", r.item.name);
            if (o.showPercent) el("div", stack, "sub", `${r.pctText} of total`);
            if (o.shareBar) shareBar(stack, r.item, "bar6");
        } else {
            el("span", name, "nm", r.item.name);
            if (bar) shareBar(el("div", row, "c-bar"), r.item, "bar8");
            if (pct) el("div", row, "c-pct", r.pctText);
        }
        el("div", row, "c-val", r.valueText);
    });

    if (!o.inline && o.showTotal) {
        const t = el("div", box, "lg-total");
        t.setAttribute("aria-hidden", "true");
        t.style.height = rowH + "px";
        el("div", t, "c-name", "Total");
        if (bar) el("div", t, "c-bar");
        if (pct) el("div", t, "c-pct", "100%");
        el("div", t, "c-val", o.totalText);
    }
    if (o.note) el("div", box, "lg-note", o.note);
}

function shareBar(parent: HTMLElement, item: Item, cls: string): void {
    const track = el("div", parent, "share " + cls);
    const fill = el("div", track, "fill");
    fill.style.width = (item.share * 100).toFixed(2) + "%";
    fill.style.background = item.color;
}
