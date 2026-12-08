#!/usr/bin/env bun
// scripts/check-drift-1074.ts
// Reproduces #1074 on origin/next (2fa31cfd4):
// Date picker range active indicator measures 0px corner radius against M3 /
// Compose DatePickerModalTokens.kt RangeSelectionActiveIndicatorContainerShape
// = CornerFull in Chromium and WebKit.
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
  entrypoints: ["drift-1074-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^drift-1074-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-1074-entry.ts") }));
      build.onLoad({ filter: /drift-1074-entry\.ts$/ }, () => ({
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
        variant: "modal",
        selectionMode: "range",
        initialView: "day",
        value: [new Date(2026, 5, 11), new Date(2026, 5, 15)],
        locale: "en-US",
        animate: false,
      });
      document.getElementById("mount")!.append(picker.element);
      picker.open();
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

    const m = await page.evaluate(() => {
      const cell = document.querySelector(".mtrl-datepicker__calendar[open] .mtrl-datepicker__days:not([inert]) .mtrl-datepicker__cell--range:not(.mtrl-datepicker__cell--range-start,.mtrl-datepicker__cell--range-end)")!;
      const style = getComputedStyle(cell);
      return { radius: style.borderTopLeftRadius };
    });

    const line = `${engine}: in-range band borderTopLeftRadius=${m.radius} (want CornerFull >= 20px)`;
    console.log(line);
    if (parseFloat(m.radius) < 20) failures.push(line);
  } finally {
    await browser.close();
  }
}

if (failures.length) {
  console.error(`\n#1074 reproduced (${failures.length} failure(s)):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log("Passed #1074 check.");
