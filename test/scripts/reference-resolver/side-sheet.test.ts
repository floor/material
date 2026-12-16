import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: side-sheet", () => {
  test("the detached side-sheet shape is measured, not an API gap", () => {
    const token = "md.comp.sheet.side.detached.container.shape";
    expect(resolveToken(token)).toMatchObject({ state: "not-yet-measured", inDenominator: true });
    expect(resolveToken(token).issue).toBeUndefined();
    expect(resolveToken(token, { measured: new Set([token]) })).toMatchObject({ state: "measured", inDenominator: true });
  });

  test("the docked divider is measured, not an API gap", () => {
    const token = "md.comp.sheet.side.docked.divider.color";
    expect(resolveToken(token)).toMatchObject({ state: "not-yet-measured", inDenominator: true });
    expect(resolveToken(token).issue).toBeUndefined();
    expect(resolveToken(token, { measured: new Set([token]) })).toMatchObject({ state: "measured", inDenominator: true });
  });
});
