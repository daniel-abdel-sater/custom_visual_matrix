// Color scale presets \u2014 ported from MultiGaugeVisual.

function hex2rgb(h: string): [number,number,number] {
  h = h.replace('#','');
  return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)];
}
function rgb2hex(r: number,g: number,b: number): string {
  const h = (n: number)=>n.toString(16).padStart(2,'0');
  return '#'+h(r)+h(g)+h(b);
}
function mix(a: [number,number,number], b: [number,number,number], t: number): [number,number,number] {
  return [Math.round(a[0]+(b[0]-a[0])*t), Math.round(a[1]+(b[1]-a[1])*t), Math.round(a[2]+(b[2]-a[2])*t)];
}
function makeInterp(stops: string[]): (t: number)=>string {
  return (t: number)=>{
    t = Math.max(0, Math.min(1, t));
    const s = t*(stops.length-1);
    const i = Math.floor(s); const f = s-i;
    const a = hex2rgb(stops[i]);
    const b = hex2rgb(stops[Math.min(stops.length-1, i+1)]);
    const m = mix(a,b,f);
    return rgb2hex(m[0], m[1], m[2]);
  };
}

const STOPS: Record<string, string[]> = {
  // Perceptual
  Viridis:  ["#440154","#414487","#2a788e","#22a884","#7ad151","#fde725"],
  Plasma:   ["#0d0887","#6a00a8","#b12a90","#e16462","#fca636","#f0f921"],
  Magma:    ["#000004","#3b0f70","#8c2981","#de4968","#fe9f6d","#fcfdbf"],
  Inferno:  ["#000004","#420a68","#932667","#dd513a","#fca50a","#fcffa4"],
  Cividis:  ["#00204c","#283d6b","#575c6d","#8e8977","#c5b670","#ffe945"],
  Turbo:    ["#30123b","#4454c4","#3fa0fb","#1ae4b6","#a4fc3c","#fdcc2d","#fb8022","#d23005","#7a0402"],

  // Rainbow / Spectrum
  Rainbow:  ["#ff0000","#ff8000","#ffff00","#00ff00","#00ffff","#0000ff","#8000ff"],
  Spectrum: ["#ff0000","#ff7f00","#ffff00","#00ff00","#0000ff","#4b0082","#8b00ff"],
  Jet:      ["#000080","#0000ff","#00ffff","#ffff00","#ff0000","#800000"],
  HSV:      ["#ff0000","#ffff00","#00ff00","#00ffff","#0000ff","#ff00ff","#ff0000"],

  // Temperature / themed
  Warm:     ["#7f0000","#ff0000","#ff7f00","#ffff00"],
  Cool:     ["#0000ff","#00bfff","#00ffbf","#00ff80"],
  Heat:     ["#000000","#7f0000","#ff0000","#ffff00","#ffffff"],
  Fire:     ["#000000","#2a0000","#7f0000","#cc3300","#ff6600","#ffcc00","#ffff80"],
  Ocean:    ["#00223e","#003c5f","#1b5a84","#4ea1c9","#a8d8ea","#e0f4f4"],
  Sunset:   ["#0b0a3c","#5f1b4d","#b13d57","#ed7f40","#f7c54a","#fef6b5"],
  Sunrise:  ["#2b1055","#7597de","#e59586","#ffc38a","#fff1bd"],
  Forest:   ["#0b3d0b","#1f6f1f","#47a84e","#8fd19e","#d4f0b0"],
  Earth:    ["#3a2a1a","#6b4423","#a67c52","#d4b88c","#f5e9d0"],
  Pastel:   ["#ffcfd2","#fcf6bd","#d0f4de","#a9def9","#e4c1f9"],
  Twilight: ["#222a6e","#3e3b92","#7d4ea3","#b55ea1","#d87290","#e9ae8d"],
  Candy:    ["#ff6ec7","#fc8eac","#ffc0cb","#c0e0ff","#6ec6ff","#5271ff"],

  // Single-hue
  Blues:    ["#f7fbff","#c6dbef","#6baed6","#2171b5","#08306b"],
  Sky:      ["#f0f9ff","#bae6fd","#38bdf8","#0284c7","#0c4a6e"],
  Cyan:     ["#ecfeff","#a5f3fc","#22d3ee","#0891b2","#164e63"],
  Teal:     ["#f0fdfa","#99f6e4","#2dd4bf","#0d9488","#134e4a"],
  CyanTeal: ["#ecfeff","#a5f3fc","#22d3ee","#14b8a6","#0f766e","#134e4a"],
  Greens:   ["#f7fcf5","#c7e9c0","#74c476","#238b45","#00441b"],
  Emerald:  ["#ecfdf5","#a7f3d0","#34d399","#059669","#064e3b"],
  Mint:     ["#0b3d2e","#2d5f4f","#79c2a9","#b8e0cf","#eafaf1"],
  Lime:     ["#f7fee7","#d9f99d","#a3e635","#65a30d","#365314"],
  Yellow:   ["#fffef0","#fef08a","#facc15","#ca8a04","#713f12"],
  Oranges:  ["#fff5eb","#fdd0a2","#fd8d3c","#d94801","#7f2704"],
  Reds:     ["#fff5f0","#fcbba1","#fb6a4a","#cb181d","#67000d"],
  Rose:     ["#fff1f2","#fecdd3","#fb7185","#be123c","#4c0519"],
  Pink:     ["#fdf2f8","#fbcfe8","#f472b6","#be185d","#500724"],
  Berry:    ["#3a0ca3","#7209b7","#b5179e","#f72585","#ff8fab"],
  Purples:  ["#fcfbfd","#dadaeb","#9e9ac8","#6a51a3","#3f007d"],
  Indigo:   ["#eef2ff","#c7d2fe","#818cf8","#4f46e5","#1e1b4b"],
  Royal:    ["#030852","#1e3a8a","#2563eb","#60a5fa","#dbeafe"],
  Slate:    ["#f8fafc","#cbd5e1","#64748b","#334155","#0f172a"],
  Greys:    ["#ffffff","#d9d9d9","#969696","#525252","#000000"],

  // Stylized
  Dusk:     ["#0f0c29","#302b63","#8e44ad","#c0392b","#ffb347"],
  Dawn:     ["#1a1a2e","#533483","#e94057","#f27121","#f9d423"],
  Aurora:   ["#001219","#005f73","#0a9396","#94d2bd","#e9d8a6"],
  Neon:     ["#ff00ff","#00ffff","#00ff00","#ffff00","#ff0000"],
  Copper:   ["#3d2817","#74482e","#b37a4f","#d4a574","#f4e3c3"],
  Sand:     ["#4a3728","#8b6f47","#c9a96e","#ecd5a8","#faedcd"],
  Ice:      ["#0a0e27","#1e3a5f","#4a7ba6","#8cc5e3","#e0f2fe"],

  // Diverging
  BlueRed:    ["#3b4cc0","#7ba4e5","#dddddd","#e58267","#b40426"],
  GreenRed:   ["#10b981","#b9e9b9","#ffffff","#f9b9b9","#ef4444"],
  RdBu:       ["#053061","#2166ac","#4393c3","#92c5de","#d1e5f0","#f7f7f7","#fddbc7","#f4a582","#d6604d","#b2182b","#67001f"],
  RdYlGn:     ["#a50026","#f46d43","#fee08b","#ffffbf","#d9ef8b","#66bd63","#006837"],
  PiYG:       ["#8e0152","#de77ae","#fde0ef","#f7f7f7","#e6f5d0","#7fbc41","#276419"],
  PRGn:       ["#40004b","#9970ab","#e7d4e8","#f7f7f7","#d9f0d3","#5aae61","#00441b"],
  BrBG:       ["#543005","#bf812d","#f6e8c3","#f5f5f5","#c7eae5","#35978f","#003c30"],
  SpectralRev:["#9e0142","#d53e4f","#f46d43","#fdae61","#fee08b","#ffffbf","#e6f598","#abdda4","#66c2a5","#3288bd","#5e4fa2"],

  // Legacy
  Sapphire: ["#eff6ff","#bfdbfe","#60a5fa","#2563eb","#1e3a8a","#0b1e4d"],
  Amethyst: ["#faf5ff","#d8b4fe","#a855f7","#7e22ce","#4c1d95","#2a0f5c"],
  Crimson:  ["#fef2f2","#fca5a5","#ef4444","#b91c1c","#7f1d1d","#4a0d0d"],
};

