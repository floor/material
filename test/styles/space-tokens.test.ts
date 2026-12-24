import { expect, test } from "bun:test";
import { compileString, Logger } from "sass";

const compile = (source: string) => compileString(source, {
  loadPaths: ["src/styles"], style: "expanded", logger: Logger.silent,
}).css;

// md.sys.measurement.space* in the Material 3 spacing token table, 2026-12-17.
// https://m3.material.io/styles/spacing/tokens
const materialSteps = [
  [0, 0], [25, 2], [50, 4], [75, 6], [100, 8], [125, 10], [150, 12], [175, 14],
  [200, 16], [250, 20], [300, 24], [400, 32], [450, 36], [500, 40],
  [600, 48], [700, 56], [800, 64], [900, 72],
];

test("the Sass scale and token sheet match the pinned Material spacing table", () => {
  const declarations = (css: string) => Array.from(
    css.matchAll(/--mtrl-space-(\d+): (\d+)px;/g),
    ([, step, pixels]) => [Number(step), Number(pixels)],
  );
  expect(declarations(compile(`
    @use 'sass:map';
    @use 'abstract/variables' as v;
    .probe {
      @each $step in map.keys(v.$space) {
        --mtrl-space-#{$step}: #{v.space($step)};
      }
    }
  `))).toEqual(materialSteps);
  expect(declarations(compile("@use 'space';"))).toEqual(materialSteps);
});

test("the space token mixin uses the configured prefix on a local selector", () => {
  const css = compile(`
    @use 'config' with ($prefix: 'app');
    @use 'abstract/mixins' as m;
    .local { @include m.space-tokens(); }
  `);
  expect(css).toContain(".local {");
  expect(css).toContain("--app-space-125: 10px;");
  expect(css).not.toContain("--mtrl-space-");
  expect(css).not.toContain(":root");
});

test("the Material space lookup rejects unknown and nonnumeric keys", () => {
  for (const step of ["225", "100px", "'100'", "auto"]) {
    expect(() => compile(`@use 'abstract/variables' as v; .a { width: v.space(${step}); }`))
      .toThrow("Unknown Material spacing step");
  }
});

test("legacy spacing retains its numeric values, physical properties, and responsive aliases", () => {
  const legacy = [
    [0, "0"], [1, "4px"], [2, "8px"], [3, "12px"], [4, "16px"], [5, "20px"],
    [6, "24px"], [8, "32px"], [10, "40px"], [12, "48px"], [14, "56px"],
    [16, "64px"], [20, "80px"], [24, "96px"], [32, "128px"],
  ];
  const css = compile(`
    @use 'abstract/variables' as v;
    @use 'utilities/spacing';
    .probe {
      @each $key, $value in v.$spacing-scale {
        --old-#{$key}: #{v.spacing($key)};
      }
    }
  `);
  expect(Array.from(css.matchAll(/--old-(\d+): ([^;]+);/g), ([, key, value]) => [Number(key), value])).toEqual(legacy);
  expect(css).toContain(".mtrl-ml-2 {\n  margin-left: 8px;");
  expect(css).toContain(".mtrl-pr-2 {\n  padding-right: 8px;");
  expect(css).toContain(".mtrl-gap-2 {\n  gap: 8px;");
  expect(css).toContain(".mtrl-m-auto {\n  margin: auto;");
  expect(css).toContain(".mtrl-md\\:m-4 {\n    margin: 16px;");
  expect(css).not.toContain("--mtrl-space-");
});

test("the optional spacing sheet maps every step to logical sides and gaps", () => {
  const css = compile("@use 'spacing';");
  expect(css).toContain("--mtrl-space-100: 8px;");
  const sides = [
    ["", ""], ["-leading", "-inline-start"], ["-trailing", "-inline-end"],
    ["-inline", "-inline"], ["-block", "-block"], ["-top", "-top"], ["-bottom", "-bottom"],
  ];
  for (const [step, pixels] of materialSteps) {
    const value = `var(--mtrl-space-${step}, ${pixels}px)`;
    for (const [side, suffix] of sides) {
      for (const property of ["margin", "padding"]) {
        expect(css).toContain(`.mtrl-${property}${side}-${step} {\n  ${property}${suffix}: ${value};\n}`);
      }
    }
    for (const gap of ["gap", "row-gap", "column-gap"]) {
      expect(css).toContain(`.mtrl-${gap}-${step} {\n  ${gap}: ${value};\n}`);
    }
  }
  for (const [side, suffix] of sides) {
    expect(css).toContain(`.mtrl-margin${side}-auto {\n  margin${suffix}: auto;\n}`);
  }
  expect(css).not.toContain("-padding-auto");
  expect(css).not.toContain("@media");
});

test("m.spacing emits the configured property and validates its Material step", () => {
  const css = compile(`
    @use 'config' with ($prefix: 'app');
    @use 'abstract/mixins' as m;
    .card { @include m.spacing(padding-inline, 125); }
  `);
  expect(css).toContain("padding-inline: var(--app-space-125, 10px);");
  expect(() => compile("@use 'abstract/mixins' as m; .a { @include m.spacing(gap, 225); }"))
    .toThrow("Unknown Material spacing step");
});
