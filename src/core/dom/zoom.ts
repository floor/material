// src/core/dom/zoom.ts
//
// The shadow host is read through the shared reader (shadow-host.ts): it
// resolves the root's own interface across realms and never a page's
// element named "host" through document named access.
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
// rounds to whole pixels. Where the property is missing — Chromium before
// 128, Firefox before 126, Safari before 26.4 (the MDN compatibility table at
// https://developer.mozilla.org/en-US/docs/Web/API/Element/currentCSSZoom,
// https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/126,
// https://webkit.org/blog/17210/release-notes-for-safari-technology-preview-224)
// — the computed `zoom` of the element and each ancestor multiply. A transform
// scales the painted result but is not a zoom, so it never counts.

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
