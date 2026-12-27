import type { FixtureBinding } from "./matrix-types";

// #1793 inventories the legacy citations whose references conflict with the
// default Expressive paint. Keep their IDs and measure the published opt-in.
const baselineRows: Readonly<Record<string, readonly string[]>> = {
  "filled/coverage/disabled": [
    "active-indicator-height/filled/disabled",
    "container-opacity/filled/disabled",
    "m3/filled-autocomplete/text-field/disabled/container/opacity"
  ],
  "filled/coverage/error-hover": [
    "m3/filled-text-field/error/hover/state-layer/color",
    "m3/filled-autocomplete/text-field/error/hover/state-layer/color"
  ],
  "filled/coverage/focus": [
    "label-colour/filled/focus",
    "m3/filled-text-field/focus/active-indicator/thickness"
  ],
  "filled/coverage/hover": [
    "active-indicator-colour/filled/hover",
    "active-indicator-height/filled/hover"
  ],
  "filled/coverage/populated-label": [
    "m3/filled-text-field/label-text/populated/size",
    "m3/filled-autocomplete/text-field/label-text/populated/size"
  ],
  "filled/coverage/rest": [
    "active-indicator-colour/filled/rest",
    "active-indicator-height/filled/rest",
    "container-colour/filled/rest",
    "container-shape/filled/rest",
    "prefix-colour/filled/rest",
    "suffix-colour/filled/rest",
    "supporting-typography/filled/rest",
    "supporting-top-padding/filled/rest",
    "m3/filled-autocomplete/text-field/container/color",
    "m3/filled-autocomplete/text-field/supporting-text/size",
    "m3/filled-autocomplete/text-field/supporting-text/tracking",
    "m3/filled-autocomplete/text-field/supporting-text/weight",
    "m3/filled-text-field/supporting-text/line-height",
    "m3/filled-text-field/supporting-text/size",
    "m3/filled-text-field/supporting-text/tracking",
    "m3/filled-text-field/supporting-text/weight"
  ],
  "outlined/coverage/populated-label": [
    "m3/outlined-text-field/label-text/populated/size",
    "m3/outlined-autocomplete/text-field/label-text/populated/size"
  ],
  "outlined/coverage/rest": [
    "prefix-colour/outlined/rest",
    "suffix-colour/outlined/rest",
    "outline-colour/outlined/rest",
    "supporting-typography/outlined/rest",
    "supporting-top-padding/outlined/rest",
    "m3/outlined-autocomplete/text-field/outline/color",
    "m3/outlined-autocomplete/text-field/supporting-text/size",
    "m3/outlined-autocomplete/text-field/supporting-text/tracking",
    "m3/outlined-autocomplete/text-field/supporting-text/weight",
    "m3/outlined-text-field/supporting-text/line-height",
    "m3/outlined-text-field/supporting-text/size",
    "m3/outlined-text-field/supporting-text/tracking",
    "m3/outlined-text-field/supporting-text/weight"
  ],
  "outlined/coverage/hover": [
    "label-colour/outlined/hover",
    "outline-colour/outlined/hover"
  ],
  "outlined/coverage/focus": [
    "label-colour/outlined/focus",
    "outline-colour/outlined/focus",
    "m3/outlined-text-field/focus/indicator/outline/color",
    "m3/outlined-text-field/focus/indicator/outline/thickness",
    "m3/text-fields/focused/indicator/color",
    "m3/text-fields/focused/indicator/outline/offset",
    "m3/text-fields/focused/indicator/thickness"
  ],
  "outlined/light/rest": [
    "corner/outlined"
  ],
  "outlined/light/focus": [
    "outline-width/outlined-focus"
  ]
};

// The baseline focus active-indicator height token is 2dp while 3.16
// compatibility keeps a 3px underline (the thickness token). The baseline
// variant itself paints 2px, so this row measures the variant, not the 3.16
// opt-in, and stays separate from the baselineRows compatibility map.
const baselineVariantRows: Readonly<Record<string, readonly string[]>> = {
  "filled/coverage/focus": [
    "active-indicator-height/filled/focus"
  ]
};

export const textFieldBaselineCases = Object.keys(baselineRows);
export const textFieldBaselineSuffix = "/baseline-3.16";
export const textFieldBaselineVariantCases = Object.keys(baselineVariantRows);
export const textFieldBaselineVariantSuffix = "/baseline";

export function withTextFieldBaseline(binding: FixtureBinding): FixtureBinding {
  const casesByRow = new Map(
    Object.entries(baselineRows).flatMap(([fixtureCase, keys]) =>
      keys.map(key => [key, fixtureCase] as const),
    ),
  );
  const variantCasesByRow = new Map(
    Object.entries(baselineVariantRows).flatMap(([fixtureCase, keys]) =>
      keys.map(key => [key, fixtureCase] as const),
    ),
  );
  const rows = binding.rows.map(row => {
    const fixtureCase = casesByRow.get(row.key);
    if (fixtureCase) {
      if (fixtureCase !== row.case) throw new Error(`Text Field Baseline fixture changed for ${row.key}: ${row.case}`);
      casesByRow.delete(row.key);
      return {
        ...row,
        case: fixtureCase + textFieldBaselineSuffix,
        variant: [row.variant, "Baseline 3.16 opt-in"].filter(Boolean).join(" · "),
      };
    }
    const variantCase = variantCasesByRow.get(row.key);
    if (!variantCase) return row;
    if (variantCase !== row.case) throw new Error(`Text Field Baseline variant fixture changed for ${row.key}: ${row.case}`);
    variantCasesByRow.delete(row.key);
    return {
      ...row,
      case: variantCase + textFieldBaselineVariantSuffix,
      variant: [row.variant, "Baseline"].filter(Boolean).join(" · "),
    };
  });
  if (casesByRow.size) throw new Error(`Text Field Baseline rows missing: ${[...casesByRow.keys()].join(", ")}`);
  if (variantCasesByRow.size) throw new Error(`Text Field Baseline variant rows missing: ${[...variantCasesByRow.keys()].join(", ")}`);
  return { ...binding, rows };
}
