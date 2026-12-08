export function parseSvg(svg: string): Node {
  // Parse as HTML (not "image/svg+xml"): the icon strings carry no xmlns, and the HTML
  // parser still puts <svg> in the SVG namespace, like inline markup does.
  const parsed = new DOMParser().parseFromString(svg, "text/html").body.firstElementChild;
  if (!parsed) throw new Error("parseSvg: invalid SVG markup");
  return document.importNode(parsed, true);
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
