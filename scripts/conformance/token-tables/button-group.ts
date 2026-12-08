import type { ComponentTables } from "../token-tables";

const sizes = ["xs", "s", "m", "l", "xl"];

export default {
  parts: {
    "container.height": "middle",
    "between-space": "group",
  },
  cases: sizes.flatMap(size => [
    { match: { variant: "standard", size }, fixtureCase: `standard/${size}/rest` },
    { match: { variant: "connected", size }, fixtureCase: `connected/round/${size}/rest` },
    { match: { variant: "connected", size, state: "pressed" }, fixtureCase: `connected/${size}/pressed (middle)` },
    { match: { variant: "connected", size, toggle: "selected" }, fixtureCase: `connected/round/${size}/selected` },
    { match: { variant: "standard", size, state: "pressed" }, fixtureCase: `standard/${size}/pressed (middle)` },
  ]),
  manual: [
    { suffix: "container.shape", reason: "Connected group shape is measured at the two outer ends by approved rows. The shared shape probe reads all four corners of one part." },
    { suffix: "inner-corner.corner-size", reason: "Approved rows select the connected seam corner for each state. The shared half-corner rule requires a split-button half." },
    { suffix: "item.width.multiplier", reason: "Approved rows compare the pressed and resting item width. The property table has no width-ratio rule." },
  ],
} satisfies ComponentTables;
