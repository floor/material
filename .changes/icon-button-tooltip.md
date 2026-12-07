Section: Changed
Migration: Set tooltip: true on icon-only buttons; Material recommends a tooltip for them on the web

**Icon-button tooltips.** The factory now defaults to `tooltip: false`. Opt in to show a plain tooltip with the current accessible name on hover or keyboard focus. The tooltip loads on demand and Escape dismisses it while focus stays on the button. When loading individual component stylesheets, also load `material/styles/tooltip`. [Material icon-button accessibility](https://m3.material.io/components/icon-buttons/accessibility).
