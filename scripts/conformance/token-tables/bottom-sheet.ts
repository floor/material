import type { ComponentTables } from "../token-tables";

/**
 * The bottom sheet fixture renders the docked sheet in its partial, expanded
 * and full-height states; the focus ring is read on the handle. The catalogue
 * keeps the family in the token (`md.comp.sheet.bottom.…`, set `bottom`), so
 * until the generator strips the family segment every token here is manual.
 */
const tables: ComponentTables = {
  parts: {
    container: "surface",
    "focus-visible.container": "handle",
    "focus-visible.state-layer": "layer",
    "drag-handle": "handleInk",
  },
  cases: [
    { match: { variant: "modal", state: "focus-visible" }, fixtureCase: "modal/focus" },
    { match: { variant: "modal", state: "rest" }, fixtureCase: "modal/partial/light" },
    { match: { variant: "standard", state: "rest" }, fixtureCase: "standard/partial/light" },
    { match: { state: "rest" }, fixtureCase: "modal/partial/light" },
  ],
  approved: {
    "md.comp.sheet.bottom.docked.container.color": "bottom-sheet/container-colour/modal",
    "md.comp.sheet.bottom.docked.modal.container.elevation": "bottom-sheet/container-elevation/modal",
    "md.comp.sheet.bottom.docked.standard.container.elevation": "bottom-sheet/container-elevation/standard",
  },
  manual: [
    { suffix: "docked.drag-handle.height", reason: "The shared table has no drag-handle rule; the bar is read through the handleInk pseudo-element." },
    { suffix: "docked.drag-handle.width", reason: "The shared table has no drag-handle rule; the bar is read through the handleInk pseudo-element." },
    { suffix: "docked.drag-handle.color", reason: "The shared table has no drag-handle rule; the bar is read through the handleInk pseudo-element." },
    { suffix: "docked.drag-handle.opacity", reason: "Deprecated in M3 and not painted by the library; the handle delegates the drag to the ripple." },
    { suffix: "docked.minimized.container.shape", reason: "The library squares the top corners only when the expanded sheet reaches the top of the viewport; the stylesheet ties that rule to the token." },
  ],
};

export default tables;
