#!/usr/bin/env bun
// scripts/check-extended-fab-branded-variant.ts
// The Extended FAB's branded variant (#1126): Surface Container High container,
// 36px icon, CornerLarge, 56px height, LabelLarge typography, on-surface label
// at rest and primary label on interaction, primary state layers (hover 0.08,
// focus 0.10, pressed 0.10), a secondary focus indicator (3px ring, 2px outer
// offset), the level 3 / 4 / 3 / 3 elevation ladder and the lowered Surface
// Container Low colour on the level 1 / 2 / 1 / 1 ladder, across the factory
// and the custom element in Chromium and WebKit, while the default and Surface
// Extended FABs stay as they are.
//
// The branded set specifies no icon colour token, so the check validates the
// container, label and state-layer paint, never the icon colour. Sources: the
// pinned catalogue conformance/m3-tokens-all-components-2026-12-08.json, the
// 34 md.comp.extended-fab.branded.* entries (read 2026-12-06;
// container.surface-tint-layer.color is the accepted deviation,
// scripts/conformance/reference-resolver.ts), and
// https://m3.material.io/components/extended-fab/specs (read 2026-12-15).
//
//   bun run scripts/check-extended-fab-branded-variant.ts
//   bun run scripts/check-extended-fab-branded-variant.ts --repo <checkout>
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { webkit, type Browser, type BrowserContext } from "playwright";
import { launchChromium } from "./browser-profile";

const args = process.argv.slice(2);
const valueOf = (flag: string): string | undefined => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};
const repoRoot = resolve(valueOf("--repo") ?? resolve(import.meta.dir, ".."));
const compile = (source: string): string =>
  compileString(`@use "${source}";`, {
    loadPaths: [resolve(repoRoot, "src/styles")],
    style: "expanded",
    logger: Logger.silent,
  }).css;

const themeCss = compile("themes/baseline");
const extendedFabCss = compile("components/extended-fab");
const rippleCss = compile("utilities/ripple");
// Compare each elevation against a reference element carrying the authored
// level shadow, so each engine's computed box-shadow serialisation cancels out.
const referenceCss = `
  .mtrl-shadow-refs { position: fixed; visibility: hidden; pointer-events: none; }
  .mtrl-shadow-refs .level1 { box-shadow: 0px 1px 2px rgba(0, 0, 0, 0.3), 0px 1px 3px 1px rgba(0, 0, 0, 0.15); }
  .mtrl-shadow-refs .level2 { box-shadow: 0px 1px 2px rgba(0, 0, 0, 0.3), 0px 2px 6px 2px rgba(0, 0, 0, 0.15); }
  .mtrl-shadow-refs .level3 { box-shadow: 0px 1px 3px rgba(0, 0, 0, 0.3), 0px 4px 8px 3px rgba(0, 0, 0, 0.15); }
  .mtrl-shadow-refs .level4 { box-shadow: 0px 2px 3px rgba(0, 0, 0, 0.3), 0px 6px 10px 4px rgba(0, 0, 0, 0.15); }
`;
const pageCss = [themeCss, extendedFabCss, rippleCss, referenceCss].join("\n");

