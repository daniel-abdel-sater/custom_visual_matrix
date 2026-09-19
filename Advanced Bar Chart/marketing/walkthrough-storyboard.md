# Ranked Bar Card — Walkthrough storyboard

Companion to `walkthrough.html` (open it by double-click; it autoplays and loops).

- **Format**: 16:9, 1280 × 720 design size, scaled to fit the window
- **Runtime**: **145 s (2:25)**, 14 scenes, then it loops
- **Look**: DanBI house style (dark navy stage `#020617`, slow blue / green glows, faint 40 px grid). The product itself is drawn with the real visual's tokens: card `#19212b`, bars `#5dd0f5`, good `#56c28a`, bad `#e25c5c`, accent `#4cc3f5`, average line `#f5b34b`, Segoe UI
- **Layout**: caption column on the left (eyebrow, headline, one supporting line), a mock Power BI window on the right (the card on its canvas, plus a Build / Format pane or another visual)
- **Motion**: transform and opacity only (Web Animations API). Rows re-rank with the visual's own easing, `cubic-bezier(0.2, 0.8, 0.2, 1)`, 550 ms. With *prefers-reduced-motion* every move becomes a short cross-fade
- **Narrative arc**: hook (the pain of helper DAX) → the basics (labels, Top N, badges) → the story features (Compare to, re-ranking, targets) → depth (Legend, drill down, levels) → the report context (interaction, themes, accessibility) → brand close

Sample data: Revenue by Country for 2024–2026 (from the mockups), Revenue PY = previous year, Revenue target = PY × 1.05 (the USER_GUIDE sample model), and a Channel › Store hierarchy for the drill-down scenes.

---

## Scenes

### 01 · Hook: two fields, one ranked card — 12.0 s (0:00–0:12)

- **On screen**: a DAX editor with four helper measures (Max Revenue, Phantom Bar, Rank, % of Total). Then the Ranked Bar Card's own landing page ("Add two fields to get a ranked, sorted card") and the Build pane.
- **Caption**: *Power BI custom visual* / **Two fields. A ranked card.** / Drop a category and a measure. Ranking, sorting and % of total are built in: no phantom bars, no RANKX, no helper tables.
- **Voice-over**: "Ranked bar charts in Power BI usually mean helper measures and phantom bars. Not anymore: two fields, and the ranking is done."
- **Beats**:
  - 0.0 s: the DAX panel rises in; its lines slide in one by one
  - 1.5 s: a red strike draws through each line; the code dims
  - 2.35 s: a green "No helper DAX needed" pill pops in
  - 3.2 s: the DAX panel fades out
  - 3.5 s: the card (landing page) and the Build pane rise in
  - 4.2–5.7 s: the cursor drags **Country** into Axis; the landing checklist ticks Axis
  - 5.9–7.4 s: the cursor drags **Revenue** into Value; the checklist ticks Value
  - 7.7 s: the card renders: title, rows fade up with a 45 ms stagger, bars grow from zero, footer "Country: 10 · Total $83.0M"

### 02 · Row labels and the Detail chip — 11.5 s (0:12–0:23.5)

- **On screen**: the same card; Build pane, then Format → Detail.
- **Caption**: *Row labels* / **Every row tells the whole story.** / Value, % of total and a Detail chip that shows any measure, with 37 sign-indicator styles, animated ones included.
- **Voice-over**: "Each row shows the value, its share of the total, and a Detail chip for any measure you like."
- **Beats**:
  - 0.6–2.1 s: drag **Growth vs PY** into Detail; the ▲ / ▼ chips slide in row by row, green and red
  - 2.6 s: a spotlight frames the value column, labelled "Value"
  - 3.5 s: the spotlight moves to "% of total"; 4.4 s: to "Detail: any measure"
  - 5.4 s: spotlight out; 5.6 s: the pane switches to Format → Detail
  - 6.6–10.35 s: Sign indicator steps through Chevrons, Arrows, Circle, Solid Arrow (anim), Trend Arrow (anim), Glow Trend (anim), one every 0.75 s; the chips re-render live and a counter reads "N of 37 styles"

### 03 · Top N, "Other" and Show all — 10.0 s (0:23.5–0:33.5)

