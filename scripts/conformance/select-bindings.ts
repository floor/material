import type { Aspect, Probe, RowSpec, SpecReference } from "./matrix-types";

// The select's CSS-measurable tokens, bound against M3's own select token
// table (the "Text field - Select, filled/outlined" sets on the text-fields
// specs page; every row's M3 token name is cited in conformance/spec-values.json)
// and against the Compose autocomplete token files at the conformance pin.
// The field's leading-icon tokens stay unbound: the select exposes no leading
// icon slot on its field, so there is no element to measure.

type SelectRow = [
  key: string, property: string, aspect: Aspect, state: string,
  token: string | undefined, probe: Probe, fixture: string,
];
const css = (part: string, style: string): Probe => ({ part, style });
const width = (part: string): Probe => ({ part, box: "width" });
const height = (part: string): Probe => ({ part, box: "height" });
const colour = (part: string): Probe => ({ part, style: "backgroundColor" });
const corner = (part: string): Probe => ({ part, style: "borderTopLeftRadius" });
const elevation = (part: string): Probe => ({ part, read: "elevation" });

const filledField: SelectRow[] = [
  ["active-indicator-colour", "Active indicator colour", "colour", "rest", "TextFieldActiveIndicatorColor", css("input", "borderBottomColor"), "light/rest"],
  ["active-indicator-height", "Active indicator height", "size", "rest", "TextFieldActiveIndicatorHeight", css("input", "borderBottomWidth"), "light/rest"],
  ["caret-colour", "Caret colour", "colour", "focus", "TextFieldCaretColor", css("input", "caretColor"), "light/focus"],
  ["container-colour", "Container colour", "colour", "rest", "TextFieldContainerColor", css("input", "backgroundColor"), "light/rest"],
  ["container-shape", "Container shape", "shape", "rest", "TextFieldContainerShape", corner("input"), "light/rest"],
  ["field-height", "Field height", "size", "", undefined, height("field"), "light/rest"],
  ["input-colour", "Input colour", "colour", "rest", "FieldInputTextColor", css("input", "color"), "light/rest"],
  ["input-typography", "Input typography", "typography", "rest", "FieldInputTextFont", css("input", "fontSize"), "light/rest"],
  ["label-colour", "Label colour", "colour", "rest", "FieldLabelTextColor", css("label", "color"), "light/rest"],
  ["label-typography", "Label typography", "typography", "rest", "FieldLabelTextFont", css("label", "fontSize"), "light/rest"],
  ["supporting-colour", "Supporting text colour", "colour", "rest", "FieldSupportingTextColor", css("helper", "color"), "light/rest"],
  ["supporting-typography", "Supporting text typography", "typography", "rest", "FieldSupportingTextFont", css("helper", "fontSize"), "light/rest"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "rest", "TextFieldTrailingIconColor", css("indicatorIcon", "color"), "light/rest"],
  ["trailing-icon", "Trailing icon size", "size", "", "TextFieldTrailingIconSize", width("indicatorIcon"), "light/rest"],
  ["active-indicator-colour", "Active indicator colour", "colour", "hover", "TextFieldHoverActiveIndicatorColor", css("input", "borderBottomColor"), "light/hover"],
  ["active-indicator-height", "Active indicator height", "size", "hover", "TextFieldHoverActiveIndicatorHeight", css("input", "borderBottomWidth"), "light/hover"],
  ["input-colour", "Input colour", "colour", "hover", "FieldHoverInputTextColor", css("input", "color"), "light/hover"],
  ["label-colour", "Label colour", "colour", "hover", "FieldHoverLabelTextColor", css("label", "color"), "light/hover"],
  ["supporting-colour", "Supporting text colour", "colour", "hover", "FieldHoverSupportingTextColor", css("helper", "color"), "light/hover"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "hover", "TextFieldHoverTrailingIconColor", css("indicatorIcon", "color"), "light/hover"],
  ["active-indicator-colour", "Active indicator colour", "colour", "focus", "TextFieldFocusActiveIndicatorColor", css("indicator", "backgroundColor"), "light/focus"],
  ["active-indicator-height", "Active indicator height", "size", "focus", "TextFieldFocusActiveIndicatorHeight", css("indicator", "height"), "light/focus"],
  ["input-colour", "Input colour", "colour", "focus", "FieldFocusInputTextColor", css("input", "color"), "light/focus"],
  ["label-colour", "Label colour", "colour", "focus", "FieldFocusLabelTextColor", css("label", "color"), "light/focus"],
  ["supporting-colour", "Supporting text colour", "colour", "focus", "FieldFocusSupportingTextColor", css("helper", "color"), "light/focus"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "focus", "TextFieldFocusTrailingIconColor", css("indicatorIcon", "color"), "light/focus"],
  ["active-indicator-colour", "Active indicator colour", "colour", "disabled", "TextFieldDisabledActiveIndicatorColor", css("input", "borderBottomColor"), "light/disabled"],
  ["active-indicator-height", "Active indicator height", "size", "disabled", "TextFieldDisabledActiveIndicatorHeight", css("input", "borderBottomWidth"), "light/disabled"],
  ["active-indicator-opacity", "Active indicator opacity", "other", "disabled", "TextFieldDisabledActiveIndicatorOpacity", { part: "input", read: "opacity", paint: "borderBottomColor" }, "light/disabled"],
  ["container-colour", "Container colour", "colour", "disabled", "TextFieldDisabledContainerColor", css("input", "backgroundColor"), "light/disabled"],
  ["container-opacity", "Container opacity", "other", "disabled", "TextFieldDisabledContainerOpacity", { part: "input", read: "opacity", paint: "backgroundColor" }, "light/disabled"],
  ["input-colour", "Input colour", "colour", "disabled", "FieldDisabledInputTextColor", css("input", "webkitTextFillColor"), "light/disabled"],
  ["input-opacity", "Input opacity", "other", "disabled", "FieldDisabledInputTextOpacity", { part: "input", read: "opacity", paint: "webkitTextFillColor" }, "light/disabled"],
  ["label-colour", "Label colour", "colour", "disabled", "FieldDisabledLabelTextColor", css("label", "color"), "light/disabled"],
  ["label-opacity", "Label opacity", "other", "disabled", "FieldDisabledLabelTextOpacity", { part: "label", read: "opacity", paint: "color" }, "light/disabled"],
  ["supporting-colour", "Supporting text colour", "colour", "disabled", "FieldDisabledSupportingTextColor", css("helper", "color"), "light/disabled"],
  ["supporting-opacity", "Supporting text opacity", "other", "disabled", "FieldDisabledSupportingTextOpacity", { part: "helper", read: "opacity", paint: "color", opacityAncestor: "support" }, "light/disabled"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "disabled", "TextFieldDisabledTrailingIconColor", css("indicatorIcon", "color"), "light/disabled"],
  ["trailing-icon-opacity", "Trailing icon opacity", "other", "disabled", "TextFieldDisabledTrailingIconOpacity", { part: "trailing", read: "opacity", paint: "color" }, "light/disabled"],
  ["active-indicator-colour", "Active indicator colour", "colour", "error-rest", "TextFieldErrorActiveIndicatorColor", css("input", "borderBottomColor"), "light/error-rest"],
  ["input-colour", "Input colour", "colour", "error-rest", "FieldErrorInputTextColor", css("input", "color"), "light/error-rest"],
  ["label-colour", "Label colour", "colour", "error-rest", "FieldErrorLabelTextColor", css("label", "color"), "light/error-rest"],
  ["supporting-colour", "Supporting text colour", "colour", "error-rest", "FieldErrorSupportingTextColor", css("helper", "color"), "light/error-rest"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "error-rest", "TextFieldErrorTrailingIconColor", css("indicatorIcon", "color"), "light/error-rest"],
  ["active-indicator-colour", "Active indicator colour", "colour", "error-focus", "TextFieldErrorFocusActiveIndicatorColor", css("indicator", "backgroundColor"), "light/error-focus"],
  ["caret-colour", "Caret colour", "colour", "error-focus", "TextFieldErrorFocusCaretColor", css("input", "caretColor"), "light/error-focus"],
  ["input-colour", "Input colour", "colour", "error-focus", "FieldErrorFocusInputTextColor", css("input", "color"), "light/error-focus"],
  ["label-colour", "Label colour", "colour", "error-focus", "FieldErrorFocusLabelTextColor", css("label", "color"), "light/error-focus"],
  ["supporting-colour", "Supporting text colour", "colour", "error-focus", "FieldErrorFocusSupportingTextColor", css("helper", "color"), "light/error-focus"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "error-focus", "TextFieldErrorFocusTrailingIconColor", css("indicatorIcon", "color"), "light/error-focus"],
  ["active-indicator-colour", "Active indicator colour", "colour", "error-hover", "TextFieldErrorHoverActiveIndicatorColor", css("input", "borderBottomColor"), "light/error-hover"],
  ["input-colour", "Input colour", "colour", "error-hover", "FieldErrorHoverInputTextColor", css("input", "color"), "light/error-hover"],
  ["label-colour", "Label colour", "colour", "error-hover", "FieldErrorHoverLabelTextColor", css("label", "color"), "light/error-hover"],
  ["supporting-colour", "Supporting text colour", "colour", "error-hover", "FieldErrorHoverSupportingTextColor", css("helper", "color"), "light/error-hover"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "error-hover", "TextFieldErrorHoverTrailingIconColor", css("indicatorIcon", "color"), "light/error-hover"],
];

