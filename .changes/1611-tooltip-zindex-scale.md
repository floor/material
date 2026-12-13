Section: Fixed

**Tooltip**: The z-index scale now places `tooltip` (`1100`) above modal overlays (`1000`), and the tooltip stylesheet reads `v.z-index('tooltip')` instead of a hardcoded `1000` so tooltips on controls inside dialogs and menus paint in front of them. (#1611)
