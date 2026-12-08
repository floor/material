/**
 * The bottom sheet's keyboard focus ring sits outside the edge.
 *
 * M3's bottom sheet token table gives the focus indicator a 3 dp thickness and
 * a 2 dp outer offset (md.comp.sheet.bottom.focus.indicator.{thickness,
 * outline.offset}); the site reads 2026-12-07,
 * https://m3.material.io/components/bottom-sheets/specs. Before the fix the
 * sheet drew the ring 3 px inside its edge (outline-offset: -3px), so this
 * check fails there: the focused handle's outline-offset must be 2px.
 *
 *   bun run scripts/check-bottom-sheet-focus.ts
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

const scratch = mkdtempSync(join(tmpdir(), "bottom-sheet-focus-"));
const bundle = await Bun.build({
  entrypoints: ["src/components/bottom-sheet/index.ts"],
  target: "browser",
  outdir: join(scratch, "factory"),
});
assert(bundle.success, String(bundle.logs));
const factory = bundle.outputs[0];
assert(factory, "the sheet bundle was not emitted");
const factorySource = `data:text/javascript;base64,${Buffer.from(await factory.text()).toString("base64")}`;

type Ring = { width: string; style: string; colour: string; offset: string; visible: boolean };

async function run(page: Page, engine: string): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent("<!doctype html><html data-theme=\"baseline\"><body></body></html>");
  await page.addStyleTag({ content: css });
  await page.evaluate(async (source) => {
    const module = await import(source) as { createBottomSheet: (config?: Record<string, unknown>) => { open: () => void } };
    const sheet = module.createBottomSheet({ variant: "modal", title: "Options", content: "<p>Notes</p>" });
    sheet.open();
  }, factorySource);
  await page.waitForSelector(".mtrl-bottom-sheet__handle", { state: "attached" });
  // The ring is :focus-visible, so reach the handle with the keyboard.
  let focused = false;
  for (let attempt = 0; attempt < 12 && !focused; attempt += 1) {
    await page.keyboard.press(attempt % 2 === 0 ? "Tab" : "Shift+Tab");
    focused = await page.evaluate(() => {
      const handle = document.querySelector(".mtrl-bottom-sheet__handle");
      return !!handle && document.activeElement === handle && handle.matches(":focus-visible");
    });
  }
  assert(focused, `${engine}: the handle did not take keyboard focus`);
  const ring = await page.evaluate((): Ring => {
    const handle = document.querySelector(".mtrl-bottom-sheet__handle")!;
    const style = getComputedStyle(handle);
    return {
      width: style.outlineWidth,
      style: style.outlineStyle,
      colour: style.outlineColor,
      offset: style.outlineOffset,
      visible: handle.matches(":focus-visible"),
    };
  });
  assert.equal(ring.visible, true, `${engine}: the handle is not focus-visible`);
  assert.equal(ring.width, "3px", `${engine}: the ring width is ${ring.width}, not 3px`);
  assert.equal(ring.style, "solid", `${engine}: the ring style is ${ring.style}, not solid`);
  assert.equal(ring.colour, "rgb(98, 91, 113)", `${engine}: the ring colour is ${ring.colour}, not the baseline Secondary`);
  assert.equal(ring.offset, "2px", `${engine}: the ring offset is ${ring.offset}, not the 2px outer offset`);
  assert.deepEqual(errors, [], `${engine}: the page reported ${errors.join("; ")}`);
  console.log(`${engine}: handle ring ${ring.width} ${ring.style} ${ring.colour} at ${ring.offset}`);
}

const skipMissingWebkit = process.argv.includes("--skip-missing-webkit");
const chromium = await launchChromium({
  headless: true, viewport: { width: 800, height: 640 }, deviceScaleFactor: 1,
});
const webkitBrowser: Browser[] = [];
try {
  const chromiumBrowser = chromium.browser();
  assert(chromiumBrowser, "Chromium did not start");
  try {
    webkitBrowser.push(await webkit.launch({ headless: true }));
  } catch (error) {
    if (!skipMissingWebkit) throw error;
    console.log("bottom-sheet focus: WebKit not installed here, skipped by --skip-missing-webkit");
  }
  try {
    const chromiumPage = await chromium.newPage();
    try {
      await run(chromiumPage, "chromium");
    } finally {
      await chromiumPage.close();
    }
    for (const browser of webkitBrowser) {
      const page = await browser.newPage({ viewport: { width: 800, height: 640 }, deviceScaleFactor: 1 });
      try {
        await run(page, "webkit");
      } finally {
        await page.close();
      }
    }
  } finally {
    for (const browser of webkitBrowser) await browser.close();
  }
} finally {
  await chromium.close();
  rmSync(scratch, { recursive: true, force: true });
}

console.log("Bottom sheet focus ring check passed.");
