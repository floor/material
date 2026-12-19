import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: date-picker", () => {
  test("the docked disabled menu-button icon tokens are measured, not API gaps", () => {
    for (const token of [
      "md.comp.date-picker.docked.menu-button.disabled.icon.color",
      "md.comp.date-picker.docked.menu-button.disabled.icon.opacity",
    ] as const) {
      expect(resolveToken(token)).toMatchObject({ state: "not-yet-measured", inDenominator: true });
      expect(resolveToken(token).issue).toBeUndefined();
      expect(resolveToken(token, { measured: new Set([token]) })).toMatchObject({ state: "measured", inDenominator: true });
    }
  });

  test("the date-picker spec spelling typos leave the denominator and name their replacement", () => {
    for (const state of ["hover", "focus", "pressed"] as const) {
      const row = resolveToken(`md.comp.date-picker.modal.range-selection.date.in-range.${state}.state-layer.opcaity`);
      expect(row.state).toBe("not-applicable");
      expect(row.inDenominator).toBe(false);
      expect(row.reasonCode).toBe("not-applicable");
      expect(row.replacement).toBe(`md.comp.date-picker.modal.range-selection.date.in-range.${state}.state-layer.opacity`);
      expect(row.reason).toContain("https://m3.material.io/components/date-pickers/specs");
    }
  });

  test("the docked container height is an accepted deviation citing the footer", () => {
    const row = resolveToken("md.comp.date-picker.docked.container.height");
    expect(row.state).toBe("accepted-deviation");
    expect(row.inDenominator).toBe(true);
    expect(row.reasonCode).toBe("accepted-deviation");
    expect(row.issueKey).toBe("datepicker/docked-height");
    expect(row.reason).toContain("456dp");
    expect(row.reason).toContain("confirmation footer");
    expect(row.reason).toContain("https://m3.material.io/components/date-pickers/specs");
    expect(row.reason).toContain("2026-12-19");
  });

  test("the date-picker composite .type tokens resolve noValue outside the total", () => {
    for (const token of [
      "md.comp.date-picker.modal.header.headline.type",
      "md.comp.date-picker.docked.date.label-text.type",
      "md.comp.date-input.modal.header.supporting-text.type",
      "md.comp.date-picker.modal.range-selection.month.subhead.type",
    ] as const) {
      const row = resolveToken(token, { cataloguePage: "date-pickers" });
      expect(row.state).toBe("not-applicable");
      expect(row.inDenominator).toBe(false);
      expect(row.reasonCode).toBe("not-applicable");
      expect(row.reason).toContain("noValue");
    }
  });
});
