/* Column width layout (Format › Columns › Column sizing). Pure. */

export type SizingMode = "equal" | "grow" | "content";

export interface WidthInput {
    /** Width set by the user (format pane or drag), or null for automatic. */
    set: number | null;
    /** Automatic estimate used by Grow to fit (header + typical content). */
    est: number;
    /** Automatic estimate used by Fit to content (header + widest content). */
    content: number;
    /** May shrink (to 120px) when the table is too wide in Grow to fit: automatic text columns. */
    shrinkable: boolean;
}

export const MIN_COL = 60;
export const EQUAL_MIN = 120;
export const SHRINK_MIN = 120;

/**
 * - **equal:** set columns keep their width; every other column gets an equal share of the
 *   remaining width (never below 120px; the table then scrolls sideways). If every column is
 *   set, the leftover is spread proportionally (no gap).
 * - **grow:** each column starts at its set width or its estimate; leftover space is spread
 *   across **all** columns in proportion to their width. Too wide → automatic text columns
 *   shrink to 120px first, then the table scrolls.
 * - **content:** each column is its set width or its content width. No stretching: any space
 *   left over stays blank on the right.
 */
export function layoutColumnWidths(cols: WidthInput[], avail: number, mode: SizingMode): number[] {
    const n = cols.length;
    if (n === 0) return [];
    const set = cols.map(c => (c.set !== null && c.set > 0 ? Math.max(MIN_COL, c.set) : null));

    if (mode === "content") return cols.map((c, i) => set[i] ?? Math.max(MIN_COL, c.content));

    if (mode === "equal") {
        const free = set.filter(s => s === null).length;
        const fixed = set.reduce<number>((a, s) => a + (s ?? 0), 0);
        if (free > 0) {
            const share = Math.max(EQUAL_MIN, (avail - fixed) / free);
            return set.map(s => s ?? share);
        }
        return spread(set.map(s => s!), avail);
    }

    // grow
    const ws = cols.map((c, i) => set[i] ?? Math.max(MIN_COL, c.est));
    const sum = ws.reduce((a, b) => a + b, 0);
    if (sum < avail) return spread(ws, avail);
    if (sum > avail) {
        let over = sum - avail;
        cols.forEach((c, i) => {
            if (over <= 0 || !c.shrinkable || set[i] !== null) return;
            const give = Math.min(over, Math.max(0, ws[i] - SHRINK_MIN));
            ws[i] -= give; over -= give;
        });
    }
    return ws;
}

/** Grow every width in proportion so they add up to `avail` (only when they are narrower). */
function spread(ws: number[], avail: number): number[] {
    const sum = ws.reduce((a, b) => a + b, 0);
    if (sum <= 0 || sum >= avail) return ws;
    const k = avail / sum;
    return ws.map(w => w * k);
}
