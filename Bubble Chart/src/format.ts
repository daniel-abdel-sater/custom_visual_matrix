import powerbi from "powerbi-visuals-api";
import { valueFormatter } from "powerbi-visuals-utils-formattingutils";

import PrimitiveValue = powerbi.PrimitiveValue;

/**
 * Render a numeric / date / text value to a string honoring the data model's
 * format string contract. Used at every value rendering site (tooltip rows,
 * X-axis tick labels) so currency, percent, dates, and decimal precision from
 * the model flow through.
 *
 * Priority:
 *   1. Column format string (e.g. "$#,0.00", "0.00%", "MMMM yyyy") via
 *      valueFormatter
 *   2. Plain `String(value)` fallback when no format is bound or formatter
 *      construction fails (custom format strings can throw on bad input)
 */
export function fmtVal(v: PrimitiveValue | number, format?: string): string {
    if (v == null) return "";
    if (format) {
        try {
            const f = valueFormatter.create({ format });
            return f.format(v);
        } catch {
            /* fall through */
        }
    }
    if (v instanceof Date) return v.toISOString();
    return String(v);
}
