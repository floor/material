import type { ComponentTables } from "../token-tables";

/**
 * The bottom app bar fixture renders the plain bar and the bar with an end or
 * centred FAB. The plain case is the M3 80 dp bar; the bar with a FAB is the
 * 72 dp token, already measured by the approved end-FAB row.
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
    { suffix: "with-fab.container.height", reason: "the shared property table has no rule for the with-fab.* tail; the approved end-FAB row measures the 72dp bar" },
    { suffix: "container.surface-tint-layer.color", reason: "The shared table has no surface-tint-layer rule; the library paints no surface tint layer on the plain bar." },
  ],
};

export default tables;
