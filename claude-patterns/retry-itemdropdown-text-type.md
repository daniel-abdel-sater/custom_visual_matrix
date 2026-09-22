## 11.0c populateFormattingSettingsModel Does Not Reliably Bind Text-Typed ItemDropdowns (CRITICAL)
[retry-lesson] [date: 2026-04-22]

**Context**: A format-pane `ItemDropdown` slice whose capability property is declared as `"type": { "text": true }` (the standard way to store dynamic enum selections that aren't known at build time — e.g., a "which measure" picker whose items are bound field names). `populateFormattingSettingsModel` is called each update.

**Symptom**: User picks a value in the dropdown. `dv.metadata.objects.<card>.<picker> = "val:2"` (correctly persisted). But on the next `update()` call, `s.<card>.<picker>.value` is either `undefined` or stuck on the default. Switching selections in the dropdown does nothing — the visual never responds. Adding `console.log(s.<card>.<picker>.value)` shows `undefined` right after `populateFormattingSettingsModel` runs, even though `dv.metadata.objects.<card>.<picker>` contains the correct string.

**Root cause**: `populateFormattingSettingsModel` (formattingSettingsService, `powerbi-visuals-utils-formattingmodel` 6.x) reliably binds primitive-typed slices (`ToggleSwitch` → bool, `NumUpDown` → number, `ColorPicker` → `{value:string}`) but has a gap for `ItemDropdown` whose capability is stored as `text`. The service expects an `enumeration` capability type, which doesn't fit dynamic item lists. It silently does not populate the slice's `.value` field.

**Solution**: skip the formattingSettings API for dynamic text dropdowns. Read the persisted value directly from `dv.metadata.objects`:

```typescript
private configureCard(dv: DataView): void {
  // Build the dropdown items from runtime data (e.g. bound measure names)
  const items = this.buildItemsFromData();
  card.picker.items = items;

  // Read the persisted selection DIRECTLY — don't trust s.card.picker.value
  const metaPicker = (dv?.metadata?.objects as any)?.card?.picker;
  const persisted = typeof metaPicker === "string" ? metaPicker : "";
  const selected  = items.find(i => i.value === persisted)?.value
                 ?? items[0]?.value
                 ?? "";

  // Write back into the slice so the format pane reflects the resolved selection
  card.picker.value = { value: selected, displayName: items.find(i => i.value === selected)?.displayName ?? "" };
}
```

**Alternative that also works**: subscribe to picker changes via a `persistProperties` hook in the dropdown's `onChange`, but that requires a round-trip through PBI and has the same staleness problem if you read from `formattingSettings` after.

**Applies to**:
- Dynamic "which measure / which field" dropdowns whose items come from bound data roles
- Severity/status dropdowns whose values come from observed data (when not using the §3.5 indexed slot pattern)
- Any `ItemDropdown` where the capability is `text` (not `enumeration`)

**Does NOT apply to**: STATIC dropdowns — those whose items are fixed at build time, whether declared as `enumeration` in capabilities.json OR as a fixed `items` array in settings.ts. The formattingSettings service binds static dropdowns correctly for both live changes and page reloads. Applying §11.0c to a static dropdown is actively harmful: the override reads stale `metadata.objects` (which lags one `update()` cycle on live format-pane changes) and overwrites the service's correctly-bound new value — causing "needs page switch" behavior. Only apply §11.0c to truly dynamic dropdowns where items are computed from runtime data (observed field names, segment labels, etc.).

**Detection signature**:
- `metaPicker` in `dv.metadata.objects` is a string like `"val:2"` (correct)
- `s.<card>.<picker>.value` is `undefined` or the default (incorrect)
- Debug log in the slice's change handler never fires, but format pane shows correct selection visually

**Impact**: unlocks dynamic dropdowns that drive per-measure / per-field UI. Without this fix, any text-typed ItemDropdown stays frozen and the user thinks the picker is broken.

**Sources**: HeatMap per-measure color picker (colorsByMeasure.measurePicker) and Binding Fields card (bindingFields.*Measure), 2026-04-09 → 2026-04-22.
