import type { ComponentTables } from "../token-tables";

const searchTokens = [
  "search.container.color",
  "search.label.color",
  "search.leading-space",
  "search.trailing-space",
  "search.on-scroll.container.color",
  "small.search.container.height",
  "small.search.container.shape",
  "small.search.label-text.font",
] as const;

const tables: ComponentTables = {
  parts: {
    container: "root",
    icon: "leadingIcon",
    "label-text": "title",
  },
  cases: [
    { match: {}, fixtureCase: "small/rest/light" },
    { match: { size: "s" }, fixtureCase: "small/rest/light" },
    { match: { size: "m" }, fixtureCase: "medium/rest/light" },
    { match: { size: "l" }, fixtureCase: "large/rest/light" },
    { match: { variant: "medium-flexible" }, fixtureCase: "small/medium-flexible" },
    { match: { variant: "large-flexible" }, fixtureCase: "small/large-flexible" },
  ],
  manual: [
    ...searchTokens.map(suffix => ({ suffix, reason: "The search app-bar fixture does not render a search control." })),
    ...["small", "medium", "large"].map(size => ({
      suffix: `${size}.subtitle.font`,
      reason: "A native non-flexible app bar does not render a subtitle.",
    })),
    { suffix: "avatar.size", reason: "The public image slot has no component-owned avatar size." },
  ],
};

export default tables;
