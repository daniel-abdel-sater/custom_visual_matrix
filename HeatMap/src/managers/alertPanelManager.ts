import { Cell, ParsedData } from "../types";
import { ICONS } from "../icons";
import { parseSvg, el, clear } from "../dom";

export class AlertPanelManager {
  private panel: HTMLElement;
  private list: HTMLElement;
  private count: HTMLElement;
  private jumpIdx = 0;
  private alerts: Cell[] = [];

  constructor(private onJumpToCell: (c: Cell) => void) {
    this.panel = el("aside", "hm-panel");
    const header = el("header");
    const title = el("div", "hm-panel-title");
    title.appendChild(parseSvg(ICONS.bell));
    title.appendChild(el("span", "", "Alerts"));
    this.count = el("span", "hm-alert-count");
    title.appendChild(this.count);
    header.appendChild(title);

    const jump = document.createElement("button");
    jump.className = "hm-btn hm-jump-btn hm-panel-jump";
    jump.title = "Jump to next alert";
    jump.appendChild(parseSvg(ICONS.next));
    const jSpan = document.createElement("span"); jSpan.textContent = "Next";
    jump.appendChild(jSpan);
    jump.addEventListener("click", () => this.jumpNext());
    header.appendChild(jump);

    this.panel.appendChild(header);
    this.list = el("div", "hm-alert-list");
    this.panel.appendChild(this.list);
  }

  mount(parent: HTMLElement) { parent.appendChild(this.panel); }
  setVisible(v: boolean) { this.panel.classList.toggle("hidden", !v); }

  render(data: ParsedData) {
    this.alerts = data.cells.filter(c => !!c.severity);
    this.count.textContent = String(this.alerts.length);
    clear(this.list);
    this.alerts.forEach(c => {
      const item = el("div", "hm-alert-item");
      const sev = el("div", "hm-alert-sev", c.severity!);
      sev.setAttribute("data-sev", c.severity!);
      item.appendChild(sev);
      const body = el("div", "hm-alert-body");
      body.appendChild(el("div", "hm-alert-who", `${c.rowLabel} \u00b7 ${c.colLabel}`));
      if (c.alertReason) body.appendChild(el("div", "hm-alert-reason", c.alertReason));
      body.appendChild(el("div", "hm-alert-val", `Value ${this.fmt(c.value)}`));
      item.appendChild(body);
      item.addEventListener("click", () => this.onJumpToCell(c));
      this.list.appendChild(item);
    });
  }

  jumpNext() {
    if (!this.alerts.length) return;
    const c = this.alerts[this.jumpIdx % this.alerts.length];
    this.jumpIdx++;
    this.onJumpToCell(c);
  }

  private fmt(n: number): string {
    return !isFinite(n) ? "\u2014" : (n >= 1000 ? (n / 1000).toFixed(1) + "K" : String(Math.round(n)));
  }
}
