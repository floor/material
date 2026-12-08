#!/usr/bin/env bun
// scripts/check-drift-1069.ts
// Reproduces #1069 on origin/next (2fa31cfd4):
// Date picker modal container height measures 568px (footer=56px, withoutFooter=512px)
// against M3 md.comp.date-picker.modal.container.height = 524dp in Chromium and WebKit.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { chromium, webkit, type Browser } from "playwright";

const repoRoot = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, { loadPaths: [resolve(repoRoot, "src/styles")], style: "expanded" }).css;
const css = [compile("base/reset"), compile("themes/baseline"), compile("components/button"), compile("components/datepicker")].join("\n");

const at = (path: string): string => JSON.stringify(resolve(repoRoot, path));
const bundle = await Bun.build({
  entrypoints: ["drift-1069-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^drift-1069-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-1069-entry.ts") }));
      build.onLoad({ filter: /drift-1069-entry\.ts$/ }, () => ({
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
        selectionMode: "single",
        initialView: "day",
        value: new Date(2026, 11, 10), // Dec 2026 (5-week month, matching conformance fixture)
        locale: "en-US",
        animate: false,
      });
      document.getElementById("mount")!.append(picker.element);
      picker.open();
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

    const m = await page.evaluate(() => {
      const box = (sel: string): number => {
        const el = document.querySelector(sel);
        return el ? Math.round(el.getBoundingClientRect().height) : 0;
      };
      const surfaceHeight = box(".mtrl-datepicker__calendar[open]");
      const modalHeaderHeight = box(".mtrl-datepicker__calendar[open] .mtrl-datepicker__modal-header");
      const navHeaderHeight = box(".mtrl-datepicker__calendar[open] .mtrl-datepicker__header");
      const weekdaysHeight = box(".mtrl-datepicker__calendar[open] .mtrl-datepicker__weekdays");
      const daysHeight = box(".mtrl-datepicker__calendar[open] .mtrl-datepicker__days");
      const footerHeight = box(".mtrl-datepicker__calendar[open] .mtrl-datepicker__footer");
      const weekRows = document.querySelectorAll(".mtrl-datepicker__calendar[open] .mtrl-datepicker__days:first-child .mtrl-datepicker__week").length;
      return {
        surfaceHeight,
        modalHeaderHeight,
        navHeaderHeight,
        weekdaysHeight,
        daysHeight,
        footerHeight,
        withoutFooter: surfaceHeight - footerHeight,
        weekRows,
      };
    });

    const line = `${engine}: modal surfaceHeight=${m.surfaceHeight}px (modalHeader=${m.modalHeaderHeight} + nav=${m.navHeaderHeight} + days=${m.daysHeight} [weekdays=${m.weekdaysHeight}, weekRows=${m.weekRows}] + footer=${m.footerHeight}; withoutFooter=${m.withoutFooter}px; want M3 md.comp.date-picker.modal.container.height=524px)`;
    console.log(line);
    if (m.surfaceHeight !== 524) failures.push(line);
  } finally {
    await browser.close();
  }
}

if (failures.length) {
  console.error(`\n#1069 reproduced (${failures.length} failure(s)):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log("Passed #1069 check.");
