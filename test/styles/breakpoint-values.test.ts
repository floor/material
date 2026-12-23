// test/styles/breakpoint-values.test.ts
//
// O6: one width source for the Material 3 window size classes. The Sass map
// compiles both the literal queries and the read-only custom properties; the
// generated numeric tuple and the runtime profile come from that same source.
import { describe, expect, test } from "bun:test";
import { compileString } from "sass";
import { compileBreakpointProfile, readBreakpointTupleFromCss } from "../../scripts/generate-breakpoints";
import { breakpointStyles, utilityStyles } from "../../scripts/style-manifest";
import { BREAKPOINT_DEFAULTS } from "../../src/core/layout/breakpoint-defaults.generated";

const STYLES = "src/styles";
const compile = (scss: string, style: "expanded" | "compressed" = "expanded") =>
  compileString(scss, { loadPaths: [STYLES], style, logger: { warn: () => {}, debug: () => {} } }).css;

const M3 = ["compact", "medium", "expanded", "large", "extra-large"] as const;
const CUSTOM = [0, 640, 900, 1280, 1920] as const;
const CUSTOM_MAP = `('compact': 0, 'medium': 640px, 'expanded': 900px, 'large': 1280px, 'extra-large': 1920px)`;
const LEGACY_CUSTOM_MAP = `('xs': 0, 'sm': 640px, 'md': 900px, 'lg': 1280px, 'xl': 1920px)`;

describe("m.breakpoint-values() and material/styles/breakpoints", () => {
  test("emits the five M3 values on :root, :host from the default map", () => {
    const css = compile(`@use "breakpoints";`);
    expect(css).toMatch(/:root,\s*:host\s*\{/);
    expect(css).toContain("--mtrl-breakpoint-compact: 0;");
    expect(css).toContain("--mtrl-breakpoint-medium: 600px;");
    expect(css).toContain("--mtrl-breakpoint-expanded: 840px;");
    expect(css).toContain("--mtrl-breakpoint-large: 1200px;");
    expect(css).toContain("--mtrl-breakpoint-extra-large: 1600px;");
  });

  test("substitutes the configured prefix and follows a custom $breakpoints map", () => {
    const css = compile(`
@use "config" with ($prefix: "x");
@use "abstract/variables" with ($breakpoints: ${CUSTOM_MAP});
@use "breakpoints";
`);
    expect(css).toMatch(/:root,\s*:host\s*\{/);
    expect(css).toContain("--x-breakpoint-compact: 0;");
    expect(css).toContain("--x-breakpoint-medium: 640px;");
    expect(css).toContain("--x-breakpoint-expanded: 900px;");
    expect(css).toContain("--x-breakpoint-large: 1280px;");
    expect(css).toContain("--x-breakpoint-extra-large: 1920px;");
    expect(css).not.toContain("--mtrl-breakpoint");
  });

  test("normalizes a complete legacy-only map before emitting values and queries", () => {
    const css = compile(`
@use "abstract/variables" with ($breakpoints: ${LEGACY_CUSTOM_MAP});
@use "abstract/mixins" as m;
@use "breakpoints";
.probe { @include m.breakpoint("md", $of: viewport) { display: block; } }
`);
    expect(css).toContain("--mtrl-breakpoint-compact: 0;");
    expect(css).toContain("--mtrl-breakpoint-medium: 640px;");
    expect(css).toContain("--mtrl-breakpoint-expanded: 900px;");
    expect(css).toContain("--mtrl-breakpoint-large: 1280px;");
    expect(css).toContain("--mtrl-breakpoint-extra-large: 1920px;");
    expect(css).toContain("@media (width >= 900px)");
  });

  test("viewport up/down/between and value lookup accept both complete map spellings", () => {
    const css = compile(`
@use "abstract/variables" as v with ($breakpoints: ${CUSTOM_MAP});
@use "abstract/mixins" as m;
.probe {
  --md: #{v.breakpoint("md")};
  --large: #{v.breakpoint("large")};
  @include m.breakpoint("md", $of: viewport) { display: block; }
  @include m.breakpoint("medium", $of: viewport) { display: flex; }
  @include m.breakpoint-up("lg") { color: red; }
  @include m.breakpoint-down("sm") { color: blue; }
  @include m.breakpoint-between("medium", "extra-large") { color: green; }
}
`);
    expect(css).toContain("@media (width >= 900px)");
    expect(css).toContain("@media (width >= 640px)");
    expect(css).toContain("@media (min-width: 1280px)");
    expect(css).toContain("@media not (width >= 640px)");
    expect(css).toContain("@media (width >= 640px) and (not (width >= 1920px))");
  });

  test("rejects a conflicting pair even when the rest of the map is complete", () => {
    expect(() =>
      compile(`
@use "abstract/variables" with (
  $breakpoints: (
    'compact': 0, 'medium': 600px, 'expanded': 840px, 'large': 1200px, 'extra-large': 1600px,
    'xs': 0, 'sm': 600px, 'md': 900px, 'lg': 1200px, 'xl': 1600px
  )
);
.probe { content: ""; }
`),
    ).toThrow(/disagree/);
    expect(() =>
      compile(`
@use "abstract/variables" with (
  $breakpoints: (
    'compact': 0, 'medium': 660px, 'expanded': 840px, 'large': 1200px, 'extra-large': 1600px,
    'xs': 0, 'sm': 600px, 'md': 840px, 'lg': 1200px, 'xl': 1600px
  )
);
.probe { content: ""; }
`),
    ).toThrow(/disagree/);
  });

  test("rejects a map with neither complete set", () => {
    expect(() =>
      compile(`
@use "abstract/variables" with (
  $breakpoints: (
    'compact': 0, 'medium': 600px, 'expanded': 840px, 'large': 1200px,
    'xs': 0, 'sm': 600px, 'md': 840px, 'lg': 1200px
  )
);
.probe { content: ""; }
`),
    ).toThrow(/Invalid \$breakpoints override/);
  });

  test("the scaffold sheet carries the resolved values locally on the frame and pre-upgrade host", () => {
    const css = compile(`@use "components/scaffold";`);
    expect(css).toMatch(
      /\.mtrl-scaffold\s*\{[^}]*--mtrl-breakpoint-compact:\s*0;[^}]*--mtrl-breakpoint-medium:\s*600px;[^}]*--mtrl-breakpoint-expanded:\s*840px;[^}]*--mtrl-breakpoint-large:\s*1200px;[^}]*--mtrl-breakpoint-extra-large:\s*1600px;/s,
    );
    expect(css).toMatch(
      /m-scaffold:not\(:defined\)[^{]*\{[^}]*--mtrl-breakpoint-medium:\s*600px;/s,
    );
  });

  test("a custom scaffold config compiles matching queries and local values with its own prefix", () => {
    const css = compile(`
@use "config" with ($prefix: "x");
@use "abstract/variables" with ($breakpoints: ${CUSTOM_MAP});
@use "components/scaffold";
`);
    expect(css).toContain(".x-scaffold");
    expect(css).not.toContain(".mtrl-scaffold");
    expect(css).toMatch(
      /\.x-scaffold\s*\{[^}]*--x-breakpoint-medium:\s*640px;[^}]*--x-breakpoint-expanded:\s*900px;[^}]*--x-breakpoint-large:\s*1280px;[^}]*--x-breakpoint-extra-large:\s*1920px;/s,
    );
    expect(css).toContain("@container x-scaffold-frame (width >= 640px)");
    expect(css).toContain("@container x-scaffold-frame (width >= 900px)");
    expect(css).toContain("@container x-scaffold-frame (width >= 1280px)");
    expect(css).toContain("@container x-scaffold-frame (width >= 1920px)");
  });

  test("breakpoints is its own optional sheet and stays out of the full stylesheet and utilities", () => {
    expect(breakpointStyles).toEqual(["breakpoints"]);
    expect(utilityStyles).not.toContain("breakpoints");
    expect(compile(`@use "main";`, "compressed")).not.toContain("--mtrl-breakpoint");
    expect(compile(`@use "utilities/layout"; @use "utilities/visibility";`, "compressed"))
      .not.toContain("--mtrl-breakpoint");
  });
});

