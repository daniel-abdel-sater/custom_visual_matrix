"use strict";

import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

/**
 * Matrix subtotal switches (parent §2.10). All five must be declared or Power BI
 * emits no subtotal / grand-total nodes. Hidden: the visual always keeps them on.
 */
class SubTotalsCard extends formattingSettings.SimpleCard {
    rowSubtotals = new formattingSettings.ToggleSwitch({ name: "rowSubtotals", displayName: "Row subtotals", value: true });
    perRowLevel = new formattingSettings.ToggleSwitch({ name: "perRowLevel", displayName: "Per row level", value: false });
    columnSubtotals = new formattingSettings.ToggleSwitch({ name: "columnSubtotals", displayName: "Column subtotals", value: true });
    perColumnLevel = new formattingSettings.ToggleSwitch({ name: "perColumnLevel", displayName: "Per column level", value: false });
    levelSubtotalEnabled = new formattingSettings.ToggleSwitch({ name: "levelSubtotalEnabled", displayName: "Level subtotal", value: true });

    name = "subTotals";
    displayName = "Subtotals";
    visible = false;
    slices = [this.rowSubtotals, this.perRowLevel, this.columnSubtotals, this.perColumnLevel, this.levelSubtotalEnabled];
}

export class VisualSettings extends formattingSettings.Model {
    subTotals = new SubTotalsCard();
    cards = [this.subTotals];
}