- **On screen**: the card; Format → Category.
- **Caption**: *Top N* / **Lead with the leaders.** / Show the top N, fold the rest into an "Other" bar, and let readers expand the list in place.
- **Voice-over**: "Keep the focus on the top five, fold the rest into Other, and let readers open the full list when they want it."
- **Beats**:
  - 1.35 s: Top N 0 → 5. Rows 6–10 fade out, the top 5 slide to spread over the card, "Show all 10 ↓" fades in
  - 3.15 s: "Other" bar on. "Other (5)" joins the list in the Other grey
  - 5.15 s: the cursor clicks **Show all 10 ↓**. All ten rows slide back in, the link becomes "Show top 5 ↑"
  - 7.6 s: click **Show top 5 ↑**: back to the top 5 + Other

### 04 · Rank badge styles — 10.5 s (0:33.5–0:44)

- **On screen**: top 5 + Other; Format → Category with the Rank style dropdown open.
- **Caption**: *Rank badges* / **Make the podium obvious.** / 11 badge styles, from numbers and pills to medals, trophies, crowns and flames. Icon styles decorate the top 3.
- **Voice-over**: "Pick a badge that fits the report: plain numbers, pills, medals, trophies, crowns and more."
- **Beats**:
  - 1.2 s: the dropdown opens (11 items)
  - 1.6–7.7 s: the highlight walks Number → Pill #1 → Circled ① → Solid ❶ → Medals → Trophy → Crowns → Stars → Ribbons → Flames, one every 0.68 s; each time the badges pop in with a slight overshoot
  - 8.5 s: settles on **Medals**; 9.25 s: dropdown closes

### 05 · Compare to any measure — 11.0 s (0:44–0:55)

- **On screen**: all ten countries with medals; Build pane with Detail empty.
- **Caption**: *Compare to* / **See who moved up.** / Compare with any measure: last year, budget or forecast. Get rank movement, an outline at the compared value and the % change.
- **Voice-over**: "Add last year, a budget or a forecast to Compare to. You instantly see who climbed, who slipped, and by how much."
- **Beats**:
  - 0.6–2.1 s: drag **Revenue PY** into Compare to; dashed outlines fade in on every track at last year's value
  - 2.8 s: rank movement chips pop in next to the labels: France ▲1, Germany ▲1, United Kingdom ▼2, Brazil ▼1, United States =
  - 3.6 s: the Detail chips fill in with the % change (Detail is empty, so Compare to fills it)
  - 4.7–5.55 s: the cursor hovers United Kingdom; the tooltip lists Revenue PY $9.00M (−12.2 %) and "Rank by Revenue PY #2 → #4"

### 06 · Animated re-ranking — 10.0 s (0:55–1:05)

- **On screen**: the card with medals and growth chips; a Year slicer (2024 / 2025 / 2026) and Format → Card → Animate changes (on).
- **Caption**: *Animated re-ranking* / **Watch the ranking move.** / Change a slicer and every bar slides to its new rank. Bars grow in on load, too.
- **Voice-over**: "Switch the year and watch the leaderboard reshuffle: every bar slides to its new rank."
- **Beats** (each click: slicer highlight slides, rows move 550 ms, bars resize, values cross-fade, medals re-assign):
  - 1.45 s: **2024**: the UK jumps to #2, France drops to #4
  - 4.25 s: **2025**: France passes Germany
  - 7.05 s: **2026**: France to #2, the UK falls to #4

### 07 · Target ticks and the average line — 9.0 s (1:05–1:14)

- **On screen**: the card with growth chips; Build pane, then Format → Bars and Target marker.
- **Caption**: *Target and average* / **See who beat the plan.** / A tick at each bar's target, a dashed line at the average of the bars shown, and the gap to target in the tooltip.
- **Voice-over**: "Bind a target and every bar gets a tick. Turn on the average line to see who is above the pack."
- **Beats**:
  - 0.6–2.1 s: drag **Revenue target** into Target; white ticks spring up on every track
  - 2.8 s: Format tab; 3.85 s: Average line on. The amber dashed line draws top-down, labelled "Avg $8.3M"
  - 5.8 s: hover France: tooltip "Revenue target $8.93M (+7.6 % vs target)"

### 08 · Legend: stacked and 100 % stacked — 11.0 s (1:14–1:25)

