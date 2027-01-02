import { expect, test } from "bun:test";
import { bindings } from "../../scripts/conformance/matrix-bindings";
import {
  textFieldBaselineCases,
  textFieldBaselineSuffix,
  textFieldBaselineVariantCases,
  textFieldBaselineVariantSuffix,
} from "../../scripts/conformance/text-field-baseline";

test("binds the 11 audited baseline rows and keeps the 2dp focus height on the baseline variant", () => {
  const textField = bindings.find(binding => binding.id === "text-field");
  expect(textField).toBeDefined();
  const bound = textField!;
  const byKey = new Map(bound.rows.map(row => [row.key, row]));
  const optInKeys = [
    "active-indicator-colour/filled/rest",
    "active-indicator-height/filled/rest",
    "active-indicator-height/filled/disabled",
    "active-indicator-colour/filled/hover",
    "active-indicator-height/filled/hover",
    "label-colour/filled/focus",
    "label-colour/outlined/focus",
    "label-colour/outlined/hover",
    "m3/filled-text-field/supporting-text/line-height",
    "m3/outlined-text-field/supporting-text/line-height",
  ];
  for (const key of optInKeys) {
    const row = byKey.get(key);
    expect(row, key).toBeDefined();
    expect(row!.case.endsWith(textFieldBaselineSuffix), key).toBe(true);
    expect(row!.variant, key).toContain("Baseline 3.16 opt-in");
  }
  const focusHeight = byKey.get("active-indicator-height/filled/focus");
  expect(focusHeight).toBeDefined();
  expect(focusHeight!.case.endsWith(textFieldBaselineVariantSuffix)).toBe(true);
  expect(focusHeight!.case.endsWith(textFieldBaselineSuffix)).toBe(false);
  expect(focusHeight!.variant).toBe("filled · Baseline");
  expect(textFieldBaselineCases).toContain("filled/coverage/hover");
  expect(textFieldBaselineVariantCases).toContain("filled/coverage/focus");
});
