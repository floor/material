// src/components/scaffold/index.ts

/**
 * Scaffold
 * @module components/scaffold
 * @description The frame of a page: bars, rails and panes arranged by the
 * frame's own width. Opt-in: it ships only at this subpath, with its styles at
 * `material/styles/scaffold`, and no other component imports it.
 *
 * Named containers (same names at every depth; `m-` under `$prefix: 'm'`):
 * - Frame: `mtrl-scaffold-frame` (`inline-size`)
 * - Pane area: `mtrl-scaffold-panes` (`inline-size`)
 * - Each pane: `mtrl-scaffold-pane` (`inline-size`)
 *
 * Public ruler custom properties (replace `--mtrl-` with `--m-` under `m-`):
 * `--mtrl-scaffold-margin-start`, `--mtrl-scaffold-margin-end`,
 * `--mtrl-scaffold-spacer`, `--mtrl-scaffold-columns`, `--mtrl-scaffold-size`,
 * `--mtrl-scaffold-pane-columns`, `--mtrl-scaffold-content-gutter`,
 * `--mtrl-scaffold-safe-{top,bottom,left,right,start,end}`,
 * `--mtrl-scaffold-safe-area-{top,bottom,left,right}` (override inputs),
 * `--mtrl-scaffold-bar-{top,bottom}`, `--mtrl-scaffold-rail-edge`,
 * `--mtrl-scaffold-title-ruler`, and `--mtrl-scaffold-pane-width`.
 *
 * Server rendering: render every region and pane in the markup and let
 * container queries choose at first paint; use `getSize()` and `sizechange`
 * only for behaviour after mount. See `LAYOUT.md`.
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