export const SCALES: Record<string, (t: number)=>string> =
  Object.fromEntries(Object.entries(STOPS).map(([k, v]) => [k, makeInterp(v)]));

export const SCALE_NAMES: string[] = Object.keys(STOPS);

const DIVERGING = new Set(["BlueRed","GreenRed","RdBu","RdYlGn","PiYG","PRGn","BrBG","SpectralRev"]);

export function luminance(hex: string): number {
  const [r,g,b] = hex2rgb(hex).map(v=>{ v/=255; return v<=0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); }) as [number,number,number];
  return 0.2126*r + 0.7152*g + 0.0722*b;
}
export function textColorFor(bg: string): string {
  return luminance(bg) > 0.4 ? "rgba(0,0,0,0.82)" : "rgba(255,255,255,0.92)";
}

export function colorForValue(value: number, min: number, max: number, mean: number, scaleName: string, diverging: boolean): string {
  if(diverging){
    const half = Math.max(mean-min, max-mean) || 1;
    const t = 0.5 + ((value-mean)/half)*0.5;
    return SCALES.RdBu(1 - Math.max(0, Math.min(1, t)));
  }
  const interp = SCALES[scaleName] || SCALES.Sapphire;
  const range = (max-min) || 1;
  // Diverging presets map 0\u20131 directly; sequential lift off the lightest end
  if(DIVERGING.has(scaleName)){
    return interp((value-min)/range);
  }
  return interp(0.12 + ((value-min)/range) * 0.88);
}
