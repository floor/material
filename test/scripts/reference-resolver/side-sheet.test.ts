import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: side-sheet", () => {
  test("the detached side-sheet shape shares its issue", () => {
    expect(resolveToken("md.comp.sheet.side.detached.container.shape")).toMatchObject({
      state: "not-implemented", inDenominator: true,
      issue: 1237, issueKey: "side-sheet/detached", reasonCode: "unimplemented-variant",
    });
  });

  test("an absent side-sheet paint remains a tracked implementation gap", () => {
    expect(resolveToken("md.comp.sheet.side.docked.divider.color")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1379,
      reason: "The docked side sheet does not paint a divider.",
    });
  });
});
