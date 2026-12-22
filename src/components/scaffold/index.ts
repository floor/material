// src/components/scaffold/index.ts

/**
 * Scaffold
 * @module components/scaffold
 * @description The frame of a page: bars, rails and panes arranged by the
 * frame's own width. Opt-in: it ships only at this subpath, with its styles at
 * `material/styles/scaffold`, and no other component imports it.
 *
 * Nesting: one level of nesting (a scaffold inside a pane of another scaffold)
 * is supported. Safe-area insets and outer margins are applied once by the
 * outer scaffold through inherited CSS custom properties. Keep primary
 * navigation (rail or bar) in the outermost scaffold and use tabs in a pane bar
 * for secondary navigation inside an inner scaffold. The snackbar and FAB are
 * not hosted by the scaffold (place one snackbar outside any scaffold, and a
 * FAB in a rail region of the scaffold whose content it acts on). Give each
 * resizable scaffold its own `handleLabel`, and filter hand-written DOM
 * listeners by `event.target === outer` (the React, Vue, Solid and Svelte
 * adapters ignore events from nested elements automatically).
 */

export { default, default as createScaffold } from "./scaffold";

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
