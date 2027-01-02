import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import * as sass from "sass";
import baseline from "../../scripts/fixtures/sass-config-baseline.json";

const compile = (source: string) => sass.compileString(source, {
  loadPaths: ["src/styles"], style: "expanded", logger: sass.Logger.silent,
}).css;
const configure = `@use "config" with ($typescale-tokens: true, $spring-tokens: true,
  $direction-arms: true, $contrast-emit: preference, $tag-prefix: "x");`;

describe("public configure-once Sass", () => {
  test("emits zero CSS and exposes only the six configuration switches", () => {
    expect(compile(configure)).toBe("");
    expect(compile(`@use "config";`)).toBe("");
    const css = compile(`${configure} @use "sass:meta"; .probe {
      @each $name, $value in meta.module-variables("config") { --#{$name}: #{meta.inspect($value)}; }
    }`);
    for (const declaration of ["--typescale-tokens: true", "--spring-tokens: true",
      "--direction-arms: true", "--contrast-emit: preference", '--tag-prefix: "x"', '--prefix: "mtrl"']) expect(css).toContain(declaration);
    expect((css.match(/--[\w-]+:/g) ?? []).length).toBe(6);
  });

  test("forwards $prefix so standalone themes compile under m-", () => {
    expect(compile(`@use "config" with ($prefix: "m");`)).toBe("");
    const vibrant = compile(`@use "config" with ($prefix: "m"); @use "themes/vibrant";`);
    expect(vibrant).toContain("--m-sys-color-");
    expect(vibrant).not.toContain("--mtrl-");
    expect(vibrant).toBe(compile(`@use "abstract/base" with ($prefix: "m"); @use "themes/vibrant";`));
    const main = compile(`@use "config" with ($prefix: "m"); @use "main";`);
    expect(main).toContain("--m-sys-color-");
    expect(main).not.toContain("--mtrl-");
  });

  // The configured gateway is neutral for every public entry. The nightly
  // and release verifier owns the combined hash for main, refreshed for
  // the date picker and text field pressed layers.
  // The selected chip shape, chip outline and top app bar action gap move that combined hash.
  // The pre-upgrade field label clipping in elements/_field.scss moves the elements digest.
  // The dialog and inline control targets and Standard dial spring in
  // components/_timepicker.scss also move it.
  // The dense section targets and their adjacent-row bounds in
  // components/_drawer.scss also move it.
  // The fine minute focus ring in components/_timepicker.scss moves it too.
  // The standard list slot gaps in components/_list.scss also move it.
  // The segmented control minimum and the 80 dp top alignment in
  // components/_list.scss also move it.
  // The dialog SSR merge refreshes the combined pin for the pre-upgrade
  // scrim in components/_dialog.scss.
  // The inline time picker reservation and wrapped labels in
  // elements/_timepicker.scss refresh the pre-upgrade pins.
  // Text Field Expressive first-paint styles move the elements digest (#1791).
  // The text field and select pre-upgrade styles in elements/_field.scss
  // and elements/_text-field.scss refresh the elements digest.
  // The grown multiline pre-upgrade box in elements/_text-field.scss moves the elements digest (#1916).
  // The segmented button logical corner radii in
  // components/_segmented-button.scss refresh the combined pins.
  // The logical RTL styles in components/_drawer.scss and
  // components/_top-app-bar.scss refresh the combined pins.
  // The opt-in pre-upgrade pane rules in components/_scaffold.scss
  // are included in the stylesheet pin check.
  // Compact row touch extensions in components/_list.scss move it too.
  // The app bar pre-upgrade rules move the elements entry.
  // The surface tint alias in themes/_base-theme.scss also moves the main entry.
  // The XS connected inner/outer corner split in components/_button-group.scss moves main.
  // The held navigation drawer ripple coverage in components/_drawer.scss moves main.
  // The slotted trailing control in elements/list.ts moves the elements digest (#1879).
  // The select-owned menu cap in components/_select.scss moves the main digest.
  // Link hit regions and focus states in components/_card.scss move the main digest.
  // The selected Small square uses the round token in components/_button.scss.
  // The held button ripple rule in components/_button.scss moves main.
  // The time picker period alignment in components/_timepicker.scss moves main.
  // The menu item trailing icon slot in components/_menu.scss moves main.
  // Removing var() from pre-upgrade @container queries in components/_scaffold.scss moves main.
  // The disabled List action state layer in components/_list.scss moves main.
  // The baseline slider styles in components/_slider.scss move main.
  // The small inactive menu corner in components/_menu.scss moves main (#1778).
  // Baseline small FAB and baseline extended FAB pre-upgrade rules in
  // elements/_fab.scss and elements/_extended-fab.scss move elements.
  // The branded FAB variant in components/_fab.scss (#1125) moves main.
  // The baseline Surface color style in components/_fab.scss and
  // components/_extended-fab.scss moves main.
  // The scroll-field label alignment selectors and pre-upgrade partial move
  // elements.
  // The text-field Expressive defaults and baseline variant in
  // elements/_text-field.scss move elements.
  // The connected group host in elements/_text-field-group.scss (#1915) and the
  // select variants in elements/_field.scss (#1973) move elements.
  // The shared picker scrim motion in abstract/_picker-scrim.scss moves main.
  // The dialog divider paint in components/_dialog.scss (#2257) moves main.
  // The small icon and larger text button padding in elements/_button.scss
  // (#2585, #2587) moves elements.
  // The native backdrop motion in abstract/_native-scrim.scss moves main.
  // The outlined select error hover rules in the text field and select move main.
  // The forced-colours states in components/_list.scss (#2359) move main.
  // The forced-colours states in components/_fab.scss and components/_extended-fab.scss (#2359) move main.
  // The small-button icon inset removal in components/_button.scss and elements/_button.scss moves main and elements (#2585).
  // Text button size padding in components/_button.scss and elements/_button.scss moves main and elements (#2587).
  // The forced-colours states in components/_card.scss (#2359) move main.
  // The forced-colours states in components/_icon-button.scss (#2359) move main.
  // The forced-colours states in components/_segmented-button.scss (#2359) move main.
  // The slotted title above a subtitle in elements/_shared-app-bar.scss moves elements (#2607).
  // The flexible image and wide action spacing at first paint in elements/_shared-app-bar.scss move elements (#2700).
  // Long title clipping in elements/_shared-app-bar.scss moves elements (#2700).
  // The single 80px bottom app bar height in elements/_bottom-app-bar.scss moves elements (#1423).
  // The compact wide-inset padding rule in components/_top-app-bar.scss moves main (#2719).
  // The hover layer under a held ripple in components/_button.scss moves main (#2740).
  // The pressed handle of a vertical slider in components/_slider.scss moves main (#2741).
  // The measured indicator fallback in components/_tabs.scss moves main (#2646).
  for (const [entry, digest] of Object.entries(baseline.sources)) {
    test(`${entry}: adding the gateway is neutral`, () => {
      const original = compile(`@use "${entry}";`);
      if (entry !== "main") {
        const measured = createHash("sha256").update(original).digest("hex");
        expect(measured, `Replacement sass-config baseline sources.${entry} ${measured}`).toBe(digest);
      }
      expect(compile(`@use "config"; @use "${entry}";`)).toBe(original);
    });
  }

  test("propagates configuration across main, elements and selective sheets", () => {
    const css = compile(`${configure} @use "main"; @use "elements";`);
    expect(css).toContain("x-button:not(:defined)");
    expect(css).not.toContain("m-button:not(:defined)");
    expect(css.includes("[data-theme-contrast=medium]")).toBe(false);
    expect(css.includes("[data-theme-contrast=high]")).toBe(false);
    expect(css).toContain("prefers-contrast");
    expect(css).toContain("[dir=rtl]");
    const selective = compile(`${configure} @use "themes/vibrant"; @use "components/button";
      @use "elements/button" as preupgrade-button;`);
    expect(selective).toContain("x-button:not(:defined)");
    expect(selective.includes("[data-theme-contrast=medium]")).toBe(false);
    expect(selective.includes("[data-theme-contrast=high]")).toBe(false);
    // Both token modes are implemented: a configured consumer reads the
    // fallback form, and the defaults are emitted only by the motion mixin.
    expect(selective).toContain("var(--mtrl-sys-typescale-label-large-font-size, 14px)");
    expect(selective).toContain("var(--mtrl-sys-motion-spring-fast-spatial-duration, 425ms)");
    expect(selective).not.toMatch(/--mtrl-sys-motion-spring-[a-z0-9-]+\s*:/);
  });

  for (const entry of ["main", "elements"]) {
    test(`${entry} forwards both new flags before loading their defining module`, () => {
      const existing = entry === "main" ? "$contrast-emit: none" : '$tag-prefix: "x"';
      const css = compile(`@use "${entry}" with (${existing}, $typescale-tokens: true, $spring-tokens: true);
        .probe { --type: #{${entry}.$typescale-tokens}; --spring: #{${entry}.$spring-tokens}; }`);
      expect(css).toContain("--type: true");
      expect(css).toContain("--spring: true");
      if (entry === "main") expect(css).not.toContain("data-theme-contrast");
      else expect(css).toContain("x-button:not(:defined)");
    });
  }

  for (const entry of ["config", "main", "elements"]) {
    for (const [flag, value] of [["typescale-tokens", '"yes"'], ["spring-tokens", "1"]]) {
      test(`${entry} rejects invalid $${flag} with the offending value`, () => {
        expect(() => compile(`@use "${entry}" with ($${flag}: ${value});`))
          .toThrow(`$${flag} must be a boolean (true or false), got ${value}.`);
      });
    }
  }

  test("preserves existing direct contrast and prefix configurations", () => {
    for (const entry of ["main", "themes"]) {
      expect(compile(`@use "${entry}" with ($contrast-emit: none);`))
        .toBe(compile(`@use "config" with ($contrast-emit: none); @use "${entry}";`));
    }
    expect(compile(`@use "elements" with ($tag-prefix: "x");`))
      .toBe(compile(`@use "config" with ($tag-prefix: "x"); @use "elements";`));
  });

  test("preserves the existing direction switch's Sass truthiness", () => {
    expect(compile(`@use "config" with ($direction-arms: "legacy"); @use "components/button";`))
      .toBe(compile(`@use "abstract/emit" with ($direction-arms: "legacy"); @use "components/button";`));
  });

  test("a named component loading the leaf makes later configuration fail", () => {
    expect(() => compile(`@use "components/button"; ${configure}`)).toThrow("already loaded");
    expect(() => compile(`${configure} @use "main" with ($typescale-tokens: true);`)).toThrow("already loaded");
  });

  test("does not establish a public whole-map replacement API", () => {
    for (const name of ["state", "motion", "elevation", "typescale", "shape", "breakpoints",
      "z-index", "card", "chip-config", "button", "text-field"]) {
      expect(() => compile(`@use "config" with ($${name}: ());`)).toThrow("not declared with !default");
    }
  });
});
