import type { Aspect, Probe, RowSpec, SpecReference } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

type TextFieldRow = [
  key: string, property: string, aspect: Aspect, state: string,
  token: string | undefined, probe: Probe, fixture: string,
];
const css = (part: string, style: string): Probe => ({ part, style });
const width = (part: string): Probe => ({ part, box: "width" });

const filled: TextFieldRow[] = [
  ["active-indicator-colour", "Active indicator colour", "colour", "rest", "ActiveIndicatorColor", css("input", "borderBottomColor"), "coverage/rest"],
  ["active-indicator-height", "Active indicator height", "size", "rest", "ActiveIndicatorHeight", css("input", "borderBottomWidth"), "coverage/rest"],
  ["caret-colour", "Caret colour", "colour", "focus", "CaretColor", css("input", "caretColor"), "coverage/focus"],
  ["container-colour", "Container colour", "colour", "rest", "ContainerColor", css("input", "backgroundColor"), "coverage/rest"],
  ["container-shape", "Container shape", "shape", "rest", "ContainerShape", css("input", "borderTopLeftRadius"), "coverage/rest"],
  ["active-indicator-colour", "Active indicator colour", "colour", "disabled", "DisabledActiveIndicatorColor", css("input", "borderBottomColor"), "coverage/disabled"],
  ["active-indicator-height", "Active indicator height", "size", "disabled", "DisabledActiveIndicatorHeight", css("input", "borderBottomWidth"), "coverage/disabled"],
  ["active-indicator-opacity", "Active indicator opacity", "other", "disabled", "DisabledActiveIndicatorOpacity", { part: "input", read: "opacity", paint: "borderBottomColor" }, "coverage/disabled"],
  ["container-colour", "Container colour", "colour", "disabled", "DisabledContainerColor", css("input", "backgroundColor"), "coverage/disabled"],
  ["container-opacity", "Container opacity", "other", "disabled", "DisabledContainerOpacity", { part: "input", read: "opacity", paint: "backgroundColor" }, "coverage/disabled"],
  ["input-colour", "Input colour", "colour", "disabled", "DisabledInputColor", css("input", "webkitTextFillColor"), "coverage/disabled"],
  ["input-opacity", "Input opacity", "other", "disabled", "DisabledInputOpacity", { part: "input", read: "opacity", paint: "webkitTextFillColor" }, "coverage/disabled"],
  ["label-colour", "Label colour", "colour", "disabled", "DisabledLabelColor", css("label", "color"), "coverage/disabled"],
  ["label-opacity", "Label opacity", "other", "disabled", "DisabledLabelOpacity", { part: "label", read: "opacity", paint: "color" }, "coverage/disabled"],
  ["leading-icon-colour", "Leading icon colour", "colour", "disabled", "DisabledLeadingIconColor", css("leading", "color"), "coverage/disabled"],
  ["leading-icon-opacity", "Leading icon opacity", "other", "disabled", "DisabledLeadingIconOpacity", { part: "leading", read: "opacity", paint: "color" }, "coverage/disabled"],
  ["supporting-colour", "Supporting colour", "colour", "disabled", "DisabledSupportingColor", css("helper", "color"), "coverage/disabled"],
  ["supporting-opacity", "Supporting opacity", "other", "disabled", "DisabledSupportingOpacity", { part: "helper", read: "opacity", paint: "color", opacityAncestor: "support" }, "coverage/disabled"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "disabled", "DisabledTrailingIconColor", css("trailing", "color"), "coverage/disabled"],
  ["trailing-icon-opacity", "Trailing icon opacity", "other", "disabled", "DisabledTrailingIconOpacity", { part: "trailing", read: "opacity", paint: "color" }, "coverage/disabled"],
  ["active-indicator-colour", "Active indicator colour", "colour", "error", "ErrorActiveIndicatorColor", css("input", "borderBottomColor"), "coverage/error-rest"],
  ["active-indicator-colour", "Active indicator colour", "colour", "error-focus", "ErrorFocusActiveIndicatorColor", css("indicator", "backgroundColor"), "coverage/error-focus"],
  ["caret-colour", "Caret colour", "colour", "error-focus", "ErrorFocusCaretColor", css("input", "caretColor"), "coverage/error-focus"],
  ["input-colour", "Input colour", "colour", "error-focus", "ErrorFocusInputColor", css("input", "color"), "coverage/error-focus"],
  ["label-colour", "Label colour", "colour", "error-focus", "ErrorFocusLabelColor", css("label", "color"), "coverage/error-focus"],
  ["leading-icon-colour", "Leading icon colour", "colour", "error-focus", "ErrorFocusLeadingIconColor", css("leading", "color"), "coverage/error-focus"],
  ["supporting-colour", "Supporting colour", "colour", "error-focus", "ErrorFocusSupportingColor", css("helper", "color"), "coverage/error-focus"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "error-focus", "ErrorFocusTrailingIconColor", css("trailing", "color"), "coverage/error-focus"],
  ["active-indicator-colour", "Active indicator colour", "colour", "error-hover", "ErrorHoverActiveIndicatorColor", css("input", "borderBottomColor"), "coverage/error-hover"],
  ["input-colour", "Input colour", "colour", "error-hover", "ErrorHoverInputColor", css("input", "color"), "coverage/error-hover"],
  ["label-colour", "Label colour", "colour", "error-hover", "ErrorHoverLabelColor", css("label", "color"), "coverage/error-hover"],
  ["leading-icon-colour", "Leading icon colour", "colour", "error-hover", "ErrorHoverLeadingIconColor", css("leading", "color"), "coverage/error-hover"],
  ["supporting-colour", "Supporting colour", "colour", "error-hover", "ErrorHoverSupportingColor", css("helper", "color"), "coverage/error-hover"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "error-hover", "ErrorHoverTrailingIconColor", css("trailing", "color"), "coverage/error-hover"],
  ["input-colour", "Input colour", "colour", "error", "ErrorInputColor", css("input", "color"), "coverage/error-rest"],
  ["label-colour", "Label colour", "colour", "error", "ErrorLabelColor", css("label", "color"), "coverage/error-rest"],
  ["leading-icon-colour", "Leading icon colour", "colour", "error", "ErrorLeadingIconColor", css("leading", "color"), "coverage/error-rest"],
  ["supporting-colour", "Supporting colour", "colour", "error", "ErrorSupportingColor", css("helper", "color"), "coverage/error-rest"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "error", "ErrorTrailingIconColor", css("trailing", "color"), "coverage/error-rest"],
  ["active-indicator-colour", "Active indicator colour", "colour", "focus", "FocusActiveIndicatorColor", css("indicator", "backgroundColor"), "coverage/focus"],
  ["active-indicator-height", "Active indicator height", "size", "focus", "FocusActiveIndicatorHeight", css("indicator", "height"), "coverage/focus"],
  ["input-colour", "Input colour", "colour", "focus", "FocusInputColor", css("input", "color"), "coverage/focus"],
  ["label-colour", "Label colour", "colour", "focus", "FocusLabelColor", css("label", "color"), "coverage/focus"],
  ["leading-icon-colour", "Leading icon colour", "colour", "focus", "FocusLeadingIconColor", css("leading", "color"), "coverage/focus"],
  ["supporting-colour", "Supporting colour", "colour", "focus", "FocusSupportingColor", css("helper", "color"), "coverage/focus"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "focus", "FocusTrailingIconColor", css("trailing", "color"), "coverage/focus"],
  ["active-indicator-colour", "Active indicator colour", "colour", "hover", "HoverActiveIndicatorColor", css("input", "borderBottomColor"), "coverage/hover"],
  ["active-indicator-height", "Active indicator height", "size", "hover", "HoverActiveIndicatorHeight", css("input", "borderBottomWidth"), "coverage/hover"],
  ["input-colour", "Input colour", "colour", "hover", "HoverInputColor", css("input", "color"), "coverage/hover"],
  ["label-colour", "Label colour", "colour", "hover", "HoverLabelColor", css("label", "color"), "coverage/hover"],
  ["leading-icon-colour", "Leading icon colour", "colour", "hover", "HoverLeadingIconColor", css("leading", "color"), "coverage/hover"],
  ["supporting-colour", "Supporting colour", "colour", "hover", "HoverSupportingColor", css("helper", "color"), "coverage/hover"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "hover", "HoverTrailingIconColor", css("trailing", "color"), "coverage/hover"],
  ["input-colour", "Input colour", "colour", "rest", "InputColor", css("input", "color"), "coverage/rest"],
  ["input-typography", "Input typography", "typography", "rest", "InputFont", css("input", "fontSize"), "coverage/rest"],
  ["placeholder-colour", "Placeholder colour", "colour", "focus", "InputPlaceholderColor", css("placeholder", "color"), "light/focus"],
  ["prefix-colour", "Prefix colour", "colour", "rest", "InputPrefixColor", css("prefix", "color"), "coverage/rest"],
  ["suffix-colour", "Suffix colour", "colour", "rest", "InputSuffixColor", css("suffix", "color"), "coverage/rest"],
  ["label-colour", "Label colour", "colour", "rest", "LabelColor", css("label", "color"), "coverage/rest"],
  ["label-typography", "Label typography", "typography", "rest", "LabelFont", css("label", "fontSize"), "light/rest"],
  ["leading-icon-colour", "Leading icon colour", "colour", "rest", "LeadingIconColor", css("leading", "color"), "coverage/rest"],
  ["supporting-colour", "Supporting colour", "colour", "rest", "SupportingColor", css("helper", "color"), "coverage/rest"],
  ["supporting-typography", "Supporting typography", "typography", "rest", "SupportingFont", css("helper", "fontSize"), "coverage/rest"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "rest", "TrailingIconColor", css("trailing", "color"), "coverage/rest"],
  ["trailing-icon-size", "Trailing icon size", "size", "rest", "TrailingIconSize", width("trailingIcon"), "coverage/rest"],
  ["padding-left-without-icons", "Left padding without icons", "spacing", "rest", undefined, css("input", "paddingLeft"), "coverage/no-icons"],
  ["padding-left-with-icons", "Left padding with icons", "spacing", "rest", undefined, { part: "leadingIcon", inset: "left", relativeTo: "field" }, "coverage/with-icons"],
  ["leading-icon-text-gap", "Leading icon to input text gap", "spacing", "rest", undefined, { part: "input", contentInset: "left", relativeTo: "leadingIcon" }, "coverage/with-icons"],
  ["padding-right-without-icons", "Right padding without icons", "spacing", "rest", undefined, css("input", "paddingRight"), "coverage/no-icons"],
  ["padding-right-with-icons", "Right padding with icons", "spacing", "rest", undefined, { part: "trailingIcon", inset: "right", relativeTo: "field" }, "coverage/with-icons"],
  ["trailing-icon-text-gap", "Trailing icon to input text gap", "spacing", "rest", undefined, { part: "input", contentInset: "right", relativeTo: "trailingIcon" }, "coverage/with-icons"],
  ["supporting-top-padding", "Supporting text and character counter top padding", "spacing", "rest", undefined, css("support", "paddingTop"), "coverage/rest"],
  ["supporting-counter-gap", "Minimum supporting text to counter gap", "spacing", "rest", undefined, css("support", "columnGap"), "coverage/rest"],
  ["populated-top-padding", "Populated label top inset", "spacing", "rest", undefined, { part: "label", inset: "top", relativeTo: "field" }, "coverage/with-icons"],
  ["populated-bottom-padding", "Input content bottom inset", "spacing", "rest", undefined, { part: "input", contentInset: "bottom", relativeTo: "field" }, "coverage/with-icons"],
];

