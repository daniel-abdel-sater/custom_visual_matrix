/* Floating layers (spec §4): menus, toast, manual-copy dialog, confirm dialog. Only these have a shadow. */

import { button, el, icon } from "./dom";

export type MenuEntry =
    | { kind: "heading"; label: string }
    | { kind: "divider" }
    | {
        kind?: "item";
        label: string;
        icon?: string;
        prefix?: string;          // e.g. search-type symbol
        shortcut?: string;
        checked?: boolean;        // radio / checkbox state (shows ✓)
        checkbox?: boolean;
        disabled?: boolean;
        onSelect: () => void;
    };

export class Layers {
    private menu: HTMLElement | null = null;
    private menuOwner: HTMLElement | null = null;
    private onClose: (() => void) | null = null;
    private toastEl: HTMLElement | null = null;
    private toastTimer = 0;
    private dialog: HTMLElement | null = null;

    constructor(private root: HTMLElement) {
        // Outside click / Esc close (capture so table handlers don't swallow it).
        root.ownerDocument.addEventListener("mousedown", e => {
            if (this.menu && !this.menu.contains(<Node>e.target) && !(this.menuOwner?.contains(<Node>e.target))) this.closeMenu();
        }, true);
        root.addEventListener("keydown", e => {
            if (e.key === "Escape") {
                if (this.menu) { e.stopPropagation(); this.closeMenu(true); }
                else if (this.dialog) { e.stopPropagation(); this.closeDialog(); }
            }
        });
    }

    get menuOpen(): boolean { return !!this.menu; }

    /** Opens a menu at client coordinates (x, y), clamped inside the visual. */
    openMenu(entries: MenuEntry[], x: number, y: number, owner?: HTMLElement, onClose?: () => void, ariaLabel = "Menu"): void {
        this.closeMenu();
        const m = el("div", "wpt-menu");
        m.setAttribute("role", "menu");
        m.setAttribute("aria-label", ariaLabel);
        const items: HTMLButtonElement[] = [];
        for (const e of entries) {
            if (e.kind === "heading") { m.appendChild(el("div", "wpt-eyebrow wpt-menu-h", e.label)); continue; }
            if (e.kind === "divider") { m.appendChild(el("div", "wpt-menu-sep")); continue; }
            const b = el("button", "wpt-menu-i");
            b.type = "button";
            b.setAttribute("role", e.checkbox ? "menuitemcheckbox" : e.checked !== undefined ? "menuitemradio" : "menuitem");
            if (e.checked !== undefined) b.setAttribute("aria-checked", String(!!e.checked));
            b.tabIndex = -1;
            b.disabled = !!e.disabled;
            const ic = el("span", "wpt-menu-ic");
            if (e.icon) ic.appendChild(icon(e.icon));
            else if (e.prefix) { ic.textContent = e.prefix; ic.classList.add("wpt-menu-pre"); }
            b.appendChild(ic);
            b.appendChild(el("span", "wpt-menu-l", e.label));
            if (e.shortcut) b.appendChild(el("span", "wpt-menu-k", e.shortcut));
            if (e.checked) { const c = el("span", "wpt-menu-chk"); c.appendChild(icon("check")); b.appendChild(c); }
            b.addEventListener("click", ev => { ev.stopPropagation(); this.closeMenu(true); e.onSelect(); });
            m.appendChild(b);
            items.push(b);
        }
        m.addEventListener("keydown", ev => {
            const i = items.indexOf(<HTMLButtonElement>document.activeElement);
            const enabled = items.filter(b => !b.disabled);
            const at = enabled.indexOf(items[i]);
            if (ev.key === "ArrowDown") { ev.preventDefault(); enabled[(at + 1) % enabled.length]?.focus(); }
            else if (ev.key === "ArrowUp") { ev.preventDefault(); enabled[(at - 1 + enabled.length) % enabled.length]?.focus(); }
            else if (ev.key === "Home") { ev.preventDefault(); enabled[0]?.focus(); }
            else if (ev.key === "End") { ev.preventDefault(); enabled[enabled.length - 1]?.focus(); }
            else if (ev.key === "Tab") { ev.preventDefault(); this.closeMenu(true); }
        });
        m.addEventListener("mousedown", ev => ev.stopPropagation());
        m.addEventListener("contextmenu", ev => { ev.preventDefault(); ev.stopPropagation(); });
        this.root.appendChild(m);
        this.menu = m;
        this.menuOwner = owner ?? null;
        this.onClose = onClose ?? null;
        this.place(m, x, y);
        (items.find(b => b.getAttribute("aria-checked") === "true") ?? items.find(b => !b.disabled))?.focus({ preventScroll: true });
    }

