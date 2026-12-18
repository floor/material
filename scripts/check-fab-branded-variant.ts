#!/usr/bin/env bun
// The FAB's branded variant (#1125): Surface Container High container, 36px
// icon, CornerLarge, the level 3 / 4 / 3 / 3 elevation ladder, primary state
// layers (hover 0.08, focus 0.10, pressed 0.10), a secondary focus indicator
// (3px ring, 2px outer offset) and the lowered Surface Container Low colour on
// the level 1 / 2 / 1 / 1 ladder, across the factory and the custom element in
// Chromium and WebKit, while the default primary-container FAB stays as it is.
//
// The branded set specifies no icon colour token — the brand artwork keeps its
// own paint — so the check validates the container paint and the layer colours,
// never the icon colour. Sources: the pinned catalogue
// conformance/m3-tokens-all-components-2026-12-08.json, the 25
// md.comp.fab.branded.* entries (read 2026-12-06;
// container.surface-tint-layer.color is the accepted deviation,
// scripts/conformance/reference-resolver.ts), and
// https://m3.material.io/components/floating-action-button/specs (read
// 2026-12-15).
//
//   bun run scripts/check-fab-branded-variant.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { launchChromium } from "./browser-profile";
import { webkit, type Browser, type BrowserContext } from "playwright";
import { compileString, Logger } from "sass";

const repoRoot = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, {
    loadPaths: [resolve(repoRoot, "src/styles")],
    style: "expanded",
    logger: Logger.silent,
  }).css;

const themeCss = compile("themes/baseline");
const fabCss = compile("components/fab");
const rippleCss = compile("utilities/ripple");
// The elevation ladder is compared against reference elements that carry the
// authored level shadows, so each engine's computed box-shadow serialisation
// cancels out instead of being pinned per engine.
const referenceCss = `
  .mtrl-shadow-refs { position: fixed; visibility: hidden; pointer-events: none; }
  .mtrl-shadow-refs .level1 { box-shadow: 0px 1px 2px rgba(0, 0, 0, 0.3), 0px 1px 3px 1px rgba(0, 0, 0, 0.15); }
  .mtrl-shadow-refs .level3 { box-shadow: 0px 1px 3px rgba(0, 0, 0, 0.3), 0px 4px 8px 3px rgba(0, 0, 0, 0.15); }
  .mtrl-shadow-refs .level4 { box-shadow: 0px 2px 3px rgba(0, 0, 0, 0.3), 0px 6px 10px 4px rgba(0, 0, 0, 0.15); }
`;
const pageCss = [themeCss, fabCss, rippleCss, referenceCss].join("\n");

