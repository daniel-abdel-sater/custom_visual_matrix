/* Design tokens (spec §3). One palette; Mode swaps neutrals for dark / transparent. Sizes and spacing never change. */

export type StatusRole = "positive" | "warning" | "negative" | "neutral" | "notDefined";
export type ColorRole = "primary" | "dv1" | "dv2" | "dv3" | "dv4" | "dv5" | StatusRole;

export interface StatusSet { solid: string; tint: string; text: string; }

export type Mode = "light" | "dark" | "transparent";

export interface Theme {
    mode: Mode;
    /** Card / table body background: surface, or "transparent" in transparent mode. */
    card: string;
    /** UI chrome colour (links, actions, eyebrow, selection, focus): near-black in Light, white in Dark / Transparent. */
    primary: string;
    primaryHover: string;
    teal: string;
    /** Column header row: background + text. */
    hdrBg: string;
    hdrFg: string;
    ink: string;
    text: string;
    muted: string;
    lineStrong: string;
    border: string;
    gridline: string;
    canvas: string;
    surface: string;
    onPrimary: string;
    status: Record<StatusRole, StatusSet>;
    /** Data-viz sequence: solid / tint. */
    seq: Array<{ solid: string; tint: string }>;
}

const NEUTRALS = {
    lineStrong: "#C9D6E2",
    border: "#E2ECF4",
    gridline: "#EDF2F7",
    canvas: "#F0F5FA",
    surface: "#FFFFFF",
    onPrimary: "#FFFFFF"
};

export const BASE: Theme = {
    mode: "light",
    card: "#FFFFFF",
    primary: "#14212E",
    primaryHover: "#3A4A5C",
    teal: "#14212E",
    hdrBg: "#FFFFFF",
    hdrFg: "#14212E",
    ink: "#14212E",
    text: "#3A4A5C",
    muted: "#66788A",
    ...NEUTRALS,
    status: {
        positive: { solid: "#2E8B6F", tint: "#E3F2EC", text: "#2E8B6F" },
        warning: { solid: "#B07E1F", tint: "#F8EDD6", text: "#8A6216" },
        negative: { solid: "#B8504B", tint: "#F7E4E2", text: "#B8504B" },
        neutral: { solid: "#66788A", tint: "#EEF1F5", text: "#66788A" },
        notDefined: { solid: "#C9D6E2", tint: "#F0F5FA", text: "#66788A" }
    },
    seq: [
        { solid: "#1C75B5", tint: "#A4C8E1" },
        { solid: "#005E8F", tint: "#99BFD2" },
        { solid: "#2196A1", tint: "#A6D5D9" },
        { solid: "#57338F", tint: "#BCADD2" },
        { solid: "#B50069", tint: "#E199C3" }
    ]
};

export const STATUS_ROLES: StatusRole[] = ["positive", "warning", "negative", "neutral", "notDefined"];
export const COLOR_ROLES: ColorRole[] = ["primary", "dv1", "dv2", "dv3", "dv4", "dv5", ...STATUS_ROLES];

export interface ThemeOverrides { primary?: string; primaryHover?: string; teal?: string; headerBg?: string; headerFont?: string; }

/** Dark neutrals; brand colours (primary / status / data-viz solids) stay, tints are re-mixed on the dark surface. */
const DARK = {
    ink: "#E6EDF5",
    text: "#C3CFDB",
    muted: "#8A9BAD",
    lineStrong: "#3A4D62",
    border: "#263749",
    gridline: "#1E2D3D",
    canvas: "#1C2A3A",
    surface: "#131F2C",
    onPrimary: "#FFFFFF"
};

const isHex = (v?: string): v is string => !!v && /^#[0-9a-f]{6}$/i.test(v);

export function resolveTheme(o: ThemeOverrides = {}, mode: string = "light"): Theme {
    const dark = mode === "dark" || mode === "transparent";
    // Overrides stay optional; in Dark / Transparent a too-dark one is lifted so it still reads.
    const pick = (v: string | undefined, def: string): string => isHex(v) ? (dark ? readable(v) : v) : def;
    const base: Theme = dark ? {
        ...BASE, ...DARK, mode: <Mode>mode,
        card: mode === "transparent" ? "transparent" : DARK.surface,
        primary: "#FFFFFF", primaryHover: DARK.text, teal: "#FFFFFF",
        // Transparent: the sticky header stays opaque (rows scroll under it), same tone as the filter row.
        hdrBg: mode === "transparent" ? DARK.canvas : DARK.surface, hdrFg: DARK.ink,
        status: <Record<StatusRole, StatusSet>>{},
        seq: BASE.seq.map(x => ({ solid: x.solid, tint: mix(x.solid, DARK.surface, 0.3) }))
    } : BASE;
    if (dark) {
        for (const r of STATUS_ROLES) base.status[r] = { solid: BASE.status[r].solid, tint: mix(BASE.status[r].solid, DARK.surface, 0.3), text: mix(BASE.status[r].solid, "#FFFFFF", 0.55) };
        base.status.notDefined = { solid: DARK.lineStrong, tint: DARK.canvas, text: DARK.muted };
    }
    const primary = pick(o.primary, base.primary);
    const hdrBg = isHex(o.headerBg) ? o.headerBg : base.hdrBg;
    return {
        ...base,
        primary,
        primaryHover: pick(o.primaryHover, base.primaryHover),
        teal: pick(o.teal, base.teal),
        onPrimary: contrastText(primary),
        hdrBg,
        hdrFg: isHex(o.headerFont) ? o.headerFont : isHex(o.headerBg) ? contrastText(hdrBg) : base.hdrFg
    };
}

