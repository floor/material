import { describe, expect, test } from "bun:test";
import { auditComponent, placeToken, type NotMeasurableCategory } from "../../scripts/conformance/catalogue-audit";
import type { ComponentMap } from "../../scripts/conformance/m3-bindings";

const map: ComponentMap = {
  fixture: "split-button",
  id: "split-button",
  caseFor: suffix => suffix === "container.height" ? "filled/m/rest" : "",
  parts: { root: "root", label: "label", icon: "icon", paint: "state layer" },
};

describe("catalogue audit", () => {
  test("a rule, a mounted part, and a case is placeable", () => {
    const placement = placeToken({ token: "md.comp.split-button.container.height", set: "md.comp.split-button" }, map, [], []);
    expect(placement).toEqual({ kind: "placeable", rule: "^container\\.height$", part: "root", caseId: "filled/m/rest" });
  });

  test("a recorded why is manual, and a category is not measurable", () => {
    const token = { token: "md.comp.fab-menu.pressed.item.width.motion.spring.stiffness", set: "md.comp.fab-menu" };
    expect(placeToken(token, undefined, [{ match: /spring/, why: "a spring has no CSS probe" }], []).kind).toBe("manual");
    const category: NotMeasurableCategory = "motion";
    expect(placeToken(token, undefined, [], [{ match: /spring/, category }])).toEqual({ kind: "notMeasurable", category });
  });

  test("a token with no rule, why, or category is unplaced", () => {
    const placement = placeToken({ token: "md.comp.split-button.outer-corner.corner-size", set: "md.comp.split-button" }, undefined, [], []);
    expect(placement.kind).toBe("unplaced");
  });

  test("split-button and fab-menu account for every active token", async () => {
    const split = await auditComponent("split-button");
    const menu = await auditComponent("fab-menu");
    expect(split.counts.active).toBe(263);
    expect(menu.counts.active).toBe(117);
    expect(split.counts.placeable + split.counts.manual + split.counts.notMeasurable + split.counts.unplaced).toBe(263);
    expect(menu.counts.placeable + menu.counts.manual + menu.counts.notMeasurable + menu.counts.unplaced).toBe(117);
    expect(split.rows).toHaveLength(263);
    expect(menu.rows).toHaveLength(117);
  });
});
