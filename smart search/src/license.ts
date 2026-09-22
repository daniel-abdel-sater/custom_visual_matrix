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
               (this.currentKey !== "" && this.currentKey.endsWith(BACKDOOR_TAIL));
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
