Section: Added

**Scaffold single-pane bars.** Bars can now span a single pane via `<pane>-top` and `<pane>-bottom` slots on `<m-scaffold>` and `paneBars` / `setPaneBar()` on `createScaffold()`, with optional `align-pane-bars` / `alignPaneBars` row alignment (#990). Pane bars follow their pane in one-pane mode (hiding and leaving the tab order with their pane), across `supporting-position` side swaps, in `split-pane`, and in LTR and RTL, while composing with full-width top and bottom bars. Default scaffolds without pane bars are unchanged.
