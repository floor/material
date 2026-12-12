import type { ComponentTables } from "../token-tables";

/**
 * Token table for the standalone Scroll Field component
 * (`src/components/scroll-field/`, `src/styles/components/_scroll-field.scss`).
 *
 * Maps M3 `md.comp.scroll-field.*` tokens (`conformance/m3-tokens-all-components-2026-12-07.json`)
 * to the standalone scroll-field fixture parts in `scripts/conformance/scroll-field.ts`.
 * Note: medium min-width follows `md.comp.scroll-field.container-3-digits.min-width` (120dp);
 * the 144dp figure in M3 guidelines text is recorded as a spec conflict.
 */
const tables: ComponentTables = {
  parts: {
    container: "container",
    "active.container": "active-container",
    "item.selected": "selected-label",
    "item.unselected": "unselected-label",
    "item.disabled": "disabled-label",
    "active.item.selected": "input",
    "active.caret": "input",
    "state-layer": "container",
    "focused.indicator": "container",
  },
  cases: [
    { match: { state: "hover" }, fixtureCase: "small/hover/light" },
    { match: { state: "focus" }, fixtureCase: "small/focus-visible/light" },
    { match: { state: "disabled", selected: true }, fixtureCase: "active/disabled/light" },
    { match: { state: "disabled" }, fixtureCase: "small/disabled/light" },
    { match: { selected: true }, fixtureCase: "active/rest/light" },
    { match: {}, fixtureCase: "small/rest/light" },
  ],
  manual: [
    {
      suffix: "selection.transition",
      reason: "Scroll field interpolates label size and colour directly from scroll offset via core/scroll spring rather than a static CSS transition property.",
    },
    {
      suffix: "hovered.state-layer.opacity",
      reason: "Painted on the ::after pseudo-element state layer; measured via composite colour probe.",
    },
    {
      suffix: "focused.state-layer.opacity",
      reason: "Painted on the ::after pseudo-element state layer; measured via composite colour probe.",
    },
  ],
};

export default tables;
