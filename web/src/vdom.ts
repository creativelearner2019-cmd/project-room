// Preact hyperscript for the screens. `h` and `s` take the same arguments the DOM helpers took
// (tag, attributes with lowercase on* handlers and string styles, children), so markup and class names
// stay exactly as they were. During the migration a child may still be a DOM node from a screen not yet
// converted; it is mounted through <Legacy>.
import { Fragment, h as ph, render } from "preact";
import type { ComponentChildren, VNode } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

export type Kid = ComponentChildren | Node;
export type El = VNode<any>;

export function Legacy({ el }: { el: Node }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { ref.current!.replaceChildren(el); }, [el]);
  return ph("div", { ref, style: "display:contents" });
}

function kid(k: any): any {
  if (Array.isArray(k)) return k.map(kid);
  if (typeof Node !== "undefined" && k instanceof Node) return ph(Legacy, { el: k });
  return k;
}

export function h(tag: any, attrs: Record<string, any> | null = {}, ...kids: Kid[]): El {
  return ph(tag, attrs || {}, ...kids.map(kid));
}
export const s = h;
export { Fragment };

export function isVNode(x: any): x is VNode { return x != null && typeof x === "object" && "props" in x && "type" in x && !(typeof Node !== "undefined" && x instanceof Node); }

// A VNode placed into DOM built by a not-yet-converted screen.
export function toDom(v: VNode): HTMLElement {
  const d = document.createElement("div"); d.style.display = "contents"; render(v, d); return d;
}
