import { describe, expect, test } from "bun:test";
import * as sass from "sass";
import { preupgradeRollback } from "../../src/elements/styles";
import { compileThemeSources } from "../../scripts/build-styles";

const options: sass.StringOptions<"sync"> = { loadPaths: ["src/styles"], style: "compressed", logger: sass.Logger.silent };
const compile = (source: string) => sass.compileString(source, options).css;
const config = (value: string) => `@use "config" with ($typescale-tokens: ${value});\n`;
const roleProbe = '@use "abstract/variables" as v; @use "abstract/mixins" as m; @each $role, $spec in v.$typescale { .probe-#{$role} { @include m.typography($role); } }';

describe("opt-in typography consumers", () => {
  test("configuration alone emits no CSS and rejects non-boolean values", () => {
    expect(compile('@use "config";')).toBe("");
    expect(compile(config("false"))).toBe("");
    expect(compile(config("true"))).toBe("");
    expect(() => compile(config('"true"'))).toThrow("must be a boolean (true or false)");
    expect(() => compile(config("1"))).toThrow("must be a boolean (true or false)");
    // Sass treats null configuration as omitted for a !default variable.
    expect(compile(config("null"))).toBe("");
  });

  test("omitted and explicit false preserve the same component and pre-upgrade CSS", () => {
    for (const source of ["components/button", "components/badge", "elements/button-group", "elements/badge"]) {
      expect(compile(config("false") + `@use "${source}";`)).toBe(compile(`@use "${source}";`));
    }
    // The default direction-arms compilation also remains token-free.
    expect(compileThemeSources(["components/button"])).not.toContain("--mtrl-sys-typescale-");
  });

  test("each existing role reads all five properties with its current fallback", () => {
    const normal = compile(roleProbe), selected = compile(config("true") + roleProbe);
    const rule = /\.probe-([\w-]+)\{([^{}]+)\}/g;
    const original = new Map([...normal.matchAll(rule)].map(([, role, body]) => [role, body]));
    const property = { "font-family": "font", "font-size": "font-size", "line-height": "line-height", "letter-spacing": "letter-spacing", "font-weight": "font-weight" };
    let count = 0;
    for (const [, role, body] of selected.matchAll(rule)) {
      const old = original.get(role)!;
      for (const [css, token] of Object.entries(property)) {
        const fallback = new RegExp(`(?:^|;)${css}:([^;]+)`).exec(old)![1].replace(/^(-?)\./, (_, sign) => `${sign}0.`);
        expect(body, `${role}/${css}`).toContain(`${css}:var(--mtrl-sys-typescale-${role}-${token}, ${fallback})`);
      }
      count++;
    }
    expect(count).toBe(original.size);
    expect(count).toBeGreaterThan(0);
  });

  test("configuration must precede any dependent module", () => {
    expect(() => compile('@use "components/button";' + config("true"))).toThrow("already loaded");
    expect(compile('@use "config" with ($typescale-tokens: true, $tag-prefix: "x"); @use "components/button"; @use "elements";')).toContain("x-button:not(:defined)");
  });

  test("shared configuration forwards flags, contrast and tag prefix without exposing fallback maps", () => {
    const shared = '@use "config" with ($typescale-tokens: true, $direction-arms: true, $contrast-emit: none, $tag-prefix: "x");';
    expect(compile(shared)).toBe("");
    const css = compile(shared + '@use "main"; @use "elements";');
    expect(css).toContain("x-button:not(:defined)");
    expect(css).not.toContain("m-button:not(:defined)");
    expect(css).not.toContain("data-theme-contrast");
    expect(css).toContain("var(--mtrl-sys-typescale-label-large-font-size, 14px)");
    expect(() => compile('@use "config" with ($state: (hover: 0.123));')).toThrow("not declared with !default");
  });

  test("entry forwards support one-entry configuration and preserve omitted defaults", () => {
    expect(compile(config("false") + '@use "main";')).toBe(compile('@use "main";'));
    expect(() => compile('@use "main" with ($typescale-tokens: "true");')).toThrow("$typescale-tokens must be a boolean (true or false)");
  });

  test("the main entry forwards typescale tokens and keeps omitted contrast defaults", () => {
    const main = compile('@use "main" with ($typescale-tokens: true, $contrast-emit: none);');
    expect(main).toContain("var(--mtrl-sys-typescale-label-large-font-size, 14px)");
    expect(main).not.toContain("data-theme-contrast");
    expect(() => compile(config("true") + '@use "main" with ($typescale-tokens: true);')).toThrow("already loaded");
  });

  test("the elements entry forwards support one-entry configuration and preserve omitted defaults", () => {
    expect(compile(config("false") + '@use "elements";')).toBe(compile('@use "elements";'));
    expect(() => compile('@use "elements" with ($typescale-tokens: "true");')).toThrow("$typescale-tokens must be a boolean (true or false)");
    expect(compile('@use "elements" with ($typescale-tokens: true, $tag-prefix: "x");')).toContain("x-button:not(:defined)");
  });

  test("app stylesheet entry emits one registry key and keeps literal output when disabled", () => {
    expect(compile('@use "element-styles";')).toBe("");
    for (const key of ["button", "progress", "ripple"]) {
      const source = key === "ripple" ? "utilities/ripple" : `components/${key}`;
      expect(compile(`@use "element-styles" with ($name: "${key}");`)).toBe(compile(`@use "${source}";`));
    }
    expect(compile(config("true") + '@use "element-styles" with ($name: "button");')).toContain("var(--mtrl-sys-typescale-label-large-font-size, 14px)");
  });

  test("layered app pre-upgrade entry retains the canonical SSR rollback with custom prefixes", () => {
    const css = compile('@use "preupgrade" with ($typescale-tokens: true, $tag-prefix: "x");');
    expect(css).toStartWith("@layer mtrl.preupgrade{");
    expect(css).toContain("x-button:not(:defined)");
    expect(css).not.toContain("m-button:not(:defined)");
    expect(css.replace(/\s/g, "")).toEndWith(preupgradeRollback().replace(/\s/g, "") + "}");
  });

  test("large badge text consumes label-small; dots keep zero font size", () => {
    for (const source of ["components/badge", "elements/badge"]) {
      const css = compile(config("true") + `@use "${source}";`);
      expect(css).toContain("var(--mtrl-sys-typescale-label-small-font-size, 11px)");
      expect(css).toContain("var(--mtrl-sys-typescale-label-small-line-height, 16px)");
      expect(css).toContain("var(--mtrl-sys-typescale-label-small-font-weight, 500)");
      expect(css).toContain("font-size:0");
      expect(css).toContain("var(--mtrl-sys-typescale-label-small-font, var(--mtrl-ref-typeface-plain, Google Sans Text, Roboto, sans-serif))");
      expect(css).toContain("var(--mtrl-sys-typescale-label-small-letter-spacing, 0.5px)");
    }
  });

  test("group pre-upgrade size roles consume the same tracking, weight and face as the owned buttons", () => {
    const css = compile(config("true") + '@use "elements/button-group";');
    expect(css).toContain("var(--mtrl-sys-typescale-title-medium-font-weight, 500)");
    for (const role of ["headline-small", "headline-large"]) {
      expect(css).toContain(`var(--mtrl-sys-typescale-${role}-letter-spacing, 0)`);
      expect(css).toContain(`var(--mtrl-sys-typescale-${role}-font-weight, 400)`);
      expect(css).toContain(`var(--mtrl-sys-typescale-${role}-font, var(--mtrl-ref-typeface-brand, Google Sans, Roboto, sans-serif))`);
    }
  });
});