- **On screen**: the card; Build pane, then Format → Legend and Bars.
- **Caption**: *Legend* / **Split every bar.** / Stacked or 100 % stacked segments. Settings that no longer apply grey out and tell you why.
- **Voice-over**: "Add a Legend to split each bar by channel, stacked or 100 %. Anything that stops making sense is greyed out, with the reason."
- **Beats**:
  - 0.6–2.1 s: drag **Channel** into Legend; the bars cross-fade into Store / Online / Reseller / Catalog segments and the legend appears under the title
  - 3.95 s: Stack mode → 100 % stacked. Every bar stretches to full width; Average line greys out
  - 6.2 s: hover the greyed **Gradient**: "Remove Legend to enable the feature."
  - 8.7 s: hover the greyed **Average line**: "Switch Legend → Stack mode to Stacked to enable the feature."

### 09 · Drill down: Grouped or Flat — 12.0 s (1:25–1:37)

- **On screen**: "Revenue by Channel and Store" at channel level (Online, Store, Reseller), Power BI's drill buttons above it, Axis = Channel + StoreName.
- **Caption**: *Drill down* / **Drill down like a matrix.** / Expand Channel › Store. Grouped keeps a bar for every parent with its children ranked beneath it; Flat ranks the lowest level with path labels.
- **Voice-over**: "Drill into a hierarchy. Grouped reads like a matrix: every channel keeps its own bar, with its stores ranked underneath. Or go flat and rank every store together."
- **Beats**:
  - 1.5 s: hover **Expand all down one level** (tooltip); 2.3 s: click. The channel rows slide apart, their stores fade in indented and numbered 1, 2, 3 within each channel; "Drill up" becomes available
  - 4.2 s: Format → Category
  - 5.4 s: Hierarchy display → **Flat**. Channel rows fade out, the seven stores slide into one ranking with path labels ("Online › Europe Online"); Indent per level greys out
  - 8.7 s: back to **Grouped**

### 10 · Levels, Row gap and Group gap — 10.0 s (1:37–1:47)

- **On screen**: the grouped card (Row spacing Fixed + scroll); Format → Levels and Bars.
- **Caption**: *Levels and spacing* / **Tune every level.** / Show or hide each level's bar and labels. Row gap spaces the rows in a group; Group gap separates the groups.
- **Voice-over**: "Each level has its own switches for the bar and labels, and two gaps control the rhythm: rows within a group, and space between groups."
- **Beats**:
  - 1.3 s: Level 1 · Channel → Bar off. Channel rows become header-style rows and everything slides up
  - 3.0 s: Level 2 · StoreName → Percent label off
  - 4.5 s: Level 1 bar back on
  - 6.1 s: Row gap slider 10 → 3: rows tighten inside each group
  - 8.0 s: Group gap slider 12 → 32: the groups separate

### 11 · Cross-filtering, drillthrough, tooltips — 15.0 s (1:47–2:02)

- **On screen**: the card and a second visual, "Segment" (Consumer / Corporate / Home office).
- **Caption**: *Interaction* / **Filters both ways.** / Click a bar to filter the report, let other visuals highlight this one, right-click to drill through and hover for rich tooltips.
- **Voice-over**: "It works like a native visual. Other visuals highlight it, it filters them back, and right-click takes you straight to a drillthrough page."
- **Beats**:
  - 1.4 s: click **Corporate** in Segment. Every bar fades to a ghost and the Corporate share grows back in full colour
  - 3.4 s: click again: highlight cleared
  - 4.95 s: click **France**. The other rows dim; Segment shows France's share of each segment ("$4.6M of $42.6M")
  - 6.7 s: right-click France: Drill through ›, Include, Exclude, Copy ›
  - 7.9 s: submenu "Country details"; 9.2 s: click. Toast: "Drill through → Country details, filtered to Country = France"
  - 11.5 s: click France again to clear the selection
  - 12.7 s: hover Germany: tooltip with Revenue, % of total, Growth vs PY, Orders and Margin %

### 12 · Themes, Gradient and Glow — 10.0 s (2:02–2:12)