const outlined: TextFieldRow[] = [
  ["caret-colour", "Caret colour", "colour", "focus", "CaretColor", css("input", "caretColor"), "coverage/focus"],
  ["input-colour", "Input colour", "colour", "disabled", "DisabledInputColor", css("input", "webkitTextFillColor"), "coverage/disabled"],
  ["input-opacity", "Input opacity", "other", "disabled", "DisabledInputOpacity", { part: "input", read: "opacity", paint: "webkitTextFillColor" }, "coverage/disabled"],
  ["label-colour", "Label colour", "colour", "disabled", "DisabledLabelColor", css("label", "color"), "coverage/disabled"],
  ["label-opacity", "Label opacity", "other", "disabled", "DisabledLabelOpacity", { part: "label", read: "opacity", paint: "color" }, "coverage/disabled"],
  ["leading-icon-colour", "Leading icon colour", "colour", "disabled", "DisabledLeadingIconColor", css("leading", "color"), "coverage/disabled"],
  ["leading-icon-opacity", "Leading icon opacity", "other", "disabled", "DisabledLeadingIconOpacity", { part: "leading", read: "opacity", paint: "color" }, "coverage/disabled"],
  ["outline-colour", "Outline colour", "colour", "disabled", "DisabledOutlineColor", css("outline", "borderTopColor"), "coverage/disabled"],
  ["outline-opacity", "Outline opacity", "other", "disabled", "DisabledOutlineOpacity", { part: "outline", read: "opacity", paint: "borderTopColor" }, "coverage/disabled"],
  ["outline-width", "Outline width", "size", "disabled", "DisabledOutlineWidth", css("outline", "borderTopWidth"), "coverage/disabled"],
  ["supporting-colour", "Supporting colour", "colour", "disabled", "DisabledSupportingColor", css("helper", "color"), "coverage/disabled"],
  ["supporting-opacity", "Supporting opacity", "other", "disabled", "DisabledSupportingOpacity", { part: "helper", read: "opacity", paint: "color", opacityAncestor: "support" }, "coverage/disabled"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "disabled", "DisabledTrailingIconColor", css("trailing", "color"), "coverage/disabled"],
  ["trailing-icon-opacity", "Trailing icon opacity", "other", "disabled", "DisabledTrailingIconOpacity", { part: "trailing", read: "opacity", paint: "color" }, "coverage/disabled"],
  ["caret-colour", "Caret colour", "colour", "error-focus", "ErrorFocusCaretColor", css("input", "caretColor"), "coverage/error-focus"],
  ["input-colour", "Input colour", "colour", "error-focus", "ErrorFocusInputColor", css("input", "color"), "coverage/error-focus"],
  ["label-colour", "Label colour", "colour", "error-focus", "ErrorFocusLabelColor", css("label", "color"), "coverage/error-focus"],
  ["leading-icon-colour", "Leading icon colour", "colour", "error-focus", "ErrorFocusLeadingIconColor", css("leading", "color"), "coverage/error-focus"],
  ["outline-colour", "Outline colour", "colour", "error-focus", "ErrorFocusOutlineColor", css("outline", "borderTopColor"), "coverage/error-focus"],
  ["supporting-colour", "Supporting colour", "colour", "error-focus", "ErrorFocusSupportingColor", css("helper", "color"), "coverage/error-focus"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "error-focus", "ErrorFocusTrailingIconColor", css("trailing", "color"), "coverage/error-focus"],
  ["input-colour", "Input colour", "colour", "error-hover", "ErrorHoverInputColor", css("input", "color"), "coverage/error-hover"],
  ["label-colour", "Label colour", "colour", "error-hover", "ErrorHoverLabelColor", css("label", "color"), "coverage/error-hover"],
  ["leading-icon-colour", "Leading icon colour", "colour", "error-hover", "ErrorHoverLeadingIconColor", css("leading", "color"), "coverage/error-hover"],
  ["outline-colour", "Outline colour", "colour", "error-hover", "ErrorHoverOutlineColor", css("outline", "borderTopColor"), "coverage/error-hover"],
  ["supporting-colour", "Supporting colour", "colour", "error-hover", "ErrorHoverSupportingColor", css("helper", "color"), "coverage/error-hover"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "error-hover", "ErrorHoverTrailingIconColor", css("trailing", "color"), "coverage/error-hover"],
  ["input-colour", "Input colour", "colour", "error", "ErrorInputColor", css("input", "color"), "coverage/error-rest"],
  ["label-colour", "Label colour", "colour", "error", "ErrorLabelColor", css("label", "color"), "coverage/error-rest"],
  ["leading-icon-colour", "Leading icon colour", "colour", "error", "ErrorLeadingIconColor", css("leading", "color"), "coverage/error-rest"],
  ["outline-colour", "Outline colour", "colour", "error", "ErrorOutlineColor", css("outline", "borderTopColor"), "coverage/error-rest"],
  ["supporting-colour", "Supporting colour", "colour", "error", "ErrorSupportingColor", css("helper", "color"), "coverage/error-rest"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "error", "ErrorTrailingIconColor", css("trailing", "color"), "coverage/error-rest"],
  ["input-colour", "Input colour", "colour", "focus", "FocusInputColor", css("input", "color"), "coverage/focus"],
  ["label-colour", "Label colour", "colour", "focus", "FocusLabelColor", css("label", "color"), "coverage/focus"],
  ["leading-icon-colour", "Leading icon colour", "colour", "focus", "FocusLeadingIconColor", css("leading", "color"), "coverage/focus"],
  ["outline-colour", "Outline colour", "colour", "focus", "FocusOutlineColor", css("outline", "borderTopColor"), "coverage/focus"],
  ["supporting-colour", "Supporting colour", "colour", "focus", "FocusSupportingColor", css("helper", "color"), "coverage/focus"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "focus", "FocusTrailingIconColor", css("trailing", "color"), "coverage/focus"],
  ["input-colour", "Input colour", "colour", "hover", "HoverInputColor", css("input", "color"), "coverage/hover"],
  ["label-colour", "Label colour", "colour", "hover", "HoverLabelColor", css("label", "color"), "coverage/hover"],
  ["leading-icon-colour", "Leading icon colour", "colour", "hover", "HoverLeadingIconColor", css("leading", "color"), "coverage/hover"],
  ["outline-colour", "Outline colour", "colour", "hover", "HoverOutlineColor", css("outline", "borderTopColor"), "coverage/hover"],
  ["outline-width", "Outline width", "size", "hover", "HoverOutlineWidth", css("outline", "borderTopWidth"), "coverage/hover"],
  ["supporting-colour", "Supporting colour", "colour", "hover", "HoverSupportingColor", css("helper", "color"), "coverage/hover"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "hover", "HoverTrailingIconColor", css("trailing", "color"), "coverage/hover"],
  ["input-colour", "Input colour", "colour", "rest", "InputColor", css("input", "color"), "coverage/rest"],
  ["input-typography", "Input typography", "typography", "rest", "InputFont", css("input", "fontSize"), "coverage/rest"],
  ["placeholder-colour", "Placeholder colour", "colour", "focus", "InputPlaceholderColor", css("placeholder", "color"), "light/focus"],
  ["prefix-colour", "Prefix colour", "colour", "rest", "InputPrefixColor", css("prefix", "color"), "coverage/rest"],
  ["suffix-colour", "Suffix colour", "colour", "rest", "InputSuffixColor", css("suffix", "color"), "coverage/rest"],
  ["label-colour", "Label colour", "colour", "rest", "LabelColor", css("label", "color"), "coverage/rest"],
  ["label-typography", "Label typography", "typography", "rest", "LabelFont", css("label", "fontSize"), "light/rest"],
  ["leading-icon-colour", "Leading icon colour", "colour", "rest", "LeadingIconColor", css("leading", "color"), "coverage/rest"],
  ["leading-icon-size", "Leading icon size", "size", "rest", "LeadingIconSize", width("leadingIcon"), "coverage/rest"],
  ["outline-colour", "Outline colour", "colour", "rest", "OutlineColor", css("outline", "borderTopColor"), "coverage/rest"],
  ["outline-width", "Outline width", "size", "rest", "OutlineWidth", css("outline", "borderTopWidth"), "coverage/rest"],
  ["supporting-colour", "Supporting colour", "colour", "rest", "SupportingColor", css("helper", "color"), "coverage/rest"],
  ["supporting-typography", "Supporting typography", "typography", "rest", "SupportingFont", css("helper", "fontSize"), "coverage/rest"],
  ["trailing-icon-colour", "Trailing icon colour", "colour", "rest", "TrailingIconColor", css("trailing", "color"), "coverage/rest"],
  ["trailing-icon-size", "Trailing icon size", "size", "rest", "TrailingIconSize", width("trailingIcon"), "coverage/rest"],
  ["padding-left-without-icons", "Left padding without icons", "spacing", "rest", undefined, css("input", "paddingLeft"), "coverage/no-icons"],
  ["padding-left-with-icons", "Left padding with icons", "spacing", "rest", undefined, { part: "leadingIcon", inset: "left", relativeTo: "field" }, "coverage/with-icons"],
  ["leading-icon-text-gap", "Leading icon to input text gap", "spacing", "rest", undefined, { part: "input", contentInset: "left", relativeTo: "leadingIcon" }, "coverage/with-icons"],
  ["padding-right-without-icons", "Right padding without icons", "spacing", "rest", undefined, css("input", "paddingRight"), "coverage/no-icons"],
  ["padding-right-with-icons", "Right padding with icons", "spacing", "rest", undefined, { part: "trailingIcon", inset: "right", relativeTo: "field" }, "coverage/with-icons"],
  ["trailing-icon-text-gap", "Trailing icon to input text gap", "spacing", "rest", undefined, { part: "input", contentInset: "right", relativeTo: "trailingIcon" }, "coverage/with-icons"],
  ["supporting-top-padding", "Supporting text and character counter top padding", "spacing", "rest", undefined, css("support", "paddingTop"), "coverage/rest"],
  ["supporting-counter-gap", "Minimum supporting text to counter gap", "spacing", "rest", undefined, css("support", "columnGap"), "coverage/rest"],
  ["populated-label-left-padding", "Populated label left notch padding", "spacing", "rest", undefined, { part: "label", inset: "left", relativeTo: "notch" }, "coverage/no-icons"],
  ["populated-label-right-padding", "Populated label right notch padding", "spacing", "rest", undefined, { part: "label", inset: "right", relativeTo: "notch" }, "coverage/no-icons"],
];