describe("generated breakpoint tuple", () => {
  test("defaults are frozen and match the Sass map", () => {
    expect(Object.isFrozen(BREAKPOINT_DEFAULTS)).toBe(true);
    const { tuple, css } = compileBreakpointProfile();
    expect([...tuple]).toEqual([...BREAKPOINT_DEFAULTS]);
    expect(Object.isFrozen(tuple)).toBe(true);
    expect(css).toContain("--mtrl-breakpoint-medium: 600px;");
  });

  test("a custom Sass config compiles both CSS and the matching immutable tuple", () => {
    const config = `@use "config" with ($prefix: "x");
@use "abstract/variables" with ($breakpoints: ${CUSTOM_MAP});`;
    const { tuple, css } = compileBreakpointProfile(config);
    expect([...tuple]).toEqual([...CUSTOM]);
    expect(Object.isFrozen(tuple)).toBe(true);
    expect(css).toContain("--x-breakpoint-medium: 640px;");
    expect(css).toContain("--x-breakpoint-extra-large: 1920px;");
    const legacy = compileBreakpointProfile(`@use "abstract/variables" with ($breakpoints: ${LEGACY_CUSTOM_MAP});`);
    expect([...legacy.tuple]).toEqual([...CUSTOM]);
  });

  test("the extractor refuses missing, descending and non-px values", () => {
    const block = (values: readonly string[]) =>
      `:root { ${M3.map((name, index) => `--mtrl-breakpoint-${name}: ${values[index]};`).join(" ")} }`;
    expect(readBreakpointTupleFromCss(block(["0", "600px", "840px", "1200px", "1600px"])))
      .toEqual([0, 600, 840, 1200, 1600]);
    expect(() => readBreakpointTupleFromCss(block(["0", "600px", "600px", "1200px", "1600px"])))
      .toThrow(/strictly ascending/);
    expect(() => readBreakpointTupleFromCss(block(["0", "600", "840px", "1200px", "1600px"])))
      .toThrow(/did not compile to a px value/);
    expect(() => readBreakpointTupleFromCss(`:root { --mtrl-breakpoint-medium: 600px; }`))
      .toThrow(/did not emit/);
  });
});
