import powerbi from "powerbi-visuals-api";
import { Item, ViewModel } from "./model";
import { EMPTY_KEY, itemBox } from "./render/waffle";
import { svg } from "./render/dom";

import ISelectionId = powerbi.visuals.ISelectionId;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

export interface InteractionState {
    vm: ViewModel;
    dim: number;                       // 0..1
    lift: boolean;
    hc: boolean;
    waffle: boolean;
    listbox: HTMLElement | SVGElement | null;
    shapes: SVGGElement;
    tooltip: (item: Item) => VisualTooltipDataItem[];
}

/** Selection, highlight styling, context menu, tooltips, keyboard (spec §7). One delegated listener set on the root. */
export class Interactivity {
    private s: InteractionState | null = null;
    private selected = new Set<string>();
    private hover: string | null = null;
    private focus = -1;

    constructor(private host: IVisualHost, private sm: ISelectionManager, private root: HTMLElement, private element: HTMLElement) {
        sm.registerOnSelectCallback(() => { this.syncFromManager(); this.apply(); this.onChange?.(); });   // bookmarks
        root.addEventListener("click", e => this.onClick(e));
        root.addEventListener("contextmenu", e => this.onMenu(e));
        root.addEventListener("mousemove", e => this.onMove(e));
        root.addEventListener("mouseleave", () => { this.setHover(null); this.host.tooltipService.hide({ immediately: false, isTouchEvent: false }); });
        root.addEventListener("keydown", e => this.onKey(e));
        root.addEventListener("focusin", e => { if (e.target === this.s?.listbox && this.focus < 0 && this.s.vm.items.length) { this.focus = 0; this.apply(); } });
        root.addEventListener("focusout", e => { if (e.target === this.s?.listbox) { this.focus = -1; this.apply(); } });
    }

    private get interactive(): boolean { return this.host.hostCapabilities?.allowInteractions !== false; }

    setState(s: InteractionState): void {
        this.s = s;
        if (this.focus >= s.vm.items.length) this.focus = s.vm.items.length - 1;
        this.syncFromManager();
        this.apply();
    }

    selectedKeys(): Set<string> { return this.selected; }

    private syncFromManager(): void {
        const ids = <ISelectionId[]>this.sm.getSelectionIds();
        this.selected = new Set((this.s?.vm.items ?? []).filter(it => ids.some(id => id.equals(it.selectionId))).map(it => it.key));
    }

    private itemAt(e: Event): Item | null {
        const k = (<Element>e.target).closest?.("[data-key]")?.getAttribute("data-key");
        if (!k || k === EMPTY_KEY || !this.s) return null;
        return this.s.vm.items.find(it => it.key === k) ?? null;
    }

    private onClick(e: MouseEvent): void {
        if (!this.interactive || !this.s) return;
        const it = this.itemAt(e);
        if (it) this.select(it, e.ctrlKey || e.metaKey);
        else this.clear();
    }

    select(it: Item, multi: boolean): void {
        if (!this.interactive) return;
        const only = this.selected.size === 1 && this.selected.has(it.key);
        const done = () => { this.syncFromManager(); this.apply(); this.onChange?.(); };
        if (only && !multi) this.sm.clear().then(done);
        else this.sm.select(it.selectionId, multi).then(done);
    }

    clear(): void {
        if (!this.interactive) return;
        this.sm.clear().then(() => { this.selected.clear(); this.apply(); this.onChange?.(); });
    }

    /** Called after the visual's own selection changes (indicator in Selection mode). */
    onChange?: () => void;

    private onMenu(e: MouseEvent): void {
        e.preventDefault();
        if (!this.interactive) return;
        const it = this.itemAt(e);
        this.sm.showContextMenu(it ? it.selectionId : <ISelectionId>{}, { x: e.clientX, y: e.clientY });
    }

    private onMove(e: MouseEvent): void {
        const it = this.itemAt(e);
        this.setHover(it?.key ?? null);
        if (!it || !this.s) { this.host.tooltipService.hide({ immediately: false, isTouchEvent: false }); return; }
        const r = this.element.getBoundingClientRect();
        this.host.tooltipService.show({
            coordinates: [e.clientX - r.left, e.clientY - r.top],
            isTouchEvent: false,
            dataItems: this.s.tooltip(it),
            identities: [it.selectionId]
        });
    }

