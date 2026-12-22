// test/styles/shape-mixin-sides.test.ts
//
// Per-side logical corner forms on Sass @mixin shape($size, $side: null) (#2095):
// https://m3.material.io/styles/shape/corner-radius-scale (read 2026-12-22).
import { describe, expect, test } from "bun:test";
import { compileString } from "sass";

const compile = (scss: string) =>
  compileString(`@use "abstract/mixins" as m;\n${scss}`, {
    loadPaths: ["src/styles"],
    style: "compressed",
  }).css;

describe("shape mixin per-side logical corners", () => {
  test("uniform form stays border-radius", () => {
    expect(compile(".a { @include m.shape('large'); }")).toBe(
      ".a{border-radius:var(--mtrl-sys-shape-corner-large, 16px)}",
    );
  });

  test("top, start, and end forms emit logical corner properties", () => {
    expect(compile(".t { @include m.shape('extra-large', 'top'); }")).toBe(
      ".t{border-start-start-radius:var(--mtrl-sys-shape-corner-extra-large, 28px);border-start-end-radius:var(--mtrl-sys-shape-corner-extra-large, 28px);border-end-start-radius:0;border-end-end-radius:0}",
    );
    expect(compile(".s { @include m.shape('large', 'start'); }")).toBe(
      ".s{border-start-start-radius:var(--mtrl-sys-shape-corner-large, 16px);border-end-start-radius:var(--mtrl-sys-shape-corner-large, 16px);border-start-end-radius:0;border-end-end-radius:0}",
    );
    expect(compile(".e { @include m.shape('large', 'end'); }")).toBe(
      ".e{border-start-end-radius:var(--mtrl-sys-shape-corner-large, 16px);border-end-end-radius:var(--mtrl-sys-shape-corner-large, 16px);border-start-start-radius:0;border-end-start-radius:0}",
    );
  });

  test("rejects unknown side values at compile time", () => {
    expect(() => compile(".x { @include m.shape('large', 'left'); }")).toThrow(/Unknown shape side/);
  });

  test("drawer compiles with logical corner properties via shape($size, $side)", () => {
    const css = compileString(`@use "components/drawer";`, {
      loadPaths: ["src/styles"],
      style: "expanded",
    }).css;
    expect(css).not.toMatch(/border-(?:top|bottom)-(?:left|right)-radius/);
    expect(css).toContain("border-start-end-radius: var(--mtrl-sys-shape-corner-large, 16px)");
    expect(css).toContain("border-start-start-radius: var(--mtrl-sys-shape-corner-large, 16px)");
  });
});
