#!/usr/bin/env bun
// scripts/check-drift-1070.ts
// Reproduces #1070 on origin/next (2fa31cfd4):
// Date picker modal date input container measures 360x320 (header 360) against
// M3 / Compose DateInputModalTokens.kt (328x512, header 328) in Chromium and WebKit.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { chromium, webkit, type Browser } from "playwright";

const repoRoot = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, { loadPaths: [resolve(repoRoot, "src/styles")], style: "expanded" }).css;
const css = [compile("themes/baseline"), compile("components/datepicker")].join("\n");

const at = (path: string): string => JSON.stringify(resolve(repoRoot, path));
const bundle = await Bun.build({
  entrypoints: ["drift-1070-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^drift-1070-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-1070-entry.ts") }));
      build.onLoad({ filter: /drift-1070-entry\.ts$/ }, () => ({
        contents: `import createDatePicker from ${at("src/components/datepicker/index.ts")}; (window as any).createDatePicker = createDatePicker;`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const failures: string[] = [];
for (const [engine, launcher] of [["chromium", chromium], ["webkit", webkit]] as const) {
  const browser: Browser = await launcher.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 800 }, reducedMotion: "reduce" });
    await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body><div id="mount"></div></body></html>`);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });

    await page.evaluate(() => {
      const picker = (window as any).createDatePicker({
        variant: "modal-input",
        selectionMode: "single",
        initialView: "day",
        value: new Date(2026, 5, 10),
        locale: "en-US",
        animate: false,
      });
      document.getElementById("mount")!.append(picker.element);
      picker.open();
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

    const m = await page.evaluate(() => {
      const surface = document.querySelector(".mtrl-datepicker__calendar[open]")!.getBoundingClientRect();
      const header = document.querySelector(".mtrl-datepicker__calendar[open] .mtrl-datepicker__modal-header")!.getBoundingClientRect();
      return { width: Math.round(surface.width), height: Math.round(surface.height), headerWidth: Math.round(header.width) };
    });

    const line = `${engine}: container=${m.width}x${m.height} headerWidth=${m.headerWidth} (want 328x512 headerWidth=328)`;
    console.log(line);
    if (m.width !== 328 || m.height !== 512 || m.headerWidth !== 328) failures.push(line);
  } finally {
    await browser.close();
  }
}

if (failures.length) {
  console.error(`\n#1070 reproduced (${failures.length} failure(s)):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log("Passed #1070 check.");
