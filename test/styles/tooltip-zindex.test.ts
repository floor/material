import { describe, expect, test } from "bun:test";
import { compileString } from "sass";

describe("tooltip z-index scale (#1611)", () => {
  test("tooltip uses the z-index scale token (500) instead of hardcoded 1000", () => {
    const css = compileString('@use "components/tooltip";', { loadPaths: ["src/styles"] }).css;
    const match = /\.mtrl-tooltip\s*\{[^}]*z-index:\s*(\d+)/.exec(css);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBe(500);
  });
});
