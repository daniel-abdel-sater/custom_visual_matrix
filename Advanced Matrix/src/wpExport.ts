"use strict";

/**
 * File export for Workpacks custom visuals that keeps working when the report is embedded in a web app.
 *
 * Power BI only lets custom visuals download files in the Power BI service and Desktop. When embedded, the visual
 * hands the finished file to the embedding web page instead, which saves it (embed/wp-visual-export-host.js).
 * Copy this file into any custom visual that needs export; it has no dependencies besides powerbi-visuals-api.
 *
 * Usage:
 *     this.exporter = new WpExporter(host, "Skyline", () => this.updateButtons());
 *     // in update(): this.exporter.connect();          (re-asks the page until it answers)
 *     // show export buttons once this.exporter.ready is true
 *     const result = await this.exporter.save(base64, "Skyline.pdf", "application/pdf", "Skyline (PDF)");
 *
 * Protocol (window.postMessage, plain objects):
 *     visual -> page   { type: "wp-export-ping", visual }
 *     page -> visual   { type: "wp-export-ready" }
 *     visual -> page   { type: "wp-export-file", id, visual, fileName, mimeType, base64 }
 *     page -> visual   { type: "wp-export-saved", id }
 */
import powerbi from "powerbi-visuals-api";
import IVisualHost = powerbi.extensibility.visual.IVisualHost;

/**
 * powerbi: saved by Power BI. page: saved by the embedding web page. attempted: no page answered; a direct browser
 * download was tried, which Power BI's frame usually blocks silently. disabledByAdmin: the tenant switch is off.
 */
export type SaveResult = "powerbi" | "page" | "attempted" | "disabledByAdmin";

/** File types the web page script accepts; keep in step with ALLOWED_TYPES in wp-visual-export-host.js. */
export const EXPORT_TYPES = {
    pdf: "application/pdf",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    csv: "text/csv",
    png: "image/png",
    json: "application/json",
    txt: "text/plain"
};

const CONFIRM_TIMEOUT_MS = 2500;

export class WpExporter {
    private status?: powerbi.PrivilegeStatus;
    private page?: Window;
    private listening = false;
    private pending = new Map<string, () => void>();
    private counter = 0;

    constructor(private host: IVisualHost, private visualName: string, private onReady?: () => void) {
        Promise.resolve(host.downloadService?.exportStatus())
            .then(status => { this.status = status ?? powerbi.PrivilegeStatus.NotSupported; })
            .catch(() => { this.status = powerbi.PrivilegeStatus.NotSupported; })
            .then(() => {
                console.info(`[${visualName}] Power BI download status: ${privilegeName(this.status)}`);
                this.connect();
                this.onReady?.();
            });
    }

    /** True once Power BI has said whether it can download; export buttons can be shown from then on. */
    public get ready(): boolean {
        return this.status !== undefined;
    }

    /** Asks the embedding web page whether it saves files. Cheap; call it on every update until it answers. */
    public connect() {
        if (this.status === undefined || this.status === powerbi.PrivilegeStatus.Allowed || this.page) return;
        const ancestors = ancestorWindows();
        if (!this.listening) {
            this.listening = true;
            window.addEventListener("message", e => {
                const type = e.data?.type;
                if (!ancestors.includes(e.source as Window)) return;
                if (type === "wp-export-ready") {
                    if (!this.page) console.info(`[${this.visualName}] Web page export script found; exports go through it.`);
                    this.page = e.source as Window;
                } else if (type === "wp-export-saved") {
                    this.pending.get(e.data.id)?.();
                }
            });
        }
        for (const w of ancestors) {
            try {
                w.postMessage({ type: "wp-export-ping", visual: this.visualName }, "*");
            } catch {
                // frame gone
            }
        }
    }

    /** Saves a base64 file through Power BI where it allows downloads, otherwise through the embedding web page. */
    public async save(base64: string, fileName: string, mimeType: string, description: string): Promise<SaveResult> {
        const status = await this.host.downloadService?.exportStatus();
        if (status === powerbi.PrivilegeStatus.Allowed) {
            await this.host.downloadService.exportVisualsContent(base64, fileName, "base64", description);
            return "powerbi";
        }
        if (status === powerbi.PrivilegeStatus.DisabledByAdmin && !this.page) return "disabledByAdmin";

        const id = `${Date.now()}-${++this.counter}`;
        const saved = new Promise<boolean>(resolve => {
            this.pending.set(id, () => resolve(true));
            window.setTimeout(() => resolve(false), CONFIRM_TIMEOUT_MS);
        });
        for (const w of this.page ? [this.page] : ancestorWindows()) {
            try {
                w.postMessage({ type: "wp-export-file", id, visual: this.visualName, fileName, mimeType, base64 }, "*");
            } catch {
                // frame gone
            }
        }
        const ok = await saved;
        this.pending.delete(id);
        if (ok) {
            console.info(`[${this.visualName}] ${fileName} saved by the web page.`);
            return "page";
        }
        console.warn(`[${this.visualName}] The web page didn't confirm the download; it needs wp-visual-export-host.js. Trying a direct download.`);
        tryDirectDownload(base64, fileName, mimeType);
        return "attempted";
    }
}

/**
 * The frames above this visual, outermost last. The direct parent is Power BI's own visual host, so it's left out;
 * the embedding web page is one of the others (normally the top one, unless the app is itself framed).
 */
function ancestorWindows(): Window[] {
    const list: Window[] = [];
    try {
        let w: Window = window.parent;
        for (let depth = 0; depth < 10 && w && w !== window.top; depth++) {
            w = w.parent;
            list.push(w);
        }
    } catch {
        // can't see further up
    }
    if (!list.length && window.parent !== window) list.push(window.parent); // no Power BI frame in between
    return list;
}

/**
 * A plain <a download> click. It only works where the frame Power BI puts the visual in allows downloads, which
 * the browser decides silently, so there's no way to tell whether it worked.
 */
function tryDirectDownload(base64: string, fileName: string, mimeType: string) {
    try {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err) {
        console.warn("Direct download failed:", err);
    }
}

function privilegeName(status?: powerbi.PrivilegeStatus): string {
    switch (status) {
        case powerbi.PrivilegeStatus.Allowed: return "Allowed";
        case powerbi.PrivilegeStatus.NotDeclared: return "NotDeclared (add the ExportContent privilege to capabilities.json)";
        case powerbi.PrivilegeStatus.NotSupported: return "NotSupported (embedded: exports go through the web page)";
        case powerbi.PrivilegeStatus.DisabledByAdmin: return "DisabledByAdmin";
        default: return "unknown";
    }
}
