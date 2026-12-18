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
  // The composite menu list-item .type values are null in the pinned M3
  // catalogue and the Compose 1.5.0 pin declares no menu list-item label-text
  // type token, so the reference side has no comparable value.
  declared: [
    ...variants.map(variant => ({
      suffix: `md.comp.${variant}-autocomplete.menu.list-item.label-text.type`,
      reason: "The measured pair is 14px, weight 500, line-height 20px, tracking 0.1px (LabelLarge). The pinned M3 catalogue carries a null composite .type value and the Compose 1.5.0 pin declares no menu list-item label-text type token (MenuTokens.kt, FilledAutocompleteTokens.kt, OutlinedAutocompleteTokens.kt), so the reference side has no comparable value; the individual font, size, weight, line-height and tracking tokens are measured separately.",
    })),
  ],
  // Filled hover draws the state layer as a gradient on the input. The colour
  // reader scores a solid background, so those tokens stay hand-measured or
  // unbound. Outlined hover paints the on-surface 8% layer on the input in
  // Expressive; outlined autocomplete hover is not implemented (#1306), so
  // its rows are hand-measured.
  manual: [
    { suffix: "state-layer.color", reason: "Filled hover paints the state layer as a CSS gradient on the input. Outlined autocomplete hover is not implemented (#1306)." },
    { suffix: "state-layer.opacity", reason: "Filled hover paints the state layer as a CSS gradient on the input. Outlined autocomplete hover is not implemented (#1306)." },
    // Autocomplete-specific text-field tokens whose M3 values diverge from plain
    // text-field; the library does not implement an autocomplete component (#1306).
    { suffix: "md.comp.filled-autocomplete.text-field.leading-icon.size", reason: "Autocomplete variant not implemented (#1306); plain filled text field uses 24dp." },
    { suffix: "md.comp.filled-autocomplete.text-field.focus.active-indicator.height", reason: "Autocomplete variant not implemented (#1306)." },
    { suffix: "md.comp.outlined-autocomplete.text-field.container.color", reason: "Autocomplete variant not implemented (#1306); plain outlined text field container is transparent." },
    { suffix: "md.comp.outlined-autocomplete.text-field.hover.label-text.color", reason: "Autocomplete variant not implemented (#1306); plain outlined text field hover label is OnSurface." },
    { suffix: "md.comp.outlined-autocomplete.text-field.focus.outline.width", reason: "Autocomplete variant not implemented (#1306); the 3.16 opt-in keeps the baseline 3dp focus outline, while the Expressive default keeps the rest 1px outline-variant line." },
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
