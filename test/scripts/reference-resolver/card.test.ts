import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: card", () => {
  test("the Card icon colour and size tokens are measured, not API gaps", () => {
    for (const variant of ["filled", "outlined", "elevated"]) {
      for (const property of ["color", "size"]) {
        const token = `md.comp.${variant}-card.icon.${property}`;
        expect(resolveToken(token)).toMatchObject({ state: "not-yet-measured", inDenominator: true });
        expect(resolveToken(token).issue).toBeUndefined();
        expect(resolveToken(token, { measured: new Set([token]) })).toMatchObject({ state: "measured", inDenominator: true });
      }
      expect(resolveToken(`md.comp.${variant}-card.container.shadow-color`).issue).toBeUndefined();
    }
  });
});
