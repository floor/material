import type { ComponentTables } from "../token-tables";

/**
 * The bottom app bar fixture renders the plain bar and the bar with an end or
 * centred FAB. Material's measurements drawing shows one 80 dp container height
 * for every configuration, matching Compose; the published with-fab token
 * table lists 72 dp. The approved rows record the 80 dp bar.
 */
const tables: ComponentTables = {
  parts: {
    container: "root",
    "container.color": "root",
    "container.height": "root",
    "container.elevation": "root",
    "container.shape": "root",
  },
  cases: [
    { match: { state: "rest" }, fixtureCase: "plain/base/light" },
  ],
  approved: {
    "md.comp.bottom-app-bar.container.color": "bottom-app-bar/container-colour/no-fab/rest",
    "md.comp.bottom-app-bar.container.height": "bottom-app-bar/container-height/no-fab/rest",
    "md.comp.bottom-app-bar.with-fab.container.height": "bottom-app-bar/container-height/end-fab/rest",
  },
  manual: [
    { suffix: "with-fab.container.height", reason: "the shared property table has no rule for the with-fab.* tail; the approved end-FAB row measures the 80dp container height shown in the measurements drawing and Compose" },
    { suffix: "container.surface-tint-layer.color", reason: "The shared table has no surface-tint-layer rule; the library paints no surface tint layer on the plain bar." },
  ],
};

export default tables;
