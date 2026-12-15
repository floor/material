import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: dialog", () => {
  test("the dialog with-icon rows are measured, while the full-screen gaps stay open", () => {
    for (const token of [
      "md.comp.dialog.with-icon.icon.color",
      "md.comp.dialog.with-icon.icon.size",
    ] as const) {
      expect(resolveToken(token)).toMatchObject({ state: "not-yet-measured", inDenominator: true });
      expect(resolveToken(token).issue).toBeUndefined();
      expect(resolveToken(token, { measured: new Set([token]) })).toMatchObject({ state: "measured", inDenominator: true });
    }
    for (const [token, key] of [
      ["md.comp.full-screen-dialog.header.on-scroll.container.color", "full-screen-dialog/on-scroll"],
      ["md.comp.full-screen-dialog.header.on-scroll.container.elevation", "full-screen-dialog/on-scroll"],
      ["md.comp.full-screen-dialog.action-bar.on-scroll.container.elevation", "full-screen-dialog/on-scroll"],
    ] as const) {
      expect(resolveToken(token)).toMatchObject({
        state: "not-implemented", inDenominator: true,
        issue: 1238, issueKey: key, reasonCode: "unimplemented-variant",
      });
    }
  });
});