const bind = (variant: "filled" | "outlined", componentTokens: string, rows: TextFieldRow[]): RowSpec[] =>
  rows.map(([key, property, aspect, state, token, probe, fixture]) => [
    `${key}/${variant}/${state}`, property, aspect, `${variant}/${fixture}`, probe,
    token ? `${componentTokens}.${token}` : undefined, variant,
  ]);

const specsPage = "https://m3.material.io/components/text-fields/specs";
const catalogueRead = "2026-12-06";
const citation = (token: string, value: string): SpecReference => ({
  value,
  url: specsPage,
  section: `Tokens & specs · ${token}`,
  read: catalogueRead,
});
const m3Key = (token: string) => `m3/${token.slice("md.comp.".length).replaceAll(".", "/")}`;

// The catalogue font value is the family. Size, weight, line-height, and
// tracking already match Body Large or Body Small on the existing typography
// rows. This row records the computed family, which the library paints as Roboto.
const fontFamilyRows: RowSpec[] = (["filled", "outlined"] as const).flatMap(variant =>
  (["text-field", "autocomplete"] as const).flatMap(family =>
    ([
      ["input-text", "input", "Input text font family"],
      ["label-text", "label", "Label text font family"],
      ["supporting-text", "helper", "Supporting text font family"],
    ] as const).map(([slot, partName, property]): RowSpec => {
      const token = family === "text-field"
        ? `md.comp.${variant}-text-field.${slot}.font`
        : `md.comp.${variant}-autocomplete.text-field.${slot}.font`;
      return [
        m3Key(token), property, "other", `${variant}/light/rest`, css(partName, "fontFamily"),
        undefined, variant, token, citation(token, "Google Sans Text"),
      ];
    }),
  ),
);

