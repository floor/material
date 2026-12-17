#!/usr/bin/env bun
// People/avatar input chips keep CornerFull (full pill) in both unselected and
// selected states, while plain unselected input chips use CornerMedium (12px).
//
//   bun run scripts/check-chip-avatar-shape.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { launchChromium } from "./browser-profile";
import { webkit, type Browser, type BrowserContext } from "playwright";
import { compileString } from "sass";

const repoRoot = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, {
    loadPaths: [resolve(repoRoot, "src/styles")],
    style: "expanded",
  }).css;

const css = [compile("themes/baseline"), compile("components/chips")].join("\n");

const bundle = await Bun.build({
  entrypoints: ["chip-avatar-shape-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^chip-avatar-shape-entry\.ts$/ }, () => ({
        path: resolve(repoRoot, "chip-avatar-shape-entry.ts"),
      }));
      build.onLoad({ filter: /chip-avatar-shape-entry\.ts$/ }, () => ({
        contents: `
import { createInputChip } from ${JSON.stringify(resolve(repoRoot, "src/components/chips/index.ts"))};
window.createInputChip = createInputChip;
`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const run = async (target: Browser | BrowserContext, engine: string): Promise<void> => {
  const page = "newPage" in target
    ? await target.newPage({ viewport: { width: 480, height: 320 }, reducedMotion: "reduce" })
    : await (target as BrowserContext).browser()!.newPage({ viewport: { width: 480, height: 320 }, reducedMotion: "reduce" });
  try {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body></body></html>`);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });

    const measured = await page.evaluate(() => {
      const w = window as unknown as {
        createInputChip: (config: Record<string, unknown>) => { element: HTMLElement };
      };
      const avatar = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="12"/></svg>`;
      const plain = w.createInputChip({ label: "Plain", ariaLabel: "Plain" });
      const peopleUnselected = w.createInputChip({ label: "Alex", ariaLabel: "Alex", avatar });
      const peopleSelected = w.createInputChip({ label: "Sam", ariaLabel: "Sam", avatar, selected: true });
      document.body.append(plain.element, peopleUnselected.element, peopleSelected.element);

      const corners = (el: HTMLElement) => {
        const s = getComputedStyle(el);
        return [
          Number.parseFloat(s.borderTopLeftRadius),
          Number.parseFloat(s.borderTopRightRadius),
          Number.parseFloat(s.borderBottomRightRadius),
          Number.parseFloat(s.borderBottomLeftRadius),
        ];
      };
      return {
        plain: corners(plain.element),
        peopleUnselected: corners(peopleUnselected.element),
        peopleSelected: corners(peopleSelected.element),
      };
    });

    console.log(JSON.stringify({ engine, ...measured, errors }));
    assert.deepEqual(errors, [], `${engine}: unexpected page errors`);
    assert.deepEqual(measured.plain, [12, 12, 12, 12], `${engine}: plain unselected input chip should use CornerMedium (12px)`);
    for (const r of measured.peopleUnselected) {
      assert.ok(r >= 9999, `${engine}: unselected avatar input chip should paint CornerFull (>=9999px), got ${r}px`);
    }
    for (const r of measured.peopleSelected) {
      assert.ok(r >= 9999, `${engine}: selected avatar input chip should paint CornerFull (>=9999px), got ${r}px`);
    }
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
  console.log("chip-avatar-shape: WebKit not installed here, skipped by --skip-missing-webkit");
}
if (webkitBrowser) {
  try {
    await run(webkitBrowser, "webkit");
  } finally {
    await webkitBrowser.close();
  }
}

console.log("Chip avatar shape check passed.");
