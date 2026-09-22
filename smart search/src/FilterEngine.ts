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

export interface MatchResult {
    matched: string[];   // Values to include (or all if only negatives with no positives)
    excluded: string[];  // Values that should cause a row to be excluded at the row level
    matchAll: boolean;   // True when there are no positive terms (result defaults to "all rows")
}

export function multiTermMatch(
    values: string[],
    terms: string[],
    mode: "contains" | "exact" | "fuzzy",
    threshold: number,
    negationEnabled: boolean = false
): MatchResult {
    if (terms.length === 0) return { matched: [], excluded: [], matchAll: false };
    const matchFn = mode === "contains" ? containsMatch
        : mode === "exact" ? exactMatch
        : (vals: string[], q: string) => fuzzyMatch(vals, q, threshold);

    if (!negationEnabled) {
        // OR across terms — classic behavior
        const resultSet = new Set<string>();
        for (const term of terms) {
            for (const v of matchFn(values, term)) resultSet.add(v);
        }
        return { matched: Array.from(resultSet), excluded: [], matchAll: false };
    }

    // Negation: partition terms
    const positive: string[] = [];
    const negative: string[] = [];
    for (const t of terms) {
        if (/^[!-]\S/.test(t)) negative.push(t.slice(1));
        else positive.push(t);
    }

    // Positive matches
    const matchedSet = new Set<string>();
    for (const term of positive) {
        for (const v of matchFn(values, term)) matchedSet.add(v);
    }

    // Excluded values — row-level exclusion will be applied by the caller
    const excludedSet = new Set<string>();
    for (const nt of negative) {
        for (const v of matchFn(values, nt)) excludedSet.add(v);
    }

    return {
        matched: Array.from(matchedSet),
        excluded: Array.from(excludedSet),
        matchAll: positive.length === 0
    };
}