    /** Opens a free-form floating panel (value checklist, date range) in the menu slot. */
    openPanel(panel: HTMLElement, x: number, y: number, owner?: HTMLElement, onClose?: () => void, ariaLabel = "Panel"): void {
        this.closeMenu();
        panel.classList.add("wpt-menu", "wpt-panel");
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-label", ariaLabel);
        panel.addEventListener("mousedown", ev => ev.stopPropagation());
        panel.addEventListener("click", ev => ev.stopPropagation());
        panel.addEventListener("contextmenu", ev => { ev.preventDefault(); ev.stopPropagation(); });
        this.root.appendChild(panel);
        this.menu = panel;
        this.menuOwner = owner ?? null;
        this.onClose = onClose ?? null;
        this.place(panel, x, y);
    }

    private place(m: HTMLElement, x: number, y: number): void {
        const r = this.root.getBoundingClientRect();
        const z = zoomOf(this.root);
        const w = m.offsetWidth, h = m.offsetHeight;
        let left = (x - r.left) / z, top = (y - r.top) / z;
        const maxW = this.root.clientWidth, maxH = this.root.clientHeight;
        if (left + w > maxW - 4) left = Math.max(4, maxW - w - 4);
        if (top + h > maxH - 4) top = Math.max(4, top - h - 4 > 4 ? top - h - 4 : maxH - h - 4);
        m.style.left = `${Math.max(4, left)}px`;
        m.style.top = `${Math.max(4, top)}px`;
    }

    closeMenu(returnFocus = false): void {
        if (!this.menu) return;
        this.menu.remove();
        this.menu = null;
        const owner = this.menuOwner;
        this.menuOwner = null;
        const cb = this.onClose;
        this.onClose = null;
        cb?.();
        if (returnFocus) owner?.focus?.({ preventScroll: true });
    }

    toast(message: string): void {
        if (!this.toastEl) {
            this.toastEl = el("div", "wpt-toast");
            this.toastEl.setAttribute("role", "status");
            this.toastEl.setAttribute("aria-live", "polite");
        }
        const t = this.toastEl;
        t.replaceChildren();
        const ok = el("span", "wpt-toast-ok");
        ok.appendChild(icon("check"));
        t.appendChild(ok);
        t.appendChild(el("span", "", message));
        this.root.appendChild(t);
        t.classList.add("on");
        window.clearTimeout(this.toastTimer);
        this.toastTimer = window.setTimeout(() => t.classList.remove("on"), 2400);
    }

    /** Fallback when the sandbox blocks copying: selected read-only text + hint. */
    manualCopy(text: string): void {
        const d = this.openDialog("Copy");
        d.appendChild(el("div", "wpt-dlg-t", "Copy"));
        const ta = el("textarea", "wpt-dlg-ta");
        ta.readOnly = true;
        ta.value = text;
        d.appendChild(ta);
        const foot = el("div", "wpt-dlg-f");
        foot.appendChild(el("span", "wpt-muted", "Press Ctrl+C to copy"));
        foot.appendChild(button("wpt-btn wpt-ghost", "Close", () => this.closeDialog()));
        d.appendChild(foot);
        ta.addEventListener("copy", () => window.setTimeout(() => { this.closeDialog(); this.toast("Copied"); }, 0));
        ta.focus();
        ta.select();
    }

    confirm(title: string, body: string, ok: string, onOk: () => void): void {
        const d = this.openDialog(title);
        d.appendChild(el("div", "wpt-dlg-t", title));
        d.appendChild(el("div", "wpt-dlg-b", body));
        const foot = el("div", "wpt-dlg-f wpt-dlg-f-end");
        foot.appendChild(button("wpt-btn wpt-ghost", "Cancel", () => this.closeDialog()));
        const go = button("wpt-btn wpt-primary-btn", ok, () => { this.closeDialog(); onOk(); });
        foot.appendChild(go);
        d.appendChild(foot);
        go.focus();
    }

    private openDialog(label: string): HTMLElement {
        this.closeDialog();
        const back = el("div", "wpt-dlg-back");
        back.addEventListener("mousedown", e => { if (e.target === back) this.closeDialog(); });
        const d = el("div", "wpt-dlg");
        d.setAttribute("role", "dialog");
        d.setAttribute("aria-label", label);
        back.appendChild(d);
        this.root.appendChild(back);
        this.dialog = back;
        return d;
    }

    closeDialog(): void {
        this.dialog?.remove();
        this.dialog = null;
    }
}

/** Visual zoom factor (Power BI scales the iframe with CSS transforms). */
export function zoomOf(e: HTMLElement): number {
    const w = e.offsetWidth;
    if (!w) return 1;
    const z = e.getBoundingClientRect().width / w;
    return isFinite(z) && z > 0 ? z : 1;
}
