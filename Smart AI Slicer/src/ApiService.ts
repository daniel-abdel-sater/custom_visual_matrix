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

        const data = await resp.json();

        if (!data || !Array.isArray(data.values)) {
            throw new Error("Unexpected response: expected { values: string[] }");
        }

        this.controller = null;
        return (data.values as unknown[]).map(v => String(v));
    }
}
