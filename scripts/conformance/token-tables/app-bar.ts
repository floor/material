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
    title: "title",
    subtitle: "subtitle",
    "leading-icon": "leadingGlyph",
    "trailing-icon": "trailingGlyph",
  },
  cases: [
    { match: {}, fixtureCase: "small/rest/light" },
    { match: { size: "s" }, fixtureCase: "small/rest/light" },
    { match: { size: "m" }, fixtureCase: "medium/rest/light" },
    { match: { size: "l" }, fixtureCase: "large/rest/light" },
    { match: { variant: "medium-flexible" }, fixtureCase: "small/medium-flexible" },
    { match: { variant: "large-flexible" }, fixtureCase: "small/large-flexible" },
    { match: { scope: "on-scroll" }, fixtureCase: "small/scrolled/light" },
    { match: { scope: "with-subtitle" }, fixtureCase: "small/subtitle" },
    { match: { variant: "medium-flexible", scope: "with-subtitle" }, fixtureCase: "small/subtitle" },
    { match: { variant: "large-flexible", scope: "with-subtitle" }, fixtureCase: "large-flexible/subtitle" },
  ],
  manual: [
    ...searchTokens.map(suffix => ({ suffix, reason: "The search app-bar fixture does not render a search control." })),
    ...["small", "medium", "large"].map(size => ({
      suffix: `${size}.subtitle.font`,
      reason: "A native non-flexible app bar does not render a subtitle.",
    })),
    { suffix: "medium-flexible.subtitle.font", reason: "LabelLarge and TitleSmall share size. The approved comparison reads weight." },
    { suffix: "avatar.size", reason: "The public image slot has no component-owned avatar size." },
    { suffix: "icon-button-space", reason: "The catalogue's space0 alias is unresolved. Approved rows measure the action gap directly." },
    ...["md.comp.app-bar.leading-space", "md.comp.app-bar.trailing-space"].map(suffix => ({
      suffix,
      reason: "The catalogue's space50 alias is unresolved. Approved rows measure the icon inset geometrically.",
    })),
  ],
};

export default tables;
