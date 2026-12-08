#!/usr/bin/env bun
// scripts/check-drift-1075.ts
// Reproduces #1075 on origin/next (2fa31cfd4):
// Docked month/year menu unselected row label measures OnSurfaceVariant against
// M3 md.comp.date-picker.docked.menu.list-item.label-text.color = OnSurface.
// Also measures the painted leading <svg> icon on the selected row against
// md.comp.date-picker.docked.menu.list-item.selected.leading-icon.color = OnSurface.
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
  entrypoints: ["drift-1075-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^drift-1075-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-1075-entry.ts") }));
      build.onLoad({ filter: /drift-1075-entry\.ts$/ }, () => ({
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
        variant: "docked",
        selectionMode: "single",
        initialView: "year",
        value: new Date(2026, 5, 10),
        locale: "en-US",
        animate: false,
      });
      document.getElementById("mount")!.append(picker.element);
      picker.open();
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

    const m = await page.evaluate(() => {
      const unselected = document.querySelector(".mtrl-datepicker__calendar[open] .mtrl-datepicker__year[aria-pressed='false']")!;
      const selected = document.querySelector(".mtrl-datepicker__calendar[open] .mtrl-datepicker__year[aria-pressed='true']")!;
      const selectedIcon = selected?.querySelector("svg") ?? null;
      const probe = (token: string) => {
        const d = document.createElement("div");
        d.style.color = `var(--mtrl-sys-color-${token})`;
        document.body.append(d);
        const v = getComputedStyle(d).color;
        d.remove();
        return v;
      };
      return {
        unselectedLabelColor: getComputedStyle(unselected).color,
        selectedLabelColor: selected ? getComputedStyle(selected).color : "ABSENT",
        selectedIconColor: selectedIcon ? getComputedStyle(selectedIcon).color : "ABSENT",
        onSurface: probe("on-surface"),
        onSurfaceVariant: probe("on-surface-variant"),
      };
    });

    const line = `${engine}: docked menu unselectedLabel=${m.unselectedLabelColor}, selectedLabel=${m.selectedLabelColor}, selectedLeadingIcon(svg)=${m.selectedIconColor} (on-surface-variant=${m.onSurfaceVariant}, want on-surface=${m.onSurface})`;
    console.log(line);
    if (m.unselectedLabelColor !== m.onSurface || m.selectedIconColor !== m.onSurface) failures.push(line);
  } finally {
    await browser.close();
  }
}

if (failures.length) {
  console.error(`\n#1075 reproduced (${failures.length} failure(s)):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log("Passed #1075 check.");
