import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: card", () => {
  test("the Card icon sizes stay in the denominator as API gaps", () => {
    for (const variant of ["filled", "outlined", "elevated"]) {
      expect(resolveToken(`md.comp.${variant}-card.icon.size`)).toMatchObject({
        state: "not-implemented", inDenominator: true,
        issue: 1378, issueKey: "card/owned-icon", reasonCode: "unimplemented-variant",
      });
      expect(resolveToken(`md.comp.${variant}-card.container.shadow-color`).issue).not.toBe(1378);
    }
  });
});
