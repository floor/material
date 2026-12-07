import type { ComponentTables } from "../token-tables";

const tables: ComponentTables = {
  parts: {
    container: "surface",
    "focus-visible.container": "handle",
    "focus-visible.state-layer": "layer",
    "drag-handle": "handleInk",
  },
  cases: [
    { match: { state: "focus-visible" }, fixtureCase: "modal/focus" },
    { match: { variant: "modal", state: "rest" }, fixtureCase: "modal/partial/light" },
    { match: { variant: "standard", state: "rest" }, fixtureCase: "standard/partial/light" },
    { match: { state: "rest" }, fixtureCase: "modal/partial/light" },
  ],
  approved: {
    "md.comp.sheet.bottom.docked.drag-handle.color": "bottom-sheet/drag-handle-colour/modal",
    "md.comp.sheet.bottom.docked.drag-handle.height": "bottom-sheet/drag-handle-height/modal",
    "md.comp.sheet.bottom.docked.drag-handle.width": "bottom-sheet/drag-handle-width/modal",
    "md.comp.sheet.bottom.focus.indicator.color": "bottom-sheet/focus-indicator-colour/modal",
    "md.comp.sheet.bottom.focus.indicator.thickness": "bottom-sheet/focus-indicator-thickness/modal",
    "md.comp.sheet.bottom.focus.indicator.outline.offset": "bottom-sheet/focus-indicator-offset/modal",
    "md.comp.sheet.bottom.docked.container.color": "bottom-sheet/container-colour/modal",
    "md.comp.sheet.bottom.docked.modal.container.elevation": "bottom-sheet/container-elevation/modal",
    "md.comp.sheet.bottom.docked.standard.container.elevation": "bottom-sheet/container-elevation/standard",
  },
  manual: [
    { suffix: "docked.drag-handle.opacity", reason: "Deprecated in M3 and not painted by the library; the handle delegates the drag to the ripple." },
    { suffix: "docked.minimized.container.shape", reason: "The library squares the top corners only when the expanded sheet reaches the top of the viewport; the stylesheet ties that rule to the token." },
  ],
};

export default tables;
