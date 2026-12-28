Section: Changed

**Core**: `withElement` builds its element with the shared option application and event forwarding directly, without the public builder's html/text/onCreate branches, reserved-option table or unknown-option copy; public `createElement`/`createSVGElement`/`removeEventHandlers` behaviour unchanged. Core row 3,922 -> 3,514 B gzip (-408); all row 189,752 -> 189,704 B gzip (-48, no row grows); packed 1,229,502 -> 1,229,479 B compressed (-23).
