# Advanced Table — Privacy Policy

**Publisher:** Daniel Abdel Sater (DanBi Studio)
**Visual:** Advanced Table (Power BI custom visual)
**Effective date:** 2026-12-08
**Applies to:** the Advanced Table custom visual, distributed as a direct .pbiviz download (and via Microsoft AppSource once it is published there).

DanBi Studio respects your privacy. This policy describes how the Advanced Table Power BI custom visual handles data when it is loaded into a report. It applies only to the visual itself — Power BI, the host report, and any data sources connected to that report are governed by your organization's and Microsoft's own privacy terms.

## 1. How Advanced Table handles your data

Advanced Table runs entirely inside Power BI's sandboxed iframe. It receives only the values you bind to its field wells (Columns, Tooltips and Total rows), and it sorts, searches, totals and draws them in your browser. Selections, cross-filtering, tooltips and the context menu go through Power BI's own services and stay inside Power BI. The visual does **not**:

- make network requests — `capabilities.json` declares no `WebAccess` privilege, so the visual has no permission to call external hosts
- include any analytics, telemetry, or tracking SDK
- contact any external service, API, font CDN or image host
- log, store, or transmit your data to DanBi Studio or any third party

Three actions happen only when you start them:

- **Export (Excel / CSV)** builds the file in your browser from the rows shown and hands it to Power BI's download service (`ExportContent` privilege). Power BI asks you to confirm, and your tenant admin can disable it.
- **Copy** puts the values you chose on your clipboard.
- **Links** (Link (URL) columns and the ↗ of a Link URL template) open only when you click them, through Power BI's `launchUrl` service, which opens the address in your browser. The visual itself fetches nothing from the link.

## 2. Data Sharing

DanBi Studio does not sell, rent, or share your data with any third party.

If you install the visual from Microsoft AppSource, Microsoft may collect aggregate licensing and usage telemetry about how the visual is downloaded and instantiated. That data flow is between you (or your organization) and Microsoft, governed by [Microsoft's privacy statement](https://privacy.microsoft.com/privacystatement), and is outside the scope of this policy.

## 3. Cookies and Local Storage

Advanced Table does not set cookies and does not use browser `localStorage` or `sessionStorage`.

The visual uses Power BI's `persistProperties` API in three cases, each started by you: the sort column and direction when you click a header (`state.sortKey` / `state.sortDir`), a column's width when you drag its edge (`columnFormat.width`), and a column's wrap switch from the column menu (`columnFormat.wrap`). Column searches are never saved; they reset on refresh.

Like any visual, the format-pane choices you make are saved by Power BI in the report. All of this lives inside the .pbix file itself, not on your device or our servers, and is removed when you remove the visual from the report.

## 4. Your Data Rights

Because Advanced Table does not collect personal data, DanBi Studio is not a "data controller" with respect to this visual under GDPR Article 4 or an equivalent role under the CCPA. There is no personal data held by us to access, rectify, port, restrict, or erase.

The data your report contains is governed by your organization's data-controller policies and Microsoft's terms — not by us.

## 5. Retention

DanBi Studio retains zero data because Advanced Table collects zero data. Exported files are saved where you choose and are yours to keep or delete.

## 6. Security

Advanced Table runs inside Power BI's sandboxed iframe, isolated from the host page and other visuals. It has no network egress, so the data you bind cannot be sent out through this visual. It builds its DOM without `innerHTML`. Values saved via `persistProperties` and the format pane are stored by Power BI in the .pbix file and inherit Power BI's encryption at rest and in transit.

## 7. Children's Privacy

Advanced Table is a business-intelligence tool intended for use within Power BI by professional, educational, and organizational users. It is not directed at children under 13, and we do not knowingly collect personal data from children.

## 8. Changes to this policy

We may update this policy as the visual evolves or as legal requirements change. The "Effective date" at the top of this document reflects the most recent version. Material changes will be noted in the visual's release notes on its distribution page (and the AppSource listing once published). Continued use of the visual after a change constitutes acceptance of the updated policy.

## 9. Governing Law

This policy is governed by the laws of Lebanon, without regard to conflict-of-laws principles. Any dispute arising out of or relating to this policy or the visual will be subject to the exclusive jurisdiction of the courts located in Lebanon.

## 10. Contact

Questions, concerns, or privacy-rights requests: **support@danbistudio.com**
