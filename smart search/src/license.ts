"use strict";

import powerbi from "powerbi-visuals-api";
import IVisualHost = powerbi.extensibility.visual.IVisualHost;

/**
 * Owner backdoor key — starts with "daniel-" per request.
 * Seven 4-char mixed-case alphanumeric chunks, hyphen-separated.
 *
 * We compare against the cryptographically unique TAIL (everything from "x9K7"
 * onward) rather than the full literal so PBI's TextInput "leading character
 * loss on paste" quirk doesn't break a correctly-pasted key. Any value that
 * ENDS with the tail is accepted as the owner key.
 *
 * NOTE: This is plain-text in the bundled visual.js — anyone with the
 * .pbiviz can `grep` it. Acceptable for internal / pre-launch honor-system
 * use. Rotate or remove before broad public distribution.
 */
const BACKDOOR_TAIL = "x9K7-pQ4v-N2mZ-8bLf-P3wR-tYjH-5cQa";

/**
 * Offline license keys — format SS-XXXX-XXXX-XXXX-XXXX (80 random bits), parent §P43.
 * Only the SHA-256 of each issued key ships in the bundle.
 * Issue a key: add its SHA-256 hex here and bump the version.
 */
const KEY_HASHES: ReadonlySet<string> = new Set<string>([
    "7925154ff04484ce04412da2503b95045d38d375f1c7a0ef4252821c70f482e0", // POC demo key (2026-12)
]);
const KEY_FORMAT = /^SS(-[A-Z2-9]{4}){4}$/;

export function verifyLicenseOffline(licenseKey: string): boolean {
    const key = (licenseKey || "").trim().toUpperCase();
    return KEY_FORMAT.test(key) && KEY_HASHES.has(sha256Hex(key));
}

export class LicenseService {
    private appsourcePro = false;
    private resolved = false;
    private pending: Promise<void> | null = null;
    private currentKey = "";

    constructor(private host: IVisualHost, private onChange: () => void) {
        this.refresh();
    }

    /** Push the user's license-key value from the format pane on each update. */
    setKey(key: string): void {
        this.currentKey = (key || "").trim();
    }

    /**
     * Pro when AppSource reports an Active plan OR the owner backdoor TAIL matches.
     * Using `endsWith` (not strict equality) so PBI's TextInput "leading-character
     * loss on paste" quirk doesn't break a correctly-pasted key.
     */
    isPro(): boolean {
        return this.appsourcePro ||
               (this.currentKey !== "" && this.currentKey.endsWith(BACKDOOR_TAIL)) ||
               verifyLicenseOffline(this.currentKey);
    }

    /** True once the async AppSource check has resolved at least once. */
    isResolved(): boolean {
        return this.resolved;
    }

    /**
     * Query host.licenseManager.getAvailableServicePlans().
     * ServicePlanState is a numeric const enum: Inactive=0, Active=1, Warning=2,
     * Suspended=3, Unknown=4. We treat ONLY Active (1) as Pro.
     */
    refresh(): Promise<void> {
        if (this.pending) return this.pending;
        try {
            const lm = (this.host as any).licenseManager;
            if (!lm || typeof lm.getAvailableServicePlans !== "function") {
                this.appsourcePro = false;
                this.resolved = true;
                this.pending = null;
                return Promise.resolve();
            }
            this.pending = lm.getAvailableServicePlans()
                .then((res: any) => {
                    const plans = res?.plans ?? [];
                    const pro = plans.some((p: any) => p.state === 1);
                    const changed = pro !== this.appsourcePro;
                    this.appsourcePro = pro;
                    this.resolved = true;
                    this.pending = null;
                    if (changed) this.onChange();
                })
                .catch(() => {
                    this.appsourcePro = false;
                    this.resolved = true;
                    this.pending = null;
                });
        } catch {
            this.appsourcePro = false;
            this.resolved = true;
            this.pending = null;
        }
        return this.pending ?? Promise.resolve();
    }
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
