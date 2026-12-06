/** Dropdown items, shared by settings.ts and checked against capabilities.json by the tests. */
export interface EnumItem { value: string; displayName: string; }

const ALIGN: EnumItem[] = [
    { value: "start", displayName: "Start" }, { value: "middle", displayName: "Middle" }, { value: "end", displayName: "End" }
];

export const ENUMS: Record<string, EnumItem[]> = {
    "theme.mode": [
        { value: "transparent", displayName: "Transparent" }, { value: "dark", displayName: "Dark" }, { value: "light", displayName: "Light" }
    ],
    "chart.chartType": [
        { value: "donut", displayName: "Donut" }, { value: "bar", displayName: "Stacked bar" }, { value: "waffle", displayName: "Waffle" }
    ],
    "chart.barOrientation": [{ value: "horizontal", displayName: "Horizontal" }, { value: "vertical", displayName: "Vertical" }],
    "chart.donutAlignment": ALIGN, "chart.barAlignment": ALIGN, "chart.waffleAlignment": ALIGN,
    "indicator.valueMode": [{ value: "total", displayName: "Total" }, { value: "selection", displayName: "Selection" }],
    "legendTable.position": [
        { value: "right", displayName: "Right" }, { value: "left", displayName: "Left" },
        { value: "top", displayName: "Top" }, { value: "bottom", displayName: "Bottom" }
    ],
    "legendTable.donutAlignment": ALIGN, "legendTable.barAlignment": ALIGN, "legendTable.waffleAlignment": ALIGN,
    "legendTable.valueMode": [{ value: "column", displayName: "Column" }, { value: "inline", displayName: "Inline" }],
    "legendTable.sort": [
        { value: "valueDesc", displayName: "Value (high to low)" }, { value: "valueAsc", displayName: "Value (low to high)" },
        { value: "dataOrder", displayName: "Data order" }
    ],
    "waffle.fillDirection": [
        { value: "rows", displayName: "Row by row" }, { value: "columns", displayName: "Column by column" },
        { value: "snake", displayName: "Snake (alternating rows)" }
    ],
    "waffle.startCorner": [{ value: "topLeft", displayName: "Top left" }, { value: "bottomLeft", displayName: "Bottom left" }]
};
