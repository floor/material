import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileSassRoleSidecar, indexSassPaint, sassSelectorWitnesses } from "../../scripts/conformance/probe-sass-sidecar";

describe("Sass paint sidecar", () => {
  test("pins each helper family to the emitted Button or field selector and longhand", () => {
    const { sheets, sheetDigests } = compileSassRoleSidecar(["button", "select", "text-field"]);
    const button = sheets.button!;
    expect(button[".mtrl-button--filled"]?.["background-color"]).toEqual([
      { role: "md.sys.color.primary", channel: "rgb", part: "container" },
    ]);
    expect(button[".mtrl-button:focus-visible"]?.["outline-color"]).toEqual([
      { role: "md.sys.color.secondary", channel: "rgb", part: "container" },
    ]);
    expect(button[".mtrl-button:hover::before"]?.opacity).toEqual([
      { role: "md.sys.state.hover.state-layer-opacity", channel: "css", part: "state-layer" },
    ]);
    expect(button[".mtrl-button:focus-visible::before"]?.opacity?.[0]?.role).toBe("md.sys.state.focus.state-layer-opacity");
    expect(button[".mtrl-button:active:not(:has(>.mtrl-ripple))::before"]?.opacity?.[0]?.role)
      .toBe("md.sys.state.pressed.state-layer-opacity");
    expect(button[".mtrl-button--elevated"]?.["box-shadow"]?.[0]?.role).toBe("md.sys.elevation.level1");
    expect(button[".mtrl-button"]?.["letter-spacing"]?.[0]?.role).toBe("md.sys.typescale.label-large.tracking");
    const input = sheets["text-field"]![".mtrl-text-field__input"]!;
    // The Expressive filled container radius overrides through the
    // --mtrl-text-field-container-corner custom property, so the shape helper
    // role is pinned on the suggestions menu of the same sheet.
    expect(sheets["text-field"]![".mtrl-text-field__suggestions"]?.["border-top-left-radius"]?.[0]?.role)
      .toBe("md.sys.shape.corner.extra-small");
    expect(input.color?.[0]).toEqual({ role: "md.sys.color.on-surface", channel: "rgb", part: "input-text" });
    expect(sheets.select![".mtrl-menu.mtrl-select__menu--baseline-surface"]?.["background-color"]?.[0]?.role)
      .toBe("md.sys.color.surface-container");
    expect(sheetDigests.button!.normal).not.toBe(sheetDigests.button!.traced);
  });

  test("names Snackbar text and its own control layer without renaming shared button layers", () => {
    const selectors = [
      ".mtrl-snackbar__text",
      ".mtrl-snackbar .mtrl-button.mtrl-snackbar__action:hover::before",
      ".mtrl-snackbar .mtrl-icon-button.mtrl-snackbar__close:focus-visible::before",
      ".mtrl-icon-button:focus-visible::before",
    ];
    const sheet = indexSassPaint(selectors.map(selector =>
      `${selector} { color: var(--mtrl-sys-color-inverse-on-surface); }`).join("\n"));
    expect(selectors.map(selector => sheet[selector]?.color?.[0]?.part))
      .toEqual(["supporting-text", "action.state-layer", "icon.state-layer", "state-layer"]);
  });

  test("retains selector-list arms and separate hue and alpha witnesses", () => {
    const selector = '.mtrl-button:is([data-style="a+b,c"], .other) > .mtrl-button__text';
    const sheet = indexSassPaint(`
      ${selector}, .mtrl-button__icon {
        --local-layer-colour: var(--mtrl-sys-color-primary);
        background-color: color-mix(in srgb, var(--local-layer-colour) 8.1731%, transparent);
      }
    `);
    expect(Object.keys(sheet)).toEqual([selector, ".mtrl-button__icon"]);
    expect(sheet[selector]?.["background-color"]).toEqual([
      { role: "md.sys.color.primary", channel: "rgb", part: "label-text" },
      { role: "md.sys.state.hover.state-layer-opacity", channel: "alpha", part: "label-text" },
    ]);
    expect(sheet[".mtrl-button__icon"]?.["background-color"]?.[0]?.part).toBe("icon");
  });

  test("leaves inherited, multi-role, literal-alpha and unproven aliases for review", () => {
    const sheet = indexSassPaint(`
      .mtrl-button { color: var(--mtrl-sys-color-primary); }
      .mtrl-button__text { color: inherit; font-size: inherit; }
      .mtrl-button__icon { background: currentColor; }
      .mtrl-button__mixed { color: color-mix(in srgb, var(--mtrl-sys-color-primary) 50%, var(--mtrl-sys-color-error)); }
      .mtrl-button__fixed { color: color-mix(in srgb, var(--mtrl-sys-color-primary) 10%, transparent); }
      .mtrl-button__external { color: var(--external, var(--mtrl-sys-color-primary)); }
      .mtrl-button__ambiguous { --tone: var(--mtrl-sys-color-primary); --tone: var(--mtrl-sys-color-error); color: var(--tone); }
    `);
    expect(Object.keys(sheet)).toEqual([".mtrl-button", ".mtrl-button__fixed"]);
    expect(sheet[".mtrl-button__fixed"]?.color).toEqual([
      { role: "md.sys.color.primary", channel: "rgb", part: "fixed" },
    ]);
  });

  test("does not promote conditional paint or unrecognised pseudo-elements to an unconditional part witness", () => {
    const sheet = indexSassPaint(`
      @media (forced-colors: active) {
        .mtrl-select::before { color: var(--mtrl-sys-color-primary); }
      }
      @keyframes paint {
        to { color: var(--mtrl-sys-color-error); }
      }
      .mtrl-ripple-wave { color: var(--mtrl-sys-color-primary); }
    `);
    expect(sheet[".mtrl-select::before"]?.color).toEqual([
      { role: "md.sys.color.primary", channel: "rgb", guards: ["@media (forced-colors: active)"] },
    ]);
    expect(sheet.to).toBeUndefined();
    expect(sheet[".mtrl-ripple-wave"]?.color?.[0]?.part).toBeUndefined();
    expect(sassSelectorWitnesses({ sheets: { select: sheet } }, ["select"])).toEqual([]);
  });

  test("attests delivered bytes and omits declarations that disagree with the source", async () => {
    const directory = await mkdtemp(join(tmpdir(), "sass-role-sidecar-"));
    try {
      const css = ".mtrl-button--filled { background-color: var(--mtrl-sys-color-primary); color: var(--mtrl-sys-color-error); }";
      await Bun.write(join(directory, "styles.css"), css);
      const sidecar = compileSassRoleSidecar(["button"], directory);
      const full = sidecar.deliveries!["styles.css"]!;
      expect(full.sha256).toBe(createHash("sha256").update(css).digest("hex"));
      expect(sassSelectorWitnesses(full, ["button"])).toEqual([{
        selector: ".mtrl-button--filled", property: "background-color", role: "md.sys.color.primary", channel: "rgb", part: "container",
      }]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });


  test("attests delivered parts separately from inherited paint", async () => {
    const directory = await mkdtemp(join(tmpdir(), "sass-role-parts-"));
    try {
      await Bun.write(join(directory, "styles.css"), `
        .mtrl-button__text { overflow: hidden; }
        .mtrl-button__icon { display: inline-flex; }
        .mtrl-button__progress { display: grid; }
        .mtrl-button--filled { color: var(--mtrl-sys-color-on-primary); }
        .mtrl-text-field__helper { min-width: 0; }
        .mtrl-text-field__trailing-icon svg { width: 24px; }
      `);
      const delivery = compileSassRoleSidecar(["button", "text-field"], directory).deliveries!["styles.css"]!;
      expect(delivery.parts["text-field"]).toEqual({
        ".mtrl-text-field__helper": "supporting-text", ".mtrl-text-field__trailing-icon svg": "trailing-icon",
      });
      expect(delivery.parts.button).toEqual({
        ".mtrl-button__text": "label-text", ".mtrl-button__icon": "icon", ".mtrl-button--filled": "container",
      });
      expect(delivery.sheets.button?.[".mtrl-button__text"]).toBeUndefined();
      expect(delivery.sheets.button?.[".mtrl-button__icon"]).toBeUndefined();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });


  test("indexes state selectors with single-value border and explicit text-fill paint", () => {
    const sheet = indexSassPaint(`
      .mtrl-button--outlined:disabled { border-color: color-mix(in srgb, var(--mtrl-sys-color-outline-variant) 10%, transparent); }
      .mtrl-text-field__input:disabled { -webkit-text-fill-color: var(--mtrl-sys-color-on-surface); }
    `);
    expect(Object.keys(sheet[".mtrl-button--outlined:disabled"]!)).toEqual([
      "border-color", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
    ]);
    expect(sheet[".mtrl-button--outlined:disabled"]?.["border-top-color"]).toEqual([
      { role: "md.sys.color.outline-variant", channel: "rgb", part: "container" },
    ]);
    expect(sheet[".mtrl-text-field__input:disabled"]?.["-webkit-text-fill-color"]).toEqual([
      { role: "md.sys.color.on-surface", channel: "rgb", part: "input-text" },
    ]);
  });


  test("attests an authored density-adjusted literal without assigning a shape role", async () => {
    const directory = await mkdtemp(join(tmpdir(), "sass-role-literal-"));
    const selector = ".mtrl-button--toggle.mtrl-button--selected.mtrl-button--square.mtrl-button--s";
    try {
      await Bun.write(join(directory, "styles.css"), `
        ${selector} { border-radius: var(--mtrl-button-shape-selected, max(14px, 20px + 2px * var(--mtrl-density, 0))); }
      `);
      const delivery = compileSassRoleSidecar(["button"], directory).deliveries!["styles.css"]!;
      expect(delivery.literals.button?.[selector]?.["border-top-left-radius"]).toEqual([
        { value: "20px", fallbackFor: "--mtrl-button-shape-selected", density: { minimum: 14, step: 2, fallback: 0 } },
      ]);
      expect(delivery.sheets.button?.[selector]).toBeUndefined();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });


  test("attests field surfaces, a scoped outline edge and a ripple surface without inferring paint", async () => {
    const directory = await mkdtemp(join(tmpdir(), "sass-structural-surfaces-"));
    const indicator = ".mtrl-text-field--filled .mtrl-text-field__field::before";
    const outline = ".mtrl-text-field__outline-leading";
    const ripple = ".mtrl-ripple-wave.active";
    try {
      await Bun.write(join(directory, "styles.css"), `
        .mtrl-text-field__field { position: relative; }
        ${indicator} { background-color: var(--mtrl-sys-color-primary); }
        ${outline} { border: var(--mtrl-text-field-outline-width, 1px) solid var(--mtrl-text-field-outline-color, var(--mtrl-sys-color-outline-variant)); }
        .mtrl-ripple-wave { background-color: currentColor; }
        ${ripple} { opacity: .1; }
        .unknown { background-color: currentColor; }
      `);
      const delivery = compileSassRoleSidecar(["text-field", "ripple"], directory).deliveries!["styles.css"]!;
      expect(delivery.parts["text-field"]?.[".mtrl-text-field__field"]).toBe("container");
      expect(delivery.parts["text-field"]?.[indicator]).toBe("active-indicator");
      expect(delivery.sheets["text-field"]?.[indicator]?.["background-color"]).toEqual([
        { role: "md.sys.color.primary", channel: "rgb", part: "active-indicator" },
      ]);
      expect(delivery.parts["text-field"]?.[outline]).toBe("outline-leading");
      expect(delivery.propertyParts["text-field"]?.[outline]).toEqual({ "border-top-color": "container" });
      expect(delivery.sheets["text-field"]?.[outline]).toBeUndefined();
      expect(delivery.parts.ripple).toEqual({ [ripple]: "state-layer" });
      expect(delivery.sheets.ripple?.[ripple]?.opacity).toEqual([
        { role: "md.sys.state.pressed.state-layer-opacity", channel: "css" },
      ]);
      expect(delivery.sheets.ripple?.[".mtrl-ripple-wave"]).toBeUndefined();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });


  test("keeps authored currentColor tied to exact delivered selectors and out of role evidence", async () => {
    const directory = await mkdtemp(join(tmpdir(), "sass-current-colour-"));
    const styles = join(directory, "styles.css");
    const button = ".mtrl-button::before";
    const ripple = ".mtrl-ripple-wave";
    const declared = `
      ${button} { background-color: currentColor; }
      ${ripple} { background-color: currentColor; }
      .unrelated { background-color: currentColor; }
    `;
    const delivery = () => compileSassRoleSidecar(["button", "ripple"], directory).deliveries!["styles.css"]!;
    try {
      await Bun.write(styles, declared);
      expect(delivery().currentColor).toEqual({
        button: { [button]: { "background-color": [{}] } },
        ripple: { [ripple]: { "background-color": [{}] } },
      });
      expect(delivery().sheets.button?.[button]?.["background-color"]).toBeUndefined();
      expect(delivery().sheets.ripple?.[ripple]?.["background-color"]).toBeUndefined();

      await Bun.write(styles, declared + `${button} { background-color: red; }`);
      expect(delivery().currentColor?.button).toBeUndefined();

      await Bun.write(styles, `@media (forced-colors: active) { ${button} { background-color: currentColor; } }`);
      expect(delivery().currentColor).toBeUndefined();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("maps delivered Icon Button paint parts without inventing inherited color roles", async () => {
    const directory = await mkdtemp(join(tmpdir(), "sass-icon-button-parts."));
    try {
      await Bun.write(join(directory, "styles.css"), `
        .mtrl-icon-button--outlined { color: var(--mtrl-sys-color-on-surface-variant); }
        .mtrl-icon-button__icon { display: inline-flex; }
        .mtrl-icon-button::before { background-color: currentColor; }
        .mtrl-icon-button:hover::before { opacity: .08; }
      `);
      const delivery = compileSassRoleSidecar(["icon-button"], directory).deliveries!["styles.css"]!;
      expect(delivery.propertyParts["icon-button"]).toMatchObject({
        ".mtrl-icon-button--outlined": { color: "container" },
        ".mtrl-icon-button__icon": { color: "icon" },
        ".mtrl-icon-button::before": { "background-color": "state-layer" },
        ".mtrl-icon-button:hover::before": { opacity: "state-layer" },
      });
      expect(delivery.sheets["icon-button"]?.[".mtrl-icon-button__icon"]?.color).toBeUndefined();
      expect(delivery.sheets["icon-button"]?.[".mtrl-icon-button::before"]?.["background-color"]).toBeUndefined();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("attests the runtime state variable only with the same Sass role and stock fallback", async () => {
    const directory = await mkdtemp(join(tmpdir(), "sass-runtime-state-"));
    try {
      await Bun.write(join(directory, "styles.css"), `
        .mtrl-button:hover::before { opacity: var(--mtrl-sys-state-hover-state-layer-opacity, 0.08); }
        .mtrl-button:focus-visible::before { opacity: var(--mtrl-sys-state-pressed-state-layer-opacity, 0.1); }
      `);
      const delivery = compileSassRoleSidecar(["button"], directory).deliveries!["styles.css"]!;
      expect(sassSelectorWitnesses(delivery, ["button"])).toEqual([{
        selector: ".mtrl-button:hover::before", property: "opacity",
        role: "md.sys.state.hover.state-layer-opacity", channel: "css", part: "state-layer",
      }]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("keeps identical typography markers distinct by exact selector, part and declaration", async () => {
    const directory = await mkdtemp(join(tmpdir(), "sass-typography-collision-"));
    const styles = join(directory, "styles.css");
    const declarations = `
      :root {
        --mtrl-sys-typescale-title-small-font-size: 14.01px;
        --mtrl-sys-typescale-label-large-font-size: 14.01px;
      }
      .mtrl-datepicker__subhead { font-size: var(--mtrl-sys-typescale-title-small-font-size, 14px); }
      .mtrl-datepicker__title { font-size: var(--mtrl-sys-typescale-label-large-font-size, 14px); }
    `;
    const witnesses = () => sassSelectorWitnesses(compileSassRoleSidecar(["datepicker"], directory).deliveries!["styles.css"]!,
      ["datepicker"]);
    try {
      await Bun.write(styles, declarations);
      expect(witnesses()).toEqual([
        { selector: ".mtrl-datepicker__subhead", property: "font-size", role: "md.sys.typescale.title-small.size", channel: "css", part: "subhead" },
        { selector: ".mtrl-datepicker__title", property: "font-size", role: "md.sys.typescale.label-large.size", channel: "css", part: "title" },
      ]);
      await Bun.write(styles, declarations + `
        .mtrl-datepicker__subhead { font-size: var(--mtrl-sys-typescale-label-large-font-size, 14px); }
      `);
      expect(witnesses().map(({ part }) => part)).toEqual(["title"]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

test("uses the authored part vocabulary and scopes compound selectors to their owners", () => {
  const cases: Record<string, string | undefined> = {
    ".mtrl-switch__thumb": "handle",
    ".mtrl-switch__track": "track",
    ".mtrl-switch__track::after": "state-layer",
    ".mtrl-switch__track::before": undefined,
    ".mtrl-switch__thumb-icon svg": "icon",
    ".mtrl-switch__thumb-icon + svg": undefined,
    ".mtrl-select__layer": "state-layer",
    ".mtrl-carousel__layer": "layer",
    ".mtrl-carousel__item:hover::before": "state-layer",
    ".mtrl-carousel__item:focus-visible::after": undefined,
    ".mtrl-toolbar__text": "label-text",
    ".mtrl-toolbar__label": "label-text",
    ".mtrl-search__suggestion-supporting": "supporting-text",
    ".mtrl-timepicker__dial-number": "clock-dial.label-text",
    ".mtrl-top-app-bar--search .mtrl-search__container": "search.container",
    ".mtrl-top-app-bar input[type=search]": "search.input-text",
    ".mtrl-top-app-bar .mtrl-search__label": "search.label-text",
    ".mtrl-toolbar__fab": "fab",
    ".mtrl-toolbar__fab > .mtrl-fab": "fab.container",
    ".mtrl-toolbar__fab > .mtrl-fab .mtrl-fab__icon svg": "fab.icon",
    ".mtrl-toolbar__fab + .mtrl-fab": "container",
    ".mtrl-toolbar:has(.mtrl-toolbar__fab) .mtrl-fab": "container",
  };
  const sheet = indexSassPaint(Object.keys(cases).map(selector =>
    `${selector} { color: var(--mtrl-sys-color-on-surface); }`).join("\n"));
  expect(Object.fromEntries(Object.keys(cases).map(selector => [selector, sheet[selector]?.color?.[0]?.part]))).toEqual(cases);
});
