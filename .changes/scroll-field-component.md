### Added
- Standalone M3 Expressive **Scroll Field** component (`createScrollField`, `<m-scroll-field>`, React/Vue/Solid/Svelte adapters, SSR/pre-upgrade styles, and `md.comp.scroll-field.*` design tokens). Supports numeric, decimal, and string values, 2/3/4-digit (`small`/`medium`/`large`) and `fill` sizing, 8 M3 states, modality-gated focus rings, `role="spinbutton"` keyboard navigation (`Tab`, `ArrowUp`/`ArrowDown`, `Space`/`Enter` text-input swap with prefix autocomplete and error alert), and shared `core/scroll` physics.

### Changed
- **Time Picker** scroll mode now mounts the standalone Scroll Field component on the shared `core/scroll` motion engine instead of maintaining a separate scroll implementation.
