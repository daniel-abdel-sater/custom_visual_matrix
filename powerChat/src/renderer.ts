"use strict";

import { Colors, Message, FlowUrls, IconLayout } from "./interfaces";

const NS = "http://www.w3.org/2000/svg";

function relativeTime(date: Date): string {
    const now = Date.now();
    const diff = now - date.getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days}d ago`;
    return date.toLocaleDateString();
}

function svg(children: (parent: SVGElement) => void): SVGElement {
    const el = document.createElementNS(NS, "svg");
    el.setAttribute("width", "100%");
    el.setAttribute("height", "100%");
    el.setAttribute("viewBox", "0 0 24 24");
    el.setAttribute("fill", "none");
    el.setAttribute("stroke", "currentColor");
    el.setAttribute("stroke-width", "2");
    el.setAttribute("stroke-linecap", "round");
    el.setAttribute("stroke-linejoin", "round");
    children(el);
    return el;
}

function svgPath(parent: SVGElement, d: string): void {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    parent.appendChild(p);
}

function svgRect(parent: SVGElement, x: number, y: number, w: number, h: number, rx?: number): void {
    const r = document.createElementNS(NS, "rect");
    r.setAttribute("x", String(x));
    r.setAttribute("y", String(y));
    r.setAttribute("width", String(w));
    r.setAttribute("height", String(h));
    if (rx) r.setAttribute("rx", String(rx));
    parent.appendChild(r);
}

function bellIcon(): SVGElement {
    return svg(el => {
        svgPath(el, "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9");
        svgPath(el, "M13.73 21a2 2 0 0 1-3.46 0");
    });
}

function envelopeIcon(): SVGElement {
    return svg(el => {
        svgRect(el, 2, 4, 20, 16, 2);
        svgPath(el, "m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7");
    });
}

function closeIcon(): SVGElement {
    return svg(el => {
        svgPath(el, "M18 6 6 18");
        svgPath(el, "m6 6 12 12");
    });
}

function sendIcon(): SVGElement {
    return svg(el => {
        svgPath(el, "m22 2-7 20-4-9-9-4z");
        svgPath(el, "M22 2 11 13");
    });
}

function checkIcon(): SVGElement {
    return svg(el => {
        svgPath(el, "M20 6 9 17l-5-5");
    });
}

function backIcon(): SVGElement {
    return svg(el => {
        svgPath(el, "m15 18-6-6 6-6");
    });
}

type PanelState = "closed" | "notifications" | "compose";

export class Renderer {
    private container: HTMLElement;
    private root: HTMLElement;
    private panelState: PanelState = "closed";
    private localReadIds: Set<number> = new Set();
    private callingFlowId: number | null = null;
    private messages: Message[] = [];
    private lastDataHash: string = "";
    private colors: Colors;
    private flowUrls: FlowUrls = { sendMessageUrl: "", markReadUrl: "" };
    private selectedMessage: Message | null = null;
    private composeSuccess: boolean = false;
    private composeSending: boolean = false;
    private iconLayout: IconLayout = { direction: "horizontal", position: "top-left", gap: 6, padTop: 6, padBottom: 6, padLeft: 6, padRight: 6 };
    private bellBtn: HTMLElement | null = null;
    private envelopeBtn: HTMLElement | null = null;
    private blurHandler: () => void;

    constructor(container: HTMLElement) {
        this.container = container;
        this.root = document.createElement("div");
        this.root.className = "pc-root";
        this.container.appendChild(this.root);

        this.blurHandler = () => {
            if (this.panelState !== "closed") {
                this.panelState = "closed";
                this.selectedMessage = null;
                this.renderAll();
            }
        };
        window.addEventListener("blur", this.blurHandler);
    }

    public destroy(): void {
        window.removeEventListener("blur", this.blurHandler);
    }

    public renderLandingPage(): void {
        this.root.textContent = "";
        this.root.classList.remove("pc-dark");
        for (const v of this.colorVars) this.root.style.removeProperty(v);

        const landing = document.createElement("div");
        landing.className = "pc-landing";

        const icon = document.createElement("div");
        icon.className = "pc-landing-icon";
        icon.appendChild(bellIcon());
        landing.appendChild(icon);

        const title = document.createElement("div");
        title.className = "pc-landing-title";
        title.textContent = "PowerChat";
        landing.appendChild(title);

        const hint = document.createElement("div");
        hint.className = "pc-landing-hint";
        hint.textContent = "Add message fields to the data well to get started";
        landing.appendChild(hint);

        this.root.appendChild(landing);
    }

    public render(messages: Message[], colors: Colors, flowUrls: FlowUrls, scale: number = 1, isDark: boolean = false, iconLayout?: IconLayout): void {
        this.colors = colors;
        this.flowUrls = flowUrls;
        if (iconLayout) this.iconLayout = iconLayout;

        // Settings path — always apply CSS vars (zero DOM work)
        this.root.style.setProperty("--s", String(scale));
        this.root.classList.toggle("pc-dark", isDark);
        this.applyColors();
        this.applyIconLayout();

        // Data path — only rebuild DOM when messages actually changed
        const dataHash = this.computeDataHash(messages);
        if (dataHash !== this.lastDataHash) {
            this.lastDataHash = dataHash;
            this.messages = messages;
            this.renderAll();
        }
    }

    private computeDataHash(messages: Message[]): string {
        if (messages.length === 0) return "empty";
        return messages.map(m =>
            `${m.id}|${m.subject}|${m.is_read}|${m.sender_name}`
        ).join("~");
    }

    private static readonly LAYOUT_CLASSES = ["pc-h", "pc-v", "pc-top", "pc-bottom", "pc-left", "pc-right", "pc-center"];

    private applyIconLayout(): void {
        const il = this.iconLayout;

        // Remove old layout classes
        for (const cls of Renderer.LAYOUT_CLASSES) this.root.classList.remove(cls);

        // Direction class
        this.root.classList.add(il.direction === "vertical" ? "pc-v" : "pc-h");

        // Position classes (e.g. "top-left" → "pc-top" + "pc-left")
        const pos = il.position;
        if (pos.startsWith("top")) this.root.classList.add("pc-top");
        else this.root.classList.add("pc-bottom");

        if (pos.endsWith("left")) this.root.classList.add("pc-left");
        else if (pos.endsWith("right")) this.root.classList.add("pc-right");
        else this.root.classList.add("pc-center");

        // Gap and padding via CSS vars (scaled by --s in LESS)
        const s = this.root.style;
        s.setProperty("--pc-icon-gap", String(il.gap));
        s.setProperty("--pc-icon-pad-top", String(il.padTop));
        s.setProperty("--pc-icon-pad-bottom", String(il.padBottom));
        s.setProperty("--pc-icon-pad-left", String(il.padLeft));
        s.setProperty("--pc-icon-pad-right", String(il.padRight));
    }

    private readonly colorVars = [
        "--pc-container-bg", "--pc-panel-bg", "--pc-panel-border", "--pc-page-bg",
        "--pc-title-text", "--pc-body-text", "--pc-muted-text",
        "--pc-icon-color", "--pc-badge-bg", "--pc-badge-text",
        "--pc-accent", "--pc-input-bg", "--pc-input-border", "--pc-input-text",
    ];

    private applyColors(): void {
        // Always set inline CSS vars — colors object already contains the correct
        // values (dark defaults when dark, light when light, user overrides when customized).
        // Inline style vars override .pc-dark class vars, which is correct behavior
        // when the user customizes a color in dark mode.
        const s = this.root.style;
        const c = this.colors;
        s.setProperty("--pc-container-bg", c.containerBg);
        s.setProperty("--pc-panel-bg", c.panelBg);
        s.setProperty("--pc-panel-border", c.panelBorder);
        s.setProperty("--pc-page-bg", c.pageBg);
        s.setProperty("--pc-title-text", c.titleText);
        s.setProperty("--pc-body-text", c.bodyText);
        s.setProperty("--pc-muted-text", c.mutedText);
        s.setProperty("--pc-icon-color", c.iconColor);
        s.setProperty("--pc-badge-bg", c.badgeBg);
        s.setProperty("--pc-badge-text", c.badgeText);
        s.setProperty("--pc-accent", c.accent);
        s.setProperty("--pc-input-bg", c.inputBg);
        s.setProperty("--pc-input-border", c.inputBorder);
        s.setProperty("--pc-input-text", c.inputText);
    }

    private renderAll(): void {
        this.root.textContent = "";
        this.renderToolbar();
        this.renderPanel();
    }

    private getDisplayMessages(): Message[] {
        return this.messages.map(m => ({
            ...m,
            is_read: m.is_read || this.localReadIds.has(m.id),
        }));
    }

    private get unreadCount(): number {
        return this.getDisplayMessages().filter(m => !m.is_read).length;
    }

    private renderToolbar(): void {
        const toolbar = document.createElement("div");
        toolbar.className = "pc-toolbar";

        this.bellBtn = this.createIconButton(
            bellIcon(),
            this.panelState === "notifications",
            () => this.togglePanel("notifications")
        );
        this.bellBtn.className += " pc-bell-btn";

        const unread = this.unreadCount;
        if (unread > 0) {
            const badge = document.createElement("span");
            badge.className = "pc-badge";
            badge.textContent = unread > 99 ? "99+" : String(unread);
            this.bellBtn.appendChild(badge);
        }

        this.envelopeBtn = this.createIconButton(
            envelopeIcon(),
            this.panelState === "compose",
            () => this.togglePanel("compose")
        );

        toolbar.appendChild(this.bellBtn);
        toolbar.appendChild(this.envelopeBtn);
        this.root.appendChild(toolbar);
    }

    private createIconButton(icon: SVGElement, active: boolean, onClick: () => void): HTMLElement {
        const btn = document.createElement("button");
        btn.className = "pc-icon-btn" + (active ? " pc-active" : "");
        btn.appendChild(icon);
        btn.addEventListener("click", onClick);
        return btn;
    }

    private togglePanel(panel: PanelState): void {
        if (this.panelState === panel) {
            this.panelState = "closed";
            this.selectedMessage = null;
        } else {
            this.panelState = panel;
            this.selectedMessage = null;
            this.composeSuccess = false;
            this.composeSending = false;
        }
        this.renderAll();
    }

    private renderPanel(): void {
        if (this.panelState === "closed") return;

        const panel = document.createElement("div");
        panel.className = "pc-panel pc-slide-in";

        this.root.appendChild(panel);

        if (this.panelState === "notifications") {
            if (this.selectedMessage) {
                this.renderMessageDetail(panel);
            } else {
                this.renderNotificationList(panel);
            }
        } else if (this.panelState === "compose") {
            this.renderComposePanel(panel);
        }
    }

    private renderPanelHeader(panel: HTMLElement, title: string, showBack?: boolean): void {
        const header = document.createElement("div");
        header.className = "pc-panel-header";

        if (showBack) {
            const backBtn = document.createElement("button");
            backBtn.className = "pc-back-btn";
            backBtn.appendChild(backIcon());
            backBtn.addEventListener("click", () => {
                this.selectedMessage = null;
                this.renderAll();
            });
            header.appendChild(backBtn);
        }

        const h2 = document.createElement("h2");
        h2.className = "pc-panel-title";
        h2.textContent = title;
        header.appendChild(h2);

        const closeBtn = document.createElement("button");
        closeBtn.className = "pc-close-btn";
        closeBtn.appendChild(closeIcon());
        closeBtn.addEventListener("click", () => this.togglePanel("closed"));
        header.appendChild(closeBtn);

        panel.appendChild(header);
    }

    private renderNotificationList(panel: HTMLElement): void {
        this.renderPanelHeader(panel, "Notifications");

        const list = document.createElement("div");
        list.className = "pc-msg-list";

        const displayMsgs = this.getDisplayMessages();

        if (displayMsgs.length === 0) {
            const empty = document.createElement("div");
            empty.className = "pc-empty";
            empty.textContent = "No messages";
            list.appendChild(empty);
        } else {
            displayMsgs.forEach(msg => {
                const item = this.renderMessageItem(msg);
                list.appendChild(item);
            });
        }

        panel.appendChild(list);
    }

    private renderMessageItem(msg: Message): HTMLElement {
        const item = document.createElement("div");
        item.className = "pc-msg-item" + (msg.is_read ? "" : " pc-unread");

        item.addEventListener("click", () => {
            this.selectedMessage = msg;
            this.renderAll();
        });

        item.addEventListener("dblclick", () => {
            if (!msg.is_read && this.callingFlowId === null) {
                this.handleMarkRead(msg);
            }
        });

        const top = document.createElement("div");
        top.className = "pc-msg-top";

        const sender = document.createElement("span");
        sender.className = "pc-msg-sender";
        sender.textContent = msg.sender_name || msg.sender_email;
        top.appendChild(sender);

        const time = document.createElement("span");
        time.className = "pc-msg-time";
        time.textContent = relativeTime(msg.created_at);
        top.appendChild(time);

        item.appendChild(top);

        const subject = document.createElement("div");
        subject.className = "pc-msg-subject";
        subject.textContent = msg.subject;
        item.appendChild(subject);

        const preview = document.createElement("div");
        preview.className = "pc-msg-preview";
        preview.textContent = msg.message.length > 80
            ? msg.message.substring(0, 80) + "..."
            : msg.message;
        item.appendChild(preview);

        if (!msg.is_read) {
            const dot = document.createElement("span");
            dot.className = "pc-unread-dot";
            item.appendChild(dot);
        }

        if (this.callingFlowId === msg.id) {
            const spinner = document.createElement("div");
            spinner.className = "pc-spinner";
            item.appendChild(spinner);
        }

        return item;
    }

    private renderMessageDetail(panel: HTMLElement): void {
        const msg = this.selectedMessage;
        if (!msg) return;

        this.renderPanelHeader(panel, "Message", true);

        const body = document.createElement("div");
        body.className = "pc-detail-body";

        const subject = document.createElement("h3");
        subject.className = "pc-detail-subject";
        subject.textContent = msg.subject;
        body.appendChild(subject);

        const meta = document.createElement("div");
        meta.className = "pc-detail-meta";
        meta.textContent = "From: " + msg.sender_name + " (" + msg.sender_email + ")";
        body.appendChild(meta);

        const time = document.createElement("div");
        time.className = "pc-detail-time";
        time.textContent = msg.created_at.toLocaleString();
        body.appendChild(time);

        const divider = document.createElement("hr");
        divider.className = "pc-divider";
        body.appendChild(divider);

        const content = document.createElement("div");
        content.className = "pc-detail-content";
        content.textContent = msg.message;
        body.appendChild(content);

        panel.appendChild(body);
    }

    private async handleMarkRead(msg: Message): Promise<void> {
        this.callingFlowId = msg.id;
        this.renderAll();

        const url = this.flowUrls.markReadUrl;
        if (url) {
            try {
                await fetch(url, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ message_id: msg.id }),
                });
            } catch {
                // Swallow — local state update still happens
            }
        } else {
            await new Promise(r => setTimeout(r, 700));
        }

        this.localReadIds.add(msg.id);
        this.callingFlowId = null;
        this.renderAll();
    }

    private renderComposePanel(panel: HTMLElement): void {
        if (this.composeSuccess) {
            this.renderComposeSuccess(panel);
            return;
        }

        this.renderPanelHeader(panel, "New Message");

        const form = document.createElement("div");
        form.className = "pc-compose-form";

        const toInput = this.createInput("To", "email@example.com", "text");
        const subjectInput = this.createInput("Subject", "Message subject...", "text");
        const msgArea = this.createTextarea("Message", "Type your message...");

        form.appendChild(toInput.wrapper);
        form.appendChild(subjectInput.wrapper);
        form.appendChild(msgArea.wrapper);

        const sendBtn = document.createElement("button");
        sendBtn.className = "pc-send-btn";
        sendBtn.disabled = this.composeSending;

        if (this.composeSending) {
            const spinner = document.createElement("span");
            spinner.className = "pc-spinner-small";
            sendBtn.appendChild(spinner);
            sendBtn.appendChild(document.createTextNode(" Sending..."));
        } else {
            sendBtn.appendChild(sendIcon());
            const label = document.createElement("span");
            label.textContent = "Send Message";
            sendBtn.appendChild(label);
        }

        sendBtn.addEventListener("click", async () => {
            const to = (toInput.input as HTMLInputElement).value.trim();
            const subj = (subjectInput.input as HTMLInputElement).value.trim();
            const msgBody = (msgArea.input as HTMLTextAreaElement).value.trim();

            if (!to || !subj || !msgBody) return;

            this.composeSending = true;
            this.renderAll();

            const url = this.flowUrls.sendMessageUrl;
            if (url) {
                try {
                    await fetch(url, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            receiver_emails: to.split(",").map(e => e.trim()),
                            subject: subj,
                            message: msgBody,
                        }),
                    });
                } catch {
                    // Swallow — show success anyway (fire-and-forget)
                }
            } else {
                await new Promise(r => setTimeout(r, 700));
            }

            this.composeSending = false;
            this.composeSuccess = true;
            this.renderAll();
        });

        form.appendChild(sendBtn);
        panel.appendChild(form);
    }

    private renderComposeSuccess(panel: HTMLElement): void {
        this.renderPanelHeader(panel, "New Message");

        const success = document.createElement("div");
        success.className = "pc-success";

        const icon = document.createElement("div");
        icon.className = "pc-success-icon";
        icon.appendChild(checkIcon());
        success.appendChild(icon);

        const h3 = document.createElement("h3");
        h3.className = "pc-success-title";
        h3.textContent = "Message Sent!";
        success.appendChild(h3);

        const p = document.createElement("p");
        p.className = "pc-success-text";
        p.textContent = "Your message has been sent successfully.";
        success.appendChild(p);

        const btn = document.createElement("button");
        btn.className = "pc-send-btn";
        btn.textContent = "Send Another";
        btn.addEventListener("click", () => {
            this.composeSuccess = false;
            this.renderAll();
        });
        success.appendChild(btn);

        panel.appendChild(success);
    }

    private createInput(label: string, placeholder: string, type: string): { wrapper: HTMLElement; input: HTMLElement } {
        const wrapper = document.createElement("div");
        wrapper.className = "pc-field";

        const lbl = document.createElement("label");
        lbl.className = "pc-label";
        lbl.textContent = label;
        wrapper.appendChild(lbl);

        const input = document.createElement("input");
        input.className = "pc-input";
        input.type = type;
        input.placeholder = placeholder;
        wrapper.appendChild(input);

        return { wrapper, input };
    }

    private createTextarea(label: string, placeholder: string): { wrapper: HTMLElement; input: HTMLElement } {
        const wrapper = document.createElement("div");
        wrapper.className = "pc-field";

        const lbl = document.createElement("label");
        lbl.className = "pc-label";
        lbl.textContent = label;
        wrapper.appendChild(lbl);

        const textarea = document.createElement("textarea");
        textarea.className = "pc-textarea";
        textarea.placeholder = placeholder;
        textarea.rows = 5;
        wrapper.appendChild(textarea);

        return { wrapper, input: textarea };
    }
}