const outlinedField: SelectRow[] = [
  ["caret-colour", "Caret colour", "colour", "focus", "TextFieldCaretColor", css("input", "caretColor"), "light/focus"],
  ["field-colour", "Field tone", "colour", "", "TextFieldContainerColor", colour("field"), "light/rest"],
  ["container-shape", "Container shape", "shape", "rest", "TextFieldContainerShape", corner("outline"), "light/rest"],
  ["field-height", "Field height", "size", "", undefined, height("field"), "light/rest"],
  ["input-colour", "Input colour", "colour", "rest", "FieldInputTextColor", css("input", "color"), "light/rest"],
  ["input-typography", "Input typography", "typography", "rest", "FieldInputTextFont", css("input", "fontSize"), "light/rest"],
  ["label-colour", "Label colour", "colour", "rest", "FieldLabelTextColor", css("label", "color"), "light/rest"],
  ["label-typography", "Label typography", "typography", "rest", "FieldLabelTextFont", css("label", "fontSize"), "light/rest"],
  ["outline-colour", "Outline colour", "colour", "rest", "TextFieldOutlineColor", css("outline", "borderTopColor"), "light/rest"],
  ["outline-width", "Outline width", "size", "rest", "TextFieldOutlineWidth", css("outline", "borderTopWidth"), "light/rest"],
  ["supporting-colour", "Supporting text colour", "colour", "rest", "FieldSupportingTextColor", css("helper", "color"), "light/rest"],
  ["supporting-typography", "Supporting text typography", "typography", "rest", "FieldSupportingTextFont", css("helper", "fontSize"), "light/rest"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "rest", "TextFieldTrailingIconColor", css("indicatorIcon", "color"), "light/rest"],
  ["trailing-icon", "Trailing icon size", "size", "", "TextFieldTrailingIconSize", width("indicatorIcon"), "light/rest"],
  ["input-colour", "Input colour", "colour", "hover", "FieldHoverInputTextColor", css("input", "color"), "light/hover"],
  ["label-colour", "Label colour", "colour", "hover", "FieldHoverLabelTextColor", css("label", "color"), "light/hover"],
  ["outline-colour", "Outline colour", "colour", "hover", "TextFieldHoverOutlineColor", css("outline", "borderTopColor"), "light/hover"],
  ["outline-width", "Outline width", "size", "hover", "TextFieldHoverOutlineWidth", css("outline", "borderTopWidth"), "light/hover"],
  ["supporting-colour", "Supporting text colour", "colour", "hover", "FieldHoverSupportingTextColor", css("helper", "color"), "light/hover"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "hover", "TextFieldHoverTrailingIconColor", css("indicatorIcon", "color"), "light/hover"],
  ["input-colour", "Input colour", "colour", "focus", "FieldFocusInputTextColor", css("input", "color"), "light/focus"],
  ["label-colour", "Label colour", "colour", "focus", "FieldFocusLabelTextColor", css("label", "color"), "light/focus"],
  ["outline-colour", "Outline colour", "colour", "focus", "TextFieldFocusOutlineColor", css("outline", "borderTopColor"), "light/focus"],
  ["outline-width", "Outline width", "size", "focus", "TextFieldFocusOutlineWidth", css("outline", "borderTopWidth"), "light/focus"],
  ["supporting-colour", "Supporting text colour", "colour", "focus", "FieldFocusSupportingTextColor", css("helper", "color"), "light/focus"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "focus", "TextFieldFocusTrailingIconColor", css("indicatorIcon", "color"), "light/focus"],
  ["input-colour", "Input colour", "colour", "disabled", "FieldDisabledInputTextColor", css("input", "webkitTextFillColor"), "light/disabled"],
  ["input-opacity", "Input opacity", "other", "disabled", "FieldDisabledInputTextOpacity", { part: "input", read: "opacity", paint: "webkitTextFillColor" }, "light/disabled"],
  ["label-colour", "Label colour", "colour", "disabled", "FieldDisabledLabelTextColor", css("label", "color"), "light/disabled"],
  ["label-opacity", "Label opacity", "other", "disabled", "FieldDisabledLabelTextOpacity", { part: "label", read: "opacity", paint: "color" }, "light/disabled"],
  ["outline-colour", "Outline colour", "colour", "disabled", "TextFieldDisabledOutlineColor", css("outline", "borderTopColor"), "light/disabled"],
  ["outline-opacity", "Outline opacity", "other", "disabled", "TextFieldDisabledOutlineOpacity", { part: "outline", read: "opacity", paint: "borderTopColor" }, "light/disabled"],
  ["outline-width", "Outline width", "size", "disabled", "TextFieldDisabledOutlineWidth", css("outline", "borderTopWidth"), "light/disabled"],
  ["supporting-colour", "Supporting text colour", "colour", "disabled", "FieldDisabledSupportingTextColor", css("helper", "color"), "light/disabled"],
  ["supporting-opacity", "Supporting text opacity", "other", "disabled", "FieldDisabledSupportingTextOpacity", { part: "helper", read: "opacity", paint: "color", opacityAncestor: "support" }, "light/disabled"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "disabled", "TextFieldDisabledTrailingIconColor", css("indicatorIcon", "color"), "light/disabled"],
  ["trailing-icon-opacity", "Trailing icon opacity", "other", "disabled", "TextFieldDisabledTrailingIconOpacity", { part: "trailing", read: "opacity", paint: "color" }, "light/disabled"],
  ["caret-colour", "Caret colour", "colour", "error-focus", "TextFieldErrorFocusCaretColor", css("input", "caretColor"), "light/error-focus"],
  ["input-colour", "Input colour", "colour", "error-focus", "FieldErrorFocusInputTextColor", css("input", "color"), "light/error-focus"],
  ["label-colour", "Label colour", "colour", "error-focus", "FieldErrorFocusLabelTextColor", css("label", "color"), "light/error-focus"],
  ["outline-colour", "Outline colour", "colour", "error-focus", "TextFieldErrorFocusOutlineColor", css("outline", "borderTopColor"), "light/error-focus"],
  ["supporting-colour", "Supporting text colour", "colour", "error-focus", "FieldErrorFocusSupportingTextColor", css("helper", "color"), "light/error-focus"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "error-focus", "TextFieldErrorFocusTrailingIconColor", css("indicatorIcon", "color"), "light/error-focus"],
  ["input-colour", "Input colour", "colour", "error-hover", "FieldErrorHoverInputTextColor", css("input", "color"), "light/error-hover"],
  ["label-colour", "Label colour", "colour", "error-hover", "FieldErrorHoverLabelTextColor", css("label", "color"), "light/error-hover"],
  ["outline-colour", "Outline colour", "colour", "error-hover", "TextFieldErrorHoverOutlineColor", css("outline", "borderTopColor"), "light/error-hover"],
  ["supporting-colour", "Supporting text colour", "colour", "error-hover", "FieldErrorHoverSupportingTextColor", css("helper", "color"), "light/error-hover"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "error-hover", "TextFieldErrorHoverTrailingIconColor", css("indicatorIcon", "color"), "light/error-hover"],
  ["input-colour", "Input colour", "colour", "error-rest", "FieldErrorInputTextColor", css("input", "color"), "light/error-rest"],
  ["label-colour", "Label colour", "colour", "error-rest", "FieldErrorLabelTextColor", css("label", "color"), "light/error-rest"],
  ["outline-colour", "Outline colour", "colour", "error-rest", "TextFieldErrorOutlineColor", css("outline", "borderTopColor"), "light/error-rest"],
  ["supporting-colour", "Supporting text colour", "colour", "error-rest", "FieldErrorSupportingTextColor", css("helper", "color"), "light/error-rest"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "error-rest", "TextFieldErrorTrailingIconColor", css("indicatorIcon", "color"), "light/error-rest"],
];

