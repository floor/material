import { expect, test } from "bun:test";
import { auditComponent, auditErrors, catalogueFile } from "../../scripts/conformance/token-catalogue-audit";

test("a rule with a part and a case, a manual why, and a category balance the total", () => {
  expect(auditErrors({
    component: "split-button",
    total: 3,
    placeable: ["md.comp.split-button.a"],
    manual: [{ token: "md.comp.split-button.b", reason: "no case" }],
    notMeasurable: [{ token: "md.comp.split-button.c", reason: "motion" }],
  })).toEqual([]);
});

test("a short list fails because placeable + manual + notMeasurable must equal total", () => {
  expect(auditErrors({
    component: "split-button",
    total: 3,
    placeable: ["md.comp.split-button.a"],
    manual: [],
    notMeasurable: [],
  })[0]).toBe("split-button: P+M+K 1 != N 3");
});

test("a token with no single list entry fails", () => {
  expect(auditErrors({
    component: "fab-menu",
    total: 2,
    placeable: ["md.comp.fab-menu.a"],
    manual: [{ token: "md.comp.fab-menu.a", reason: "again" }],
    notMeasurable: [],
  }).some(error => error.includes("duplicate token"))).toBe(true);
  expect(auditErrors({
    component: "fab-menu",
    total: 1,
    placeable: [],
    manual: [],
    notMeasurable: [{ token: "md.comp.fab-menu.spring", reason: "spring" }],
  }).some(error => error.includes("not a category"))).toBe(true);
});

test("split-button and fab-menu name the all-component catalogue", async () => {
  const split = await auditComponent("split-button");
  const menu = await auditComponent("fab-menu");
  expect(catalogueFile).toBe("conformance/m3-tokens-all-components-2026-12-07.json");
  expect(split.catalogue).toBe(catalogueFile);
  expect(menu.catalogue).toBe(catalogueFile);
  expect(split.report.total).toBe(263);
  expect(menu.report.total).toBe(117);
  expect(split.errors.some(error => error.includes("P+M+K"))).toBe(true);
  expect(menu.errors.some(error => error.includes("P+M+K"))).toBe(true);
});
