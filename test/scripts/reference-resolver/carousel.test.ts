import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: carousel", () => {
  test("the Carousel rest shadow stays in the denominator as an API gap", () => {
    expect(resolveToken("md.comp.carousel-item.container.shadow-color")).toMatchObject({
      state: "not-implemented", inDenominator: true,
      issue: 1380, issueKey: "carousel/item-rest-shadow", reasonCode: "unimplemented-variant",
    });
  });
});