// The open menu. The M3 select token table carries these as menu tokens with
// no Compose autocomplete symbol; the rows stay bound to the M3 names through
// conformance/spec-values.json and measure the popup case. The container rows
// and the selected row measure the baseline popup: the select's token set is
// the opt-in baseline look, while the default popup is the menu's expressive
// surface (owner decision 2026-12-14), which the menu family measures.
const menu: SelectRow[] = [
  ["menu-container-colour", "Menu container colour", "colour", "popup", "MenuContainerColor", colour("popup"), "light/popup-baseline"],
  ["menu-container-elevation", "Menu container elevation", "elevation", "popup", "MenuContainerElevation", elevation("popup"), "light/popup-baseline"],
  ["menu-container-shape", "Menu container shape", "shape", "popup", "MenuContainerShape", corner("popup"), "light/popup-baseline"],
  ["option-height", "Inline popup option height", "size", "popup-inline", undefined, height("option"), "light/popup"],
  ["option-height", "Top-layer popup option height", "size", "popup-top-layer", undefined, height("option"), "popup-top"],
  ["selected-option-colour", "Selected option container colour", "colour", "popup", undefined, colour("selected"), "light/popup-baseline"],
  ["option-label-colour", "Option label colour", "colour", "popup", undefined, css("optionText", "color"), "light/popup"],
  // LabelLarge and TitleSmall share identical (14px / 500 / 20px / 0.1px) metrics;
  // probing fontWeight verifies the role directly while the m3/* rows check all 4 metrics.
  ["option-label-typography", "Option label typography", "typography", "popup", undefined, css("optionText", "fontWeight"), "light/popup"],
  ["option-leading-icon-size", "Option leading icon size", "size", "popup", undefined, width("optionIcon"), "light/popup"],
  ["option-leading-icon-colour", "Option leading icon colour", "colour", "popup", undefined, css("optionIcon", "color"), "light/popup"],
  // The popup case populates the field: the label reads in its painted size,
  // after the float transform's scale.
  ["populated-label-size", "Populated label size", "size", "popup", undefined, css("label", "fontSize"), "light/popup"],
  ["populated-label-line-height", "Populated label line height", "size", "popup", undefined, css("label", "lineHeight"), "light/popup"],
];

