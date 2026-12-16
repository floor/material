import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: menu", () => {
  test("Menu API gaps, tint and grammar-review tokens keep their distinct dispositions", () => {
    const menu = (token: string) => resolveToken(token, { cataloguePage: "menus" });
    expect(menu("md.comp.menus.horizontal.container.shape")).toMatchObject({
      state: "not-yet-measured", inDenominator: true,
    });
    expect(menu("md.comp.menus.horizontal.container.shape").issue).toBeUndefined();
    expect(menu("md.comp.menus.standard.disabled.icon-button.icon.color")).toMatchObject({
      state: "not-yet-measured", inDenominator: true,
    });
    expect(menu("md.comp.menus.standard.disabled.icon-button.icon.color").issue).toBeUndefined();
    expect(menu("md.comp.menu.list-item.with-trailing-icon.hover.icon.color")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1136,
    });
    for (const token of [
      "md.comp.menus.standard.section-label-text.color",
      "md.comp.menus.vibrant.section-label-text.color",
    ]) {
      expect(menu(token)).toMatchObject({
        state: "not-implemented", inDenominator: true, issue: 1383, issueKey: "menu/section-label",
        reason: "The menu has no section-label element.",
      });
    }
    expect(menu("md.comp.menu.container.surface-tint-layer.color")).toMatchObject({
      state: "accepted-deviation", inDenominator: true, reasonCode: "accepted-deviation",
    });
    expect(menu("md.comp.menus.horizontal.icon-only.menu-item.selected.shape")).toMatchObject({
      state: "not-yet-measured", inDenominator: true,
    });
    expect(menu("md.comp.menu.list-item.with-trailing-icon.trailing-icon.size")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1136,
    });
    const selectedMark = menu("md.comp.menu.list-item.selected.with-leading-icon.trailing-icon.color");
    expect(selectedMark).toMatchObject({ state: "not-yet-measured", inDenominator: true });
    expect(selectedMark.issue).toBeUndefined();
  });
});
