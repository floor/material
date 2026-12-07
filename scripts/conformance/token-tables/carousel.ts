import type { ComponentTables } from "../token-tables";

/**
 * Carousel. The fixture mounts six slides per variant; a slide is the item
 * container, its ::before the state layer and its ::after the focus ring. The
 * fixture has no disabled item (the component has none) and the shared core has
 * no rule for the `with-outline.*` tails, so those tokens are manual.
 */
const tables: ComponentTables = {
  parts: {
    container: "first",
    "focus-visible.indicator.color": "focusRing",
    "state-layer": "firstLayer",
    "pressed.state-layer": "firstLayer",
  },
  cases: [
    { match: { state: "hover" }, fixtureCase: "multi-browse/hover" },
    { match: { state: "focus-visible" }, fixtureCase: "multi-browse/focus" },
    { match: { state: "pressed" }, fixtureCase: "multi-browse/pressed" },
    { match: { state: "rest" }, fixtureCase: "multi-browse/base/light" },
  ],
  manual: [
    { suffix: "carousel-item.container.shadow-color", reason: "The carousel item at rest has no elevation shadow paint." },
  ],
};

export default tables;