// Both filled and outlined floated labels scale by 0.75. The probe part carries
// the painted size and line height; light/rest keeps the unscaled resting label.
const populatedLabelRows: RowSpec[] = (["filled", "outlined"] as const).flatMap(variant =>
  (["text-field", "autocomplete"] as const).flatMap(family =>
    ([
      ["size", "fontSize", "12sp", "Populated label size"],
      ["line-height", "lineHeight", "16.0sp", "Populated label line height"],
    ] as const).map(([metric, style, value, property]): RowSpec => {
      const token = family === "text-field"
        ? `md.comp.${variant}-text-field.label-text.populated.${metric}`
        : `md.comp.${variant}-autocomplete.text-field.label-text.populated.${metric}`;
      return [
        m3Key(token), property, "typography", `${variant}/coverage/populated-label`, css("paintedLabel", style),
        undefined, variant, token, citation(token, value),
      ];
    }),
  ),
);

const filledHoverStateLayerSpecs: RowSpec[] = (["filled-text-field", "filled-autocomplete.text-field"] as const).flatMap(prefix =>
  (["hover", "error.hover"] as const).flatMap(state => {
    const fixture = state === "hover" ? "filled/coverage/hover" : "filled/coverage/error-hover";
    return (["color", "opacity"] as const).map((metric): RowSpec => {
      const token = `md.comp.${prefix}.${state}.state-layer.${metric}`;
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
        `m3/${token.slice("md.comp.".length).replaceAll(".", "/")}`,
        metric === "color" ? "Hover state layer colour" : "Hover state layer opacity",
        "colour",
        fixture,
        probe,
        undefined,
        "filled",
        token,
        spec,
      ];
    });
  }),
);