const bind = (variant: "filled" | "outlined", componentTokens: string, rows: SelectRow[]): RowSpec[] =>
  rows.map(([key, property, aspect, state, token, probe, fixture]): RowSpec => [
    // An empty state keeps the two-segment ids the last release published.
    state ? `${key}/${variant}/${state}` : `${key}/${variant}`, property, aspect, `${variant}/${fixture}`, probe,
    token ? `${componentTokens}.${token}` : undefined, variant,
  ]);

const selectM3Specs: RowSpec[] = (["filled", "outlined"] as const).flatMap((variant): RowSpec[] => [
  [
    `m3/${variant}-select/text-field/input-text/font`,
    "Input text font",
    "typography",
    `${variant}/light/rest`,
    css("input", "fontFamily"),
    undefined,
    variant,
    `md.comp.${variant}-select.text-field.input-text.font`,
    {
      value: "Google Sans Text",
      url: "https://m3.material.io/components/text-fields/specs",
      section: `Tokens & specs · md.comp.${variant}-select.text-field.input-text.font`,
      read: "2026-12-06",
    },
  ],
  [
    `m3/${variant}-select/text-field/label-text/font`,
    "Label text font",
    "typography",
    `${variant}/light/rest`,
    css("label", "fontFamily"),
    undefined,
    variant,
    `md.comp.${variant}-select.text-field.label-text.font`,
    {
      value: "Google Sans Text",
      url: "https://m3.material.io/components/text-fields/specs",
      section: `Tokens & specs · md.comp.${variant}-select.text-field.label-text.font`,
      read: "2026-12-06",
    },
  ],
  [
    `m3/${variant}-select/text-field/supporting-text/font`,
    "Supporting text font",
    "typography",
    `${variant}/light/rest`,
    css("helper", "fontFamily"),
    undefined,
    variant,
    `md.comp.${variant}-select.text-field.supporting-text.font`,
    {
      value: "Google Sans Text",
      url: "https://m3.material.io/components/text-fields/specs",
      section: `Tokens & specs · md.comp.${variant}-select.text-field.supporting-text.font`,
      read: "2026-12-06",
    },
  ],
  [
    `m3/${variant}-select/menu/list-item/label-text/font`,
    "Menu item label text font",
    "typography",
    `${variant}/probe/menu`,
    css("optionText", "fontFamily"),
    undefined,
    variant,
    `md.comp.${variant}-select.menu.list-item.label-text.font`,
    {
      value: "Google Sans Text",
      url: "https://m3.material.io/components/text-fields/specs",
      section: `Tokens & specs · md.comp.${variant}-select.menu.list-item.label-text.font`,
      read: "2026-12-06",
    },
  ],
  [
    `m3/${variant}-select/menu/divider/color`,
    "Menu divider color",
    "colour",
    `${variant}/probe/menu`,
    colour("divider"),
    undefined,
    variant,
    `md.comp.${variant}-select.menu.divider.color`,
    {
      value: "SurfaceVariant",
      url: "https://m3.material.io/components/text-fields/specs",
      section: `Tokens & specs · md.comp.${variant}-select.menu.divider.color`,
      read: "2026-12-06",
    },
  ],
  [
    `m3/${variant}-select/menu/divider/height`,
    "Menu divider height",
    "size",
    `${variant}/probe/menu`,
    height("divider"),
    undefined,
    variant,
    `md.comp.${variant}-select.menu.divider.height`,
    {
      value: "1dp",
      url: "https://m3.material.io/components/text-fields/specs",
      section: `Tokens & specs · md.comp.${variant}-select.menu.divider.height`,
      read: "2026-12-06",
    },
  ],
  [
    `m3/${variant}-select/menu/cascading-menu-indicator/icon/color`,
    "Cascading menu indicator icon color",
    "colour",
    `${variant}/probe/menu`,
    colour("submenuArrow"),
    undefined,
    variant,
    `md.comp.${variant}-select.menu.cascading-menu-indicator.icon.color`,
    {
      value: "OnSurfaceVariant",
      url: "https://m3.material.io/components/text-fields/specs",
      section: `Tokens & specs · md.comp.${variant}-select.menu.cascading-menu-indicator.icon.color`,
      read: "2026-12-06",
    },
  ],
  [
    `m3/${variant}-select/menu/cascading-menu-indicator/icon/size`,
    "Cascading menu indicator icon size",
    "size",
    `${variant}/probe/menu`,
    css("submenuArrow", "width"),
    undefined,
    variant,
    `md.comp.${variant}-select.menu.cascading-menu-indicator.icon.size`,
    {
      value: "24dp",
      url: "https://m3.material.io/components/text-fields/specs",
      section: `Tokens & specs · md.comp.${variant}-select.menu.cascading-menu-indicator.icon.size`,
      read: "2026-12-06",
    },
  ],
]);

