// Smart search bar (MAP:PBI-Smart-Search-Bar pattern) \u2014 fires callbacks only on state transitions.
// Search corpus is auto-built in dataParser from: row label, column label, cell value,
// cell text, severity, alert reason, and tooltip values. No dedicated search-field role
// (which would expand the table-dataview grain and trigger "Too many values").

import { ICONS } from "../icons";
import { Cell } from "../types";
import { parseSvg, el } from "../dom";

export interface SearchCallbacks {
  onFilter: (matches: Set<string> | null) => void;   // null = cleared
  onFocusItem?: (cell: Cell) => void;
  onFocusGroup?: (cells: Cell[]) => void;
  onDefocus?: () => void;
}

export class SearchManager {
  private root: HTMLElement;
  private input: HTMLInputElement | null = null;
  private typingTimer = 0;
  private cells: Cell[] = [];
  private prevState: { mode: "empty" | "one" | "many" | "none"; cellKey?: string; matchHash?: string } = { mode: "empty" };
  private currentValue = "";

  constructor(container: HTMLElement | null, private callbacks: SearchCallbacks){
    this.root = el("div", "hm-searchbar");
    const icon = el("div", "hm-searchbar-icon");
    icon.appendChild(parseSvg(ICONS.search));
    this.root.appendChild(icon);
    this.input = document.createElement("input");
    this.input.type = "text";
    this.input.placeholder = "Search\u2026";
    this.input.spellcheck = false;
    this.root.appendChild(this.input);
    const clearBtn = document.createElement("button");
    clearBtn.className = "hm-searchbar-clear";
    clearBtn.title = "Clear";
    clearBtn.textContent = "\u00d7";
    this.root.appendChild(clearBtn);
    if(container) container.appendChild(this.root);

    // Typing re-renders the grid; wait for a short pause so each keystroke doesn't rebuild it.
    this.input.addEventListener("input", () => {
      window.clearTimeout(this.typingTimer);
      this.typingTimer = window.setTimeout(() => this.onInput(), 150);
    });
    clearBtn.addEventListener("click", () => { this.setValue(""); });
  }

  getRoot(): HTMLElement { return this.root; }
  mount(parent: HTMLElement): void { parent.appendChild(this.root); }

  setCells(cells: Cell[]){ this.cells = cells; }
  setVisible(v: boolean){ this.root.style.display = v ? "flex" : "none"; }
  setValue(s: string){
    window.clearTimeout(this.typingTimer);
    if(this.input){ this.input.value = s; }
    this.currentValue = s;
    this.onInput();
  }

  private onInput(){
    const q = (this.input?.value ?? "").trim().toLowerCase();
    this.currentValue = q;
    if(!q){
      if(this.prevState.mode !== "empty"){
        this.prevState = { mode: "empty" };
        this.callbacks.onFilter(null);
        this.callbacks.onDefocus?.();
      }
      return;
    }
    const matches = this.cells.filter(c => c.searchable.includes(q));
    const keys = new Set(matches.map(c => c.rowKey+"\u0001"+c.colKey));
    this.callbacks.onFilter(keys);

    // Transition-only focus callbacks
    let mode: "one" | "many" | "none";
    if(matches.length === 0) mode = "none";
    else if(matches.length === 1) mode = "one";
    else mode = "many";

    if(mode === "one"){
      const only = matches[0];
      const key = only.rowKey+"\u0001"+only.colKey;
      if(this.prevState.mode !== "one" || this.prevState.cellKey !== key){
        this.callbacks.onFocusItem?.(only);
      }
      this.prevState = { mode, cellKey: key };
    } else if(mode === "many"){
      // Fire when the match SET changes (not just when mode transitions). As the user
      // narrows the query, the group of matched cells shrinks and the viewport should
      // reframe onto the smaller group. Hash only the keys (order-independent) so
      // cosmetic changes (e.g., re-parse with same matches) don't re-scroll.
      const hash = [...keys].sort().join("|");
      if(this.prevState.mode !== "many" || this.prevState.matchHash !== hash){
        this.callbacks.onFocusGroup?.(matches);
      }
      this.prevState = { mode, matchHash: hash };
    } else {
      // mode === "none" \u2014 defocus if we were previously focused on a single item
      if(this.prevState.mode === "one") this.callbacks.onDefocus?.();
      this.prevState = { mode };
    }
  }
}