const citeTextField = (token: string): SpecReference => {
  const reference = generatedTokenSpec("text-field", token);
  if (!reference?.value) throw new Error(`No resolved text-field token ${token}`);
  return reference;
};

// The 49 newly published M3 Expressive `md.comp.text-fields.*` tokens (the 50th,
// `md.comp.text-fields.filled.container.color`, is auto-generated from the table).
// Measured against the library's filled/outlined TextField fixtures so every token
// has real Chromium + WebKit evidence; Expressive-only divergences are confirmed
// separately rather than silently skipped.
const m3TextFieldsSpecs: ReadonlyArray<readonly [suffix: string, property: string, aspect: Aspect, fixture: string, probe: Probe, variant?: string]> = [
  ["caret.color", "Caret colour", "colour", "filled/coverage/focus", css("input", "caretColor")],
  ["container.min-height", "Container minimum height", "size", "filled/coverage/rest", { part: "field", box: "height" }],
  ["container.shape", "Container shape", "shape", "outlined/coverage/rest", css("outline", "borderTopLeftRadius")],
  ["disabled.active-indicator.opacity", "Disabled active indicator opacity", "colour", "filled/coverage/disabled", { part: "input", read: "opacity", paint: "borderBottomColor" }],
  ["disabled.container.opacity", "Disabled container opacity", "colour", "filled/coverage/disabled", { part: "input", read: "opacity", paint: "backgroundColor" }],
  ["disabled.input-text.opacity", "Disabled input text opacity", "colour", "filled/coverage/disabled", { part: "input", read: "opacity", paint: "webkitTextFillColor" }],
  ["disabled.label-text.opacity", "Disabled label text opacity", "colour", "filled/coverage/disabled", { part: "label", read: "opacity", paint: "color" }],
  ["disabled.leading-icon.opacity", "Disabled leading icon opacity", "colour", "filled/coverage/disabled", { part: "leading", read: "opacity", paint: "color" }],
  ["disabled.supporting-text.opacity", "Disabled supporting text opacity", "colour", "filled/coverage/disabled", { part: "helper", read: "opacity", paint: "color", opacityAncestor: "support" }],
  ["disabled.trailing-icon.opacity", "Disabled trailing icon opacity", "colour", "filled/coverage/disabled", { part: "trailing", read: "opacity", paint: "color" }],
  ["error.caret.color", "Error caret colour", "colour", "filled/coverage/error-focus", css("input", "caretColor")],
  ["error.container.color", "Error container colour", "colour", "filled/coverage/error-rest", css("input", "backgroundColor")],
  ["error.container.outline", "Error container outline colour", "colour", "outlined/coverage/error-rest", css("outline", "borderTopColor")],
  ["error.input-text.color", "Error input text colour", "colour", "filled/coverage/error-rest", css("input", "color")],
  ["error.input-text.placeholder.color", "Error placeholder colour", "colour", "filled/light/error-focus", css("placeholder", "color")],
  ["error.label-text.color", "Error label text colour", "colour", "filled/coverage/error-rest", css("label", "color")],
  ["error.leading-icon.color", "Error leading icon colour", "colour", "filled/coverage/error-rest", css("leading", "color")],
  ["error.state-layer.color", "Error state layer colour", "colour", "filled/coverage/error-hover", { part: "input", style: "backgroundImage", gradientLayer: true }],
  ["error.supporting-text.color", "Error supporting text colour", "colour", "filled/coverage/error-rest", css("helper", "color")],
  ["error.trailing-icon.color", "Error trailing icon colour", "colour", "filled/coverage/error-rest", css("trailing", "color")],
  ["focused.indicator.color", "Focused indicator colour", "colour", "outlined/coverage/focus", css("outline", "borderTopColor")],
  ["focused.indicator.outline.offset", "Focused indicator outline offset", "focus", "outlined/coverage/focus", css("focusOffset", "outlineOffset")],
  ["focused.indicator.thickness", "Focused indicator thickness", "size", "outlined/coverage/focus", css("outline", "borderTopWidth")],
  ["focused.state-layer.opacity", "Focused state layer opacity", "colour", "filled/coverage/focus", { part: "input", read: "opacity", paint: "backgroundImage" }],
  ["gap.container-supporting-text", "Container to supporting text gap", "spacing", "filled/coverage/rest", css("support", "paddingTop")],
  ["gap.horizontal", "Icon to input text horizontal gap", "spacing", "filled/coverage/with-icons", { part: "input", contentInset: "left", relativeTo: "leadingIcon" }],
  ["hovered.state-layer.opacity", "Hovered state layer opacity", "colour", "filled/coverage/hover", { part: "input", read: "opacity", paint: "backgroundImage" }],
  ["input-text.color", "Input text colour", "colour", "filled/coverage/rest", css("input", "color")],
  ["input-text.placeholder.color", "Placeholder colour", "colour", "filled/light/focus", css("placeholder", "color")],
  ["input-text.prefix.color", "Prefix text colour", "colour", "filled/coverage/rest", css("prefix", "color")],
  ["input-text.suffix.color", "Suffix text colour", "colour", "filled/coverage/rest", css("suffix", "color")],
  ["input-text.type", "Input text typography", "typography", "filled/coverage/rest", css("input", "fontSize")],
  ["label-text.color", "Label text colour", "colour", "filled/coverage/rest", css("label", "color")],
  // Measure the floated label on the populated fixture with its scaled size,
  // line height and tracking plus the actual label's weight, keeping the empty
  // resting label separate on filled/light/rest.
  ["label-text.type", "Populated label text typography", "typography", "filled/coverage/populated-label", css("paintedLabel", "fontSize")],
  ["label-text.without-placeholder.type", "Resting label text typography", "typography", "filled/light/rest", css("label", "fontSize")],
  ["leading-icon.color", "Leading icon colour", "colour", "filled/coverage/rest", css("leading", "color")],
  ["leading-icon.size", "Leading icon size", "size", "filled/coverage/rest", width("leadingIcon")],
  ["outline.color", "Outline colour", "colour", "outlined/coverage/rest", css("outline", "borderTopColor")],
  ["outline.width", "Outline width", "size", "outlined/coverage/rest", css("outline", "borderTopWidth")],
  ["padding.horizontal", "Horizontal padding", "spacing", "filled/coverage/no-icons", css("input", "paddingLeft")],
  ["padding.vertical", "Vertical padding", "spacing", "filled/coverage/with-icons", { part: "label", inset: "top", relativeTo: "field" }],
  ["state-layer.color", "State layer colour", "colour", "filled/coverage/hover", { part: "input", style: "backgroundImage", gradientLayer: true }],
  ["supporting-text.color", "Supporting text colour", "colour", "filled/coverage/rest", css("helper", "color")],
  ["supporting-text.gap.horizontal", "Supporting text to counter gap", "spacing", "filled/coverage/rest", css("support", "columnGap")],
  ["supporting-text.padding.horizontal", "Supporting text horizontal padding", "spacing", "filled/coverage/rest", css("support", "paddingLeft")],
  ["supporting-text.type", "Supporting text typography", "typography", "filled/coverage/rest", css("helper", "fontSize")],
  ["trailing-icon.color", "Trailing icon colour", "colour", "filled/coverage/rest", css("trailing", "color")],
  ["trailing-icon.size", "Trailing icon size", "size", "filled/coverage/rest", width("trailingIcon")],
  ["with-input-text.padding.vertical", "Populated vertical padding", "spacing", "outlined/coverage/no-icons", { part: "input", contentInset: "bottom", relativeTo: "field" }],
];

