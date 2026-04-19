// Smart search bar (MAP:PBI-Smart-Search-Bar pattern) \u2014 fires callbacks only on state transitions.
// Fallback: if searchFields role unbound, searchable string is built from row + col + value.

import { ICONS } from "../icons";
import { Cell } from "../types";
import { parseSvg, el } from "../dom";

export interface SearchCallbacks {
  onFilter: (matches: Set<string> | null) => void;   // null = cleared
  onFocusItem?: (cell: Cell) => void;
  onDefocus?: () => void;
}

export class SearchManager {
  private root: HTMLElement;
  private input: HTMLInputElement | null = null;
  private cells: Cell[] = [];
  private prevState: { mode: "empty" | "one" | "many" | "none"; cellKey?: string } = { mode: "empty" };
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

    this.input.addEventListener("input", () => this.onInput());
    clearBtn.addEventListener("click", () => { this.setValue(""); });
  }

  getRoot(): HTMLElement { return this.root; }
  mount(parent: HTMLElement): void { parent.appendChild(this.root); }

  setCells(cells: Cell[]){ this.cells = cells; }
  setVisible(v: boolean){ this.root.style.display = v ? "flex" : "none"; }
  setValue(s: string){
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
    } else {
      if(this.prevState.mode === "one") this.callbacks.onDefocus?.();
      this.prevState = { mode };
    }
  }
}
