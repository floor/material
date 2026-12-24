/**
 * Verifies #1073: the full-screen range date picker draws the flat container
 * specified by md.comp.date-picker.modal.range-selection.container.{shape,elevation}
 * (CornerNone / 0px, Level0 / none), while the floating modal range dialog keeps
 * CornerExtraLarge (28px) and Level3 shadow, in Chromium and WebKit.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as sass from "sass";

import { directionArmsPrelude, sassOptions } from "../../scripts/build-styles";
import { engines, test, type Browser, type BrowserContext, type Page } from "../fixtures";

let css: string;
let factorySource: string;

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

engines("chromium", "webkit");

test.beforeAll(async () => {
  css = sass.compileString(
    directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()),
    sassOptions(),
  ).css;

  const scratch = mkdtempSync(join(tmpdir(), "datepicker-1073-"));
  try {
    const bundle = await Bun.build({
      entrypoints: ["src/components/datepicker/index.ts"],
      target: "browser",
      outdir: join(scratch, "factory"),
    });
    assert(bundle.success, String(bundle.logs));
    const factory = bundle.outputs[0];
    assert(factory, "the datepicker bundle was not emitted");
    factorySource = `data:text/javascript;base64,${Buffer.from(await factory.text()).toString("base64")}`;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("datepicker #1073 range container", async ({ launch, browserName }) => {
  if (browserName === "chromium") {
    const chromium = await launch({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 }) as BrowserContext;
    try {
      assert(chromium.browser(), "Chromium did not start");
      const page = await chromium.newPage();
      try {
        await run(page, "chromium");
      } finally {
        await page.close();
      }
    } finally {
      await chromium.close();
    }
  } else {
    const browser = await launch() as Browser;
    try {
      const wpage = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
      try {
        await run(wpage, "webkit");
      } finally {
        await wpage.close();
      }
    } finally {
      await browser.close();
    }
  }
  console.log("Passed #1073 datepicker range container check in Chromium and WebKit.");
});
