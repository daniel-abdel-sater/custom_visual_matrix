"use strict";

/**
 * License verification for KPI Hub.
 *
 * Pro features: the Line Chart and the Table (and all their format-pane
 * settings). Everything else — card chrome, header, hero, indicators,
 * alerts/warnings, progress bar — is free.
 *
 * Phase A (current): offline key check. Only SHA-256 hashes of issued keys
 * ship in the bundle (KEY_HASHES), never the keys themselves.
 * `refreshLicenseAsync` is wired and safe to call now — until the AppSource
 * offer is live it returns no plans, so the cached state stays "unlicensed"
 * and an issued key is the only unlock path during development.
 *
 * Phase B (publish): populate PLAN_IDS with the Service IDs from Partner
 * Center. No other change needed — the gate already consults the cached
 * AppSource state via isProUnlocked().
 *
 * The function shape — `(licenseKey, tenantId) => LicenseStatus` — is
 * intentionally stable so Phase B is config-only. UI, gating, format-pane
 * card, and lock placeholders never change.
 */

import powerbi from "powerbi-visuals-api";
import IVisualHost = powerbi.extensibility.visual.IVisualHost;

export interface LicenseStatus {
    valid: boolean;
    reason?: "no-key" | "expired" | "invalid" | "tenant-mismatch" | "key" | "appsource";
}

/**
 * SHA-256 hex of each issued key (trimmed, upper-cased). The key itself never
 * ships in visual.js. Issue a key: add its hash here and bump the version.
 */
const KEY_HASHES: ReadonlySet<string> = new Set<string>([
    "a18334565ffc154da560cf885017fe93b9b2ed1046b56e376f1a30cdfb9e5c8a", // POC demo key (2026-04, kept so existing reports stay unlocked)
]);

/**
 * Direct deep-link to the Marketplace listing. Kept for back-compat / external
 * use — the lock placeholder does NOT link out (see visual.ts feature-lock
 * builder for why an outbound Marketplace link traps paying users).
 */
export const MARKETPLACE_URL = "https://marketplace.microsoft.com/en-us/product/power-bi-visuals/<publisher>.<offer-id>";
export const APPSOURCE_URL = MARKETPLACE_URL;

/**
 * Service IDs for this visual's plans (Partner Center → offer → Plan overview
 * → [plan] → Technical configuration → Service ID).
 *
 * Add each plan's Service ID before AppSource submission. While this set is
 * empty the check falls back to state-only (safe default — see refreshLicenseAsync).
 */
export const PLAN_IDS: ReadonlySet<string> = new Set<string>([
    // "publisher.kpi-hub.plan_id",   ← paste from Partner Center
]);

/** Synchronous offline check against KEY_HASHES (Phase A). */
export function verifyLicenseOffline(licenseKey: string, _tenantId: string): LicenseStatus {
    const key = (licenseKey || "").trim().toUpperCase();
    if (!key) return { valid: false, reason: "no-key" };
    if (KEY_HASHES.has(sha256Hex(key))) return { valid: true, reason: "key" };
    // Phase B: real keys are validated server-side via AppSource (refreshLicenseAsync).
    return { valid: false, reason: "invalid" };
}

/** Synchronous SHA-256 (ASCII input) — update() can't await crypto.subtle. */
export function sha256Hex(msg: string): string {
    const K: number[] = [];
    const H: number[] = [];
    for (let n = 2, found = 0; found < 64; n++) {
        let prime = true;
        for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
        if (!prime) continue;
        if (found < 8) H.push((Math.pow(n, 1 / 2) % 1) * 2 ** 32 | 0);
        K.push((Math.pow(n, 1 / 3) % 1) * 2 ** 32 | 0);
        found++;
    }
    const bytes: number[] = [];
    for (let i = 0; i < msg.length; i++) bytes.push(msg.charCodeAt(i) & 0xff);
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 0xff);
    const rotr = (x: number, r: number) => (x >>> r) | (x << (32 - r));
    const w = new Array<number>(64);
    for (let off = 0; off < bytes.length; off += 64) {
        for (let i = 0; i < 16; i++) {
            const j = off + i * 4;
            w[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
        }
        for (let i = 16; i < 64; i++) {
            const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
            const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
        }
        let [a, b, c, d, e, f, g, h] = H;
        for (let i = 0; i < 64; i++) {
            const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
            const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
            h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
        }
        H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
        H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map(x => (x >>> 0).toString(16).padStart(8, "0")).join("");
}

// ── Module-level AppSource state cache ───────────────────────────────────────
// PBI's update() is synchronous; getAvailableServicePlans() is async. We cache
// the last known licensed state and refresh it asynchronously. Rendering reads
// the cache; the constructor kicks a refresh and re-renders when it resolves.
let _appSourceLicensed = false;

/** Last known AppSource entitlement (defaults to false until first refresh). */
export function isAppSourceLicensed(): boolean {
    return _appSourceLicensed;
}

/**
 * Combined gate: issued offline key OR a valid AppSource subscription.
 * This is the single source of truth the visual consults.
 */
export function isProUnlocked(licenseKey: string, tenantId: string): boolean {
    if (verifyLicenseOffline(licenseKey, tenantId).valid) return true;
    return _appSourceLicensed;
}

/**
 * Refresh the cached AppSource entitlement. Safe to call now — feature-detects
 * host.licenseManager and swallows all errors so older hosts / offline / pre-
 * launch states never throw.
 *
 * Microsoft semantics:
 *  - isLicenseUnsupportedEnv → unlock (Publish-to-Web, embed, RS, export).
 *  - isLicenseInfoAvailable === false → keep prior state (transient outage —
 *    don't lock out a paying customer mid-session).
 *  - plans[] is already scoped to THIS visual; spIdentifier is defense-in-depth.
 */
export async function refreshLicenseAsync(host: IVisualHost): Promise<void> {
    try {
        const lm: any = (host as any)?.licenseManager;
        if (!lm || typeof lm.getAvailableServicePlans !== "function") return;

        const result: any = await lm.getAvailableServicePlans();
        if (!result) return;

        if (result.isLicenseUnsupportedEnv === true) { _appSourceLicensed = true; return; }
        if (result.isLicenseInfoAvailable === false) return;  // keep prior state

        const plans: any[] = result.plans || [];
        // ServicePlanState: Active = 1, Warning = 3 (treat Warning as still valid
        // during card-update grace windows — better UX than failing closed).
        const ACTIVE = 1, WARNING = 3;
        _appSourceLicensed = plans.some((p: any) =>
            (p?.state === ACTIVE || p?.state === WARNING) &&
            (PLAN_IDS.size === 0 || PLAN_IDS.has(p?.spIdentifier))
        );
    } catch {
        // Never throw from a license check — fail to current cached state.
    }
}