    private setHover(k: string | null): void {
        if (k === this.hover) return;
        this.hover = k;
        this.apply();
    }

    private onKey(e: KeyboardEvent): void {
        const s = this.s;
        if (!s || e.target !== s.listbox || !s.vm.items.length) return;
        const n = s.vm.items.length;
        const move = (to: number) => { this.focus = (to + n) % n; this.apply(); this.scrollFocus(); e.preventDefault(); };
        const it = s.vm.items[Math.max(0, this.focus)];
        switch (e.key) {
            case "ArrowDown": case "ArrowRight": move(this.focus + 1); return;
            case "ArrowUp": case "ArrowLeft": move(this.focus - 1); return;
            case "Home": move(0); return;
            case "End": move(n - 1); return;
            case "Enter": case " ":
                e.preventDefault();
                this.select(it, e.ctrlKey || e.metaKey);
                return;
            case "Escape": e.preventDefault(); this.clear(); return;
        }
        if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
            e.preventDefault();
            if (!this.interactive) return;
            const target = this.root.querySelector(`.lg-row[data-key="${cssEscape(it.key)}"]`) ?? s.shapes;
            const b = target.getBoundingClientRect();
            this.sm.showContextMenu(it.selectionId, { x: b.left + b.width / 2, y: b.top + b.height / 2 });
        }
    }

    private scrollFocus(): void {
        const id = this.s?.listbox?.getAttribute("aria-activedescendant");
        const row = id ? this.root.querySelector<HTMLElement>("#" + cssEscape(id)) : null;
        const box = row?.parentElement;
        if (row && box && box.scrollHeight > box.clientHeight) {
            if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop;
            else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
        }
    }

    /** Opacity / classes only: no rebuild (spec §10). Highlights win over the visual's own selection (§7.5). */
    apply(): void {
        const s = this.s;
        if (!s) return;
        const { vm } = s;
        const byKey = new Map(vm.items.map(it => [it.key, it]));
        const focusKey = this.focus >= 0 ? vm.items[this.focus]?.key : undefined;
        const active = (it: Item) => vm.hasHighlights ? it.highlighted !== false : (this.selected.size ? this.selected.has(it.key) : true);
        this.root.querySelectorAll<HTMLElement | SVGElement>("[data-key]").forEach(e => {
            const it = byKey.get(e.getAttribute("data-key") ?? "");
            if (!it) return;
            const on = active(it);
            const isShape = e instanceof SVGElement;
            const sel = !vm.hasHighlights && this.selected.has(it.key);
            e.classList.toggle("selected", sel);
            e.classList.toggle("hover", this.hover === it.key);
            e.classList.toggle("focused", focusKey === it.key);
            if (!isShape) e.setAttribute("aria-selected", String(sel));
            let op = 1;
            if (!s.hc) {
                if (isShape) op = on ? (s.waffle && s.lift && this.hover && this.hover !== it.key ? 0.7 : 1) : s.dim;
                else op = on ? 1 : 0.4;
            }
            e.style.opacity = String(op);
        });
        if (s.listbox) {
            if (focusKey) s.listbox.setAttribute("aria-activedescendant", this.optionId(this.focus));
            else s.listbox.removeAttribute("aria-activedescendant");
        }
        this.drawFocusBox(focusKey);
    }

    optionId(i: number): string { return (this.s?.listbox?.id ?? "ptw") + "-o" + i; }

    private drawFocusBox(key: string | undefined): void {
        const s = this.s!;
        s.shapes.querySelector("rect.focus-box")?.remove();
        if (!s.waffle || !key || this.root.ownerDocument.activeElement !== s.listbox) return;
        const b = itemBox(s.shapes, key);
        if (!b) return;
        const r = svg("rect", s.shapes, "focus-box");
        r.setAttribute("x", String(b.x - 3)); r.setAttribute("y", String(b.y - 3));
        r.setAttribute("width", String(b.w + 6)); r.setAttribute("height", String(b.h + 6));
        r.setAttribute("rx", "6");
    }
}

function cssEscape(s: string): string {
    return typeof CSS !== "undefined" && CSS.escape ? CSS.escape(s) : s.replace(/["\\]/g, "\\$&");
}