const labelSmallResolved = { size: "11pt", weight: "500", lineHeight: "16pt", tracking: "0.5pt" } as const;

const m3TextFieldsRows: RowSpec[] = m3TextFieldsSpecs.map(([suffix, property, aspect, fixture, probe, variant]) => {
  const token = `md.comp.text-fields.${suffix}`;
  const spec = citeTextField(token);
  const reference: SpecReference = suffix === "label-text.type" && spec.value === "LabelSmall"
    ? { ...spec, resolved: labelSmallResolved }
    : spec;
  return [m3Key(token), property, aspect, fixture, probe, undefined, variant, token, reference];
});

// Inspect the open menu and its active descendant, in both field variants.
const suggestionSpecs: [string, string, Aspect, Probe][] = [
  ["container.color", "Menu surface", "colour", css("suggestions", "backgroundColor")],
  ["container.elevation", "Menu elevation", "elevation", { part: "suggestions", read: "elevation" }],
  ["container.shadow-color", "Menu shadow", "colour", { part: "suggestions", style: "boxShadow", shadowColour: true }],
  ["container.shape", "Menu corners", "shape", css("suggestions", "borderTopLeftRadius")],
  ["list-item.container.height", "Suggestion height", "size", { part: "verifiedState", box: "height" }],
  ["list-item.label-text.color", "Suggestion colour", "colour", css("verifiedState", "color")],
  ["list-item.label-text.font", "Suggestion font", "typography", css("verifiedState", "fontFamily")],
  ["list-item.label-text.line-height", "Suggestion line height", "typography", css("verifiedState", "lineHeight")],
  ["list-item.label-text.size", "Suggestion size", "typography", css("verifiedState", "fontSize")],
  ["list-item.label-text.tracking", "Suggestion tracking", "typography", css("verifiedState", "letterSpacing")],
  ["list-item.label-text.type", "Suggestion typography", "typography", css("verifiedState", "fontSize")],
  ["list-item.label-text.weight", "Suggestion weight", "typography", css("verifiedState", "fontWeight")],
  ["list-item.selected.container.color", "Highlighted suggestion", "colour", css("verifiedState", "backgroundColor")],
];

const suggestions = (["filled", "outlined"] as const).flatMap(variant =>
  suggestionSpecs.map(([suffix, property, aspect, probe]): RowSpec => {
    const token = `md.comp.${variant}-autocomplete.menu.${suffix}`;
    // Keep the composite token's null value. Its five properties have separate probes.
    const reference = suffix === "list-item.label-text.type"
      ? generatedTokenSpec("text-field", token)
      : citeTextField(token);
    if (!reference) throw new Error(`Missing suggestion token ${token}`);
    return [m3Key(token), property, aspect, `${variant}/suggestions`, probe, undefined, variant, token, reference];
  }),
);

export const textFieldCoverageSpecs: RowSpec[] = [
  ...bind("filled", "FilledTextFieldTokens", filled),
  ...bind("outlined", "OutlinedTextFieldTokens", outlined),
  ...fontFamilyRows,
  ...populatedLabelRows,
  ...filledHoverStateLayerSpecs,
  ...m3TextFieldsRows,
  ...suggestions,
];
