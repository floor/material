Section: Added

**Scaffold split-pane layout.** `createScaffold` and `<m-scaffold>` add `layout: "split-pane"` with `"primary"` and `"secondary"` panes and a 24 dp spacer centered on the scaffold frame (#986). With a leading rail (collapsed or expanded), only the primary pane shrinks while the secondary pane stays at 50% of the frame width. Two panes show 50/50 by default from the medium breakpoint (600 px) when the pane area is at least 440 px wide (a library fit floor so an expanded rail at 600 px falls back cleanly to one pane). Existing layouts and defaults are unchanged.
