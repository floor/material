// src/components/scaffold/index.ts

/**
 * Scaffold
 * @module components/scaffold
 * @description The frame of a page: bars, rails and panes arranged by the
 * frame's own width. Opt-in: it ships only at this subpath, with its styles at
 * `material/styles/scaffold`, and no other component imports it.
 */

export { default, default as createScaffold } from "./scaffold";

export {
  defineLayout,
  feed,
  listDetail,
  serializeLayout,
  singlePane,
  splitPane,
  supportingPane,
  type LayoutBreakpoint,
  type LayoutDefinition,
  type LayoutInput,
  type LayoutPaneAdapt,
  type LayoutPaneDefinition,
  type LayoutPaneWidth,
  type LayoutShows,
} from "./layouts";

export type {
  ScaffoldComponent,
  ScaffoldConfig,
  ScaffoldEvents,
  ScaffoldLayout,
  ScaffoldMargins,
  ScaffoldPane,
  ScaffoldPaneBarEdge,
  ScaffoldPaneBarSlot,
  ScaffoldPaneRequest,
  ScaffoldPaneResizeDetail,
  ScaffoldRegion,
  ScaffoldResizeMode,
  ScaffoldResizeToggle,
  ScaffoldRulers,
  ScaffoldSize,
  ScaffoldSnapAnchor,
} from "./types";
