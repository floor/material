import type { ComponentTables } from "../token-tables";

const tables: ComponentTables = {
  parts: {
    container: "badge",
    "label-text": "badge",
  },
  cases: [
    { match: {}, fixtureCase: "small/base/light" },
    { match: { size: "s" }, fixtureCase: "small/base/light" },
    { match: { size: "l" }, fixtureCase: "large/base/light" },
  ],
  approved: {
    "md.comp.badge.color": "badge/container-colour/small",
    "md.comp.badge.shape": "badge/container-corner/small/rest",
    "md.comp.badge.size": "badge/container-height/small",
    "md.comp.badge.large.color": "badge/container-colour/large",
    "md.comp.badge.large.shape": "badge/container-corner/large/rest",
    "md.comp.badge.large.size": "badge/container-height/large",
    "md.comp.badge.large.label-text.color": "badge/label-colour/large/rest",
  },
};

export default tables;
