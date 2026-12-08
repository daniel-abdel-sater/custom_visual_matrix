# Compact Slicer — Privacy Policy

**Publisher:** Daniel Abdel Sater (DanBi Studio)
**Visual:** Compact Slicer (Power BI custom visual)
**Effective date:** 2026-12-08
**Applies to:** the Compact Slicer custom visual, distributed as a direct .pbiviz download (and via Microsoft AppSource once it is published there).

DanBi Studio respects your privacy. This policy describes how the Compact Slicer Power BI custom visual handles data when it is loaded into a report. It applies only to the visual itself — Power BI, the host report, and any data sources connected to that report are governed by your organization's and Microsoft's own privacy terms.

## 1. How Compact Slicer handles your data

Compact Slicer runs entirely inside Power BI's sandboxed iframe. It receives only the values you bind to its two field wells — Field (the numeric or date column to filter) and the optional Default Selection measure — and uses them to draw the slider range and the default bounds in your browser. The filter you set is handed to Power BI through its standard filter API and applied by Power BI to the other visuals in the report. The visual does **not**:

- send any data over the network — `privileges` in `capabilities.json` is empty, meaning the visual has no permission to make external requests
- include any analytics, telemetry, or tracking SDK
- contact any external service, API, font CDN, or image host
- log, store, or transmit your data to DanBi Studio or any third party

In short: the data you bind never leaves your browser through this visual.

## 2. Data Sharing

DanBi Studio does not sell, rent, or share your data with any third party.

If you install the visual from Microsoft AppSource, Microsoft may collect aggregate licensing and usage telemetry about how the visual is downloaded and instantiated. That data flow is between you (or your organization) and Microsoft, governed by [Microsoft's privacy statement](https://privacy.microsoft.com/privacystatement), and is outside the scope of this policy.

## 3. Cookies and Local Storage

Compact Slicer does not set cookies and does not use browser `localStorage` or `sessionStorage`.

The visual uses Power BI's `persistProperties` API to save the slicer's current state in `general.state`: the selected operator, the lower and upper values you entered, and the name of the bound column (so the state is discarded if you bind a different column). The active filter itself is saved by Power BI in `general.filter`. These values come from your own report data and contain no user-identifying information or session state.

Format-pane choices are saved by Power BI in the report as well. All of this lives inside the .pbix file itself, not on your device or our servers, and is removed when you remove the visual from the report.

## 4. Your Data Rights

Because Compact Slicer does not collect personal data, DanBi Studio is not a "data controller" with respect to this visual under GDPR Article 4 or an equivalent role under the CCPA. There is no personal data held by us to access, rectify, port, restrict, or erase.

The data your report contains is governed by your organization's data-controller policies and Microsoft's terms — not by us.

## 5. Retention

DanBi Studio retains zero data because Compact Slicer collects zero data.

## 6. Security

Compact Slicer runs inside Power BI's sandboxed iframe, isolated from the host page and other visuals. It has no network egress (its `privileges` array is empty), so the data you bind cannot be exfiltrated through this visual. It builds its interface with DOM APIs and never inserts HTML strings. The values saved via `persistProperties`, the filter and the format pane are stored by Power BI itself in the .pbix file and inherit Power BI's encryption-at-rest and in-transit guarantees.

## 7. Children's Privacy

Compact Slicer is a business-intelligence tool intended for use within Power BI by professional, educational, and organizational users. It is not directed at children under 13, and we do not knowingly collect personal data from children.

## 8. Changes to this policy

We may update this policy as the visual evolves or as legal requirements change. The "Effective date" at the top of this document reflects the most recent version. Material changes will be noted in the visual's release notes on its distribution page (visuals.danbistudio.com, and the AppSource listing once published). Continued use of the visual after a change constitutes acceptance of the updated policy.

## 9. Governing Law

This policy is governed by the laws of Lebanon, without regard to conflict-of-laws principles. Any dispute arising out of or relating to this policy or the visual will be subject to the exclusive jurisdiction of the courts located in Lebanon.

## 10. Contact

Questions, concerns, or privacy-rights requests: **support@danbistudio.com**
