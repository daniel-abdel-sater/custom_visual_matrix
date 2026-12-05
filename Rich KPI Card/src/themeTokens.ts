export interface Theme {
    bg: string;
    card: string;
    widget: string;
    border: string;
    borderHard: string;
    text1: string;
    text2: string;
    text3: string;
    text4: string;
    text5: string;
    blue: string;
    blueLight: string;
    blueDim: string;
    red: string;
    redBg: string;
    redBorder: string;
    yellow: string;
    yellowBg: string;
    green: string;
    greenBg: string;
    orange: string;
    purple: string;
}

export const DARK: Theme = {
    bg:          "#0f1117",
    card:        "#161b26",
    widget:      "#1c2333",
    border:      "#1e2535",
    borderHard:  "#253050",
    text1:       "#f1f5f9",
    text2:       "#e2e8f0",
    text3:       "#c8d3e8",
    text4:       "#94a3b8",
    text5:       "#6b7a99",
    blue:        "#3b82f6",
    blueLight:   "#60a5fa",
    blueDim:     "rgba(59,130,246,0.10)",
    red:         "#ef4444",
    redBg:       "rgba(239,68,68,0.09)",
    redBorder:   "rgba(239,68,68,0.20)",
    yellow:      "#eab308",
    yellowBg:    "rgba(234,179,8,0.07)",
    green:       "#4ade80",
    greenBg:     "rgba(74,222,128,0.09)",
    orange:      "#f97316",
    purple:      "#a78bfa",
};

export const LIGHT: Theme = {
    bg:          "#f1f5f9",
    card:        "#ffffff",
    widget:      "#f8fafc",
    border:      "#e8ecf0",
    borderHard:  "#cbd5e1",
    text1:       "#111827",
    text2:       "#1e293b",
    text3:       "#475569",
    text4:       "#64748b",
    text5:       "#94a3b8",
    blue:        "#3b82f6",
    blueLight:   "#2563eb",
    blueDim:     "rgba(59,130,246,0.06)",
    red:         "#ef4444",
    redBg:       "rgba(254,242,242,0.6)",
    redBorder:   "#fecaca",
    yellow:      "#eab308",
    yellowBg:    "rgba(255,251,235,0.6)",
    green:       "#22c55e",
    greenBg:     "rgba(34,197,94,0.08)",
    orange:      "#f97316",
    purple:      "#8b5cf6",
};

export function resolveTheme(mode: string, hostBgColor?: string): Theme {
    if (mode === "dark" || mode === "transparent") return DARK;  // transparent: dark-page text tokens, no card fill
    if (mode === "light") return LIGHT;
    // Auto: detect from host background luminosity
    if (hostBgColor) {
        const hex = hostBgColor.replace("#", "");
        if (hex.length >= 6) {
            const r = parseInt(hex.substring(0, 2), 16);
            const g = parseInt(hex.substring(2, 4), 16);
            const b = parseInt(hex.substring(4, 6), 16);
            const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
            return lum < 0.5 ? DARK : LIGHT;
        }
    }
    return DARK;
}
