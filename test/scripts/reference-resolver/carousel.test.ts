import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: carousel", () => {
  test("the Carousel rest shadow stays in the denominator as not-measurable (Level0 no shadow paint)", () => {
    expect(resolveToken("md.comp.carousel-item.container.shadow-color")).toMatchObject({
      state: "not-measurable", inDenominator: true,
      reason: expect.stringContaining("Level0"),
    });
  });
});
