import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: dialog", () => {
  test("the dialog with-icon and full-screen on-scroll rows share their issue", () => {
    for (const [token, key] of [
      ["md.comp.dialog.with-icon.icon.color", "dialog/with-icon"],
      ["md.comp.dialog.with-icon.icon.size", "dialog/with-icon"],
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
