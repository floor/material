import type { ComponentTables } from "../token-tables";

const tables: ComponentTables = {
  parts: { container: "divider" },
  cases: [{ match: {}, fixtureCase: "full-width/horizontal/ltr/light" }],
  approved: {
    "md.comp.divider.color": "divider/colour/horizontal",
    "md.comp.divider.thickness": "divider/thickness/horizontal",
  },
  manual: [
    { suffix: "thickness", reason: "The approved rows measure height for horizontal dividers and width for vertical dividers." },
  ],
};

export default tables;
