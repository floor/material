Section: Fixed

Hand-written list-detail scaffolds now reserve their pre-upgrade single-pane and two-pane layout across compact, medium, expanded (840 px), large (1,200 px), `fixed-pane-width`, and `two-pane-min-width` widths using a flex + `@container` baseline (ignoring whitespace between panes and holding in Firefox) with progressive `if()` support for custom cutoffs (#950, #971). Top and bottom slot bars take their own rows in that flex layout, so the frame keeps the upgraded height before script.
