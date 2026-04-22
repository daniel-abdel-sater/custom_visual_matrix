export function parseSvg(svg: string): Node {
  // innerHTML approach is more reliable across WebView2 builds than DOMParser with
  // "image/svg+xml" \u2014 some chromium contexts strip the svg namespace when you
  // insert a document-parsed element into the HTML tree, leaving a blank box.
  const wrap = document.createElement("span");
  wrap.style.display = "inline-flex";
  wrap.innerHTML = svg;
  return wrap.firstElementChild ?? wrap;
}

export function el(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function clear(node: HTMLElement): void {
  node.replaceChildren();
}

export function rnd01(): number {
  const buf = new Uint32Array(1);
  (window.crypto || (window as any).msCrypto).getRandomValues(buf);
  return buf[0] / 0xffffffff;
}
