// Button group xs density (#820): a connected xs group whose items follow the
// container density in height and padding, while every item keeps its 48px
// touch target, whose width is the item's width.
//
//   bun run scripts/check-button-group-xs-density.ts
//
// M3 ('Grids and spacing - density', read 2026-12-10: "decreasing the top and
// bottom padding or overall height by 4dp", the scale 0, -1, -2, -3) gives the
// step and the target rule ("a shorter visual with a 48dp interaction target"),
// and the button group specs page (read 2026-12-10) sets no xs density rule and
// no item padding or minimum-width token. Compose at pin 08ec699d has no xs
// group tokens either (ConnectedButtonGroupSmallTokens 40dp, ButtonXSmallTokens
// 32dp), so where M3 is silent the floors below are this library's choice, with
// the reasoning in the pull request: 24px is the LabelLarge line height that
// ButtonXSmallTokens names, the smallest height that does not clip the xs
// label; item padding 12px - 2 x 4dp = 4px keeps a hairline gap at the pill
// edge; the minimum width stays 48px at every density, because the button's
// hit area only extends vertically, so the item's width is the target width.
// Density 0 keeps today's 32/48/12 exactly.
//
// Converted from scripts/check-button-group-xs-density.ts: its loop over
// Chromium and WebKit is gone, and each project runs the body once.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { engines, test } from "../fixtures";

const repoRoot = resolve(import.meta.dir, "../..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, {
    loadPaths: [resolve(repoRoot, "src/styles")],
    style: "expanded",
  }).css;

const bundleSource = (entrySource: string): Promise<string> =>
  Bun.build({
    entrypoints: ["button-group-xs-density-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^button-group-xs-density-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "button-group-xs-density-entry.ts"),
        }));
        build.onLoad({ filter: /button-group-xs-density-entry\.ts$/ }, () => ({
          contents: entrySource,
          loader: "ts",
        }));
      },
    }],
  }).then((bundle) => {
    assert(bundle.success, String(bundle.logs));
    return bundle.outputs[0]!.text();
  });

let css: string;
let js: string;

test.beforeAll(async () => {
  css = [compile("themes/baseline"), compile("components/button"), compile("components/icon-button"),
    compile("components/button-group")].join("\n");
  js = await bundleSource(`
import { createButtonGroup } from ${JSON.stringify(resolve(repoRoot, "src/components/button-group/index.ts"))};
import { defineButtonGroup } from ${JSON.stringify(resolve(repoRoot, "src/elements/button-group.ts"))};
const main = document.createElement("main");
document.body.append(main);
const sheet = ${JSON.stringify(css)};
window.xsFixture = {
  mount(mode, density, direction) {
    main.replaceChildren();
    // Direction from CSS on the container, no dir attribute, as an SSR page
    // styles it before hydration.
    main.style.direction = direction || "";
    const labels = ["Bold", "Italic", "Underline"];
    const items = labels.map((text) => ({ text }));
    const group = mode === "factory"
      ? createButtonGroup({ kind: "connected", size: "xs", density, buttons: items })
      : (() => {
          defineButtonGroup();
          const host = document.createElement("m-button-group");
          host.setAttribute("kind", "connected");
          host.setAttribute("size", "xs");
          if (density) host.setAttribute("density", density);
          host.innerHTML = labels.map((label) => "<m-button-group-item>" + label + "</m-button-group-item>").join("");
          main.append(host);
          const style = document.createElement("style");
          style.textContent = sheet;
          host.shadowRoot.append(style);
          return { element: host.shadowRoot.querySelector(".mtrl-button-group") };
        })();
    if (mode === "factory") main.append(group.element);
    const root = group.element;
    const buttons = [...root.querySelectorAll("button")];
    const item = (button) => {
      const rect = button.getBoundingClientRect();
      const style = getComputedStyle(button);
      const after = getComputedStyle(button, "::after");
      return {
        height: rect.height,
        width: rect.width,
        paddingLeft: parseFloat(style.paddingLeft),
        paddingRight: parseFloat(style.paddingRight),
        minWidth: parseFloat(style.minWidth),
        target: parseFloat(after.height),
        targetTop: after.top === "auto" ? null : parseFloat(after.top),
      };
    };
    return { group: root.getBoundingClientRect().height, items: buttons.map(item) };
  },
};
`);
});

type Reading = {
  group: number;
  items: { height: number; width: number; paddingLeft: number; paddingRight: number; minWidth: number; target: number }[];
};

declare global {
  interface Window {
    xsFixture: { mount(mode: string, density: string | null, direction?: string): Reading };
  }
}

const close = (actual: number, expected: number, tolerance = 0.5): boolean =>
  Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance;

const failures: string[] = [];
const assertCase = (engine: string, mode: string, density: string | null, reading: Reading,
  expected: { height: number; minWidth: number; padding: number }): void => {
  const label = `${engine} ${mode} ${density ?? "default"}`;
  try {
    assert.ok(close(reading.group, expected.height),
      `${label}: group height ${reading.group} should be ${expected.height}`);
    for (const [index, item] of reading.items.entries()) {
      assert.ok(close(item.height, expected.height),
        `${label}: item ${index} height ${item.height} should be ${expected.height}`);
      assert.ok(close(item.minWidth, expected.minWidth),
        `${label}: item ${index} min-width ${item.minWidth} should be ${expected.minWidth}`);
      assert.ok(close(item.paddingLeft, expected.padding) && close(item.paddingRight, expected.padding),
        `${label}: item ${index} padding ${item.paddingLeft}/${item.paddingRight} should be ${expected.padding}`);
      assert.ok(close(item.target, 48),
        `${label}: item ${index} keeps its 48px target (${item.target})`);
    }
  } catch (error) {
    failures.push(String(error instanceof Error ? error.message : error));
  }
};

engines("chromium", "webkit");

test.use({ plainChromium: true });

test.use({ contextOptions: { viewport: { width: 640, height: 480 }, reducedMotion: "reduce" } });

test("button group xs density", async ({ page, browserName }) => {
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body></body></html>');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: js });
  for (const mode of ["factory", "element"]) {
    const standard = await page.evaluate((mode) => window.xsFixture.mount(mode, null), mode) as Reading;
    assertCase(browserName, mode, null, standard, { height: 32, minWidth: 48, padding: 12 });
    const compact = await page.evaluate((mode) => window.xsFixture.mount(mode, "compact"), mode) as Reading;
    assertCase(browserName, mode, "compact", compact, { height: 24, minWidth: 48, padding: 4 });
    // The same under direction: rtl from CSS on the container (no dir
    // attribute): logical padding keeps the values and the target holds.
    const compactRtl = await page.evaluate((mode) => window.xsFixture.mount(mode, "compact", "rtl"), mode) as Reading;
    assertCase(browserName, `${mode} rtl`, "compact", compactRtl, { height: 24, minWidth: 48, padding: 4 });
  }
  console.log(`${browserName}: xs density cases run`);

  if (failures.length) throw new Error(failures.join("\n"));
});
