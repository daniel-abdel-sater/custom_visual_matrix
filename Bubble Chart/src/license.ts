"use strict";

/**
 * License verification for Beeswarm Chart.
 *
 * Phase A (current): stub verifier. Returns invalid for everything except a
 * hardcoded dev-override key used for local testing of the unlocked path.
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

/** Remove before submitting to AppSource. Phase A testing convenience. */
const DEV_OVERRIDE_KEY = "BC-DEV-UNLOCK-2026";

export function verifyLicenseOffline(licenseKey: string, _tenantId: string): LicenseStatus {
    const key = (licenseKey || "").trim();
    if (!key) return { valid: false, reason: "no-key" };
    if (key === DEV_OVERRIDE_KEY) return { valid: true, reason: "dev-override" };
    // Phase B: replace this with real license check (AppSource or self-managed JWT)
    return { valid: false, reason: "invalid" };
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
