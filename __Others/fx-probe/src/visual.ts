"use strict";
import "core-js/stable";
import "./../style/visual.less";
import powerbi from "powerbi-visuals-api";
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions      = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual                  = powerbi.extensibility.visual.IVisual;
import IVisualHost              = powerbi.extensibility.visual.IVisualHost;
import DataView                 = powerbi.DataView;
import { formattingSettings, FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { dataViewWildcard } from "powerbi-visuals-utils-dataviewutils";
import Card  = formattingSettings.SimpleCard;
import Model = formattingSettings.Model;

/** FX Probe v2 \u2014 per-measure altConstantSelector pattern.
 *  In getFormattingModel(), we iterate `dv.categorical.values` and emit one Container
 *  per bound measure. Each Container has a ColorPicker with:
 *    - selector: dataViewWildcard (wildcard for per-data-point storage)
 *    - altConstantSelector: withMeasure(measureId).getSelector()  <-- KEY: measure scope
 *    - instanceKind: ConstantOrRule  (makes the FX lightning-bolt appear)
 *
 *  Test: bind 1 Category + 2 Values measures, set FX rules on each picker.
 *  Read console to see if per-row output lands anywhere.
 *
 *  If per-row colors appear at metadata.columns[].relatedObjects.fx or
 *  categories[0].objects[i] or values[k].objects[i] \u2192 per-measure FX works.
 *  If all null \u2192 PBI's FX resolver cannot scope per-measure on categorical. */
class FxCard extends Card {
  // Dummy slice so PBI renders the card header. Real content lives in Container.
  // (Empty-slices card is sometimes hidden by PBI.)
  placeholder = new formattingSettings.ReadOnlyText({
    name: "placeholder",
    displayName: "Per-measure FX pickers appear below",
    value: ""
  });
  slices = [this.placeholder];
  container: formattingSettings.Container = (() => {
    const c = new formattingSettings.Container({ containerItems: [] } as formattingSettings.Container);
    c.displayName = "Apply per measure";
    c.isEditable = false;
    return c;
  })();
  name = "fx";
  displayName = "FX Probe";
}

class FxSettings extends Model {
  fx = new FxCard();
  cards = [this.fx];
}

export class Visual implements IVisual {
  private host: IVisualHost;
  private root: HTMLElement;
  private formattingSettings: FxSettings = new FxSettings();
  private formattingSettingsService: FormattingSettingsService;

  constructor(options?: VisualConstructorOptions){
    if(!options) throw new Error("fx-probe: missing VisualConstructorOptions");
    this.host = options.host;
    this.root = document.createElement("div");
    this.root.className = "fx-probe";
    options.element.appendChild(this.root);
    this.formattingSettingsService = new FormattingSettingsService();
  }

  public getFormattingModel() {
    return this.formattingSettingsService.buildFormattingModel(this.formattingSettings);
  }

  public update(options: VisualUpdateOptions): void {
    const dv: DataView | undefined = options.dataViews?.[0];
    if(!dv){ this.root.innerHTML = "<h2>no data</h2>"; return; }

    // Re-populate model on every update \u2014 standard pattern.
    this.formattingSettings = this.formattingSettingsService
      .populateFormattingSettingsModel(FxSettings, dv);

    // Dynamically rebuild per-measure ContainerItems with altConstantSelector=withMeasure(qn).
    this.rebuildFxContainer(dv);

    if(!dv.categorical){ this.root.innerHTML = "<h2>not categorical \u2014 bind 1 Category + 1-2 Values</h2>"; return; }

    const cat = dv.categorical;
    const categories = cat.categories ?? [];
    const values     = cat.values     ?? [];
    const metaCols   = (dv.metadata?.columns as any[]) ?? [];

    console.log("===================== [FX-probe v2] update =====================");
    console.log("dv.metadata.objects:", JSON.stringify(dv.metadata?.objects, null, 2));

    // Raw walker: surface any property containing "object", "fx", "rule", "related".
    const seen = new WeakSet();
    const walk = (obj: any, path: string, depth: number) => {
      if(depth > 6) return;
      if(obj === null || obj === undefined) return;
      if(typeof obj !== "object") return;
      if(seen.has(obj)) return;
      seen.add(obj);
      for(const k of Object.keys(obj)){
        const v = (obj as any)[k];
        const p = path ? `${path}.${k}` : k;
        if(/object|fx|bgFx|rule|related/i.test(k)){
          try { console.log(`[RAW] ${p} =`, JSON.stringify(v).slice(0, 400)); }
          catch { console.log(`[RAW] ${p} = <unserialisable>`); }
        }
        if(typeof v === "object") walk(v, p, depth + 1);
      }
    };
    walk(dv, "dv", 0);

    // Candidate summary
    console.log("----- CANDIDATE 1: metadata.columns[i].relatedObjects -----");
    metaCols.forEach((col: any, i: number) => {
      const rel = col?.relatedObjects;
      const hasFx = rel && Object.keys(rel).some(k => /fx|color/i.test(k));
      if(hasFx){
        console.log(`[C1] metadata.columns[${i}] displayName=${col.displayName} queryName=${col.queryName} relatedObjects=${JSON.stringify(rel)}`);
      }
    });
    console.log("----- CANDIDATE 2/3: categorical.values[k].source.objects + values[k].objects -----");
    values.forEach((v: any, k: number) => {
      if(v.source?.objects) console.log(`[C2] values[${k}].source.objects=`, JSON.stringify(v.source.objects));
      if(v.source?.relatedObjects) console.log(`[C2] values[${k}].source.relatedObjects=`, JSON.stringify(v.source.relatedObjects));
      if(v.objects && v.objects.some((o: any) => o)) console.log(`[C3] values[${k}].objects=`, JSON.stringify(v.objects));
    });
    console.log("----- CANDIDATE 4: categorical.categories[0].objects -----");
    categories.forEach((c: any, k: number) => {
      if(c.objects && c.objects.some((o: any) => o)) console.log(`[C4] categories[${k}].objects=`, JSON.stringify(c.objects));
      if(c.source?.objects) console.log(`[C4] categories[${k}].source.objects=`, JSON.stringify(c.source.objects));
    });

    this.root.innerHTML = `<h2>FX Probe v2 \u2014 per-measure altConstantSelector</h2>
      <div>bound categories: ${categories.length}</div>
      <div>bound values:     ${values.length}</div>
      <div>category rows:    ${categories[0]?.values?.length ?? 0}</div>
      <div>Open DevTools console for the full dump.</div>
      <h3>dv.metadata.objects</h3>
      <pre>${this.esc(JSON.stringify(dv.metadata?.objects, null, 2))}</pre>`;
  }

  /** Rebuild the FX card's Container with ONE ContainerItem per bound measure.
   *  Each item's ColorPicker has altConstantSelector = withMeasure(qn).getSelector(),
   *  scoping rule evaluation to that specific measure.
   *  This mirrors MultiGaugeVisual's per-category Container pattern but re-targeted
   *  to measures \u2014 the central experiment. */
  private rebuildFxContainer(dv: DataView | undefined): void {
    const card: any = this.formattingSettings.fx;
    const values = dv?.categorical?.values ?? [];
    const items: formattingSettings.ContainerItem[] = [];

    // Also emit an "All" wildcard item first (MultiGaugeVisual pattern line 742).
    // PBI treats position 0 as the wildcard sink.
    items.push(this.makeFxMeasureItem("All (wildcard)", "#3b82f6"));

    values.forEach((v: any, k: number) => {
      const qn = v?.source?.queryName as string;
      if(!qn) return;
      // Build a selection identity scoped to this measure.
      const sidBuilder: any = this.host.createSelectionIdBuilder();
      if(typeof sidBuilder.withMeasure === "function"){
        const sid = sidBuilder.withMeasure(qn).createSelectionId();
        const selector = (sid as any).getSelector?.();
        const label = `M${k} \u2014 ${v?.source?.displayName ?? qn}`;
        const existing = (v.source?.objects as any)?.fx?.m_bgFx?.solid?.color ?? "#ef4444";
        items.push(this.makeFxMeasureItem(label, existing, selector));
      } else {
        console.warn("[FX-probe] withMeasure not available on createSelectionIdBuilder \u2014 cannot scope per measure");
      }
    });

    card.container.containerItems = items;
    // Dedicated slices stay empty \u2014 Container holds everything.
    card.slices = [];
  }

  private makeFxMeasureItem(
    displayName: string,
    color: string,
    altConstantSelector?: powerbi.data.Selector
  ): formattingSettings.ContainerItem {
    const item: any = new formattingSettings.ContainerItem();
    item.displayName = displayName;
    item.slices = [new formattingSettings.ColorPicker({
      name: "m_bgFx",
      displayName: "Color",
      value: { value: color },
      selector: dataViewWildcard.createDataViewWildcardSelector(
        dataViewWildcard.DataViewWildcardMatchingOption.InstancesAndTotals
      ),
      altConstantSelector: altConstantSelector,
      instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule
    } as any)];
    return item;
  }

  public destroy(): void {}

  private esc(s: string): string {
    const d = document.createElement("div");
    d.textContent = s;
    return d.innerHTML;
  }
}
