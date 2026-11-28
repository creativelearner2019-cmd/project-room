// Preact hyperscript for the screens. `h` and `s` take the same arguments the DOM helpers took before the
// migration (tag, attributes with lowercase on* handlers and string styles, children), so markup and class
// names stay as they were. Form fields the code reads on submit are uncontrolled (refs, defaultValue).
import { Fragment, h as ph } from "preact";
import type { ComponentChildren, VNode } from "preact";

export type Kid = ComponentChildren;
export type El = VNode<any>;

export function h(tag: any, attrs: Record<string, any> | null = {}, ...kids: Kid[]): El {
  return ph(tag, attrs || {}, ...kids);
}
export const s = h;
export { Fragment };
