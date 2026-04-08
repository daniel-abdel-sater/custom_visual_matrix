"use strict";

import Fuse from "fuse.js";

export function containsMatch(values: string[], query: string): string[] {
    const q = query.toLowerCase().trim();
    if (!q) return [];
    return values.filter(v => v.toLowerCase().includes(q));
}

export function exactMatch(values: string[], query: string): string[] {
    const q = query.toLowerCase().trim();
    if (!q) return [];
    return values.filter(v => v.toLowerCase() === q);
}

export function fuzzyMatch(values: string[], query: string, threshold: number): string[] {
    const q = query.trim();
    if (!q) return [];
    const items = values.map(v => ({ val: v }));
    // User threshold: 0 = loosest (match everything), 1 = strictest (exact only)
    // Fuse.js threshold: 0 = exact only, 1 = match everything — invert
    const fuseThreshold = 1 - threshold;
    const fuse = new Fuse(items, {
        keys: ["val"],
        threshold: fuseThreshold,
        includeScore: false,
        isCaseSensitive: false
    });
    return fuse.search(q).map(r => r.item.val);
}

export function multiTermMatch(
    values: string[],
    terms: string[],
    mode: "contains" | "exact" | "fuzzy",
    threshold: number
): string[] {
    if (terms.length === 0) return [];
    const matchFn = mode === "contains" ? containsMatch
        : mode === "exact" ? exactMatch
        : (vals: string[], q: string) => fuzzyMatch(vals, q, threshold);
    const resultSet = new Set<string>();
    for (const term of terms) {
        for (const v of matchFn(values, term)) {
            resultSet.add(v);
        }
    }
    return Array.from(resultSet);
}
