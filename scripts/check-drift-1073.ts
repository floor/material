#!/usr/bin/env bun
// scripts/check-drift-1073.ts
// Reproduces #1073 on origin/next (2fa31cfd4):
// Date picker modal range container draws CornerExtraLarge (28px) and Level3
// elevation against M3 / Compose DatePickerModalTokens.kt (CornerNone = 0px,
// Level0 = none) in Chromium and WebKit.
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
  entrypoints: ["drift-1073-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^drift-1073-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-1073-entry.ts") }));
      build.onLoad({ filter: /drift-1073-entry\.ts$/ }, () => ({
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
      const style = getComputedStyle(document.querySelector(".mtrl-datepicker__calendar[open]")!);
      return { radius: style.borderTopLeftRadius, boxShadow: style.boxShadow };
    });

    const line = `${engine}: range container radius=${m.radius} boxShadow=${m.boxShadow} (want 0px and none)`;
    console.log(line);
    if (m.radius !== "0px" || m.boxShadow !== "none") failures.push(line);
  } finally {
    await browser.close();
  }
}

if (failures.length) {
  console.error(`\n#1073 reproduced (${failures.length} failure(s)):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log("Passed #1073 check.");
