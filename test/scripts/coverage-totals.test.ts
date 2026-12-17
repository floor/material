// test/scripts/coverage-totals.test.ts
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { generateCoverage } from "../../scripts/conformance/coverage";

type CoverageReport = {
  totals: { tokens: number; measured: number; unmeasured: number; notApplicable: number; coveragePercent: number };
  entries: { component: string; file: string; token: string; status: string; rowId?: string }[];
  foundation: { files: number; tokens: number; coveragePercent: number };
};

const { totals, entries, foundation } = JSON.parse(await generateCoverage()) as CoverageReport;
const matrixDir = resolve(import.meta.dir, "../../conformance/matrix");
const committedRowIds = new Set(
  readdirSync(matrixDir)
    .filter(file => file.endsWith(".json"))
    .flatMap(file => {
      const record = JSON.parse(readFileSync(join(matrixDir, file), "utf8")) as {
        component?: { properties?: { id: string }[] };
      };
      return record.component?.properties?.map(property => property.id) ?? [];
    }),
);

describe("conformance coverage totals", () => {
  test("computes component coverage from the committed matrix records and applicable token counts", () => {
    const { tokens, measured, unmeasured, notApplicable, coveragePercent } = totals;
    const priority: Record<string, number> = { "not-applicable": 0, unmeasured: 1, measured: 2 };
    const distinct = new Map<string, string>();
    for (const entry of entries) {
      if (entry.status === "measured") {
        expect(entry.rowId).toBeDefined();
        expect(committedRowIds.has(entry.rowId!)).toBe(true);
      }
      const key = `${entry.file}:${entry.token}`;
      const previous = distinct.get(key);
      if (!previous || (priority[entry.status] ?? -1) > (priority[previous] ?? -1)) {
        distinct.set(key, entry.status);
      }
    }
    const distinctStatuses = [...distinct.values()];
    const expectedMeasured = distinctStatuses.filter(status => status === "measured").length;
    const expectedUnmeasured = distinctStatuses.filter(status => status === "unmeasured").length;
    const expectedNotApplicable = distinctStatuses.filter(status => status === "not-applicable").length;
    const applicable = measured + unmeasured;

    expect(tokens).toBe(distinct.size);
    expect(tokens).toBe(applicable + notApplicable);
    expect(measured).toBe(expectedMeasured);
    expect(unmeasured).toBe(expectedUnmeasured);
    expect(notApplicable).toBe(expectedNotApplicable);
    expect(measured).toBeGreaterThan(0);
    expect(applicable).toBeGreaterThan(0);
    expect(coveragePercent).toBe(Math.round(10_000 * measured / applicable) / 100);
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
