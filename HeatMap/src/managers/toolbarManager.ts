// Simplified toolbar.
// Left: Labels, Compare toggles + Sort + Zoom + inline Search.
// Right: Alerts (toggles side panel). Next-alert lives inside the panel header.

import { ICONS } from "../icons";
import { parseSvg, clear } from "../dom";

export interface ToolbarState {
  showLabels: boolean; showTotals: boolean; showOutliers: boolean;
  showRowMax: boolean; showNewBadge: boolean; showAlertPanel: boolean;
  showSearch: boolean; compare: boolean; pivot: boolean; diverging: boolean;
  scaleName: string; sortMode: string; rowSort: string; colSort: string;
  zoomLevel: number; themeMode: string;
}

export interface ToolbarCallbacks {
  onChange: (next: Partial<ToolbarState>, commit: boolean) => void;
  onJumpAlert: () => void; // retained but button lives in panel header
}

export class ToolbarManager {
  private root: HTMLElement;

  constructor(parent: HTMLElement, private callbacks: ToolbarCallbacks){
    this.root = document.createElement("div");
    this.root.className = "hm-toolbar";
    parent.appendChild(this.root);
  }

  render(state: ToolbarState, isCompact: boolean, searchEl?: HTMLElement){
    this.root.classList.toggle("compact", isCompact);
    clear(this.root);

    const btn = (key: keyof ToolbarState, icon: string, label: string, isOn: boolean) => {
      const b = document.createElement("button");
      b.className = "hm-btn" + (isOn ? " active" : "");
      b.setAttribute("title", label);
      b.appendChild(parseSvg(icon));
      const span = document.createElement("span"); span.textContent = label; b.appendChild(span);
      b.addEventListener("click", ()=> this.callbacks.onChange({ [key]: !isOn } as any, true));
      return b;
    };

    // Left: Compare toggle
    const toggles = document.createElement("div");
    toggles.className = "hm-tb-group";
    toggles.appendChild(btn("compare", ICONS.sparkle, "Compare", state.compare));
    this.root.appendChild(toggles);

    // Sort \u2014 independent row + column axes
    const sortGroup = document.createElement("div");
    sortGroup.className = "hm-tb-group";
    const buildSortSeg = (axis: "rowSort" | "colSort", labelText: string) => {
      const wrap = document.createElement("div");
      wrap.className = "hm-sort-axis";
      const lbl = document.createElement("span"); lbl.className = "hm-tb-label"; lbl.textContent = labelText;
      wrap.appendChild(lbl);
      const seg = document.createElement("div");
      seg.className = "hm-sort-seg";
      const current = (state as any)[axis] || "none";
      ([["none","\u2014"],["desc","\u2193"],["asc","\u2191"]] as const).forEach(([v,label])=>{
        const b = document.createElement("button");
        b.textContent = label;
        b.title = `${labelText}: ${v}`;
        if(current === v) b.classList.add("active");
        b.addEventListener("click", ()=> this.callbacks.onChange({ [axis]: v } as any, true));
        seg.appendChild(b);
      });
      wrap.appendChild(seg);
      return wrap;
    };
    sortGroup.appendChild(buildSortSeg("rowSort", "Rows"));
    sortGroup.appendChild(buildSortSeg("colSort", "Cols"));
    this.root.appendChild(sortGroup);

    // Zoom
    const zoomGroup = document.createElement("div");
    zoomGroup.className = "hm-tb-group";
    const zLabel = document.createElement("span"); zLabel.className = "hm-tb-label"; zLabel.textContent = "Zoom";
    zoomGroup.appendChild(zLabel);
    const zOut = document.createElement("button"); zOut.className="hm-btn"; zOut.textContent="\u2212";
    zOut.addEventListener("click", ()=> {
      const cur = state.zoomLevel;
      // Finer steps when already small so user can reach "fit everything" levels
      const step = cur <= 0.4 ? 0.05 : 0.1;
      this.callbacks.onChange({ zoomLevel: Math.max(0.1, +(cur-step).toFixed(2)) }, true);
    });
    const zVal = document.createElement("span"); zVal.className="hm-tb-zoom-val"; zVal.textContent = Math.round(state.zoomLevel*100)+"%";
    const zIn  = document.createElement("button"); zIn.className="hm-btn"; zIn.textContent="+";
    zIn.addEventListener("click", ()=> {
      const cur = state.zoomLevel;
      const step = cur < 0.4 ? 0.05 : 0.1;
      this.callbacks.onChange({ zoomLevel: Math.min(3.0, +(cur+step).toFixed(2)) }, true);
    });
    zoomGroup.append(zOut, zVal, zIn);
    this.root.appendChild(zoomGroup);

    // Search (inline)
    if(searchEl){
      searchEl.classList.add("hm-searchbar-inline");
      this.root.appendChild(searchEl);
    }

    // Spacer
    const spacer = document.createElement("div");
    spacer.style.flex = "1";
    this.root.appendChild(spacer);

    // Alerts (right)
    this.root.appendChild(btn("showAlertPanel", ICONS.bell, "Alerts", state.showAlertPanel));
  }
}
