import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: fab and extended-fab baseline options", () => {
  test("the 15 baseline extended FAB tokens (#1671) and 4 small FAB tokens (#1662) resolve as measurable", () => {
    for (const token of [
      "md.comp.fab.small.container.height",
      "md.comp.fab.small.container.shape",
      "md.comp.fab.small.container.width",
      "md.comp.fab.small.icon.size",
      "md.comp.extended-fab.label-text",
      "md.comp.extended-fab.icon-label-space",
      "md.comp.extended-fab.trailing-space",
      "md.comp.extended-fab.primary.label-text.font",
      "md.comp.extended-fab.primary.label-text.size",
      "md.comp.extended-fab.primary.label-text.line-height",
      "md.comp.extended-fab.primary.label-text.tracking",
      "md.comp.extended-fab.secondary.label-text.font",
      "md.comp.extended-fab.secondary.label-text.size",
      "md.comp.extended-fab.secondary.label-text.line-height",
      "md.comp.extended-fab.secondary.label-text.tracking",
      "md.comp.extended-fab.tertiary.label-text.font",
      "md.comp.extended-fab.tertiary.label-text.size",
      "md.comp.extended-fab.tertiary.label-text.line-height",
      "md.comp.extended-fab.tertiary.label-text.tracking",
    ]) {
      expect(resolveToken(token)).toMatchObject({
        state: "not-yet-measured",
        inDenominator: true,
      });
      expect(resolveToken(token, { measured: new Set([token]) })).toMatchObject({
        state: "measured",
        inDenominator: true,
      });
    }
  });
});
