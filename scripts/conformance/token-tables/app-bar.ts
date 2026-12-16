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
    { match: { size: "s", scope: "with-subtitle" }, fixtureCase: "probe/small/native-subtitle" },
    { match: { size: "m", scope: "with-subtitle" }, fixtureCase: "probe/medium/native-subtitle" },
    { match: { size: "l", scope: "with-subtitle" }, fixtureCase: "probe/large/native-subtitle" },
    { match: { scope: "with-subtitle" }, fixtureCase: "small/subtitle" },
    { match: { variant: "medium-flexible", scope: "with-subtitle" }, fixtureCase: "small/subtitle" },
    { match: { variant: "large-flexible", scope: "with-subtitle" }, fixtureCase: "large-flexible/subtitle" },
  ],
  approved: {
    "md.comp.app-bar.small.container.height": "app-bar/container-height/small",
    "md.comp.app-bar.small.icon.size": "app-bar/leading-icon-size/small",
    "md.comp.app-bar.container.color": "app-bar/container-colour/small",
    "md.comp.app-bar.on-scroll.container.color": "app-bar/scroll-colour/small",
    "md.comp.app-bar.leading-icon.color": "app-bar/leading-icon-colour/small",
    "md.comp.app-bar.trailing-icon.color": "app-bar/trailing-icon-colour/small",
    "md.comp.app-bar.title.color": "app-bar/title-colour/small",
    "md.comp.app-bar.subtitle.color": "app-bar/subtitle-colour/medium-flexible",
    "md.comp.app-bar.container.shape": "app-bar/container-shape/small",
    "md.comp.app-bar.container.elevation": "app-bar/container-elevation/small",
    "md.comp.app-bar.on-scroll.container.elevation": "app-bar/scroll-elevation/small",
    "md.comp.app-bar.icon.size": "app-bar/trailing-icon-size/common",
    "md.comp.app-bar.small.title.font": "app-bar/title-type/small",
    "md.comp.app-bar.medium.container.height": "app-bar/container-height/medium",
    "md.comp.app-bar.medium.icon.size": "app-bar/leading-icon-size/medium",
    "md.comp.app-bar.medium.title.font": "app-bar/title-type/medium",
    "md.comp.app-bar.medium-flexible.container.height": "app-bar/container-height/medium-flexible",
    "md.comp.app-bar.medium-flexible.with-subtitle.container.height": "app-bar/container-height/medium-flexible/with-subtitle",
    "md.comp.app-bar.medium-flexible.title.font": "app-bar/title-type/medium-flexible",
    "md.comp.app-bar.medium-flexible.subtitle.font": "app-bar/subtitle-type/medium-flexible",
    "md.comp.app-bar.large.container.height": "app-bar/container-height/large",
    "md.comp.app-bar.large.icon.size": "app-bar/leading-icon-size/large",
    "md.comp.app-bar.large.title.font": "app-bar/title-type/large",
    "md.comp.app-bar.large-flexible.container.height": "app-bar/container-height/large-flexible",
    "md.comp.app-bar.large-flexible.with-subtitle.container.height": "app-bar/container-height/large-flexible/with-subtitle",
    "md.comp.app-bar.large-flexible.title.font": "app-bar/title-type/large-flexible",
    "md.comp.app-bar.large-flexible.subtitle.font": "app-bar/subtitle-type/large-flexible",
  },
  declared: [
    ...searchTokens.map(suffix => ({
      suffix,
      reason: "The app bar paints no search field, so this token has no label, container or spacing to measure.",
    })),
    {
      suffix: "avatar.size",
      reason: "The image slot sizes the consumer image with max-inline-size 100% and block-size auto. The component does not paint a 32 dp avatar.",
    },
  ],
  manual: [
    { suffix: "icon-button-space", reason: "The catalogue's space0 alias is unresolved. Approved rows measure the action gap directly." },
    ...["md.comp.app-bar.leading-space", "md.comp.app-bar.trailing-space"].map(suffix => ({
      suffix,
      reason: "The catalogue's space50 alias is unresolved. Approved rows measure the icon inset geometrically.",
    })),
  ],
};

export default tables;
