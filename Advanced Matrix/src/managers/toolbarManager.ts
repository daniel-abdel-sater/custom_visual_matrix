// Simplified toolbar.
// Left: Sort + Zoom + inline Search.
// Right: Alerts (toggles side panel). Next-alert lives inside the panel header.
// Compare-delta is a format-pane default only (Features card) \u2014 no toolbar button.

import { ICONS } from "../icons";
import { parseSvg, clear } from "../dom";

export interface ToolbarState {
  showLabels: boolean; showTotals: boolean; showOutliers: boolean;
  showRowMax: boolean; showNewBadge: boolean; showAlertPanel: boolean;
  showSearch: boolean; pivot: boolean; diverging: boolean;
  scaleName: string; sortMode: string; rowSort: string; colSort: string;
  zoomLevel: number; themeMode: string;
  /** Index into the bound Values measures list, or -1 for "sort by axis field".
   *  When set, rows are re-ordered by the aggregated value of that measure per row.
   *  Honours rowSort direction (asc/desc); if rowSort is "none" the default is desc. */
  sortByMeasure: number;
  /** Dynamic display names of bound Values measures \u2014 used to populate the
   *  "Sort by" dropdown. Not a user-editable state field; passed from visual.ts. */
  measureNames: string[];
  /** Live count of cells with a severity signal. Drives the Alerts red-dot indicator.
   *  0 \u2192 no dot. >0 \u2192 red dot on the bell. Refreshed every render. */
  alertCount: number;
}

export interface ToolbarCallbacks {
  onChange: (next: Partial<ToolbarState>, commit: boolean) => void;
  /** Builds and saves the export; reports its own result, never rejects. */
  onExport: (kind: ExportKind) => Promise<void>;
}

export type ExportKind = "xlsx" | "pdf";

export class ToolbarManager {
  private root: HTMLElement;

  constructor(parent: HTMLElement, private callbacks: ToolbarCallbacks){
    this.root = document.createElement("div");
    this.root.className = "hm-toolbar";
    parent.appendChild(this.root);
  }

  private searchExpanded = false;
  private outsideClick: ((e: MouseEvent) => void) | null = null;

