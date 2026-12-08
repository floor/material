#!/usr/bin/env bun
// scripts/check-drift-1068.ts
// Reproduces #1068 on origin/next (2fa31cfd4):
// Date picker unselected pressed date layer uses OnSurface where M3 specifies
// OnSurfaceVariant (docked and modal, Chromium and WebKit).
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
  entrypoints: ["drift-1068-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^drift-1068-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-1068-entry.ts") }));
      build.onLoad({ filter: /drift-1068-entry\.ts$/ }, () => ({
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

    for (const variant of ["docked", "modal"] as const) {
      await page.evaluate((variant) => {
        const win = window as any;
        win.current?.destroy();
        const mount = document.getElementById("mount")!;
        mount.replaceChildren();
        const picker = win.createDatePicker({
          variant,
          selectionMode: "single",
          initialView: "day",
          value: new Date(2026, 5, 10),
          locale: "en-US",
          animate: false,
        });
        mount.append(picker.element);
        win.current = picker;
        picker.open();
      }, variant);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

      const sel = ".mtrl-datepicker__calendar[open] .mtrl-datepicker__days:not([inert]) [data-date]:not([disabled],[aria-current],.mtrl-datepicker__day--selected,.mtrl-datepicker__day--outside)";
      const box = await page.locator(sel).first().boundingBox();
      assert(box, `${engine}/${variant}: missing unselected date cell`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

      const reading = await page.evaluate((sel) => {
        const el = document.querySelector(sel)!;
        const layerBg = getComputedStyle(el, "::after").backgroundColor;
        const probe = (token: string) => {
          const d = document.createElement("div");
          d.style.backgroundColor = `color-mix(in srgb, var(--mtrl-sys-color-${token}) 10%, transparent)`;
          document.body.append(d);
          const v = getComputedStyle(d).backgroundColor;
          d.remove();
          return v;
        };
        return {
          active: el.matches(":active"),
          layerBg,
          onSurface10: probe("on-surface"),
          onSurfaceVariant10: probe("on-surface-variant"),
        };
      }, sel);
      await page.mouse.up();

      const line = `${engine}/${variant}: active=${reading.active} layerBg=${reading.layerBg} (on-surface@10%=${reading.onSurface10}, want on-surface-variant@10%=${reading.onSurfaceVariant10})`;
      console.log(line);
      if (!reading.active || reading.layerBg !== reading.onSurfaceVariant10) failures.push(line);
    }
  } finally {
    await browser.close();
  }
}

if (failures.length) {
  console.error(`\n#1068 reproduced (${failures.length} failure(s)):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log("Passed #1068 check.");
