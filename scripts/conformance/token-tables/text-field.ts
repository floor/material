import type { ComponentTables } from "../token-tables";

const variants = ["filled", "outlined"] as const;
const fieldStates = [["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["disabled", "disabled"]] as const;

const tables: ComponentTables = {
  parts: {
    container: "input", "container.height": "field", "label-text": "label", "input-text": "input", "supporting-text": "helper",
    "leading-icon": "leadingIcon", "trailing-icon": "trailingIcon",
    "disabled.leading-icon": "leading", "disabled.trailing-icon": "trailing",
    "active-indicator": "indicator", "outline.color": "outline", "outline.width": "outline", "outline.opacity": "outline",
  },
  manual: [
    { suffix: "state-layer.color", reason: "The fixture has no independent field state-layer paint probe. Filled hover paints a CSS gradient." },
    { suffix: "state-layer.opacity", reason: "The fixture has no independent field state-layer opacity probe. Filled hover paints a CSS gradient." },
  ],
  cases: variants.flatMap(variant => [
    ...fieldStates.flatMap(([state, fixture]) => [
      { match: { variant, state }, fixtureCase: `${variant}/coverage/${fixture}` },
      ...(state !== "disabled" ? [{ match: { variant, state, scope: "error" as const }, fixtureCase: `${variant}/coverage/error-${fixture}` }] : []),
    ]),
    { match: { variant, scope: "populated" }, fixtureCase: `${variant}/coverage/rest` },
  ]),
};

export default tables;
