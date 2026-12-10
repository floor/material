import type { Aspect, Probe, RowSpec } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

// The bottom sheet's CSS-measurable tokens, bound against M3's own bottom sheet
// token table (the "Sheets - Bottom" set on the bottom-sheets specs page, read
// 2026-12-07; every row's M3 token name is cited in conformance/spec-values.json)
// and against the Compose SheetBottomTokens file at the conformance pin. The
// focus indicator thickness and outer offset state M3 system tokens that have
// no per-component Compose symbol, so those rows keep an M3-only reference.

type BottomSheetRow = [
  key: string, property: string, aspect: Aspect, fixture: string,
  probe: Probe, token?: string, variant?: string, m3Token?: string,
];
const css = (part: string, style: string): Probe => ({ part, style });
const width = (part: string): Probe => ({ part, box: "width" });
const height = (part: string): Probe => ({ part, box: "height" });
const opacity = (part: string): Probe => ({ part, read: "opacity" });
const colour = (part: string): Probe => css(part, "backgroundColor");
const corner = (part: string): Probe => css(part, "borderTopLeftRadius");
const outline = (part: string): Probe => ({ part, outline: true });
const elevation = (part: string): Probe => ({ part, read: "elevation" });
const inset = (part: string, relativeTo: string, edge: "left" | "right" | "top" | "bottom"): Probe =>
  ({ part, relativeTo, inset: edge });

const rows: BottomSheetRow[] = [
  // Geometry and placement from the specs page's measurements table.
  ["side-clearance/standard/above-640", "Side clearance at 700px", "spacing", "standard/wide-700", inset("surface", "viewport", "left")],
  ["side-clearance/modal/above-640", "Side clearance at 700px", "spacing", "modal/wide-700", inset("surface", "viewport", "left")],
  ["side-clearance/standard/both-references", "Side clearance at 752px", "spacing", "standard/wide-752", inset("surface", "viewport", "left")],
  ["side-clearance/modal/both-references", "Side clearance at 752px", "spacing", "modal/wide-752", inset("surface", "viewport", "left")],
  ["top-clearance/standard/expanded", "Top clearance", "spacing", "standard/full/light", inset("surface", "viewport", "top")],
  ["corner/modal-partial", "Top corner radius", "shape", "modal/partial/light", corner("surface"), undefined, "modal, partial"],
  ["container-colour/modal", "Container tone", "colour", "modal/partial/light", colour("surface"),
    "SheetBottomTokens.DockedContainerColor", "modal", "md.comp.sheet.bottom.docked.container.color"],
  ["max-width/modal", "Maximum width", "size", "modal/full/light", width("surface"), undefined, "modal"],
  ["top-clearance/modal/expanded", "Top clearance", "spacing", "modal/full/light", inset("surface", "viewport", "top"), undefined, "modal, expanded"],
  ["focus-ring/handle/focus", "Handle focus indicator", "focus", "modal/focus", outline("handle")],

  // The stylesheet squares the top corners when the expanded sheet reaches the
  // top of the viewport; that is the one place it applies the minimized shape.
  ["corner/minimized-modal", "Minimized container corner radius", "shape", "modal/full/light", corner("surface"),
    "SheetBottomTokens.DockedMinimizedContainerShape", "modal, minimized", "md.comp.sheet.bottom.docked.minimized.container.shape"],
  ["container-elevation/modal", "Modal container elevation", "elevation", "modal/partial/light", elevation("surface"),
    "SheetBottomTokens.DockedModalContainerElevation", "modal", "md.comp.sheet.bottom.docked.modal.container.elevation"],
  ["container-elevation/standard", "Standard container elevation", "elevation", "standard/partial/light", elevation("surface"),
    "SheetBottomTokens.DockedStandardContainerElevation", "standard", "md.comp.sheet.bottom.docked.standard.container.elevation"],

  // The 32 x 4 dp drag handle bar, painted by the handle's ::before part.
  ["drag-handle-colour/modal", "Drag handle tone", "colour", "modal/partial/light", colour("handleInk"),
    "SheetBottomTokens.DockedDragHandleColor", "modal", "md.comp.sheet.bottom.docked.drag-handle.color"],
  ["drag-handle-height/modal", "Drag handle height", "size", "modal/partial/light", height("handleInk"),
    "SheetBottomTokens.DockedDragHandleHeight", "modal", "md.comp.sheet.bottom.docked.drag-handle.height"],
  ["drag-handle-width/modal", "Drag handle width", "size", "modal/partial/light", width("handleInk"),
    "SheetBottomTokens.DockedDragHandleWidth", "modal", "md.comp.sheet.bottom.docked.drag-handle.width"],
  ["m3/sheet/bottom/docked/drag-handle/opacity", "Drag handle opacity", "colour", "modal/partial/light", opacity("handleInk"),
    undefined, "modal", "md.comp.sheet.bottom.docked.drag-handle.opacity"],

  // The focus indicator on the handle: colour through Compose, thickness and
  // outer offset from M3's system tokens.
  ["focus-indicator-colour/modal", "Focus indicator tone", "colour", "modal/focus", css("handle", "outlineColor"),
    "SheetBottomTokens.FocusIndicatorColor", "modal", "md.comp.sheet.bottom.focus.indicator.color"],
  ["focus-indicator-thickness/modal", "Focus indicator thickness", "focus", "modal/focus", css("handle", "outlineWidth"),
    undefined, "modal", "md.comp.sheet.bottom.focus.indicator.thickness"],
  ["focus-indicator-offset/modal", "Focus indicator outer offset", "focus", "modal/focus", css("handle", "outlineOffset"),
    undefined, "modal", "md.comp.sheet.bottom.focus.indicator.outline.offset"],
];

export const bottomSheetCoverageSpecs: RowSpec[] = rows.map(([key, property, aspect, fixture, probe, token, variant, m3Token]) =>
  [key, property, aspect, fixture, probe, token, variant, m3Token,
    m3Token ? generatedTokenSpec("bottom-sheet", m3Token) : undefined]);
