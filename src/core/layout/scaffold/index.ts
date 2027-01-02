// src/core/layout/scaffold/index.ts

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
 * `--mtrl-scaffold-content-1` through `--mtrl-scaffold-content-4` are block
 * offsets from the pane's usable content start below its bars.
 * [Material grid guidance](https://m3.material.io/foundations/layout/grids-spacing/grids)
 *
 * Server rendering: render every region and pane in the markup and let
 * container queries choose at first paint; use `getSize()` and `sizechange`
 * only for behaviour after mount. See `LAYOUT.md`.
 *
 * Nesting: one level of nesting (a scaffold inside a pane of another scaffold)
 * is supported. The outer scaffold applies the outer margins. If it opts into
 * safe areas, it applies the insets and passes zero insets to its panes. An inner
 * scaffold can opt into insets when the outer scaffold leaves them available.
 * A `--mtrl-scaffold-safe-area-*` value declared on the inner scaffold or a wrapper
 * between them overrides inherited insets. The inner scaffold is the pane's only
 * child at `block-size: 100%`, so the outer pane does not scroll and the inner
 * panes scroll instead. Keep primary navigation (rail or bar) in the outermost
 * scaffold and use tabs in a pane bar for secondary navigation inside an inner
 * scaffold. The snackbar and FAB are not hosted by the scaffold (place one
 * snackbar outside any scaffold, and a FAB in a rail region of the scaffold
 * whose content it acts on). Give each resizable scaffold its own `handleLabel`.
 * Listen on the scaffold element. Delegation across a shadow boundary is
 * not supported. The React, Vue, Solid and Svelte scaffold adapters ignore
 * events from nested elements.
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
  type PresetLayoutDefinition,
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
