Section: Added

**Scaffold**: Added in-flow `top-rail` and `bottom-rail` regions (`topRail`, `bottomRail`, `bottomRailAlign` / `bottom-rail-align`) between the bars and panes for toolbars and chat inputs, and a floating `fab` region (`fab`, `fabPosition` / `fab-position`) overlaid on the body 16 px above the bottom rail or bottom bar with automatic pane scroller end-padding clearance (`--mtrl-scaffold-fab-clearance`). Custom CSS overriding `.mtrl-scaffold` `grid-template-areas` must include the two new `top-rail` and `bottom-rail` rows.
