import type { ComponentTables } from "../token-tables";

/**
 * The bottom app bar fixture renders the plain bar and the bar with an
 * end or centred FAB. The plain case is the M3 80 dp bar; the with-FAB
 * cases cite the same ContainerHeight token, so the height token binds to
 * the plain case and the FAB cases stay manual.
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
  },
  manual: [
    { suffix: "with-fab.container.height", reason: "The fixture's end-FAB and centred-FAB height rows cite the same ContainerHeight token; a generated row would duplicate the approved plain row." },
    { suffix: "container.surface-tint-layer.color", reason: "The shared table has no surface-tint-layer rule; the library paints no surface tint layer on the plain bar." },
  ],
};

export default tables;
