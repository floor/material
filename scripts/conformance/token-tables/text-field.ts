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
  approved: {
    "md.comp.filled-autocomplete.text-field.container.shape": "text-field/container-shape/filled/rest",
    ...Object.fromEntries(
      (["filled-text-field", "filled-autocomplete.text-field"] as const).flatMap(prefix =>
        (["hover", "error.hover"] as const).flatMap(state =>
          (["color", "opacity"] as const).map(metric => [
            `md.comp.${prefix}.${state}.state-layer.${metric}`,
            `text-field/m3/${prefix.replaceAll(".", "/")}/${state.replaceAll(".", "/")}/state-layer/${metric}`,
          ]),
        ),
      ),
    ),
  },
  manual: [
    { suffix: "state-layer.color", reason: "The fixture has no independent field state-layer paint probe. Filled hover paints a CSS gradient." },
    { suffix: "state-layer.opacity", reason: "The fixture has no independent field state-layer opacity probe. Filled hover paints a CSS gradient." },
    ...["outlined-autocomplete.text-field", "outlined-text-field"].flatMap(prefix =>
      ["size", "line-height"].map(metric => ({
        suffix: `md.comp.${prefix}.label-text.populated.${metric}`,
        reason: "The probe reads the unscaled 16px/24px typography. The outlined label scales by 0.75, so compare painted metrics separately, including the 18px scaled line height against the 16px spec.",
      })),
    ),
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
