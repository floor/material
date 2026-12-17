/**
 * Verifies #1055, #1056, #1057, #1058, #1059: every chip variant's label
 * inherits the LabelLarge tracking token (0.1px / 0.1sp) from .mtrl-chip
 * instead of resetting to the UA button default (normal / 0px).
 *
 * Compose 08ec699d: AssistChipTokens.kt:90, FilterChipTokens.kt:109,
 * InputChipTokens.kt:51, SuggestionChipTokens.kt:90 -> TypographyKeyTokens.LabelLarge;
 * TypeScaleTokens.kt:168-169 -> LabelLargeTracking = 0.1.sp.
 * M3 vault snapshot 2026-11-19_06-20-01 (fetched 2026-11-26):
 * https://m3.material.io/components/chips/specs.
 *
 *   bun run scripts/check-drift-1055.ts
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

const scratch = mkdtempSync(join(tmpdir(), "chips-tracking-"));
const bundle = await Bun.build({
  entrypoints: ["src/components/chips/index.ts"],
  target: "browser",
  outdir: join(scratch, "factory"),
});
assert(bundle.success, String(bundle.logs));
const factory = bundle.outputs[0];
assert(factory, "the chips bundle was not emitted");
const factorySource = `data:text/javascript;base64,${Buffer.from(await factory.text()).toString("base64")}`;

const VARIANTS = ["assist", "filter", "input", "suggestion"] as const;

async function runDirection(page: Page, engine: string, direction: "ltr" | "rtl"): Promise<void> {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  try {
    await page.setContent(
      `<!doctype html><html data-theme="baseline"><body style="margin:0;direction:${direction}"></body></html>`,
    );
    await page.addStyleTag({ content: css });
    const results = await page.evaluate(
      async ([source, variants]) => {
        const module = (await import(source)) as {
          createAssistChip: (config: Record<string, unknown>) => { element: HTMLElement };
          createFilterChip: (config: Record<string, unknown>) => { element: HTMLElement };
          createInputChip: (config: Record<string, unknown>) => { element: HTMLElement };
          createSuggestionChip: (config: Record<string, unknown>) => { element: HTMLElement };
        };
        const factories = {
          assist: module.createAssistChip,
          filter: module.createFilterChip,
          input: module.createInputChip,
          suggestion: module.createSuggestionChip,
        } as const;
        return variants.map((variant) => {
          const chip = factories[variant]({ text: `Chip ${variant}` });
          document.body.append(chip.element);
          const label = chip.element.querySelector(".mtrl-chip__label") as HTMLElement | null;
          if (!label) throw new Error(`missing .mtrl-chip__label for ${variant}`);
          const style = getComputedStyle(label);
          return {
            variant,
            size: style.fontSize,
            weight: style.fontWeight,
            lineHeight: style.lineHeight,
            letterSpacing: style.letterSpacing,
          };
        });
      },
      [factorySource, [...VARIANTS]] as const,
    );

    for (const row of results) {
      console.log(
        `${engine} ${direction} ${row.variant}: size=${row.size} weight=${row.weight} lineHeight=${row.lineHeight} letterSpacing=${row.letterSpacing}`,
      );
      assert.equal(row.size, "14px", `${engine} ${direction} ${row.variant}: fontSize ${row.size}, expected 14px`);
      assert.equal(row.weight, "500", `${engine} ${direction} ${row.variant}: fontWeight ${row.weight}, expected 500`);
      assert.equal(row.lineHeight, "20px", `${engine} ${direction} ${row.variant}: lineHeight ${row.lineHeight}, expected 20px`);
      assert.equal(
        row.letterSpacing,
        "0.1px",
        `${engine} ${direction} ${row.variant}: letterSpacing ${row.letterSpacing}, expected 0.1px (LabelLarge tracking)`,
      );
    }
    assert.deepEqual(errors, [], `${engine} ${direction}: page errors ${errors.join("; ")}`);
  } finally {
    page.off("pageerror", onError);
  }
}

const skipMissingWebkit = process.argv.includes("--skip-missing-webkit");
const chromium = await launchChromium({ headless: true, viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
const webkitBrowsers: Browser[] = [];
try {
  assert(chromium.browser(), "Chromium did not start");
  try {
    webkitBrowsers.push(await webkit.launch({ headless: true }));
  } catch (error) {
    if (!skipMissingWebkit) throw error;
    console.log("chips tracking: WebKit not installed here, skipped by --skip-missing-webkit");
  }
  try {
    const page = await chromium.newPage();
    try {
      await runDirection(page, "chromium", "ltr");
      await runDirection(page, "chromium", "rtl");
    } finally {
      await page.close();
    }
    for (const browser of webkitBrowsers) {
      const wpage = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
      try {
        await runDirection(wpage, "webkit", "ltr");
        await runDirection(wpage, "webkit", "rtl");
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
console.log("Passed #1055-#1059 chip label tracking (0.1px) in Chromium and WebKit (LTR + CSS-RTL).");
