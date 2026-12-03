// test/scripts/coverage-totals.test.ts
import { describe, expect, test } from "bun:test";
import { generateCoverage } from "../../scripts/conformance/coverage";

type CoverageReport = {
  totals: { tokens: number; measured: number; unmeasured: number; notApplicable: number; coveragePercent: number };
  entries: { component: string; file: string; token: string; status: string; rowId?: string }[];
  foundation: { files: number; tokens: number; coveragePercent: number };
};

const { totals, entries, foundation } = JSON.parse(await generateCoverage()) as CoverageReport;

describe("conformance coverage totals", () => {
  test("computes component coverage from the applicable token counts", () => {
    const { tokens, measured, unmeasured, notApplicable, coveragePercent } = totals;
    const applicable = measured + unmeasured;
    expect(tokens).toBe(applicable + notApplicable);
    expect(coveragePercent).toBe(Math.round(10_000 * measured / applicable) / 100);
    expect(measured).toBe(573);
    expect(applicable).toBe(2_113);
    expect(coveragePercent).toBe(27.12);
  });

  test.each(["OutlinedSegmentedButtonTokens.kt", "DragHandleTokens.kt", "ScrimTokens.kt"])(
    "counts the tokens in %s as unmeasured",
    (file) => {
      const tokens = entries.filter(entry => entry.file === file);
      expect(tokens.length).toBeGreaterThan(0);
      expect(tokens.filter(entry => entry.status !== "unmeasured")).toEqual([]);
    },
  );

  test("reports foundation tokens separately", () => {
    expect(foundation.files).toBe(16);
    expect(foundation.tokens).toBe(555);
    expect(foundation.coveragePercent).toBe(0);
  });

  test("counts only the borrowed list icon token in menu coverage", () => {
    const menuListTokens = entries.filter(entry => entry.component === "menu" && entry.file === "ListTokens.kt");
    expect(menuListTokens.map(({ token, status, rowId }) => ({ token, status, rowId }))).toEqual([
      { token: "ItemLeadingIconSize", status: "measured", rowId: "menu/leading-icon-size/baseline/rest" },
    ]);
  });
});
