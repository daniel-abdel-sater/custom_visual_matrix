"use strict";

/**
 * License verification for KPI Hub.
 *
 * Pro features: the Line Chart and the Table (and all their format-pane
 * settings). Everything else — card chrome, header, hero, indicators,
 * alerts/warnings, progress bar — is free.
 *
 * Phase A (current): stub verifier. Returns invalid for everything except a
 * hardcoded dev-override key used for local testing of the unlocked path.
 * `refreshLicenseAsync` is wired and safe to call now — until the AppSource
 * offer is live it returns no plans, so the cached state stays "unlicensed"
 * and the dev key is the only unlock path during development.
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
    reason?: "no-key" | "expired" | "invalid" | "tenant-mismatch" | "dev-override" | "appsource";
}

/** Remove before submitting to AppSource. Phase A testing convenience only. */
const DEV_OVERRIDE_KEY = "KH-DEV-UNLOCK-2026";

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

/** Synchronous offline check — dev-override key only (Phase A). */
export function verifyLicenseOffline(licenseKey: string, _tenantId: string): LicenseStatus {
    const key = (licenseKey || "").trim();
    if (!key) return { valid: false, reason: "no-key" };
    if (key === DEV_OVERRIDE_KEY) return { valid: true, reason: "dev-override" };
    // Phase B: real keys are validated server-side via AppSource (refreshLicenseAsync).
    return { valid: false, reason: "invalid" };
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
 * Combined gate: dev-override key OR a valid AppSource subscription.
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
