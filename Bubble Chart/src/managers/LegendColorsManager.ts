import powerbi from "powerbi-visuals-api";
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import IColorPalette = powerbi.extensibility.IColorPalette;

import { VisualSettings, LegendColorsCard } from "../formattingSettings";
import { DEBUG } from "../debug";

const SLOT_COUNT = 20;

/** Module-level state — survives populateFormattingSettingsModel recreating the settings object. */
const _state = {
    indexMap: {} as Record<string, number>,   // legendValue -> slotIdx (0..SLOT_COUNT-1)
    loaded: false
};

export interface LegendColorsResult {
    /** legendValue -> hex color (effective: user-set slot color OR palette default) */
    colorByLegend: Map<string, string>;
    /** legendValue -> slot index */
    slotByLegend: Map<string, number>;
}

export class LegendColorsManager {
    /**
     * Per-update entry point.
     *  - Loads indexMap from persisted state (only on first call)
     *  - Assigns next free slot to any new legend value
     *  - Persists indexMap if it changed
     *  - Configures the LegendColorsCard slices: visibility, displayName, fallback color
     *  - Returns the effective color map for the renderer
     *
     * Per parent §P29: pass {name, slotIdx} tuples to UI reveal — never iterate positionally.
     */
    static configure(
        legendValues: string[],
        settings: VisualSettings,
        host: IVisualHost,
        persistedMetadata: any   // dv.metadata.objects?.legendColors ?? {}
    ): LegendColorsResult {
        const card = settings.legendColors;
        const palette = host.colorPalette;

        // 1. Initial load: parse persisted indexMap from settings (populateFormattingSettingsModel populated it)
        if (!_state.loaded) {
            try {
                const raw = card.indexMap.value ?? "{}";
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === "object") {
                    _state.indexMap = parsed;
                }
            } catch (_) {
                _state.indexMap = {};
            }
            _state.loaded = true;
        }

        // 2. Find used slot indices and assign new ones
        const usedSlots = new Set<number>(Object.values(_state.indexMap));
        let mapChanged = false;
        for (const lv of legendValues) {
            if (_state.indexMap[lv] === undefined) {
                // assign next free slot
                let slot = -1;
                for (let i = 0; i < SLOT_COUNT; i++) {
                    if (!usedSlots.has(i)) { slot = i; break; }
                }
                if (slot < 0) { if (DEBUG) console.warn(`[BubbleAxis] LegendColors: out of slots (max ${SLOT_COUNT}) — "${lv}" will use palette default`); continue; }
                _state.indexMap[lv] = slot;
                usedSlots.add(slot);
                mapChanged = true;
            }
        }

        // 3. Persist indexMap if it changed (kept under the same legendColors object)
        if (mapChanged) {
            const json = JSON.stringify(_state.indexMap);
            card.indexMap.value = json;   // keep settings in sync
            host.persistProperties({
                merge: [{
                    objectName: "legendColors",
                    properties: { indexMap: json },
                    selector: undefined
                }]
            });
            if (DEBUG) { try { console.log(`[BubbleAxis] LegendColors: persisted indexMap=${json}`); } catch (_) { /* noop */ } }
        }

        // 4. Build the assignment list — {name, slotIdx} tuples (parent §P29)
        const assignments = legendValues
            .filter(lv => _state.indexMap[lv] !== undefined)
            .map(lv => ({ name: lv, slotIdx: _state.indexMap[lv] }));

        // 5. Configure slices: hide all, then reveal active slots with the right name + color
        for (const slot of card.allSlots) (slot as any).visible = false;
        const colorByLegend = new Map<string, string>();
        const slotByLegend = new Map<string, number>();

        if (DEBUG) { try { console.log(`[BubbleAxis] LegendColors: persistedMetadata=`, persistedMetadata ? JSON.parse(JSON.stringify(persistedMetadata)) : null); } catch (_) { /* noop */ } }

        for (const { name, slotIdx } of assignments) {
            const slot = card.allSlots[slotIdx];
            if (!slot) continue;
            (slot as any).visible = true;
            (slot as any).displayName = name;

            // Detect "user has explicitly set this slot" by checking metadata.objects directly.
            // If yes, the slice's .value.value (set by populateFormattingSettingsModel) is authoritative.
            // If no, fall back to the PBI palette default for this legend value.
            const persistedRaw = persistedMetadata?.[`s${slotIdx}`];
            const isPersisted = persistedRaw != null;

            let effective: string;
            if (isPersisted) {
                // Try multiple shape paths for resilience across PBI versions.
                effective =
                    (persistedRaw?.solid?.color)        // legacy fill shape
                    ?? (slot.value?.value)              // modern formattingsettings (set by populate)
                    ?? (typeof persistedRaw === "string" ? persistedRaw : null)
                    ?? "#888888";
                // Make sure the slice mirrors what we resolved (so format pane stays in sync).
                slot.value = { value: effective };
            } else {
                effective = palette.getColor(name)?.value ?? "#888888";
                slot.value = { value: effective };
            }
            colorByLegend.set(name, effective);
            slotByLegend.set(name, slotIdx);
            if (DEBUG) { try { console.log(`[BubbleAxis] LegendColors: slot ${slotIdx} "${name}" persisted=${isPersisted} effective=${effective} (raw=${JSON.stringify(persistedRaw)})`); } catch (_) { /* noop */ } }
        }

        if (DEBUG) { try { console.log(`[BubbleAxis] LegendColors: configured ${assignments.length} slots`, Object.fromEntries(colorByLegend)); } catch (_) { /* noop */ } }

        return { colorByLegend, slotByLegend };
    }

    /** Reset module state — only useful for tests. */
    static _resetForTests(): void {
        _state.indexMap = {};
        _state.loaded = false;
    }
}
