# Beeswarm Chart — Privacy Policy

**Publisher:** Daniel Abdel Sater (DanBi Studio)
**Visual:** Beeswarm Chart (Power BI custom visual)
**Effective date:** 2026-05-07
**Applies to:** the Beeswarm Chart custom visual distributed via Microsoft AppSource and direct .pbiviz download.

DanBi Studio respects your privacy. This policy describes how the Beeswarm Chart Power BI custom visual handles data when it is loaded into a report. It applies only to the visual itself — Power BI itself, the host report, and any data sources connected to that report are governed by your organization's and Microsoft's own privacy terms.

## 1. How Beeswarm Chart handles your data

Beeswarm Chart runs entirely inside Power BI's sandboxed iframe. It receives only the column values you bind to its field well, computes its rendering in your browser, and draws the result. It does **not**:

- send any data over the network — `privileges` in `capabilities.json` is empty, meaning the visual has no permission to make external requests
- include any analytics, telemetry, or tracking SDK
- contact any external service, API, font CDN, or image host
- log, store, or transmit your data to DanBi Studio or any third party

In short: the data you bind never leaves your browser through this visual.

## 2. Data Sharing

DanBi Studio does not sell, rent, or share your data with any third party.

Microsoft AppSource may collect aggregate licensing and usage telemetry about how the visual is downloaded and instantiated. That data flow is between you (or your organization) and Microsoft, governed by [Microsoft's privacy statement](https://privacy.microsoft.com/privacystatement), and is outside the scope of this policy.

## 3. Cookies and Local Storage

Beeswarm Chart does not set cookies and does not use browser localStorage or sessionStorage.

The visual does use Power BI's `persistProperties` API to save the following settings inside your Power BI report (.pbix) file:

- format-pane property values you configure (axis orientation, scaling, reference line, colors, sizing, and other layout settings)
- the legend slot index map — a small JSON object that maps each legend group name to a stable color slot, so legend colors remain consistent across renders

These values live inside the .pbix file itself, not on your device or our servers, and travel with the report wherever it is opened. You can clear them at any time by removing the visual from the report or by resetting the format-pane defaults.

## 4. Your Data Rights

Because Beeswarm Chart does not collect personal data, DanBi Studio is not a "data controller" with respect to this visual under GDPR Article 4 or an equivalent role under the CCPA. There is no personal data held by us to access, rectify, port, restrict, or erase.

The data your report contains is governed by your organization's data-controller policies and Microsoft's terms — not by us.

## 5. Retention

DanBi Studio retains zero data because Beeswarm Chart collects zero data.

## 6. Security

Beeswarm Chart runs inside Power BI's sandboxed iframe, isolated from the host page and other visuals. It has no network egress (its `privileges` array is empty), so the data you bind cannot be exfiltrated through this visual. Any settings persisted via `persistProperties` are stored by Power BI itself in the .pbix file and inherit Power BI's encryption-at-rest and in-transit guarantees.

## 7. Children's Privacy

Beeswarm Chart is a business-intelligence tool intended for use within Power BI by professional, educational, and organizational users. It is not directed at children under 13, and we do not knowingly collect personal data from children.

## 8. Changes to this policy

We may update this policy as the visual evolves or as legal requirements change. The "Effective date" at the top of this document reflects the most recent version. Material changes will be noted in the visual's release notes (see the AppSource listing or our distribution page). Continued use of the visual after a change constitutes acceptance of the updated policy.

## 9. Governing Law

This policy is governed by the laws of [JURISDICTION TBD — please update], without regard to conflict-of-laws principles. Any dispute arising out of or relating to this policy or the visual will be subject to the exclusive jurisdiction of the courts located in [JURISDICTION TBD — please update].

## 10. Contact

Questions, concerns, or privacy-rights requests: **support@danbistudio.com**
Support: https://danbistudio.com
