import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: app-bar", () => {
  test("the native app-bar subtitle rows are measured, not API gaps", () => {
    for (const token of [
      "md.comp.app-bar.small.subtitle.font",
      "md.comp.app-bar.medium.subtitle.font",
      "md.comp.app-bar.large.subtitle.font",
    ] as const) {
      expect(resolveToken(token)).toMatchObject({ state: "not-yet-measured", inDenominator: true });
      expect(resolveToken(token).issue).toBeUndefined();
      expect(resolveToken(token, { measured: new Set([token]) })).toMatchObject({ state: "measured", inDenominator: true });
    }
  });

  test("the scrolled container elevation is an accepted deviation: color fill, no drop shadow", () => {
    expect(resolveToken("md.comp.app-bar.on-scroll.container.elevation")).toMatchObject({
      state: "accepted-deviation", inDenominator: true, reasonCode: "accepted-deviation", issueKey: "app-bar/scroll-elevation",
    });
  });
});
