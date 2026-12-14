import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: app-bar", () => {
  test("the app-bar subtitle rows share their issue", () => {
    for (const token of [
      "md.comp.app-bar.small.subtitle.font",
      "md.comp.app-bar.medium.subtitle.font",
      "md.comp.app-bar.large.subtitle.font",
    ] as const) {
      expect(resolveToken(token)).toMatchObject({
        state: "not-implemented", inDenominator: true,
        issue: 1236, issueKey: "app-bar/subtitle", reasonCode: "unimplemented-variant",
      });
    }
  });
});
