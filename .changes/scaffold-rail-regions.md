Section: Added

**What changed.** The scaffold gains the Material 3 top and bottom rail regions: a toolbar, a chat
input or a FAB between a bar and the panes, and a toolbar above the navigation bar on compact
screens (m3.material.io/foundations/layout/scaffold/rails, read 2026-12-10). `setRegion()` takes
`top-rail` and `bottom-rail`, the factory config takes `topRail` and `bottomRail`, and the element
declares both slots. The regions are additive: an empty region takes no space, every existing
scaffold keeps its geometry, and there is no new default. Server rendering and the element's own
tree place the regions, a tree written by an older server gains them on upgrade, and a hand-written
scaffold places its rail slots before upgrade in LTR and RTL. The new browser check mounts a
toolbar, a FAB and a chat input in both regions at compact and medium widths, with and without the
bars, and measures them against the bar and the pane in Chromium, Firefox and WebKit.
