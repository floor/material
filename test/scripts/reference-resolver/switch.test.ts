import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: switch", () => {
  test("the state-free handle size rows are accepted deviations for issue 1780", () => {
    for (const token of ["md.comp.switch.handle.height", "md.comp.switch.handle.width"]) {
      expect(resolveToken(token)).toMatchObject({
        state: "accepted-deviation",
        inDenominator: true,
        issue: 1780,
        issueKey: "switch/handle-size-legacy",
      });
    }
  });

  test("switch handle shadow-color resolves as a measurable token once handle elevation is painted", () => {
    expect(resolveToken("md.comp.switch.handle.shadow-color")).toMatchObject({
      state: "not-yet-measured",
      inDenominator: true,
      value: "Shadow",
    });
  });
});
