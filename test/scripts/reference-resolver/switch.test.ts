import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: switch", () => {
  test("an absent switch paint remains a tracked implementation gap", () => {
    expect(resolveToken("md.comp.switch.handle.shadow-color")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1393,
      reason: "The switch handle does not paint a shadow.",
    });
  });
});