const selectHoverStateLayerSpecs: RowSpec[] = (["filled", "outlined"] as const).flatMap(variant =>
  (["hover", "error.hover"] as const).flatMap(state => {
    const fixture = state === "hover" ? `${variant}/light/hover` : `${variant}/light/error-hover`;
    return (["color", "opacity"] as const).map((metric): RowSpec => {
      const token = `md.comp.${variant}-select.text-field.${state}.state-layer.${metric}`;
      const spec: SpecReference = {
        value: metric === "color" ? "OnSurface" : "0.08",
        url: "https://m3.material.io/components/text-fields/specs",
        section: `Tokens & specs · ${token}`,
        read: "2026-12-06",
      };
      const probe: Probe = metric === "color"
        ? { part: "input", style: "backgroundImage", gradientLayer: true }
        : { part: "input", read: "opacity", paint: "backgroundImage" };
      return [
        `m3/${variant}-select/text-field/${state.replaceAll(".", "/")}/state-layer/${metric}`,
        metric === "color" ? "Hover state layer colour" : "Hover state layer opacity",
        "colour",
        fixture,
        probe,
        undefined,
        variant,
        token,
        spec,
      ];
    });
  }),
);

export const selectCoverageSpecs: RowSpec[] = [
  ...bind("filled", "FilledAutocompleteTokens", [...filledField, ...menu]),
  ...bind("outlined", "OutlinedAutocompleteTokens", [...outlinedField, ...menu]),
  ...selectM3Specs,
  ...selectHoverStateLayerSpecs,
];
