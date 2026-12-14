import type { ComponentTables } from "../token-tables";

const variants = ["filled", "outlined"] as const;
const fieldStates = [["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["disabled", "disabled"]] as const;

const tables: ComponentTables = {
  parts: {
    container: "input", "container.height": "field", "label-text": "label", "input-text": "input", "supporting-text": "helper",
    "leading-icon": "leadingIcon", "trailing-icon": "trailingIcon",
    "disabled.leading-icon": "leading", "disabled.trailing-icon": "trailing",
    "active-indicator": "indicator", "outline.color": "outline", "outline.width": "outline", "outline.opacity": "outline",
    "indicator.outline.color": "outline", "indicator.outline.thickness": "outline",
  },
  propertyAliases: {
    "active-indicator.thickness": "active-indicator.height",
    "indicator.outline.color": "outline.color",
    "indicator.outline.thickness": "outline.width",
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
  // Filled hover draws the state layer as a gradient on the input. The colour
  // reader scores a solid background, so those tokens stay hand-measured or
  // unbound. Outlined hover draws no layer; its rows are hand-measured.
  manual: [
    { suffix: "state-layer.color", reason: "Filled hover paints the state layer as a CSS gradient on the input. Outlined hover paints no state layer; those rows are hand-measured." },
    { suffix: "state-layer.opacity", reason: "Filled hover paints the state layer as a CSS gradient on the input. Outlined hover paints no state layer; those rows are hand-measured." },
  ],
  cases: variants.flatMap(variant => [
    // Resting unpopulated label-text metrics come from light/rest; coverage/rest
    // mounts a populated field so input text is painted, which floats the label.
    {
      match: { variant, state: "rest" },
      fixtureCase: `${variant}/light/rest`,
      properties: ["label-text.line-height", "label-text.size", "label-text.weight", "label-text.tracking"],
    },
    ...fieldStates.flatMap(([state, fixture]) => [
      { match: { variant, state }, fixtureCase: `${variant}/coverage/${fixture}` },
      ...(state !== "disabled" ? [{ match: { variant, state, scope: "error" as const }, fixtureCase: `${variant}/coverage/error-${fixture}` }] : []),
    ]),
    { match: { variant, scope: "populated" }, fixtureCase: `${variant}/coverage/rest` },
  ]),
};

export default tables;
