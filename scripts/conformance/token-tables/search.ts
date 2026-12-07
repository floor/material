import type { ComponentTables } from "../token-tables";

const states = [["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"], ["disabled", "disabled"]] as const;
const presentations = ["contained", "divided"] as const;

const tables: ComponentTables = {
  parts: {
    container: "header", "focus-visible.container": "header", icon: "leadingGlyph",
    "input-text": "input", "supporting-text": "label", "leading-icon": "leadingGlyph", "trailing-icon": "trailingGlyph",
    avatar: "avatar", "view.container": "surface", "view.container.color": "results", "docked.container": "surface", "fullscreen.container": "surface",
    header: "header", bar: "header", results: "results", background: "surface",
    "header.input-text": "input", "header.supporting-text": "label",
    "header.leading-icon": "leadingGlyph", "header.trailing-icon": "trailingGlyph", divider: "divider",
  },
  manual: [{
    suffix: "md.comp.search-view.docked.container.shape",
    reason: "The divided docked view draws upper corners on the header and lower corners on the results. The surface box has no combined corner probe.",
  }],
  cases: [
    ...[undefined, ...presentations].flatMap(variant => [
      ...states.map(([state, fixture]) => ({
        match: { variant, state, scope: "bar" as const },
        fixtureCase: `${variant ?? "contained"}/bar/light/${fixture}`,
      })),
      { match: { variant, scope: "populated" as const }, fixtureCase: `${variant ?? "contained"}/bar/light/populated` },
      { match: { variant, scope: "with-avatar" as const }, fixtureCase: `${variant ?? "contained"}/bar/light/avatar` },
      ...(["view", "docked", "fullscreen"] as const).map(scope => ({
        match: { variant, scope }, fixtureCase: `${variant ?? "divided"}/${scope === "fullscreen" ? scope : "docked"}/light/rest`,
      })),
    ]),
  ],
};

export default tables;
