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
    // -1 measured Compose token: removed baseline ExtendedFabPrimaryTokens.LabelTextFont moved to not-implemented (#1671).
    expect(measured).toBe(1672);
    expect(applicable).toBe(2_113);
    expect(coveragePercent).toBe(79.13);
  });

  test.each(["DragHandleTokens.kt", "ScrimTokens.kt"])(
    "counts the tokens in %s as unmeasured",
    (file) => {
      const tokens = entries.filter(entry => entry.file === file);
      expect(tokens.length).toBeGreaterThan(0);
      expect(tokens.filter(entry => entry.status !== "unmeasured")).toEqual([]);
    },
  );

  test("counts the bottom app bar container shape as measured", () => {
    const shape = entries.find(entry => entry.component === "bottom-app-bar"
      && entry.file === "BottomAppBarTokens.kt" && entry.token === "ContainerShape");
    expect(shape).toMatchObject({
      status: "measured",
      rowId: "bottom-app-bar/m3/bottom-app-bar/container/shape",
    });
  });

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
