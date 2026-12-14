import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: extended-fab", () => {
  test("the deprecated baseline extended FAB tokens stay in the denominator under #1671", () => {
    for (const token of [
      "md.comp.extended-fab.label-text",
      "md.comp.extended-fab.icon-label-space",
      "md.comp.extended-fab.trailing-space",
      "md.comp.extended-fab.primary.label-text.font",
      "md.comp.extended-fab.primary.label-text.size",
      "md.comp.extended-fab.primary.label-text.line-height",
      "md.comp.extended-fab.primary.label-text.tracking",
      "md.comp.extended-fab.secondary.label-text.font",
      "md.comp.extended-fab.tertiary.label-text.font",
    ]) {
      expect(resolveToken(token)).toMatchObject({
        state: "not-implemented",
        inDenominator: true,
        issue: 1671,
        issueKey: "extended-fab/baseline",
        reasonCode: "unimplemented-variant",
      });
    }
  });
});
