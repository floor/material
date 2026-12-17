import type { ComponentTables } from "../token-tables";

/**
 * Carousel. The fixture mounts six slides per variant; a slide is the item
 * container and its outline draws the focus ring. Hover, focus and pressed
 * paint an on-surface state layer. The carousel has no disabled item.
 */
const tables: ComponentTables = {
  parts: {
    container: "first",
    "state-layer": "firstLayer",
    "pressed.state-layer": "firstLayer",
    "focus-visible.indicator.color": "focusRing",
  },
  cases: [
    { match: { state: "hover" }, fixtureCase: "multi-browse/hover" },
    { match: { state: "focus-visible" }, fixtureCase: "multi-browse/focus" },
    { match: { state: "pressed" }, fixtureCase: "multi-browse/pressed" },
    { match: { state: "disabled" }, fixtureCase: "multi-browse/disabled" },
    { match: { state: "rest" }, fixtureCase: "multi-browse/base/light" },
  ],
  declared: [
    { suffix: "carousel-item.container.shadow-color", reason: "The carousel item at rest has no elevation shadow paint (Level0)." },
  ],
};

export default tables;
