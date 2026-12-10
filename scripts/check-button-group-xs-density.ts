#!/usr/bin/env bun
// Button group xs density (#820): a connected xs group whose items follow the
// container density in height, padding and minimum width together, while every
// item keeps its 48px touch target.
//
//   bun run scripts/check-button-group-xs-density.ts
//
// Compose Material 3 has no xs group density rule (ConnectedButtonGroupSmallTokens
// is 40dp, ButtonXSmallTokens 32dp), so the expectation is the additive one this
// change defines: density 0 keeps today's 32px / 48px / 12px, and two density
// steps reach 24px / 40px / 4px with the 48px target held.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright";
import { compileString } from "sass";

const repoRoot = resolve(import.meta.dir, "..");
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

const css = [compile("themes/baseline"), compile("components/button"), compile("components/icon-button"),
  compile("components/button-group")].join("\n");
const js = await bundleSource(`
import { createButtonGroup } from ${JSON.stringify(resolve(repoRoot, "src/components/button-group/index.ts"))};
import { defineButtonGroup } from ${JSON.stringify(resolve(repoRoot, "src/elements/button-group.ts"))};
const main = document.createElement("main");
document.body.append(main);
const sheet = ${JSON.stringify(css)};
window.fixture = {
  mount(mode, density) {
    main.replaceChildren();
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

type Reading = {
  group: number;
  items: { height: number; width: number; paddingLeft: number; paddingRight: number; minWidth: number; target: number }[];
};

declare global {
  interface Window {
    fixture: { mount(mode: string, density: string | null): Reading };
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

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 480 }, reducedMotion: "reduce" });
    await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body></body></html>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });
    for (const mode of ["factory", "element"]) {
      const standard = await page.evaluate((mode) => window.fixture.mount(mode, null), mode) as Reading;
      assertCase(engine.name(), mode, null, standard, { height: 32, minWidth: 48, padding: 12 });
      const compact = await page.evaluate((mode) => window.fixture.mount(mode, "compact"), mode) as Reading;
      assertCase(engine.name(), mode, "compact", compact, { height: 24, minWidth: 40, padding: 4 });
    }
    console.log(`${engine.name()}: xs density cases run`);
  } finally {
    await browser.close();
  }
}

if (failures.length) throw new Error(failures.join("\n"));
console.log("Button group xs density passed in Chromium and WebKit.");
