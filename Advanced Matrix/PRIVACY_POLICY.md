# Heatmap Matrix — Privacy Policy

**Publisher:** Daniel Abdel Sater (DanBi Studio)
**Visual:** Heatmap Matrix (Power BI custom visual, display name "Matrix")
**Effective date:** 2026-12-08
**Applies to:** the Heatmap Matrix custom visual, distributed as a direct .pbiviz download (and via Microsoft AppSource once it is published there).

DanBi Studio respects your privacy. This policy describes how the Heatmap Matrix Power BI custom visual handles data when it is loaded into a report. It applies only to the visual itself — Power BI, the host report, and any data sources connected to that report are governed by your organization's and Microsoft's own privacy terms.

## 1. How Heatmap Matrix handles your data

Heatmap Matrix runs entirely inside Power BI's sandboxed iframe. It receives only the values you bind to its field wells (Row, Column, Values, Alerts, Alerts Description, New flag, Outlier flag, Animation, Animation speed, Tooltips and Filter target columns), computes colours, totals, outliers, search matches and animations in your browser, and draws the result. Selections, cross-filtering, drillthrough and tooltips go through Power BI's own services and stay inside Power BI. The visual does **not**:

- send any data over the network — `capabilities.json` declares no `WebAccess` privilege, so the visual has no permission to make external requests
- include any analytics, telemetry, or tracking SDK
- contact any external service, API, font CDN, image host, or map tile provider
- log, store, or transmit your data to DanBi Studio or any third party

**Excel export.** The toolbar's Excel button builds a `Matrix.xlsx` file in your browser from the cells currently shown and hands it to Power BI's download service (the optional `ExportContent` privilege). Power BI saves the file to your device; it is never sent to DanBi Studio. Your Power BI admin can turn this off with the tenant setting for downloads from custom visuals.

## 2. Data Sharing

DanBi Studio does not sell, rent, or share your data with any third party.

If you install the visual from Microsoft AppSource, Microsoft may collect aggregate licensing and usage telemetry about how the visual is downloaded and instantiated. That data flow is between you (or your organization) and Microsoft, governed by [Microsoft's privacy statement](https://privacy.microsoft.com/privacystatement), and is outside the scope of this policy.

## 3. Cookies and Local Storage

Heatmap Matrix does not set cookies and does not use browser `localStorage` or `sessionStorage`.

The visual uses Power BI's `persistProperties` API to save three things in the report:

- `toolbar` — your toolbar choices (sort direction, sort-by measure, zoom level, alerts panel and search visibility, and similar display toggles)
- `severityCard.indexMap` — a map from each Alerts value (for example "Critical") to its colour/animation slot, so colours stay stable when a value disappears and returns
- `colorsByMeasure.measureSettings` — each measure's colour scale and box-width choices, keyed by the measure's name

Like any visual, the format-pane choices you make are also saved by Power BI. All of this lives inside the .pbix file itself, not on your device or our servers, and is removed when you remove the visual from the report.

## 4. Your Data Rights

Because Heatmap Matrix does not collect personal data, DanBi Studio is not a "data controller" with respect to this visual under GDPR Article 4 or an equivalent role under the CCPA. There is no personal data held by us to access, rectify, port, restrict, or erase.

The data your report contains is governed by your organization's data-controller policies and Microsoft's terms — not by us.

## 5. Retention

DanBi Studio retains zero data because Heatmap Matrix collects zero data.

## 6. Security

Heatmap Matrix runs inside Power BI's sandboxed iframe, isolated from the host page and other visuals. It has no network egress, so the data you bind cannot be exfiltrated through this visual. The only way data leaves the visual is the Excel export you start yourself, through Power BI's own download service. Values saved via `persistProperties` and the format pane are stored by Power BI in the .pbix file and inherit Power BI's encryption-at-rest and in-transit guarantees.

## 7. Children's Privacy

Heatmap Matrix is a business-intelligence tool intended for use within Power BI by professional, educational, and organizational users. It is not directed at children under 13, and we do not knowingly collect personal data from children.

## 8. Changes to this policy

We may update this policy as the visual evolves or as legal requirements change. The "Effective date" at the top of this document reflects the most recent version. Material changes will be noted in the visual's release notes on its distribution page (and the AppSource listing once published). Continued use of the visual after a change constitutes acceptance of the updated policy.

## 9. Governing Law

This policy is governed by the laws of Lebanon, without regard to conflict-of-laws principles. Any dispute arising out of or relating to this policy or the visual will be subject to the exclusive jurisdiction of the courts located in Lebanon.

## 10. Contact

Questions, concerns, or privacy-rights requests: **support@danbistudio.com**
