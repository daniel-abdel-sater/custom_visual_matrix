"use strict";

/**
 * License verification for Beeswarm Chart.
 *
 * Phase A (current): offline key verifier — a key whose SHA-256 is in
 * KEY_HASHES unlocks; DEV_BYPASS unlocks for local testing only.
 *
 * Phase B (later): replace the body of verifyLicenseOffline() with the real
 * license backend (AppSource host.licenseManager OR self-managed JWT verify).
 *
 * The function shape — `(licenseKey: string, tenantId: string) => LicenseStatus`
 * — is intentionally stable so Phase B is a one-function swap. UI, gating,
 * format-pane card, and overlay never change.
 *
 * Threshold metric for Beeswarm Chart = number of unique Y-category lanes.
 * Free tier: up to 4 categories with all features enabled. Above 4, a license
 * is required (or the dev-override key during development).
 */

export interface LicenseStatus {
    valid: boolean;
    reason?: "no-key" | "expired" | "invalid" | "tenant-mismatch" | "dev-override" | "appsource";
}

/**
 * Phase A dev-bypass toggle. Set to `true` LOCALLY during development to
 * unlock the visual past the free-tier caps; flip to `false` before every
 * commit. Microsoft AppSource cert scans for committed bypasses.
 */
const DEV_BYPASS = false;

/**
 * Offline license keys — format BS-XXXX-XXXX-XXXX-XXXX (80 random bits),
 * entered in format pane License > License key (`license.licenseKey`).
 * Only the SHA-256 of each issued key ships in the bundle, so the key itself
 * can't be read out of visual.js. No network call — sandbox-safe.
 * Issue a key: add its SHA-256 hex here and bump the version.
 */
const KEY_HASHES: ReadonlySet<string> = new Set<string>([
    "5c80153294288a53160aa3706eb1893b2d97e90db187c1f172011a0fe4afa4ef", // POC demo key (2026-12)
]);
const KEY_FORMAT = /^BS(-[A-Z2-9]{4}){4}$/;

export function verifyLicenseOffline(licenseKey: string, _tenantId: string): LicenseStatus {
    if (DEV_BYPASS) return { valid: true, reason: "dev-override" };
    const key = (licenseKey || "").trim().toUpperCase();
    if (key && KEY_FORMAT.test(key) && KEY_HASHES.has(sha256Hex(key))) return { valid: true };
    // Phase B: add `if (getCachedAppSourceLicensed()) return { valid: true, reason: "appsource" };`
    return { valid: false, reason: key ? "invalid" : "no-key" };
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

/**
 * Free-tier thresholds — three independent caps. The lock overlay fires when
 * ANY of these is exceeded. Generous enough for evaluation, tight enough that
 * production data hits the wall fast.
 *
 *   - Y categories ≤ 3                  (lane count)
 *   - Plotted values ≤ 20 total         (bubbles within / across all lanes)
 *   - Legend groups ≤ 2                 (unique legend values)
 */
export const FREE_TIER_Y_CATEGORIES   = 3;
export const FREE_TIER_PLOTTED_VALUES = 20;
export const FREE_TIER_LEGEND_VALUES  = 2;

/**
 * Direct deep-link to the visual's Microsoft Marketplace listing.
 * Slug `{publisherID}.{offerID}` is set in Partner Center and IMMUTABLE across
 * version updates, so this URL is permanent. Pre-publish, leave as the
 * marketplace home; replace with the listing URL the moment the offer goes
 * live. AppSource is the legacy brand (rebranded to Marketplace, Sept 2025) —
 * old appsource.microsoft.com/... links auto-redirect.
 *
 * NOT imported by the lock overlay — the overlay has NO outbound CTA button.
 * The button would send paying users to the listing's Download path which
 * locks despite a valid subscription (license is install-path-bound). Kept
 * here for back-compat / external use only.
 */
export const MARKETPLACE_URL = "https://marketplace.microsoft.com/en-us/product/power-bi-visuals/danbistudio.beeswarm-chart";
/** Back-compat alias — keep so existing imports don't break. */
export const APPSOURCE_URL = MARKETPLACE_URL;
