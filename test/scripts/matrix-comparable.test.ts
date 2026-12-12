import { describe, expect, test } from "bun:test";
import { comparable, composeComparisonValue } from "../../scripts/conformance/matrix";

describe("Compose *Percent token comparison", () => {
  test("treats unitless floats on *Percent Compose tokens as equal to measured percentages", () => {
    const outerCorner = composeComparisonValue({ value: "50.0", symbol: "OuterCornerCornerSizePercent" });
    expect(outerCorner).toBe("50%");
    expect(comparable(outerCorner!)).toBe(comparable("50%"));

    const selectedInner = composeComparisonValue({ value: "50.0", symbol: "SelectedInnerCornerCornerSizePercent" });
    expect(selectedInner).toBe("50%");
    expect(comparable(selectedInner!)).toBe(comparable("50%"));

    const fractional = composeComparisonValue({ value: "12.50", symbol: "CornerSizePercent" });
    expect(fractional).toBe("12.5%");
    expect(comparable(fractional!)).toBe(comparable("12.5%"));
  });

  test("normalises percent strings with trailing zeroes or spaces", () => {
    expect(comparable("50.0%")).toBe(comparable("50%"));
    expect(comparable("50 %")).toBe(comparable("50%"));
    expect(comparable("50%")).not.toBe(comparable("40%"));
  });

  test("does not equate a *Percent token with a unitless measurement or a non-Percent float with a percent", () => {
    const percentToken = composeComparisonValue({ value: "50.0", symbol: "OuterCornerCornerSizePercent" });
    expect(comparable(percentToken!)).not.toBe(comparable("50"));

    const plainFloat = composeComparisonValue({ value: "50.0", symbol: "ContainerHeight" });
    expect(plainFloat).toBe("50.0");
    expect(comparable(plainFloat!)).not.toBe(comparable("50%"));
  });

  test("preserves existing percent suffixes and null references", () => {
    expect(composeComparisonValue({ value: "50%", symbol: "OuterCornerCornerSizePercent" })).toBe("50%");
    expect(composeComparisonValue({ value: null, symbol: null })).toBeNull();
    expect(composeComparisonValue({ value: null, symbol: "OuterCornerCornerSizePercent" })).toBeNull();
  });
});
