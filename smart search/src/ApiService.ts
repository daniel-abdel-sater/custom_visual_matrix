"use strict";

export interface WebhookResponse {
    values: string[];
}

export class ApiService {
    private controller: AbortController | null = null;

    abort(): void {
        if (this.controller) {
            this.controller.abort();
            this.controller = null;
        }
    }

    async search(url: string, query: string, fieldNames: string[]): Promise<string[]> {
        this.abort();
        this.controller = new AbortController();
        const signal = this.controller.signal;

        const resp = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query, fields: fieldNames }),
            signal
        });

        if (!resp.ok) {
            throw new Error(`Webhook returned ${resp.status}: ${resp.statusText}`);
        }

        // Read as text first to handle empty responses gracefully
        const text = await resp.text();
        if (!text || text.trim().length === 0) {
            throw new Error("Webhook returned empty response. Check that 'Respond to Webhook' node is configured and reached.");
        }

        let data: any;
        try {
            data = JSON.parse(text);
        } catch (e) {
            throw new Error("Webhook returned invalid JSON: " + text.substring(0, 100));
        }

        // Accept both: { values: [...] } AND { values: "single" }
        let values: any = data?.values;
        if (typeof values === "string") {
            values = [values];
        }
        if (!Array.isArray(values)) {
            throw new Error("Unexpected response: expected { values: string[] }");
        }

        this.controller = null;
        return (values as unknown[]).map(v => String(v));
    }
}
