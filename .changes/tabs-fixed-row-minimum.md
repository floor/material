Section: Fixed

**Fixed tabs divide the width.** A tabs row with no scroll container used to keep the scrollable row's 90 dp minimum on every tab: five tabs in a 320 px container measured 450 px, reached past the container, and the tabs beyond the width could not be reached. The fixed row now divides its width evenly with no minimum, as Compose's fixed `TabRow` does, so five tabs at 320 px are 64 px each and all reachable; the 90 dp minimum stays on the scrollable row, where Compose applies it. Nothing changes at widths where the tabs already fit, and the label is cut exactly as before.
