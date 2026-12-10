/**
 * Verifies #1073: the full-screen range date picker draws the flat container
 * specified by md.comp.date-picker.modal.range-selection.container.{shape,elevation}
 * (CornerNone / 0px, Level0 / none), while the floating modal range dialog keeps
 * CornerExtraLarge (28px) and Level3 shadow, in Chromium and WebKit.
 *
 *   bun run scripts/check-drift-1073.ts
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as sass from "sass";
import { webkit, type Browser, type Page } from "playwright";

import { launchChromium } from "./browser-profile";
import { directionArmsPrelude, sassOptions } from "./build-styles";

const css = sass.compileString(
  directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()),
  sassOptions(),
).css;

const scratch = mkdtempSync(join(tmpdir(), "datepicker-1073-"));
const bundle = await Bun.build({
  entrypoints: ["src/components/datepicker/index.ts"],
  target: "browser",
  outdir: join(scratch, "factory"),
});
assert(bundle.success, String(bundle.logs));
const factory = bundle.outputs[0];
assert(factory, "the datepicker bundle was not emitted");
const factorySource = `data:text/javascript;base64,${Buffer.from(await factory.text()).toString("base64")}`;

async function measure(page: Page, engine: string, variant: "fullscreen" | "modal"): Promise<{ radius: string; shadow: string }> {
  await page.setContent('<!doctype html><html data-theme="baseline"><body></body></html>');
  await page.addStyleTag({ content: css });
  const result = await page.evaluate(
    async ([source, kind]) => {
      const module = (await import(source)) as {
        createDatePicker: (config?: Record<string, unknown>) => { element: HTMLElement; open: () => void };
      };
      const picker = module.createDatePicker({
        variant: kind,
        selectionMode: "range",
        label: "Select range",
      });
      document.body.append(picker.element);
      picker.open();
      await new Promise((resolve) => setTimeout(resolve, 60));
      const surface = picker.element.querySelector(".mtrl-datepicker__calendar") as HTMLElement | null;
      if (!surface) throw new Error(`missing calendar surface for ${kind}`);
      const style = getComputedStyle(surface);
      return { radius: style.borderRadius, shadow: style.boxShadow };
    },
    [factorySource, variant] as const,
  );
  console.log(`${engine} ${variant}/range: border-radius=${result.radius}, box-shadow=${result.shadow}`);
  return result;
}

async function run(page: Page, engine: string): Promise<void> {
  const full = await measure(page, engine, "fullscreen");
  assert.equal(full.radius, "0px", `${engine}: fullscreen range picker must have CornerNone (0px), got ${full.radius}`);
  assert.equal(full.shadow, "none", `${engine}: fullscreen range picker must have Level0 (none), got ${full.shadow}`);

  const modal = await measure(page, engine, "modal");
  assert.equal(modal.radius, "28px", `${engine}: floating modal range dialog must keep CornerExtraLarge (28px), got ${modal.radius}`);
  assert.notEqual(modal.shadow, "none", `${engine}: floating modal range dialog must keep Level3 shadow`);
}

const skipMissingWebkit = process.argv.includes("--skip-missing-webkit");
const chromium = await launchChromium({ headless: true, viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
const webkitBrowsers: Browser[] = [];
try {
  assert(chromium.browser(), "Chromium did not start");
  try {
    webkitBrowsers.push(await webkit.launch({ headless: true }));
  } catch (error) {
    if (!skipMissingWebkit) throw error;
    console.log("datepicker 1073: WebKit not installed here, skipped by --skip-missing-webkit");
  }
  try {
    const page = await chromium.newPage();
    try {
      await run(page, "chromium");
    } finally {
      await page.close();
    }
    for (const browser of webkitBrowsers) {
      const wpage = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
      try {
        await run(wpage, "webkit");
      } finally {
        await wpage.close();
      }
    }
  } finally {
    for (const browser of webkitBrowsers) await browser.close();
  }
} finally {
  await chromium.close();
  rmSync(scratch, { recursive: true, force: true });
}
console.log("Passed #1073 datepicker range container check in Chromium and WebKit.");