  /** `exports`: the export buttons to show (empty until Power BI reports its download status). */
  render(state: ToolbarState, isCompact: boolean, searchEl?: HTMLElement, exports: ExportKind[] = []){
    this.root.classList.toggle("compact", isCompact);
    clear(this.root);
    if(this.outsideClick){ document.removeEventListener("click", this.outsideClick, true); this.outsideClick = null; }

    const divider = () => {
      const d = document.createElement("span");
      d.className = "hm-tb-divider";
      return d;
    };

    // Axis group: label + 2 icon buttons (desc / asc). Clicking the active button
    // toggles it back to "none" \u2014 preserves the reset path without needing a 3rd button.
    const buildAxis = (axis: "rowSort" | "colSort", labelText: string) => {
      const g = document.createElement("div");
      g.className = "hm-tb-group hm-tb-axis";
      const lbl = document.createElement("span");
      lbl.className = "hm-tb-label";
      lbl.textContent = labelText;
      g.appendChild(lbl);
      const current = (state as any)[axis] || "none";
      ([
        { v: "desc", icon: ICONS.sortDesc, title: `${labelText}: descending` },
        { v: "asc",  icon: ICONS.sortAsc,  title: `${labelText}: ascending`  }
      ] as const).forEach(({ v, icon, title }) => {
        const b = document.createElement("button");
        b.className = "hm-btn hm-btn-icon" + (current === v ? " active" : "");
        b.title = title;
        b.setAttribute("aria-label", title);
        b.appendChild(parseSvg(icon));
        b.addEventListener("click", () => {
          const next = current === v ? "none" : v;
          this.callbacks.onChange({ [axis]: next } as any, true);
        });
        g.appendChild(b);
      });
      return g;
    };

    this.root.appendChild(buildAxis("rowSort", "Rows"));
    this.root.appendChild(buildAxis("colSort", "Cols"));

    // Sort-by group \u2014 custom dropdown (not native <select>). Popup matches the
    // toolbar surface / border tokens and animates max-height; chosen to match
    // the pattern from projectinfo's filter-trigger + filter-panel.
    this.root.appendChild(divider());
    const sbyG = document.createElement("div");
    sbyG.className = "hm-tb-group hm-tb-sortby-group";
    const sbyLbl = document.createElement("span");
    sbyLbl.className = "hm-tb-label";
    sbyLbl.textContent = "Sort by";
    sbyG.appendChild(sbyLbl);

    const currentIdx = state.sortByMeasure ?? -1;
    const options: { value: number; label: string }[] = [
      { value: -1, label: "Axis" },
      ...(state.measureNames ?? []).map((n, i) => ({ value: i, label: n }))
    ];
    const currentOpt = options.find(o => o.value === currentIdx) ?? options[0];

    const wrap = document.createElement("div");
    wrap.className = "hm-sortby-wrap";

    const trigger = document.createElement("button");
    trigger.className = "hm-sortby-trigger";
    trigger.type = "button";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    const triggerLabel = document.createElement("span");
    triggerLabel.className = "hm-sortby-value";
    triggerLabel.textContent = currentOpt.label;
    trigger.appendChild(triggerLabel);
    trigger.appendChild(parseSvg(ICONS.chevronDown));

    const panel = document.createElement("div");
    panel.className = "hm-sortby-panel";
    panel.setAttribute("role", "listbox");

    options.forEach(opt => {
      const item = document.createElement("div");
      item.className = "hm-sortby-item" + (opt.value === currentIdx ? " active" : "");
      item.textContent = opt.label;
      item.setAttribute("role", "option");
      item.addEventListener("click", (e) => {
        e.stopPropagation();
        panel.classList.remove("open");
        trigger.setAttribute("aria-expanded", "false");
        triggerLabel.textContent = opt.label;
        this.callbacks.onChange({ sortByMeasure: opt.value } as any, true);
      });
      panel.appendChild(item);
    });

    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      // Close any other open dropdowns in this toolbar.
      this.root.querySelectorAll(".hm-sortby-panel.open").forEach(p => {
        if(p !== panel) p.classList.remove("open");
      });
      const isOpen = panel.classList.toggle("open");
      trigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
    });

    wrap.append(trigger, panel);
    sbyG.appendChild(wrap);
    this.root.appendChild(sbyG);

    // Close dropdown when clicking outside. One listener at a time: the next render
    // removes this one. Capture phase so it fires even if the grid has its own handlers.
    const outsideClick = (e: MouseEvent) => {
      if(!wrap.contains(e.target as Node)){
        panel.classList.remove("open");
        trigger.setAttribute("aria-expanded", "false");
      }
    };
    document.addEventListener("click", outsideClick, true);
    this.outsideClick = outsideClick;

    // Spacer.
    const spacer = document.createElement("div");
    spacer.className = "hm-tb-spacer";
    this.root.appendChild(spacer);

    // Collapsible search: icon-only by default. Click magnifier \u2192 expand inline to 240px.
    // Esc or clear-X collapses. Stays expanded while a query is live.
    if(searchEl){
      const searchWrap = document.createElement("div");
      const hasQuery = ((searchEl.querySelector("input") as HTMLInputElement)?.value ?? "").length > 0;
      const expanded = this.searchExpanded || hasQuery;
      searchWrap.className = "hm-tb-search" + (expanded ? " expanded" : " collapsed");
      if(!expanded){
        // Collapsed state: render the magnifier button only; click to expand.
        const iconBtn = document.createElement("button");
        iconBtn.className = "hm-btn hm-btn-icon";
        iconBtn.title = "Search";
        iconBtn.setAttribute("aria-label", "Open search");
        iconBtn.appendChild(parseSvg(ICONS.search));
        iconBtn.addEventListener("click", () => {
          this.searchExpanded = true;
          this.render(state, isCompact, searchEl, exports);
          const input = searchEl.querySelector("input") as HTMLInputElement | null;
          input?.focus();
        });
        searchWrap.appendChild(iconBtn);
      } else {
        // Expanded: mount the actual searchbar; Esc in the input OR clicking the
        // built-in clear (X) button collapses back to icon state.
        searchEl.classList.add("hm-searchbar-inline");
        searchWrap.appendChild(searchEl);
        const input = searchEl.querySelector("input") as HTMLInputElement | null;
        if(input){
          input.addEventListener("keydown", (e: KeyboardEvent) => {
            if(e.key === "Escape"){
              input.value = "";
              input.dispatchEvent(new Event("input", { bubbles: true }));
              this.searchExpanded = false;
              this.render(state, isCompact, searchEl, exports);
            }
          });
        }
        const clearBtn = searchEl.querySelector(".hm-searchbar-clear") as HTMLElement | null;
        if(clearBtn){
          // searchManager already clears the input value + fires the search callback on
          // click of this button. We piggyback to ALSO collapse the search back to icon.
          // Listener added each render \u2014 the search element is re-inserted so the
          // listener is shed with the old tree; no leak.
          clearBtn.addEventListener("click", () => {
            this.searchExpanded = false;
            // Defer re-render so searchManager's own click handler runs first (clears value).
            setTimeout(() => this.render(state, isCompact, searchEl, exports), 0);
          });
        }
      }
      this.root.appendChild(searchWrap);
    }

    this.root.appendChild(divider());

    // Zoom.
    const zoomGroup = document.createElement("div");
    zoomGroup.className = "hm-tb-group hm-tb-zoom";
    const zOut = document.createElement("button");
    zOut.className = "hm-btn hm-btn-icon";
    zOut.title = "Zoom out";
    zOut.setAttribute("aria-label", "Zoom out");
    zOut.appendChild(parseSvg(ICONS.minus));
    zOut.addEventListener("click", () => {
      const cur = state.zoomLevel;
      const step = cur <= 0.4 ? 0.05 : 0.1;
      this.callbacks.onChange({ zoomLevel: Math.max(0.1, +(cur-step).toFixed(2)) }, true);
    });
    const zVal = document.createElement("span");
    zVal.className = "hm-tb-zoom-val";
    zVal.textContent = Math.round(state.zoomLevel * 100) + "%";
    const zIn = document.createElement("button");
    zIn.className = "hm-btn hm-btn-icon";
    zIn.title = "Zoom in";
    zIn.setAttribute("aria-label", "Zoom in");
    zIn.appendChild(parseSvg(ICONS.plus));
    zIn.addEventListener("click", () => {
      const cur = state.zoomLevel;
      const step = cur < 0.4 ? 0.05 : 0.1;
      this.callbacks.onChange({ zoomLevel: Math.min(3.0, +(cur+step).toFixed(2)) }, true);
    });
    zoomGroup.append(zOut, zVal, zIn);
    this.root.appendChild(zoomGroup);

    this.root.appendChild(divider());

    // Export buttons: the visual builds the file and reports the result in its banner.
    const exportBtn = (kind: ExportKind, label: string, title: string, icon: string) => {
      const b = document.createElement("button");
      b.className = "hm-btn";
      b.title = title;
      b.setAttribute("aria-label", title);
      b.appendChild(parseSvg(icon));
      const span = document.createElement("span");
      span.textContent = label;
      b.appendChild(span);
      b.addEventListener("click", () => {
        span.textContent = "Exporting…";
        b.disabled = true;
        this.callbacks.onExport(kind).finally(() => { span.textContent = label; b.disabled = false; });
      });
      return b;
    };
    if(exports.includes("xlsx")) this.root.appendChild(exportBtn("xlsx", "Excel", "Export Matrix to Excel", ICONS.excel));
    if(exports.includes("pdf"))  this.root.appendChild(exportBtn("pdf",  "PDF",   "Export Matrix to PDF",   ICONS.pdf));
    if(exports.length) this.root.appendChild(divider());

    // Alerts: bell + "Alerts" label + live red-dot badge when severity cells exist.
    const alertCount = state.alertCount ?? 0;
    const alertsBtn = document.createElement("button");
    alertsBtn.className = "hm-btn" + (state.showAlertPanel ? " active" : "");
    alertsBtn.title = "Alerts";
    alertsBtn.setAttribute("aria-label", "Toggle alerts panel");
    alertsBtn.appendChild(parseSvg(ICONS.bell));
    if(alertCount > 0){
      const dot = document.createElement("span");
      dot.className = "hm-alerts-dot";
      dot.setAttribute("aria-hidden", "true");
      alertsBtn.appendChild(dot);
    }
    const alertsSpan = document.createElement("span");
    alertsSpan.textContent = "Alerts";
    alertsBtn.appendChild(alertsSpan);
    alertsBtn.addEventListener("click", () =>
      this.callbacks.onChange({ showAlertPanel: !state.showAlertPanel } as any, true));
    this.root.appendChild(alertsBtn);
  }
}
