Section: Added

**Compatibility.** Import `material/compat/3.16.css` and `material/compat/3.16`, then set `data-material-compat="3.16"` on a page or section. The switch restores wider app bar insets and 40 dp controls, static presses on clickable cards, bold selected drawer labels, 12 dp drawer section indents and height-and-fade motion, segmented list row spacing and surface tone, expressive select popups, compact snackbar close targets, centered split-button chevrons, transparent tabs and their earlier label line height, the time picker’s default spatial spring, and tooltip carets with the previous gap. Explicit component options take precedence.

**Limit.** A drawer section header stays a label with a separate chevron button: the former header click, hover and tab stop are not restored. An app that needs the original section interaction keeps `material@3.16.13`.
