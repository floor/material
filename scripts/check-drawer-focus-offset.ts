/**
 * The navigation drawer's keyboard focus ring sits inside the item.
 *
 * M3's navigation drawer token table gives the focus indicator a 3 dp
 * thickness and a -3 dp inner offset
 * (md.comp.navigation-drawer.focus.indicator.{thickness, outline.offset});
 * the site reads 2026-12-07,
 * https://m3.material.io/components/navigation-drawer/specs. Before the fix
 * the item drew the ring 2 px outside its edge, so this check fails there:
 * the focused item's outline-offset must be -3px.
 *
 *   bun run scripts/check-drawer-focus-offset.ts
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

const scratch = mkdtempSync(join(tmpdir(), "drawer-focus-"));
const bundle = await Bun.build({
  entrypoints: ["src/components/drawer/index.ts"],
  target: "browser",
  outdir: join(scratch, "factory"),
});
assert(bundle.success, String(bundle.logs));
const factory = bundle.outputs[0];
assert(factory, "the drawer bundle was not emitted");
const factorySource = `data:text/javascript;base64,${Buffer.from(await factory.text()).toString("base64")}`;

type Ring = { width: string; style: string; colour: string; offset: string; visible: boolean };

async function run(page: Page, engine: string): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent("<!doctype html><html data-theme=\"baseline\"><body></body></html>");
  await page.addStyleTag({ content: css });
  await page.evaluate(async (source) => {
    const module = await import(source) as {
      createDrawer: (config?: Record<string, unknown>) => { element: HTMLElement };
    };
    const icon = "<svg viewBox=\"0 0 24 24\"><path d=\"M4 4h16v16H4z\"/></svg>";
    const drawer = module.createDrawer({
      variant: "modal", open: true, headline: "Navigation",
      items: [{ id: "home", label: "Home", icon, active: true }, { id: "trips", label: "Trips", icon }],
    });
    document.body.append(drawer.element);
  }, factorySource);
  const item = ".mtrl-drawer__item[data-id=\"home\"]";
  await page.waitForSelector(item, { state: "attached" });
  let focused = false;
  for (let attempt = 0; attempt < 12 && !focused; attempt += 1) {
    await page.keyboard.press(attempt % 2 === 0 ? "Tab" : "Shift+Tab");
    focused = await page.evaluate((selector) => {
      const row = document.querySelector(selector);
      return !!row && document.activeElement === row && row.matches(":focus-visible");
    }, item);
  }
  assert(focused, `${engine}: the item did not take keyboard focus`);
  const ring = await page.evaluate((selector): Ring => {
    const row = document.querySelector(selector)!;
    const style = getComputedStyle(row);
    return {
      width: style.outlineWidth,
      style: style.outlineStyle,
      colour: style.outlineColor,
      offset: style.outlineOffset,
      visible: row.matches(":focus-visible"),
    };
  }, item);
  assert.equal(ring.visible, true, `${engine}: the item is not focus-visible`);
  assert.equal(ring.width, "3px", `${engine}: the ring width is ${ring.width}, not 3px`);
  assert.equal(ring.style, "solid", `${engine}: the ring style is ${ring.style}, not solid`);
  assert.equal(ring.colour, "rgb(98, 91, 113)", `${engine}: the ring colour is ${ring.colour}, not the baseline Secondary`);
  assert.equal(ring.offset, "-3px", `${engine}: the ring offset is ${ring.offset}, not the 3px inner offset`);
  assert.deepEqual(errors, [], `${engine}: the page reported ${errors.join("; ")}`);
  console.log(`${engine}: item ring ${ring.width} ${ring.style} ${ring.colour} at ${ring.offset}`);
}

const skipMissingWebkit = process.argv.includes("--skip-missing-webkit");
const chromium = await launchChromium({
  headless: true, viewport: { width: 800, height: 640 }, deviceScaleFactor: 1,
});
const webkitBrowsers: Browser[] = [];
try {
  const chromiumBrowser = chromium.browser();
  assert(chromiumBrowser, "Chromium did not start");
  try {
    webkitBrowsers.push(await webkit.launch({ headless: true }));
  } catch (error) {
    if (!skipMissingWebkit) throw error;
    console.log("drawer focus: WebKit not installed here, skipped by --skip-missing-webkit");
  }
  try {
    const chromiumPage = await chromium.newPage();
    try {
      await run(chromiumPage, "chromium");
    } finally {
      await chromiumPage.close();
    }
    for (const browser of webkitBrowsers) {
      const page = await browser.newPage({ viewport: { width: 800, height: 640 }, deviceScaleFactor: 1 });
      try {
        await run(page, "webkit");
      } finally {
        await page.close();
      }
    }
  } finally {
    for (const browser of webkitBrowsers) await browser.close();
  }
} finally {
  await chromium.close();
  rmSync(scratch, { recursive: true, force: true });
}

console.log("Navigation drawer focus ring check passed.");
