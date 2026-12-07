Section: Fixed

**Scaffold.** Removed `var()` from the pre-upgrade `@container` size queries in `scaffold.css` so CSS bundlers (`bun build`) parse all shipped stylesheets without error. Pre-upgrade custom `two-pane-min-width` cutoffs continue to work via CSS `if()` in Chromium and WebKit; as a known limitation in Firefox (which does not yet support CSS `if()`), custom `two-pane-min-width` cutoffs fall back to the default `840 px` threshold until client upgrade.