/** Black-ish or white text, whichever reads on `bg`. */
export function contrastText(bg: string): string {
    return luminance(bg) > 0.4 ? "#14212E" : "#FFFFFF";
}

/** CSS variables for a header cell (root default, or one column's override). */
export function headerVars(bg: string, fg: string): Record<string, string> {
    return { "--hdrBg": bg, "--hdrFg": fg, "--hdrHover": mix(fg, bg, 0.12), "--hdrLine": rgba(fg, 0.25) };
}

/** Solid / tint / text-on-tint for a colour role in a theme. */
export function roleColors(t: Theme, role: ColorRole): StatusSet {
    const dark = t.mode !== "light";
    // Data colour role "primary" keeps the brand blue (data-viz 1); the UI chrome primary is black / white.
    const brand = t.seq[0].solid;
    if (role === "primary") return { solid: brand, tint: mix(brand, t.surface, dark ? 0.3 : 0.14), text: dark ? mix(brand, "#FFFFFF", 0.55) : brand };
    if (role.startsWith("dv")) {
        const s = t.seq[Number(role.slice(2)) - 1] ?? t.seq[0];
        if (dark) return { solid: s.solid, tint: mix(s.solid, t.surface, 0.3), text: mix(s.solid, "#FFFFFF", 0.55) };
        return { solid: s.solid, tint: mix(s.solid, "#FFFFFF", 0.16), text: s.solid };
    }
    return t.status[<StatusRole>role];
}

/** CSS custom properties for the root element. */
export function cssVars(t: Theme): Record<string, string> {
    const v: Record<string, string> = {
        "--primary": t.primary,
        "--primaryHover": t.primaryHover,
        "--teal": t.teal,
        "--ink": t.ink,
        "--text": t.text,
        "--muted": t.muted,
        "--lineStrong": t.lineStrong,
        "--border": t.border,
        "--gridline": t.gridline,
        "--canvas": t.canvas,
        "--surface": t.surface,
        "--card": t.card,
        "--onPrimary": t.onPrimary,
        "--focusRing": rgba(t.primary, 0.2),
        ...headerVars(t.hdrBg, t.hdrFg)
    };
    for (const r of STATUS_ROLES) {
        v[`--${r}`] = t.status[r].solid;
        v[`--${r}Tint`] = t.status[r].tint;
        v[`--${r}Text`] = t.status[r].text;
    }
    return v;
}

/* ---- colour maths (pure) ---- */

export function hexToRgb(hex: string): [number, number, number] | null {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex || "").trim());
    if (!m) return null;
    let h = m[1];
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function toHex(r: number, g: number, b: number): string {
    return "#" + [r, g, b].map(x => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** Mix `pct` of colour `a` into `b` (pct = 0.4 → 40% a on b). */
export function mix(a: string, b: string, pct: number): string {
    const x = hexToRgb(a), y = hexToRgb(b);
    if (!x || !y) return a;
    return toHex(x[0] * pct + y[0] * (1 - pct), x[1] * pct + y[1] * (1 - pct), x[2] * pct + y[2] * (1 - pct));
}

function luminance(hex: string): number {
    const c = hexToRgb(hex) ?? [0, 0, 0];
    const l = c.map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
    return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
}

/** Brand colours are also link / text colours: lift a too-dark one toward white until it reads 3:1 on the dark surface. */
function readable(hex: string): string {
    const bg = luminance(DARK.surface);
    for (let p = 0; p <= 0.8; p += 0.1) {
        const c = mix("#FFFFFF", hex, p);
        if ((luminance(c) + 0.05) / (bg + 0.05) >= 3) return c;
    }
    return mix("#FFFFFF", hex, 0.8);
}

export function rgba(hex: string, alpha: number): string {
    const c = hexToRgb(hex);
    return c ? `rgba(${c[0]},${c[1]},${c[2]},${alpha})` : hex;
}

/**
 * A colour Power BI returned (fx rule or constant). If it is exactly a palette token,
 * return that role so it re-themes; otherwise null (use it raw).
 */
export function roleForHex(hex: string): ColorRole | null {
    const h = (hex || "").trim().toUpperCase();
    if (!h) return null;
    const t = BASE;
    for (const r of STATUS_ROLES) {
        if (t.status[r].solid.toUpperCase() === h || t.status[r].tint.toUpperCase() === h) return r;
    }
    for (let i = 0; i < t.seq.length; i++) {
        if (t.seq[i].solid.toUpperCase() === h) return i === 0 ? "primary" : <ColorRole>`dv${i + 1}`;
    }
    return null;
}

/** Colours for an arbitrary hex: solid as given, tint 40% on white (spec §6.3). */
export function customColors(hex: string, textColor: string): StatusSet {
    return { solid: hex, tint: mix(hex, "#FFFFFF", 0.4), text: textColor };
}
