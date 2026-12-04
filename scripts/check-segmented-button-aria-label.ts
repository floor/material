#!/usr/bin/env bun
// scripts/check-segmented-button-aria-label.ts
/**
 * Verify that `<m-segment aria-label="...">` forwards to the rendered segment
 * button's accessible name in Chromium and WebKit, matching the factory's
 * `ariaLabel` option.
 *
 * Source: Material Design 3 — Segmented buttons accessibility, Labeling elements
 * (https://m3.material.io/components/segmented-buttons/accessibility):
 * an icon-only segment's accessibility label must describe the option it
 * represents (for example, "Inexpensive" for a single currency icon).
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type BrowserContext } from "playwright";
import { compileString, Logger } from "sass";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;

const sheets = {
  "segmented-button": compile("components/segmented-button"),
  ripple: compile("utilities/ripple"),
};
const css = [compile("themes/baseline"), compile("base/reset"), ...Object.values(sheets)].join("\n");
const icon = '<svg viewBox="0 0 24 24"><path d="M12 2v20"/></svg>';

const entry = "segmented-button-aria-label-entry.ts";
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "segmented-button-aria-label-fixture",
    setup(build) {
      build.onResolve({ filter: /^segmented-button-aria-label-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
      build.onLoad({ filter: /segmented-button-aria-label-entry\.ts$/ }, () => ({
        contents: `
          import { createSegmentedButton } from "./src/components/segmented-button";
          import { defineSegmentedButton } from "./src/components/segmented-button/element";
          import { registerStyles } from "./src/elements/styles";

          registerStyles(${JSON.stringify(sheets)});
          defineSegmentedButton();

          const icon = ${JSON.stringify(icon)};
          const factory = createSegmentedButton({
            segments: [
              { value: "p1", icon, ariaLabel: "Inexpensive", selected: true },
              { value: "p2", icon },
            ],
          });
          factory.element.id = "factory";
          document.body.append(factory.element);
        `,
        loader: "ts",
      }));
    },
  }],
});
assert.ok(bundle.success, String(bundle.logs));
const client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");

const html = `<!doctype html>
<html lang="en" data-theme="baseline">
<meta charset="utf-8">
<body>
  <m-segmented-button id="element" aria-label="Price">
    <m-segment value="p1" icon='${icon}' aria-label="Inexpensive" selected></m-segment>
    <m-segment value="p2" icon='${icon}'></m-segment>
    <m-segment value="p3" icon='${icon}' aria-label="   "></m-segment>
  </m-segmented-button>
</body>
</html>`;

const failures: string[] = [];

const check = async (context: BrowserContext, engine: string) => {
  const page = await context.newPage();
  const pageErrors: Error[] = [];
  page.on("pageerror", error => pageErrors.push(error));
  try {
    page.setDefaultTimeout(5000);
    await page.setContent(html);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: client });
    await page.waitForFunction(() => document.getElementById("element")?.shadowRoot?.querySelectorAll("button").length === 3);

    const factorySnapshot = await page.locator("#factory").ariaSnapshot();
    const elementSnapshot = await page.locator("#element").ariaSnapshot();
    console.log(`${engine} factory aria:\n${factorySnapshot}`);
    console.log(`${engine} element aria:\n${elementSnapshot}`);

    const factoryCount = await page.locator("#factory").getByRole("button", { name: "Inexpensive", exact: true }).count();
    if (factoryCount !== 1) {
      failures.push(`${engine} factory: expected 1 button named "Inexpensive", found ${factoryCount}`);
    }

    const elementCount = await page.locator("#element").getByRole("button", { name: "Inexpensive", exact: true }).count();
    if (elementCount !== 1) {
      const actual = await page.evaluate(() =>
        [...document.getElementById("element")!.shadowRoot!.querySelectorAll("button")].map(b => b.getAttribute("aria-label")),
      );
      failures.push(`${engine} element: expected button named "Inexpensive", got aria-labels ${JSON.stringify(actual)}`);
    }

    // Fallback when aria-label is absent or whitespace-only: named from value.
    const fallbackP2 = await page.locator("#element").getByRole("button", { name: "p2", exact: true }).count();
    const fallbackP3 = await page.locator("#element").getByRole("button", { name: "p3", exact: true }).count();
    if (fallbackP2 !== 1 || fallbackP3 !== 1) {
      failures.push(`${engine} element fallback: expected p2 (${fallbackP2}) and p3 (${fallbackP3}) to be named from value`);
    }

    // Dynamic aria-label update on <m-segment> updates the rendered button's accessible name.
    await page.evaluate(() => {
      document.querySelector('#element m-segment[value="p1"]')!.setAttribute("aria-label", "Budget");
    });
    await page.waitForTimeout(50);
    const updatedCount = await page.locator("#element").getByRole("button", { name: "Budget", exact: true }).count();
    if (updatedCount !== 1) {
      failures.push(`${engine} element dynamic update: expected button named "Budget", found ${updatedCount}`);
    }

    assert.deepEqual(pageErrors, []);
  } finally {
    await page.close();
  }
};

const chromium = await launchChromium({ headless: true });
try { await check(chromium, "chromium"); }
finally { await chromium.close(); }

const browser = await webkit.launch({ headless: true });
try { await check(await browser.newContext(), "webkit"); }
finally { await browser.close(); }

assert.equal(failures.length, 0, `Segmented button aria-label failures:\n${failures.join("\n")}`);
console.log("Segmented button aria-label check passed in Chromium and WebKit.");
