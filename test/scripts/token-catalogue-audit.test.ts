import { expect, test } from "bun:test";
import { auditComponent, auditErrors } from "../../scripts/conformance/token-catalogue-audit";

test("P+M+K must equal N and a token may appear once", () => {
  expect(auditErrors({
    component: "split-button",
    total: 3,
    placeable: ["md.comp.split-button.a"],
    manual: [{ token: "md.comp.split-button.b", reason: "no case" }],
    notMeasurable: [{ token: "md.comp.split-button.c", reason: "motion" }],
  })).toEqual([]);
  expect(auditErrors({
    component: "split-button",
    total: 3,
    placeable: ["md.comp.split-button.a"],
    manual: [],
    notMeasurable: [],
  })[0]).toBe("split-button: P+M+K 1 != N 3");
  expect(auditErrors({
    component: "fab-menu",
    total: 2,
    placeable: ["md.comp.fab-menu.a"],
    manual: [{ token: "md.comp.fab-menu.a", reason: "again" }],
    notMeasurable: [],
  }).some(error => error.includes("duplicate token"))).toBe(true);
});

test("split-button and fab-menu fail until their generator lists land", async () => {
  const split = await auditComponent("split-button");
  const menu = await auditComponent("fab-menu");
  expect(split.report.total).toBe(263);
  expect(menu.report.total).toBe(117);
  expect(split.errors.some(error => error.includes("P+M+K"))).toBe(true);
  expect(menu.errors.some(error => error.includes("P+M+K"))).toBe(true);
});
