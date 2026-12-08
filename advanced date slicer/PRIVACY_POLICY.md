# Advanced Date Slicer — Privacy Policy

**Publisher:** Daniel Abdel Sater (DanBi Studio)
**Visual:** Advanced Date Slicer (Power BI custom visual)
**Effective date:** 2026-05-07
**Applies to:** the Advanced Date Slicer custom visual distributed via Microsoft AppSource and direct .pbiviz download.

DanBi Studio respects your privacy. This policy describes what the Advanced Date Slicer visual does and does not do with the data it sees while running inside Power BI. It covers only this visual; it does not cover Power BI itself, your organization's data sources, or any other software you use alongside it.

## 1. How Advanced Date Slicer handles your data

The visual runs entirely inside the Power BI sandbox iframe on your device. It reads the Date column you bind plus four optional fields (Default Selection, Week Start and Custom Label accept a column or a measure; Bar Value is a measure) directly from the Power BI dataView. All processing — bucketing, histogram, range computation, label rendering — happens client-side and in memory. The visual makes zero outbound network calls: `capabilities.json` declares `"privileges": []`, so the Power BI service blocks any network egress. The only data the visual emits is the user-selected start and end date, sent to the host via Power BI's `applyJsonFilter` API so sibling visuals on the same page filter accordingly. That filter call stays inside the Power BI session — it does not reach DanBi Studio or any third party.

## 2. Data Sharing

DanBi Studio does not receive, store, or share any data from this visual. We have no servers that this visual contacts. The visual contains no telemetry, analytics, tracking pixels, third-party SDKs, or beacons. Microsoft AppSource may collect aggregate licensing and usage telemetry under Microsoft's own terms; that data flow is between you and Microsoft and is governed by Microsoft's privacy policy, not ours.

## 3. Cookies and Local Storage

The visual does not use cookies, `localStorage`, or `sessionStorage`. It does not write to your browser's storage in any form. The selected date range is recorded in your Power BI report (.pbix file) as a standard Power BI filter via the host's `applyJsonFilter` API — this is data that Power BI itself manages inside your report file, not data that the visual sends anywhere. Runtime UI overrides (active preset, granularity toggle, single-vs-range mode) live only in the JavaScript module's memory for the duration of the page view and are discarded when the report is closed or refreshed.

## 4. Your Data Rights

Because Advanced Date Slicer does not collect, transmit, or store personal data, DanBi Studio is not a "data controller" under GDPR Article 4 with respect to this visual, and there is no personal data on our side to access, rectify, port, or delete. Equivalent CCPA rights are likewise not engaged because no personal data is collected or sold. Any data the visual displays comes from your own Power BI dataset; rights against that dataset are governed by your organization's data policies and Microsoft's Power BI terms.

## 5. Retention

We retain nothing because we receive nothing. The visual itself holds parsed data only in memory while the report page is open; closing or navigating away discards it.

## 6. Security

The visual executes inside Power BI's sandbox iframe, which isolates it from other visuals, the host page, and your local machine. With `privileges: []`, the Power BI service prevents the visual from reaching any external network, eliminating exfiltration risk via the visual itself. The visual is free and has no online activation, license check, or remote configuration call — there is no server-side component to compromise.

## 7. Children's Privacy

The visual is a developer tool intended for use inside Power BI by business and analytics users. It is not directed to children under 13 and does not knowingly collect data from anyone, including children.

## 8. Changes to this policy

If this policy changes, the updated version will be published in the visual's documentation at https://danbistudio.com/advanced-date-slicer/docs and in the source repository at https://github.com/d-abs1/DateSlicer. The effective date at the top of this document indicates the current version.

## 9. Governing Law

This policy is governed by the laws of Lebanon, the publisher's place of residence. The visual itself runs wherever Power BI runs and is subject to the local laws applicable to your use of Power BI.

## 10. Contact

Questions about this policy or the visual: support@danbistudio.com (primary) or danielabdelsater@gmail.com (fallback). Documentation: https://danbistudio.com/advanced-date-slicer/docs.
