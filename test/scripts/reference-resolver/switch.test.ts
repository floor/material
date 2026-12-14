import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: switch", () => {
  test("switch handle shadow-color resolves as a measurable token once handle elevation is painted", () => {
    expect(resolveToken("md.comp.switch.handle.shadow-color")).toMatchObject({
      state: "not-yet-measured",
      inDenominator: true,
      value: "Shadow",
    });
  });
});