const bundle = await Bun.build({
  entrypoints: ["extended-fab-branded-variant-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^extended-fab-branded-variant-entry\.ts$/ }, () => ({
        path: resolve(repoRoot, "extended-fab-branded-variant-entry.ts"),
      }));
      build.onLoad({ filter: /extended-fab-branded-variant-entry\.ts$/ }, () => ({
        contents: `
import { createExtendedFab } from ${JSON.stringify(resolve(repoRoot, "src/components/extended-fab/index.ts"))};
import { defineExtendedFab } from ${JSON.stringify(resolve(repoRoot, "src/elements/extended-fab.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))};
const w = window as unknown as Record<string, unknown>;
w.createExtendedFab = createExtendedFab;
w.defineExtendedFab = defineExtendedFab;
w.registerStyles = registerStyles;
`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

type RootReading = {
  height: string;
  width: string;
  radius: string;
  iconWidth: string;
  iconHeight: string;
  background: string;
  color: string;
  labelColor: string;
  fontSize: string;
  lineHeight: string;
  fontWeight: string;
  letterSpacing: string;
  boxShadow: string;
};

const run = async (target: Browser | BrowserContext, engine: string): Promise<void> => {
  const page = await target.newPage();
  try {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body></body></html>`);
    await page.addStyleTag({ content: pageCss });
    await page.addScriptTag({ content: js });

    const theme = await page.evaluate(({ extendedFabSheet, rippleSheet }) => {
      const w = window as unknown as {
        createExtendedFab: (config: Record<string, unknown>) => { element: HTMLButtonElement; lower(): void };
        defineExtendedFab: () => void;
        registerStyles: (sheets: Record<string, string>) => void;
      };
      w.registerStyles({ "extended-fab": extendedFabSheet, ripple: rippleSheet });
      w.defineExtendedFab();

      const icon = `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z"/></svg>`;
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
      for (const level of ["level1", "level2", "level3", "level4"]) {
        const ref = document.createElement("div");
        ref.className = level;
        ref.id = `shadow-${level}`;
        refs.append(ref);
      }
      document.body.append(refs);

      const mount = (config: Record<string, unknown>, id: string, lowered = false) => {
        const fab = w.createExtendedFab({ icon, text: "Create", ariaLabel: "Create", ...config });
        fab.element.id = id;
        if (lowered) fab.lower();
        document.body.append(fab.element);
      };
      mount({}, "efab-default");
      mount({ variant: "surface", size: "baseline" }, "efab-surface");
      mount({ variant: "branded" }, "efab-branded");
      mount({ variant: "branded" }, "efab-branded-lowered", true);
      mount({ variant: "branded", ripple: false }, "efab-branded-no-ripple");

      const mBranded = document.createElement("m-extended-fab");
      mBranded.id = "m-extended-fab-branded";
      mBranded.setAttribute("variant", "branded");
      mBranded.setAttribute("icon", icon);
      mBranded.textContent = "Create";
      document.body.append(mBranded);

      return {
        primaryContainer: resolveColour("var(--mtrl-sys-color-primary-container)"),
        onPrimaryContainer: resolveColour("var(--mtrl-sys-color-on-primary-container)"),
        surfaceContainerHigh: resolveColour("var(--mtrl-sys-color-surface-container-high)"),
        surfaceContainerLow: resolveColour("var(--mtrl-sys-color-surface-container-low)"),
        onSurface: resolveColour("var(--mtrl-sys-color-on-surface)"),
        primary: resolveColour("var(--mtrl-sys-color-primary)"),
        secondary: resolveColour("var(--mtrl-sys-color-secondary)"),
      };
    }, { extendedFabSheet: extendedFabCss, rippleSheet: rippleCss });

    const rootOf = (selector: string) => page.evaluate((target: string) => {
      const element = document.querySelector(target) as HTMLElement;
      const root = element.shadowRoot ? element.shadowRoot.querySelector<HTMLElement>(".mtrl-extended-fab")! : element;
      const text = root.querySelector<HTMLElement>(".mtrl-extended-fab__text")!;
      const icon = root.querySelector<HTMLElement>(".mtrl-extended-fab__icon")!;
      const s = getComputedStyle(root);
      const ts = getComputedStyle(text);
      const is = getComputedStyle(icon);
      return {
        height: s.height,
        width: s.width,
        radius: s.borderTopLeftRadius,
        iconWidth: is.width,
        iconHeight: is.height,
        background: s.backgroundColor,
        color: s.color,
        labelColor: ts.color,
        fontSize: ts.fontSize,
        lineHeight: ts.lineHeight,
        fontWeight: ts.fontWeight,
        letterSpacing: ts.letterSpacing,
        boxShadow: s.boxShadow,
      };
    }, selector) as Promise<RootReading>;

    const readLayer = (selector: string) => page.evaluate((target: string) => {
      const element = document.querySelector(target) as HTMLElement;
      const root = element.shadowRoot ? element.shadowRoot.querySelector<HTMLElement>(".mtrl-extended-fab")! : element;
      const pseudo = getComputedStyle(root, "::before");
      return { background: pseudo.backgroundColor, opacity: Number(pseudo.opacity) };
    }, selector);

    const readFocus = (selector: string) => page.evaluate((target: string) => {
      const element = document.querySelector(target) as HTMLElement;
      const root = element.shadowRoot ? element.shadowRoot.querySelector<HTMLElement>(".mtrl-extended-fab")! : element;
      const s = getComputedStyle(root);
      return {
        outlineStyle: s.outlineStyle,
        outlineWidth: s.outlineWidth,
        outlineColor: s.outlineColor,
        outlineOffset: s.outlineOffset,
        boxShadow: s.boxShadow,
      };
    }, selector);

    const readRipple = (selector: string) => page.evaluate((target: string) => {
      const element = document.querySelector(target) as HTMLElement;
      const root = element.shadowRoot ? element.shadowRoot.querySelector<HTMLElement>(".mtrl-extended-fab")! : element;
      const wave = root.querySelector<HTMLElement>(".mtrl-ripple-wave");
      if (!wave) return null;
      const s = getComputedStyle(wave);
      return { background: s.backgroundColor, opacity: Number(s.opacity) };
    }, selector);

    const readShadowRef = (level: string) => page.evaluate((id: string) =>
      getComputedStyle(document.getElementById(id)!).boxShadow, `shadow-${level}`);

    // Settled is no animation left running. A transition that another replaces
    // is cancelled and its `finished` rejects (AbortError), while the new one
    // still runs: wait for each round to settle, then look again. An element's
    // own parts animate in its shadow tree, which getAnimations({ subtree: true })
    // on the host does not return, so its shadow root is asked too (a Set, should
    // an engine give both).
    const settle = () => page.evaluate(async () => {
      const running = () => [...new Set(Array.from(document.querySelectorAll<HTMLElement>(".mtrl-extended-fab, m-extended-fab"))
        .flatMap(element => [...element.getAnimations({ subtree: true }), ...(element.shadowRoot?.getAnimations() ?? [])]))]
        .filter(animation => animation.playState !== "finished");
      for (let animations = running(); animations.length; animations = running()) {
        await Promise.allSettled(animations.map(animation => animation.finished));
      }
      await new Promise(requestAnimationFrame);
    });

    const hover = async (selector: string) => {
      const box = await page.locator(selector).boundingBox();
      assert(box, `${engine}: ${selector} has no box to hover`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await settle();
    };
    const focusFromKeyboard = async (selector: string) => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
      const webkit = page.context().browser()?.browserType().name() === "webkit";
      for (let attempt = 0; attempt < 16 && !(await matches(selector, ":focus-visible")); attempt++) {
        await page.keyboard.press(webkit && attempt >= 8 ? "Alt+Tab" : "Tab");
      }
      await settle();
    };
    const press = async (selector: string) => {
      const box = await page.locator(selector).boundingBox();
      assert(box, `${engine}: ${selector} has no box to press`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await settle();
    };
    const matches = (selector: string, state: string) => page.evaluate(({ target, state }) => {
      const element = document.querySelector(target) as HTMLElement;
      const root = element.shadowRoot ? element.shadowRoot.querySelector<HTMLElement>(".mtrl-extended-fab")! : element;
      return root.matches(state);
    }, { target: selector, state });

    const level1 = await readShadowRef("level1");
    const level2 = await readShadowRef("level2");
    const level3 = await readShadowRef("level3");
    const level4 = await readShadowRef("level4");

    const defaultRest = await rootOf("#efab-default");
    const surfaceRest = await rootOf("#efab-surface");
    const brandedRest = await rootOf("#efab-branded");
    const brandedLoweredRest = await rootOf("#efab-branded-lowered");
    const mBrandedRest = await rootOf("#m-extended-fab-branded");

    // The default primary-container Extended FAB is unchanged.
    assert.equal(defaultRest.height, "56px", `${engine}: default Extended FAB height must stay 56px`);
    assert.equal(defaultRest.radius, "16px", `${engine}: default Extended FAB radius must stay 16px`);
    assert.equal(defaultRest.iconWidth, "24px", `${engine}: default Extended FAB icon must stay 24px`);
    assert.equal(defaultRest.background, theme.primaryContainer, `${engine}: default container must stay primary-container`);
    assert.equal(defaultRest.labelColor, theme.onPrimaryContainer, `${engine}: default label must stay on-primary-container`);
    assert.equal(defaultRest.fontSize, "16px", `${engine}: default label must stay TitleMedium 16px`);
    assert.equal(defaultRest.boxShadow, level3, `${engine}: default keeps the level 3 rest elevation`);

    // Surface remains restored with the baseline geometry (#1154).
    assert.equal(surfaceRest.height, "56px", `${engine}: Surface baseline height must stay 56px`);
    assert.equal(surfaceRest.background, theme.surfaceContainerHigh, `${engine}: Surface container must stay surface-container-high`);
    assert.equal(surfaceRest.labelColor, theme.primary, `${engine}: Surface label must stay primary`);
    assert.equal(surfaceRest.fontSize, "14px", `${engine}: Surface label must stay LabelLarge 14px`);

    // Branded at rest, through the factory and the custom element.
    for (const [label, row] of [["factory", brandedRest], ["element <m-extended-fab variant=branded>", mBrandedRest]] as const) {
      assert.equal(row.height, "56px", `${engine}: branded ${label} height should be 56px, got ${row.height}`);
      assert.equal(row.radius, "16px", `${engine}: branded ${label} radius should be 16px (CornerLarge), got ${row.radius}`);
      assert.equal(row.iconWidth, "36px", `${engine}: branded ${label} icon width should be 36px, got ${row.iconWidth}`);
      assert.equal(row.iconHeight, "36px", `${engine}: branded ${label} icon height should be 36px, got ${row.iconHeight}`);
      assert.equal(row.background, theme.surfaceContainerHigh, `${engine}: branded ${label} container should be surface-container-high, got ${row.background}`);
      assert.equal(row.labelColor, theme.onSurface, `${engine}: branded ${label} label should be on-surface at rest, got ${row.labelColor}`);
      assert.equal(row.fontSize, "14px", `${engine}: branded ${label} label size should be 14px (LabelLarge), got ${row.fontSize}`);
      assert.equal(row.lineHeight, "20px", `${engine}: branded ${label} line height should be 20px (LabelLarge), got ${row.lineHeight}`);
      assert.equal(row.fontWeight, "500", `${engine}: branded ${label} weight should be 500 (LabelLarge), got ${row.fontWeight}`);
      assert.equal(row.letterSpacing, "0.1px", `${engine}: branded ${label} tracking should be 0.1px (LabelLarge), got ${row.letterSpacing}`);
      assert.equal(row.boxShadow, level3, `${engine}: branded ${label} rest elevation should be level 3`);
    }

    // Lowered branded: Surface Container Low on the level 1 ladder.
    assert.equal(brandedLoweredRest.background, theme.surfaceContainerLow, `${engine}: lowered branded container should be surface-container-low, got ${brandedLoweredRest.background}`);
    assert.equal(brandedLoweredRest.boxShadow, level1, `${engine}: lowered branded rest elevation should be level 1`);
    assert.equal(defaultRest.boxShadow !== level1, true, `${engine}: the raised default must not share the lowered ladder`);

    // Hover: primary label and state layer at 0.08, level 4 elevation.
    await hover("#efab-branded");
    assert.equal(await matches("#efab-branded", ":hover"), true, `${engine}: branded Extended FAB should match :hover when read`);
    const hoverLayer = await readLayer("#efab-branded");
    const hoverRest = await rootOf("#efab-branded");
    assert.equal(hoverLayer.background, theme.primary, `${engine}: branded hover state layer should be primary, got ${hoverLayer.background}`);
    assert.equal(hoverLayer.opacity, 0.08, `${engine}: branded hover state layer opacity should be 0.08, got ${hoverLayer.opacity}`);
    assert.equal(hoverRest.labelColor, theme.primary, `${engine}: branded hover label should be primary, got ${hoverRest.labelColor}`);
    assert.equal(hoverRest.background, theme.surfaceContainerHigh, `${engine}: branded hover keeps surface-container-high`);
    assert.equal(hoverRest.boxShadow, level4, `${engine}: branded hover elevation should be level 4`);
    await page.mouse.move(0, 0);
    await settle();

    // Focus: primary label and state layer at 0.10, secondary 3px ring at 2px, level 3 elevation.
    await focusFromKeyboard("#efab-branded");
    assert.equal(await matches("#efab-branded", ":focus-visible"), true, `${engine}: branded Extended FAB should match :focus-visible when read`);
    const focusLayer = await readLayer("#efab-branded");
    const focusRest = await rootOf("#efab-branded");
    const focus = await readFocus("#efab-branded");
    assert.equal(focusLayer.background, theme.primary, `${engine}: branded focus state layer should be primary, got ${focusLayer.background}`);
    assert.equal(focusLayer.opacity, 0.1, `${engine}: branded focus state layer opacity should be 0.1, got ${focusLayer.opacity}`);
    assert.equal(focusRest.labelColor, theme.primary, `${engine}: branded focus label should be primary, got ${focusRest.labelColor}`);
    assert.equal(focus.outlineStyle, "solid", `${engine}: branded focus indicator should be a solid outline`);
    assert.equal(focus.outlineWidth, "3px", `${engine}: branded focus indicator should be 3px, got ${focus.outlineWidth}`);
    assert.equal(focus.outlineColor, theme.secondary, `${engine}: branded focus indicator should be secondary, got ${focus.outlineColor}`);
    assert.equal(focus.outlineOffset, "2px", `${engine}: branded focus indicator offset should be 2px, got ${focus.outlineOffset}`);
    assert.equal(focus.boxShadow, level3, `${engine}: branded focus elevation should be level 3`);
    await page.evaluate(() => (document.getElementById("efab-branded") as HTMLElement).blur());

    // Pressed: primary label and state layer at 0.10 on the ripple-free mount, level 3 elevation.
    await press("#efab-branded-no-ripple");
    assert.equal(await matches("#efab-branded-no-ripple", ":active"), true, `${engine}: branded Extended FAB should match :active when read`);
    const pressedLayer = await readLayer("#efab-branded-no-ripple");
    const pressedRest = await rootOf("#efab-branded-no-ripple");
    assert.equal(pressedLayer.background, theme.primary, `${engine}: branded pressed state layer should be primary, got ${pressedLayer.background}`);
    assert.equal(pressedLayer.opacity, 0.1, `${engine}: branded pressed state layer opacity should be 0.1, got ${pressedLayer.opacity}`);
    assert.equal(pressedRest.labelColor, theme.primary, `${engine}: branded pressed label should be primary, got ${pressedRest.labelColor}`);
    assert.equal(pressedRest.boxShadow, level3, `${engine}: branded pressed elevation should be level 3`);
    await page.mouse.up();
    await page.mouse.move(0, 0);
    await settle();

    // With the ripple present the wave is the pressed state layer, painted primary.
    await press("#efab-branded");
    assert.equal(await matches("#efab-branded", ":active"), true, `${engine}: rippled branded Extended FAB should match :active when read`);
    const ripple = await readRipple("#efab-branded");
    assert(ripple, `${engine}: branded Extended FAB should have a ripple wave while pressed`);
    assert.equal(ripple.background, theme.primary, `${engine}: branded ripple wave should be primary, got ${ripple.background}`);
    assert.equal(ripple.opacity, 0.1, `${engine}: branded ripple wave opacity should be 0.1, got ${ripple.opacity}`);
    await page.mouse.up();
    await page.mouse.move(0, 0);
    await settle();

    // Lowered branded walks the 2 / 1 / 1 hover / focus / pressed ladder.
    await hover("#efab-branded-lowered");
    const loweredHover = await rootOf("#efab-branded-lowered");
    assert.equal(loweredHover.background, theme.surfaceContainerLow, `${engine}: lowered branded hover keeps surface-container-low`);
    assert.equal(loweredHover.labelColor, theme.primary, `${engine}: lowered branded hover label should be primary`);
    assert.equal(loweredHover.boxShadow, level2, `${engine}: lowered branded hover elevation should be level 2`);
    await page.mouse.move(0, 0);
    await settle();

    await focusFromKeyboard("#efab-branded-lowered");
    assert.equal(await matches("#efab-branded-lowered", ":focus-visible"), true, `${engine}: lowered branded Extended FAB should match :focus-visible when read`);
    const loweredFocus = await rootOf("#efab-branded-lowered");
    assert.equal(loweredFocus.labelColor, theme.primary, `${engine}: lowered branded focus label should be primary`);
    assert.equal(loweredFocus.boxShadow, level1, `${engine}: lowered branded focus elevation should be level 1`);
    await page.evaluate(() => (document.getElementById("efab-branded-lowered") as HTMLElement).blur());

    await press("#efab-branded-lowered");
    const loweredPressed = await rootOf("#efab-branded-lowered");
    assert.equal(loweredPressed.background, theme.surfaceContainerLow, `${engine}: lowered branded pressed keeps surface-container-low`);
    assert.equal(loweredPressed.labelColor, theme.primary, `${engine}: lowered branded pressed label should be primary`);
    assert.equal(loweredPressed.boxShadow, level1, `${engine}: lowered branded pressed elevation should be level 1`);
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

const skipMissingWebkit = args.includes("--skip-missing-webkit");
let webkitBrowser: Browser | null = null;
try {
  webkitBrowser = await webkit.launch({ headless: true });
} catch (error) {
  if (!skipMissingWebkit) throw error;
  console.log("extended-fab-branded-variant: WebKit not installed here, skipped by --skip-missing-webkit");
}
if (webkitBrowser) {
  try {
    await run(webkitBrowser, "webkit");
  } finally {
    await webkitBrowser.close();
  }
}

console.log("Extended FAB branded variant check passed.");
