// src/core/dom/zoom.ts
//
// The CSS `zoom` in effect where an element is laid out
// (https://drafts.csswg.org/css-viewport/#zoom-property). A rect reports
// zoomed viewport pixels while `style.left/top/width` inside a zoomed subtree
// are local pixels, and a pointer delta is in the viewport's units while a
// scroller's position is in its own: a component that copies one into the
// other without this lands at the zoom times its intent (md3.io, 2026-11-25).
//
// `currentCSSZoom` is the engine's own answer — exactly 1 when nothing is
// zoomed, which a rect-over-`offsetWidth` ratio is not, since `offsetWidth`
// rounds to whole pixels. Where the property is missing (before Chromium
// 128, Firefox 126 and Safari 26.4), the fallback multiplies the
// computed `zoom` of the element and each ancestor. Transforms scale the
// painted result separately.

import { shadowHost } from "./shadow-host";

export const effectiveZoom = (element: Element): number => {
  const native = (element as Element & { currentCSSZoom?: number }).currentCSSZoom;
  if (typeof native === "number" && native > 0) return native;
  let zoom = 1;
  for (let node: Element | null = element; node; ) {
    const view = node.ownerDocument.defaultView;
    const value = parseFloat(view?.getComputedStyle(node).zoom ?? "1");
    if (Number.isFinite(value) && value > 0) zoom *= value;
    // The walk follows the flat tree: a slotted element renders in its
    // slot, and a shadow root is crossed at its host through the shared
    // reader. For a light-DOM target slotted into an app-owned closed root,
    // assignedSlot is null, so the fallback uses the zoom of its DOM parents.
    node = node.assignedSlot ?? node.parentElement ?? shadowHost(node.getRootNode());
  }
  return zoom;
};
