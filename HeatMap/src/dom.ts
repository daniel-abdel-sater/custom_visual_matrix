export function parseSvg(svg: string): Node {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  return doc.documentElement;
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
