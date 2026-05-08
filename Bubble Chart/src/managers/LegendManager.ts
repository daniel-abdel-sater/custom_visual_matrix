import { ParsedData } from "../dataParser";
import { fmtVal } from "../format";

export interface LegendCallbacks {
    onLegendClick: (group: string, e: MouseEvent) => void;
    onLegendContextMenu: (group: string, e: MouseEvent) => void;
    getLegendColor: (group: string) => string | null;
}

/**
 * Three-tier render pipeline (parent §10 / generic-pbi-live-update-pipeline):
 *   rebuild()       – tear down + rebuild the panel
 *   patchSettings() – iterate existing items, update mute class + count + color
 */
export class LegendManager {
    private itemNodes = new Map<string, HTMLElement>();   // groupName → DOM
    private lastGroupsKey = "";

    constructor(private host: HTMLElement, private cb: LegendCallbacks) {}

    /** Returns a stable key for the legend group set (used by visual.ts to pick rebuild vs patch). */
    structuralKey(parsed: ParsedData, show: boolean): string {
        if (!show || parsed.legendGroups.length === 0) return `__hidden__:${show}:${parsed.legendGroups.length}`;
        return parsed.legendGroups.join(",") + "|" + parsed.fieldDisplayNames.legend;
    }

    rebuild(parsed: ParsedData, mutedGroups: Set<string>, show: boolean): void {
        const root = this.host;
        while (root.firstChild) root.removeChild(root.firstChild);
        this.itemNodes.clear();
        this.lastGroupsKey = this.structuralKey(parsed, show);

        if (!show || parsed.legendGroups.length === 0) {
            root.style.display = "none";
            return;
        }
        root.style.display = "";

        const title = document.createElement("h3");
        title.textContent = parsed.fieldDisplayNames.legend;
        root.appendChild(title);

        const legendFmt = parsed.formats?.legend || "";
        for (const g of parsed.legendGroups) {
            const item = document.createElement("div");
            item.className = "legend-item" + (mutedGroups.has(g) ? " muted" : "");
            // Format-aware label — honors the bound column's format string so date /
            // numeric Legend columns render correctly (e.g. "2026" for a year column,
            // "$1,200" for a currency column).
            const rawLegend = parsed.legendRawByKey?.get(g) ?? g;
            const labelText = fmtVal(rawLegend, legendFmt) || g;
            // Accessibility — every legend item is a keyboard-focusable button.
            item.tabIndex = 0;
            item.setAttribute("role", "button");
            const cnt = parsed.legendBubbleIds.get(g)?.length ?? 0;
            item.setAttribute("aria-label", `Toggle legend group ${labelText}, ${cnt} bubbles`);

            const swatch = document.createElement("div");
            swatch.className = "legend-swatch";
            swatch.style.background = this.cb.getLegendColor(g) ?? "#888";

            const name = document.createElement("div");
            name.className = "legend-name";
            name.textContent = labelText;

            const count = document.createElement("div");
            count.className = "legend-count";
            count.textContent = String(cnt);

            item.appendChild(swatch);
            item.appendChild(name);
            item.appendChild(count);
            item.addEventListener("click", (e) => this.cb.onLegendClick(g, e));
            item.addEventListener("contextmenu", (e) => { e.preventDefault(); this.cb.onLegendContextMenu(g, e); });
            item.addEventListener("keydown", (e: KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    this.cb.onLegendClick(g, e as unknown as MouseEvent);
                }
            });
            root.appendChild(item);
            this.itemNodes.set(g, item);
        }
    }

    /** In-place patch: update mute class + swatch color + count, no rebuild. */
    patchSettings(parsed: ParsedData, mutedGroups: Set<string>, show: boolean): boolean {
        // structural change → caller should rebuild
        if (this.structuralKey(parsed, show) !== this.lastGroupsKey) return false;
        if (!show) return true;

        for (const g of parsed.legendGroups) {
            const item = this.itemNodes.get(g);
            if (!item) return false;
            const newCls = "legend-item" + (mutedGroups.has(g) ? " muted" : "");
            if (item.className !== newCls) item.className = newCls;

            const swatch = item.querySelector(".legend-swatch") as HTMLElement | null;
            if (swatch) {
                const color = this.cb.getLegendColor(g) ?? "#888";
                if (swatch.style.background !== color) swatch.style.background = color;
            }
            const count = item.querySelector(".legend-count") as HTMLElement | null;
            if (count) {
                const newCount = String(parsed.legendBubbleIds.get(g)?.length ?? 0);
                if (count.textContent !== newCount) count.textContent = newCount;
            }
        }
        return true;
    }
}
