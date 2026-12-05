/* 3-step copy strategy (spec §9): Clipboard API → execCommand('copy') → manual-copy dialog. */

export type CopyResult = "clipboard" | "execCommand" | "manual";

function execCopy(text: string, host: HTMLElement): boolean {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
    host.appendChild(ta);
    const prev = document.activeElement as HTMLElement | null;
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    prev?.focus?.({ preventScroll: true });
    return ok;
}

/**
 * Copies `text`. `manual` is called when both automatic paths fail (Power BI sandbox) and must
 * show the dialog. Resolves with the path that worked.
 */
export async function copyText(text: string, host: HTMLElement, manual: (text: string) => void): Promise<CopyResult> {
    const api = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (api && typeof api.writeText === "function") {
        try {
            await api.writeText(text);
            return "clipboard";
        } catch { /* fall through */ }
    }
    if (execCopy(text, host)) return "execCommand";
    manual(text);
    return "manual";
}
