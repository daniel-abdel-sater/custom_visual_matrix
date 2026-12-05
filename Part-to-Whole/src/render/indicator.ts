import { Change } from "../format";
import { Rect } from "../layout";
import { clear, el, FONT, measure } from "./dom";

export type IndicatorMode = "center" | "row" | "stack";

export interface IndicatorData { value: string; label: string; change: Change | null; }
export interface IndicatorFonts { value: number; label: number; change: number; }

/** Height of the one-line indicator above a bar or waffle (spec §4.1). */
export const rowHeight = (f: IndicatorFonts) => Math.ceil(f.value * 1.1 + 12);
/** Height of the stacked indicator beside a waffle. */
export const stackHeight = (f: IndicatorFonts, hasChange: boolean) =>
    Math.ceil(f.value * 1.1 + 6 + f.label * 1.3 + (hasChange ? 10 + f.change * 1.2 + 10 : 0));

export function renderIndicator(box: HTMLElement, d: IndicatorData, f: IndicatorFonts, mode: IndicatorMode, r: Rect): void {
    clear(box);
    box.className = "ptw-ind " + mode;
    Object.assign(box.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px", display: "" });
    // Shrink to the space (the label ellipsises): value width in the hole / row, total height in the hole.
    const vw = measure(d.value, `800 ${f.value}px ${FONT}`);
    const cw = d.change ? measure(d.change.text, `700 ${f.change}px ${FONT}`) + 28 : 0;
    let k = 1, kv: number;                          // k: everything, kv: the value only
    if (mode === "center") {
        k = Math.min(1, r.h / (f.value * 1.1 + f.label * 1.3 + (d.change ? f.change * 1.2 + 16 : 0) + 12));
        kv = Math.min(k, r.w / vw);
    } else if (mode === "row") {
        kv = Math.min(1, (r.w - cw - 18 * 2 - 40) / vw);
        if (kv < 0.4) { k = Math.min(1, r.w / (vw + cw + 18 * 2 + 40)); kv = k; }
    } else {
        k = Math.min(1, r.w / cw);
        kv = Math.min(1, r.w / vw);
    }
    const sz = (n: number, m = k) => Math.max(8, Math.floor(n * m)) + "px";
    const v = el("div", box, "ind-val", d.value);
    v.style.fontSize = sz(f.value, kv);
    const l = el("div", box, "ind-lab", d.label);
    l.style.fontSize = sz(f.label);
    l.title = d.label;
    if (d.change) {
        const c = el("div", box, "ind-chg " + (d.change.good ? "good" : "bad"), d.change.text);
        c.style.fontSize = sz(f.change);
    }
}

export function hideIndicator(box: HTMLElement): void {
    clear(box);
    box.style.display = "none";
}
