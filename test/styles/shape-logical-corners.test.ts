// test/styles/shape-logical-corners.test.ts
//
// Logical per-side drawer corner shapes (#2095):
// https://m3.material.io/styles/shape/corner-radius-scale (read 2026-12-22).
import { describe, expect, test } from "bun:test";
import { compileString } from "sass";

describe("drawer logical corner properties", () => {
  test("drawer compiles with logical corner properties and no physical left/right radii", () => {
    const css = compileString(`@use "components/drawer";`, {
      loadPaths: ["src/styles"],
      style: "expanded",
    }).css;
    expect(css).not.toMatch(/border-(?:top|bottom)-(?:left|right)-radius/);
    expect(css).toContain("border-start-end-radius: var(--mtrl-sys-shape-corner-large, 16px)");
    expect(css).toContain("border-start-start-radius: var(--mtrl-sys-shape-corner-large, 16px)");
  });
});