- **On screen**: the card with medals and growth chips; Format → Card and Bars.
- **Caption**: *Themes and styles* / **At home in any report.** / Dark, Light or Transparent cards, with Gradient and Glow bar styles.
- **Voice-over**: "Dark, light, or transparent over your own background, with gradient and glow when you want a little more shine."
- **Beats** (each change is a 480 ms cross-fade):
  - 1.2 s: Theme → **Light** (the report page turns light too)
  - 2.9 s: → **Transparent**, over a colourful report background
  - 4.6 s: back to **Dark**
  - 6.15 s: **Gradient** on: bars fade in from their start
  - 7.9 s: **Glow** on: a soft halo in each bar's colour

### 13 · Keyboard, high contrast, scale — 9.0 s (2:12–2:21)

- **On screen**: the card with rank numbers; a Keyboard panel with keycaps; a "Scale" tile with a long list scrolling.
- **Caption**: *Accessibility and scale* / **Built for every reader.** / Keyboard navigation, automatic high contrast, and up to 10,000 categories in one card.
- **Voice-over**: "Fully keyboard-navigable, high contrast out of the box, and it handles up to ten thousand categories."
- **Beats**:
  - 0.6 s: **Tab**: a cyan focus ring lands on the first bar
  - 1.3 s / 1.9 s: **↓ ↓**: the ring slides down two rows
  - 2.5 s: **Enter**: that row is selected, the rest dim
  - 3.3 s: **Esc**: selection cleared
  - 4.2 s: the card cross-fades to Windows high contrast (black, white, outlined tracks)
  - 4.7–6.0 s: the Scale counter runs 0 → 10,000 (ease-out), then gives a small pulse
  - 7.6 s: back to the normal theme

### 14 · Close — 4.0 s (2:21–2:25)

- **On screen**: the Power BI window and caption fade away; brand end card centred on the stage.
- **Text**: **Ranked Bar Card** / Free for Power BI · every feature included / danbistudio.com
- **Voice-over**: "Ranked Bar Card. Free, every feature included. Find it at danbistudio.com."
- **Beats** (danbistudio §14 popIn):
  - 0.0 s: a soft cyan bloom opens behind the centre
  - 0.05 s: the white icon card punches in from scale 0 with a −18° twist and a slight overshoot
  - 0.22 s: the name slams up from below; 0.55 s: the subtitle drifts in
  - 0.62 s: a shimmer sweeps across the icon card
  - 0.78 s: the accent line draws out from the centre; 0.9 s: the URL fades up
  - 4.0 s: the window fades back in and the loop restarts at scene 01

---

## Controls (hidden with H)

| Key | Action |
|---|---|
| Space | Play / pause (pauses the scene clock and every running animation) |
| ← / → | Previous / next scene (wraps around; jumping always plays) |
| R | Restart from scene 01 |
| H | Hide / show the controls and the mouse pointer |
| Esc | Close the scene list |

The **Scenes** button lists every scene with its duration; click one to jump to it. The thin segmented bar under the stage shows the progress of the whole walkthrough, one segment per scene.

## Recording tips

1. **Browser**: open `walkthrough.html` in Chrome or Edge, press **F11** for full screen and keep the page zoom at 100 %. The stage scales to fit: a 1920 × 1080 screen gives a crisp 1.5× render.
2. **Animation effects must be on**: Windows → Settings → Accessibility → Visual effects → *Animation effects* **On**. When it is off, the browser reports *prefers-reduced-motion* and the walkthrough switches to plain cross-fades.
3. **OBS**: canvas and output 1920 × 1080, 60 fps. Use *Window Capture* (Chrome/Edge, *Windows 10 (1903 and up)* method) or *Display Capture*. Hardware encoder (NVENC / AMF / QSV), CQP 18–20 or 12–20 Mbps.
4. **Clean take**: press **R** to restart, then **H** to hide the controls and the pointer, start recording, and stop after 2:25 (or keep rolling and trim at the loop point, when the end card fades back into scene 01).
5. **Short cuts**: each scene stands on its own, so you can record single scenes for social clips (→ to jump, R to restart). Scenes 01, 05, 06 and 09 make the strongest 10–15 s teasers.
6. **Voice-over**: the lines above are timed to fit each scene at a calm pace (about 2.3 words per second). Record them separately and lay them under the video; the on-screen captions already carry the message without audio.
