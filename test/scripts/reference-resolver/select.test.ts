import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: select", () => {
  test("the select menu trailing-icon rows share their issue", () => {
    for (const token of [
      "md.comp.filled-select.menu.list-item.with-trailing-icon.trailing-icon.color",
      "md.comp.filled-select.menu.list-item.with-trailing-icon.trailing-icon.size",
      "md.comp.outlined-select.menu.list-item.with-trailing-icon.trailing-icon.color",
      "md.comp.outlined-select.menu.list-item.with-trailing-icon.trailing-icon.size",
    ] as const) {
      expect(resolveToken(token)).toMatchObject({
        state: "not-implemented", inDenominator: true,
        issue: 1334, issueKey: "select/menu-trailing-icon", reasonCode: "unimplemented-variant",
      });
    }
  });
});
