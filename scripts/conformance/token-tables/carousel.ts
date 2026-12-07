import type { ComponentTables } from "../token-tables";

/**
 * Carousel. The fixture mounts six slides per variant; a slide is the item
 * container and its ::after draws the focus ring. The carousel has no separate
 * state-layer paint or disabled item.
 */
const tables: ComponentTables = {
  parts: {
    container: "first",
    "focus-visible.indicator.color": "focusRing",
  },
  cases: [
    { match: { state: "hover" }, fixtureCase: "multi-browse/hover" },
    { match: { state: "focus-visible" }, fixtureCase: "multi-browse/focus" },
    { match: { state: "pressed" }, fixtureCase: "multi-browse/pressed" },
    { match: { state: "rest" }, fixtureCase: "multi-browse/base/light" },
  ],
  manual: [
    { suffix: "state-layer.color", reason: "The carousel item does not paint a separate state layer." },
    { suffix: "state-layer.opacity", reason: "The carousel item does not paint a separate state layer." },
    { suffix: "carousel-item.container.shadow-color", reason: "The carousel item at rest has no elevation shadow paint." },
  ],
};

export default tables;