const bundle = await Bun.build({
  entrypoints: ["fab-branded-variant-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^fab-branded-variant-entry\.ts$/ }, () => ({
        path: resolve(repoRoot, "fab-branded-variant-entry.ts"),
      }));
      build.onLoad({ filter: /fab-branded-variant-entry\.ts$/ }, () => ({
        contents: `
import { createFab } from ${JSON.stringify(resolve(repoRoot, "src/components/fab/index.ts"))};
import { defineFab } from ${JSON.stringify(resolve(repoRoot, "src/elements/fab.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))};
const w = window as unknown as Record<string, unknown>;
w.createFab = createFab;
w.defineFab = defineFab;
w.registerStyles = registerStyles;
`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const run = async (target: Browser | BrowserContext, engine: string): Promise<void> => {
  const page = await target.newPage();
  try {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body></body></html>`);
    await page.addStyleTag({ content: pageCss });
    await page.addScriptTag({ content: js });

    const mount = await page.evaluate(({ fabSheet, rippleSheet }) => {
      const w = window as unknown as {
        createFab: (config: Record<string, unknown>) => { element: HTMLButtonElement; lower(): void };
        defineFab: () => void;
        registerStyles: (sheets: Record<string, string>) => void;
      };
      w.registerStyles({ fab: fabSheet, ripple: rippleSheet });
      w.defineFab();

      const icon = `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z"/></svg>`;

      // Resolves any colour the theme can produce (vars, hex) to the engine's
      // computed rgb() form, on a probe element, so assertions compare like
      // with like.
      const resolveColour = (value: string): string => {
        const probe = document.createElement("div");
        probe.style.backgroundColor = value;
        document.body.append(probe);
        const resolved = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return resolved;
      };

      const refs = document.createElement("div");
      refs.className = "mtrl-shadow-refs";
      for (const level of ["level1", "level3", "level4"]) {
        const ref = document.createElement("div");
        ref.className = level;
        ref.id = `shadow-${level}`;
        refs.append(ref);
      }
      document.body.append(refs);

      const defaultFab = w.createFab({ icon, ariaLabel: "Default FAB" });
      defaultFab.element.id = "fab-default";
      const defaultLowered = w.createFab({ icon, ariaLabel: "Lowered default FAB" });
      defaultLowered.lower();
      defaultLowered.element.id = "fab-default-lowered";
      const brandedFab = w.createFab({ variant: "branded", icon, ariaLabel: "Branded FAB" });
      brandedFab.element.id = "fab-branded";
      const brandedLowered = w.createFab({ variant: "branded", icon, ariaLabel: "Lowered branded FAB" });
      brandedLowered.lower();
      brandedLowered.element.id = "fab-branded-lowered";
      // The ripple owns the pressed indication when it is present, so the
      // pressed ::before state layer is read on a ripple-free mount.
      const brandedNoRipple = w.createFab({ variant: "branded", icon, ariaLabel: "Branded FAB without ripple", ripple: false });
      brandedNoRipple.element.id = "fab-branded-no-ripple";

      const mFabBranded = document.createElement("m-fab");
      mFabBranded.id = "m-fab-branded";
      mFabBranded.setAttribute("variant", "branded");
      mFabBranded.setAttribute("icon", icon);
      mFabBranded.setAttribute("aria-label", "Branded FAB element");

      document.body.append(
        defaultFab.element,
        defaultLowered.element,
        brandedFab.element,
        brandedLowered.element,
        brandedNoRipple.element,
        mFabBranded,
      );

      return {
        theme: {
          primaryContainer: resolveColour("var(--mtrl-sys-color-primary-container)"),
          surfaceContainerHigh: resolveColour("var(--mtrl-sys-color-surface-container-high)"),
          surfaceContainerLow: resolveColour("var(--mtrl-sys-color-surface-container-low)"),
          primary: resolveColour("var(--mtrl-sys-color-primary)"),
          secondary: resolveColour("var(--mtrl-sys-color-secondary)"),
        },
      };
    }, { fabSheet: fabCss, rippleSheet: rippleCss });

    const readRest = (selector: string) => page.evaluate((target: string) => {
      const element = document.querySelector(target) as HTMLElement;
      const root = element.shadowRoot ? element.shadowRoot.querySelector<HTMLElement>(".mtrl-fab")! : element;
      const iconEl = (element.shadowRoot ?? element).querySelector<HTMLElement>(".mtrl-fab__icon")!;
      const s = getComputedStyle(root);
      const is = getComputedStyle(iconEl);
      return {
        width: s.width,
        height: s.height,
        radius: s.borderTopLeftRadius,
        iconWidth: is.width,
        iconHeight: is.height,
        backgroundColor: s.backgroundColor,
        boxShadow: s.boxShadow,
      };
    }, selector);

    const readLayer = (selector: string) => page.evaluate((target: string) => {
      const element = document.querySelector(target) as HTMLElement;
      return {
        backgroundColour: getComputedStyle(element, "::before").backgroundColor,
        opacity: Number(getComputedStyle(element, "::before").opacity),
      };
    }, selector);

    const readFocus = (selector: string) => page.evaluate((target: string) => {
      const element = document.querySelector(target) as HTMLElement;
      const s = getComputedStyle(element);
      return {
        outlineStyle: s.outlineStyle,
        outlineWidth: s.outlineWidth,
        outlineColor: s.outlineColor,
        outlineOffset: s.outlineOffset,
        boxShadow: s.boxShadow,
      };
    }, selector);

    const readShadowRef = (level: string) => page.evaluate((id: string) => {
      return getComputedStyle(document.getElementById(id)!).boxShadow;
    }, `shadow-${level}`);

    // Lets any running transition finish before a value is read.
    const settle = () => page.evaluate(() =>
      Promise.all(Array.from(document.querySelectorAll<HTMLElement>(".mtrl-fab, m-fab"))
        .flatMap(element => element.getAnimations({ subtree: true }).map(animation => animation.finished)))
        .then(() => new Promise(requestAnimationFrame)),
    );

    const hover = async (selector: string) => {
      const box = await page.locator(selector).boundingBox();
      assert(box, `${engine}: ${selector} has no box to hover`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await settle();
    };

    const focusFromKeyboard = async (selector: string) => {
      await page.keyboard.press("Shift");
      await page.evaluate((target: string) => {
        (document.querySelector(target) as HTMLElement).focus();
      }, selector);
      await settle();
    };

    const theme = mount.theme;
    const level1 = await readShadowRef("level1");
    const level3 = await readShadowRef("level3");
    const level4 = await readShadowRef("level4");

    const defaultRest = await readRest("#fab-default");
    const brandedRest = await readRest("#fab-branded");
    const brandedLoweredRest = await readRest("#fab-branded-lowered");
    const mFabBrandedRest = await readRest("#m-fab-branded");

    // The default primary-container FAB is unchanged by the additive variant.
    assert.equal(defaultRest.width, "56px", `${engine}: default FAB width must stay 56px`);
    assert.equal(defaultRest.height, "56px", `${engine}: default FAB height must stay 56px`);
    assert.equal(defaultRest.radius, "16px", `${engine}: default FAB radius must stay 16px`);
    assert.equal(defaultRest.iconWidth, "24px", `${engine}: default FAB icon must stay 24px`);
    assert.equal(defaultRest.backgroundColor, theme.primaryContainer, `${engine}: default FAB container must stay primary-container`);
    assert.equal(defaultRest.boxShadow, level3, `${engine}: default FAB keeps the level 3 rest elevation`);

    // Branded at rest, through the factory and the custom element.
    for (const [label, row] of [["factory", brandedRest], ["element <m-fab variant=branded>", mFabBrandedRest]] as const) {
      assert.equal(row.width, "56px", `${engine}: branded ${label} width should be 56px, got ${row.width}`);
      assert.equal(row.height, "56px", `${engine}: branded ${label} height should be 56px, got ${row.height}`);
      assert.equal(row.radius, "16px", `${engine}: branded ${label} radius should be 16px (CornerLarge), got ${row.radius}`);
      assert.equal(row.iconWidth, "36px", `${engine}: branded ${label} icon width should be 36px, got ${row.iconWidth}`);
      assert.equal(row.iconHeight, "36px", `${engine}: branded ${label} icon height should be 36px, got ${row.iconHeight}`);
      assert.equal(row.backgroundColor, theme.surfaceContainerHigh, `${engine}: branded ${label} container should be surface-container-high, got ${row.backgroundColor}`);
      assert.equal(row.boxShadow, level3, `${engine}: branded ${label} rest elevation should be level 3`);
    }

    // Lowered branded: the catalogue's surface-container-low on the level 1
    // ladder, which the lowered default also walks.
    assert.equal(brandedLoweredRest.backgroundColor, theme.surfaceContainerLow, `${engine}: lowered branded container should be surface-container-low, got ${brandedLoweredRest.backgroundColor}`);
    assert.equal(brandedLoweredRest.boxShadow, level1, `${engine}: lowered branded rest elevation should be level 1`);
    assert.equal(defaultRest.boxShadow !== level1, true, `${engine}: the raised default must not share the lowered ladder`);

    // Hover: the primary state layer at 0.08 and the level 4 elevation step.
    await hover("#fab-branded");
    assert.equal(await page.evaluate(() => (document.getElementById("fab-branded") as HTMLElement).matches(":hover")), true, `${engine}: branded FAB should match :hover when read`);
    const brandedHoverLayer = await readLayer("#fab-branded");
    const brandedHoverRest = await readRest("#fab-branded");
    assert.equal(brandedHoverLayer.backgroundColour, theme.primary, `${engine}: branded hover state layer should be primary, got ${brandedHoverLayer.backgroundColour}`);
    assert.equal(brandedHoverLayer.opacity, 0.08, `${engine}: branded hover state layer opacity should be 0.08, got ${brandedHoverLayer.opacity}`);
    assert.equal(brandedHoverRest.backgroundColor, theme.surfaceContainerHigh, `${engine}: branded hover keeps the surface-container-high container`);
    assert.equal(brandedHoverRest.boxShadow, level4, `${engine}: branded hover elevation should be level 4`);
    await page.mouse.move(0, 0);
    await settle();

    // Focus: the primary state layer at 0.10, the secondary indicator and the
    // level 3 elevation.
    await focusFromKeyboard("#fab-branded");
    assert.equal(await page.evaluate(() => (document.getElementById("fab-branded") as HTMLElement).matches(":focus-visible")), true, `${engine}: branded FAB should match :focus-visible when read`);
    const brandedFocusLayer = await readLayer("#fab-branded");
    const brandedFocus = await readFocus("#fab-branded");
    assert.equal(brandedFocusLayer.backgroundColour, theme.primary, `${engine}: branded focus state layer should be primary, got ${brandedFocusLayer.backgroundColour}`);
    assert.equal(brandedFocusLayer.opacity, 0.1, `${engine}: branded focus state layer opacity should be 0.1, got ${brandedFocusLayer.opacity}`);
    assert.equal(brandedFocus.outlineStyle, "solid", `${engine}: branded focus indicator should be a solid outline`);
    assert.equal(brandedFocus.outlineWidth, "3px", `${engine}: branded focus indicator should be 3px, got ${brandedFocus.outlineWidth}`);
    assert.equal(brandedFocus.outlineColor, theme.secondary, `${engine}: branded focus indicator should be secondary, got ${brandedFocus.outlineColor}`);
    assert.equal(brandedFocus.outlineOffset, "2px", `${engine}: branded focus indicator offset should be 2px, got ${brandedFocus.outlineOffset}`);
    assert.equal(brandedFocus.boxShadow, level3, `${engine}: branded focus elevation should be level 3`);
    await page.evaluate(() => (document.getElementById("fab-branded") as HTMLElement).blur());

    // Pressed: the primary state layer at 0.10 on the ripple-free mount (the
    // ripple wave is the press indication when the ripple is present).
    const pressedBox = await page.locator("#fab-branded-no-ripple").boundingBox();
    assert(pressedBox, `${engine}: ripple-free branded FAB has no box to press`);
    await page.mouse.move(pressedBox.x + pressedBox.width / 2, pressedBox.y + pressedBox.height / 2);
    await page.mouse.down();
    await settle();
    assert.equal(await page.evaluate(() => (document.getElementById("fab-branded-no-ripple") as HTMLElement).matches(":active")), true, `${engine}: branded FAB should match :active when read`);
    const brandedPressedLayer = await readLayer("#fab-branded-no-ripple");
    const brandedPressedRest = await readRest("#fab-branded-no-ripple");
    assert.equal(brandedPressedLayer.backgroundColour, theme.primary, `${engine}: branded pressed state layer should be primary, got ${brandedPressedLayer.backgroundColour}`);
    assert.equal(brandedPressedLayer.opacity, 0.1, `${engine}: branded pressed state layer opacity should be 0.1, got ${brandedPressedLayer.opacity}`);
    assert.equal(brandedPressedRest.boxShadow, level3, `${engine}: branded pressed elevation should be level 3`);
    await page.mouse.up();
    await page.mouse.move(0, 0);

    // With the ripple present the wave is the pressed state layer, and the
    // branded set paints it primary rather than the inherited content colour.
    const rippledBox = await page.locator("#fab-branded").boundingBox();
    assert(rippledBox, `${engine}: rippled branded FAB has no box to press`);
    await page.mouse.move(rippledBox.x + rippledBox.width / 2, rippledBox.y + rippledBox.height / 2);
    await page.mouse.down();
    await settle();
    const waveColour = await page.evaluate(() => {
      const wave = document.querySelector("#fab-branded .mtrl-ripple-wave");
      return wave ? getComputedStyle(wave as HTMLElement).backgroundColor : null;
    });
    assert.equal(waveColour, theme.primary, `${engine}: branded ripple wave should be primary, got ${waveColour}`);
    await page.mouse.up();
    await page.mouse.move(0, 0);

    assert.deepEqual(errors, [], `${engine}: unexpected page errors`);
  } finally {
    await page.close();
  }
};

const chromiumContext = await launchChromium({ headless: true });
try {
  await run(chromiumContext, "chromium");
} finally {
  await chromiumContext.close();
}

const skipMissingWebkit = process.argv.includes("--skip-missing-webkit");
let webkitBrowser: Browser | null = null;
try {
  webkitBrowser = await webkit.launch({ headless: true });
} catch (error) {
  if (!skipMissingWebkit) throw error;
  console.log("fab-branded-variant: WebKit not installed here, skipped by --skip-missing-webkit");
}
if (webkitBrowser) {
  try {
    await run(webkitBrowser, "webkit");
  } finally {
    await webkitBrowser.close();
  }
}

console.log("FAB branded variant check passed.");
