#!/usr/bin/env bun
// scripts/check-drift-1071.ts
// Checks #1071 on origin/next (2fa31cfd4):
// Retains the 48x48px <button> box as the interactive hit-area reading, and
// asserts the 40x40px painted container (::before) and state layer (::after)
// separately against M3 md.comp.date-picker.modal.date.container.{width,height}
// and md.comp.date-picker.modal.date.state-layer.{width,height} (40dp).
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
  entrypoints: ["drift-1071-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^drift-1071-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-1071-entry.ts") }));
      build.onLoad({ filter: /drift-1071-entry\.ts$/ }, () => ({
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
        value: new Date(2026, 5, 10),
        locale: "en-US",
        animate: false,
      });
      document.getElementById("mount")!.append(picker.element);
      picker.open();
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

    const m = await page.evaluate(() => {
      const el = document.querySelector(".mtrl-datepicker__calendar[open] .mtrl-datepicker__days:not([inert]) [data-date]:not([disabled],[aria-current],.mtrl-datepicker__day--selected,.mtrl-datepicker__day--outside)")!;
      const hit = el.getBoundingClientRect();
      const before = getComputedStyle(el, "::before");
      const after = getComputedStyle(el, "::after");
      const surface = document.querySelector(".mtrl-datepicker__calendar[open]")!.getBoundingClientRect();
      return {
        hitWidth: Math.round(hit.width),
        hitHeight: Math.round(hit.height),
        paintedWidth: before.width,
        paintedHeight: before.height,
        stateLayerWidth: after.width,
        stateLayerHeight: after.height,
        modalHeight: Math.round(surface.height),
      };
    });

    const line = `${engine}: modal day hit=${m.hitWidth}x${m.hitHeight}px (want >=48x48px), painted(::before)=${m.paintedWidth}x${m.paintedHeight} (want 40pxx40px), stateLayer(::after)=${m.stateLayerWidth}x${m.stateLayerHeight} (want 40pxx40px); [ref #1069 modalHeight=${m.modalHeight}px]`;
    console.log(line);
    if (
      m.hitWidth < 48 ||
      m.hitHeight < 48 ||
      m.paintedWidth !== "40px" ||
      m.paintedHeight !== "40px" ||
      m.stateLayerWidth !== "40px" ||
      m.stateLayerHeight !== "40px"
    ) {
      failures.push(line);
    }
  } finally {
    await browser.close();
  }
}

if (failures.length) {
  console.error(`\n#1071 reproduced (${failures.length} failure(s)):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log("Passed #1071 check.");
