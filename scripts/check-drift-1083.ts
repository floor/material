#!/usr/bin/env bun
// scripts/check-drift-1083.ts
// Reproduces #1083 on origin/next (2fa31cfd4):
// Navigation drawer held press paints steady state layer (::after) at 0.08
// (hover opacity) instead of 0.1 (pressed opacity) in Chromium and WebKit.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { chromium, webkit, type Browser } from "playwright";

const repoRoot = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, { loadPaths: [resolve(repoRoot, "src/styles")], style: "expanded" }).css;
const css = [compile("themes/baseline"), compile("components/drawer")].join("\n");

const at = (path: string): string => JSON.stringify(resolve(repoRoot, path));
const bundle = await Bun.build({
  entrypoints: ["drift-1083-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^drift-1083-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-1083-entry.ts") }));
      build.onLoad({ filter: /drift-1083-entry\.ts$/ }, () => ({
        contents: `import createDrawer from ${at("src/components/drawer/index.ts")}; (window as any).createDrawer = createDrawer;`,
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
      const drawer = (window as any).createDrawer({
        variant: "standard",
        open: true,
        items: [
          { id: "inbox", label: "Inbox", active: true },
          { id: "outbox", label: "Outbox" },
        ],
      });
      document.getElementById("mount")!.append(drawer.element);
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

    const sel = ".mtrl-drawer__item:not(.mtrl-drawer__item--active)";
    const box = await page.locator(sel).first().boundingBox();
    assert(box, `${engine}: missing inactive drawer item`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

    const reading = await page.evaluate((sel) => {
      const el = document.querySelector(sel)!;
      const indicator = el.querySelector(".mtrl-drawer__active-indicator")!;
      const st = getComputedStyle(indicator, "::after");
      return {
        active: el.matches(":active"),
        bg: st.backgroundColor,
        opacity: Number(st.opacity),
      };
    }, sel);
    await page.mouse.up();

    const line = `${engine}: active=${reading.active} ::after opacity=${reading.opacity} bg=${reading.bg} (want steady pressed opacity=0.1)`;
    console.log(line);
    if (!reading.active || Math.abs(reading.opacity - 0.1) > 0.005) failures.push(line);
  } finally {
    await browser.close();
  }
}

if (failures.length) {
  console.error(`\n#1083 reproduced (${failures.length} failure(s)):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log("Passed #1083 check.");
