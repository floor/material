#!/usr/bin/env bun
// scripts/check-drift-1074.ts
// Checks #1074 on origin/next (2fa31cfd4):
// Drops the arbitrary >=20px floor on the interior in-range cell (which is a
// continuous rectangle matching Compose's drawRangeBackground), retains the
// interior and endpoint band radii as diagnostic evidence, and verifies
// CornerFull (50% or 9999px) on the endpoint selected-day indicators (::before).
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
      const grid = ".mtrl-datepicker__calendar[open] .mtrl-datepicker__days:not([inert])";
      const interior = document.querySelector(`${grid} .mtrl-datepicker__cell--range:not(.mtrl-datepicker__cell--range-start,.mtrl-datepicker__cell--range-end)`)!;
      const startCell = document.querySelector(`${grid} .mtrl-datepicker__cell--range-start`)!;
      const endCell = document.querySelector(`${grid} .mtrl-datepicker__cell--range-end`)!;
      const startDay = startCell.querySelector(".mtrl-datepicker__day")!;
      const endDay = endCell.querySelector(".mtrl-datepicker__day")!;
      return {
        interiorBandRadius: getComputedStyle(interior).borderRadius,
        startBandRadius: getComputedStyle(startCell).borderRadius,
        endBandRadius: getComputedStyle(endCell).borderRadius,
        startIndicatorRadius: getComputedStyle(startDay, "::before").borderRadius,
        endIndicatorRadius: getComputedStyle(endDay, "::before").borderRadius,
      };
    });

    const isCornerFull = (r: string): boolean => r === "50%" || r === "9999px";
    const line = `${engine}: endpoint indicators(::before) start=${m.startIndicatorRadius} end=${m.endIndicatorRadius} (want CornerFull 50%/9999px); [diagnostic band radii: interior=${m.interiorBandRadius}, start=${m.startBandRadius}, end=${m.endBandRadius}]`;
    console.log(line);
    if (!isCornerFull(m.startIndicatorRadius) || !isCornerFull(m.endIndicatorRadius)) failures.push(line);
  } finally {
    await browser.close();
  }
}

if (failures.length) {
  console.error(`\n#1074 reproduced (${failures.length} failure(s)):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log("Passed #1074 check.");
