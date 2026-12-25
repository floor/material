#!/usr/bin/env bun
// Baseline FAB `size: "small"` (40x40, CornerMedium 12px, 24px icon; #1662) and
// baseline Extended FAB `size: "baseline"` (56px height, CornerLarge 16px,
// LabelLarge 14/20/500/0.1, 12px icon-label gap, 16px leading / 20px trailing
// padding; #1671), across factories and custom elements in Chromium and WebKit,
// while Expressive FAB and Extended FAB sizes remain unchanged.
//
//   bun run scripts/check-fab-baseline-options.ts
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
const extendedFabCss = compile("components/extended-fab");
const rippleCss = compile("utilities/ripple");
const pageCss = [themeCss, fabCss, extendedFabCss, rippleCss].join("\n");

const bundle = await Bun.build({
  entrypoints: ["fab-baseline-options-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^fab-baseline-options-entry\.ts$/ }, () => ({
        path: resolve(repoRoot, "fab-baseline-options-entry.ts"),
      }));
      build.onLoad({ filter: /fab-baseline-options-entry\.ts$/ }, () => ({
        contents: `
import { createFab } from ${JSON.stringify(resolve(repoRoot, "src/components/fab/index.ts"))};
import { createExtendedFab } from ${JSON.stringify(resolve(repoRoot, "src/components/extended-fab/index.ts"))};
import { defineFab } from ${JSON.stringify(resolve(repoRoot, "src/elements/fab.ts"))};
import { defineExtendedFab } from ${JSON.stringify(resolve(repoRoot, "src/elements/extended-fab.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))};
const w = window as unknown as Record<string, unknown>;
w.createFab = createFab;
w.createExtendedFab = createExtendedFab;
w.defineFab = defineFab;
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

const run = async (target: Browser | BrowserContext, engine: string): Promise<void> => {
  const page = await target.newPage();
  try {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body></body></html>`);
    await page.addStyleTag({ content: pageCss });
    await page.addScriptTag({ content: js });

    const measured = await page.evaluate(({ fabSheet, extendedFabSheet, rippleSheet }) => {
      const w = window as unknown as {
        createFab: (config: Record<string, unknown>) => { element: HTMLElement };
        createExtendedFab: (config: Record<string, unknown>) => { element: HTMLElement; collapse(): void };
        defineFab: () => void;
        defineExtendedFab: () => void;
        registerStyles: (sheets: Record<string, string>) => void;
      };
      w.registerStyles({ fab: fabSheet, "extended-fab": extendedFabSheet, ripple: rippleSheet });
      w.defineFab();
      w.defineExtendedFab();

      const icon = `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z"/></svg>`;

      const readFab = (root: HTMLElement) => {
        const iconEl = root.querySelector<HTMLElement>(".mtrl-fab__icon")!;
        const s = getComputedStyle(root);
        const is = getComputedStyle(iconEl);
        return {
          width: s.width,
          height: s.height,
          radius: s.borderTopLeftRadius,
          iconWidth: is.width,
          iconHeight: is.height,
        };
      };

      const readExtendedFab = (root: HTMLElement) => {
        const iconEl = root.querySelector<HTMLElement>(".mtrl-extended-fab__icon")!;
        const textEl = root.querySelector<HTMLElement>(".mtrl-extended-fab__text")!;
        const s = getComputedStyle(root);
        const is = getComputedStyle(iconEl);
        const ts = getComputedStyle(textEl);
        const box = root.getBoundingClientRect();
        const glyph = iconEl.getBoundingClientRect();
        return {
          // The icon's centre against the box's centre, in px (0 is centred).
          iconOffset: Math.round((glyph.left + glyph.width / 2 - (box.left + box.width / 2)) * 10) / 10,
          width: s.width,
          height: s.height,
          radius: s.borderTopLeftRadius,
          paddingLeft: s.paddingLeft,
          paddingRight: s.paddingRight,
          columnGap: s.columnGap,
          iconWidth: is.width,
          fontSize: ts.fontSize,
          lineHeight: ts.lineHeight,
          fontWeight: ts.fontWeight,
          letterSpacing: ts.letterSpacing,
        };
      };

      const fabSmall = w.createFab({ size: "small", icon, ariaLabel: "Small FAB" });
      const fabDefault = w.createFab({ icon, ariaLabel: "Default FAB" });
      const efabBaseline = w.createExtendedFab({ size: "baseline", icon, text: "Create", ariaLabel: "Create" });
      const efabSmall = w.createExtendedFab({ icon, text: "Create", ariaLabel: "Create" });
      const efabBaselineCollapsed = w.createExtendedFab({ size: "baseline", icon, text: "Create", ariaLabel: "Create" });
      efabBaselineCollapsed.collapse();
      const efabBrandedCollapsed = w.createExtendedFab({ variant: "branded", icon, text: "Create", ariaLabel: "Create" });
      efabBrandedCollapsed.collapse();

      const rtlHost = document.createElement("div");
      rtlHost.dir = "rtl";
      const efabBaselineRtl = w.createExtendedFab({ size: "baseline", icon, text: "Create", ariaLabel: "Create" });
      rtlHost.append(efabBaselineRtl.element);

      const mFabSmall = document.createElement("m-fab");
      mFabSmall.setAttribute("size", "small");
      mFabSmall.setAttribute("icon", icon);
      mFabSmall.setAttribute("aria-label", "Small FAB element");

      const mEfabBaseline = document.createElement("m-extended-fab");
      mEfabBaseline.setAttribute("size", "baseline");
      mEfabBaseline.setAttribute("icon", icon);
      mEfabBaseline.textContent = "Create";

      document.body.append(
        fabSmall.element,
        fabDefault.element,
        efabBaseline.element,
        efabSmall.element,
        efabBaselineCollapsed.element,
        efabBrandedCollapsed.element,
        rtlHost,
        mFabSmall,
        mEfabBaseline,
      );

      const mFabRoot = mFabSmall.shadowRoot!.querySelector<HTMLElement>(".mtrl-fab")!;
      const mEfabRoot = mEfabBaseline.shadowRoot!.querySelector<HTMLElement>(".mtrl-extended-fab")!;

      return {
        fabSmall: readFab(fabSmall.element),
        fabDefault: readFab(fabDefault.element),
        mFabSmall: readFab(mFabRoot),
        efabBaseline: readExtendedFab(efabBaseline.element),
        efabBaselineRtl: readExtendedFab(efabBaselineRtl.element),
        efabBaselineCollapsed: readExtendedFab(efabBaselineCollapsed.element),
        efabBrandedCollapsed: readExtendedFab(efabBrandedCollapsed.element),
        efabSmall: readExtendedFab(efabSmall.element),
        mEfabBaseline: readExtendedFab(mEfabRoot),
      };
    }, { fabSheet: fabCss, extendedFabSheet: extendedFabCss, rippleSheet: rippleCss });

    console.log(JSON.stringify({ engine, ...measured, errors }));
    assert.deepEqual(errors, [], `${engine}: unexpected page errors`);

    for (const [label, row] of [["factory fab small", measured.fabSmall], ["element <m-fab size=small>", measured.mFabSmall]] as const) {
      assert.equal(row.width, "40px", `${engine}: ${label} width should be 40px, got ${row.width}`);
      assert.equal(row.height, "40px", `${engine}: ${label} height should be 40px, got ${row.height}`);
      assert.equal(row.radius, "12px", `${engine}: ${label} radius should be 12px (CornerMedium), got ${row.radius}`);
      assert.equal(row.iconWidth, "24px", `${engine}: ${label} icon width should be 24px, got ${row.iconWidth}`);
      assert.equal(row.iconHeight, "24px", `${engine}: ${label} icon height should be 24px, got ${row.iconHeight}`);
    }
    assert.equal(measured.fabDefault.width, "56px", `${engine}: default FAB width must stay 56px`);
    assert.equal(measured.fabDefault.radius, "16px", `${engine}: default FAB radius must stay 16px`);

    for (const [label, row] of [["factory extended-fab baseline", measured.efabBaseline], ["element <m-extended-fab size=baseline>", measured.mEfabBaseline]] as const) {
      assert.equal(row.height, "56px", `${engine}: ${label} height should be 56px, got ${row.height}`);
      assert.equal(row.radius, "16px", `${engine}: ${label} radius should be 16px, got ${row.radius}`);
      assert.equal(row.iconWidth, "24px", `${engine}: ${label} icon should be 24px, got ${row.iconWidth}`);
      assert.equal(row.paddingLeft, "16px", `${engine}: ${label} leading padding should be 16px, got ${row.paddingLeft}`);
      assert.equal(row.paddingRight, "20px", `${engine}: ${label} trailing padding should be 20px, got ${row.paddingRight}`);
      assert.equal(row.columnGap, "12px", `${engine}: ${label} icon-label gap should be 12px, got ${row.columnGap}`);
      assert.equal(row.fontSize, "14px", `${engine}: ${label} fontSize should be 14px (LabelLarge), got ${row.fontSize}`);
      assert.equal(row.lineHeight, "20px", `${engine}: ${label} lineHeight should be 20px (LabelLarge), got ${row.lineHeight}`);
      assert.equal(row.fontWeight, "500", `${engine}: ${label} fontWeight should be 500 (LabelLarge), got ${row.fontWeight}`);
      assert.equal(row.letterSpacing, "0.1px", `${engine}: ${label} letterSpacing should be 0.1px (LabelLarge), got ${row.letterSpacing}`);
    }
    assert.equal(measured.efabBaselineRtl.paddingRight, "16px", `${engine}: RTL baseline leading padding should be 16px`);
    assert.equal(measured.efabBaselineRtl.paddingLeft, "20px", `${engine}: RTL baseline trailing padding should be 20px`);
    // Collapsed, each side pads (height - icon) / 2: the icon sits centred in
    // the FAB box (56dp, 24dp icon baseline; 56dp, 36dp icon branded).
    assert.equal(measured.efabBaselineCollapsed.paddingLeft, "16px", `${engine}: collapsed baseline paddingLeft should be 16px`);
    assert.equal(measured.efabBaselineCollapsed.paddingRight, "16px", `${engine}: collapsed baseline paddingRight should be 16px`);
    assert.equal(measured.efabBaselineCollapsed.width, "56px", `${engine}: collapsed baseline width should be 56px, got ${measured.efabBaselineCollapsed.width}`);
    assert.equal(measured.efabBaselineCollapsed.iconOffset, 0, `${engine}: collapsed baseline icon should be centred, ${measured.efabBaselineCollapsed.iconOffset}px off`);
    assert.equal(measured.efabBrandedCollapsed.width, "56px", `${engine}: collapsed branded width should be 56px, got ${measured.efabBrandedCollapsed.width}`);
    assert.equal(measured.efabBrandedCollapsed.paddingLeft, "10px", `${engine}: collapsed branded padding should be 10px, got ${measured.efabBrandedCollapsed.paddingLeft}`);
    assert.equal(measured.efabBrandedCollapsed.iconOffset, 0, `${engine}: collapsed branded icon should be centred, ${measured.efabBrandedCollapsed.iconOffset}px off`);
    assert.equal(measured.efabSmall.columnGap, "8px", `${engine}: expressive small extended FAB gap must stay 8px`);
    assert.equal(measured.efabSmall.paddingRight, "16px", `${engine}: expressive small extended FAB trailing padding must stay 16px`);
    assert.equal(measured.efabSmall.fontSize, "16px", `${engine}: expressive small extended FAB fontSize must stay 16px`);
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
  console.log("fab-baseline-options: WebKit not installed here, skipped by --skip-missing-webkit");
}
if (webkitBrowser) {
  try {
    await run(webkitBrowser, "webkit");
  } finally {
    await webkitBrowser.close();
  }
}

console.log("FAB baseline options check passed.");
