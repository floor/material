// scripts/check-bottom-app-bar-geometry.ts
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright";
import * as sass from "sass";
import type * as Material from "../src";

const root = resolve(import.meta.dir, "..");
const compile = (entry: string) => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
const entry = `
import { createBottomAppBar, createIconButton, createFab } from ${JSON.stringify(resolve(root, "src/index.ts"))};
import { defineBottomAppBar, registerStyles } from ${JSON.stringify(resolve(root, "src/elements/index.ts"))};
registerStyles({ "bottom-app-bar": ${JSON.stringify(compile("components/bottom-app-bar"))} });
defineBottomAppBar();
window.bottomAppBarGeometry = { createBottomAppBar, createIconButton, createFab };
`;
const build = await Bun.build({
  entrypoints: ["bottom-app-bar-geometry-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "bottom-app-bar-geometry",
    setup(plugin) {
      plugin.onResolve({ filter: /^bottom-app-bar-geometry-entry\.ts$/ }, () => ({
        path: resolve(root, "bottom-app-bar-geometry-entry.ts"),
      }));
      plugin.onLoad({ filter: /bottom-app-bar-geometry-entry\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
    },
  }],
});
assert(build.success, String(build.logs));

const evidence = process.argv.find(arg => arg.startsWith("--screenshots="))?.slice("--screenshots=".length);
if (evidence) await mkdir(evidence, { recursive: true });

const failures: string[] = [];
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 520, height: 236 }, reducedMotion: "reduce" });
    await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body></body></html>');
    await page.addStyleTag({ content: compile("main") });
    await page.addStyleTag({ content: compile("elements/bottom-app-bar") });
    const beforeUpgrade = await page.evaluate(() => {
      const bar = document.createElement("m-bottom-app-bar");
      document.body.append(bar);
      return ["ltr", "rtl"].map(direction => {
        bar.dir = direction;
        const style = getComputedStyle(bar);
        return { direction, start: style.paddingInlineStart, end: style.paddingInlineEnd };
      });
    });
    for (const { direction, start, end } of beforeUpgrade) {
      const label = `${engine.name()} before upgrade ${direction}`;
      console.log(`${label}: start ${start}, end ${end}`);
      if (start !== "4px" || end !== "4px") failures.push(`${label}: expected 4px on both edges`);
    }
    await page.addScriptTag({ content: await build.outputs[0]!.text() });

    for (const form of ["factory", "element"] as const) {
      for (const direction of ["ltr", "rtl"] as const) {
        const rows = await page.evaluate(async ({ form, direction }) => {
          const { createBottomAppBar, createIconButton, createFab } = (window as unknown as {
            bottomAppBarGeometry: Pick<typeof Material, "createBottomAppBar" | "createIconButton" | "createFab">;
          }).bottomAppBarGeometry;
          document.documentElement.dir = direction;
          document.body.replaceChildren();

          const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 11h14v2H5z"/></svg>';
          const action = (label: string) => createIconButton({ ariaLabel: label, icon }).element;
          const result = [];
          for (const placement of ["none", "end", "center"] as const) {
            const stage = document.createElement("section");
            stage.style.cssText = "position:relative;width:440px;height:104px;margin:6px auto";
            document.body.append(stage);
            const button = createFab({ ariaLabel: "Create", icon }).element;
            let bar: HTMLElement;
            if (form === "factory") {
              const component = createBottomAppBar({ fabPosition: placement === "center" ? "center" : "end" });
              component.addAction(action("Archive")).addAction(action("Delete")).addAction(action("More"));
              stage.append(component.element);
              if (placement !== "none") component.addFab(button);
              bar = component.element;
            } else {
              const host = document.createElement("m-bottom-app-bar");
              if (placement === "center") host.setAttribute("fab-position", "center");
              host.append(action("Archive"), action("Delete"), action("More"));
              stage.append(host);
              if (placement !== "none") {
                button.slot = "fab";
                host.append(button);
              }
              // The element observes FAB assignments through slotchange.
              await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
              bar = host.shadowRoot!.querySelector<HTMLElement>(".mtrl-bottom-app-bar")!;
            }
            const style = getComputedStyle(bar);
            result.push({
              placement,
              start: style.paddingInlineStart,
              end: style.paddingInlineEnd,
              height: bar.getBoundingClientRect().height,
            });
          }
          return result;
        }, { form, direction });

        for (const row of rows) {
          const label = `${engine.name()} ${form} ${direction} ${row.placement}`;
          const hasFab = row.placement !== "none";
          const expected = { start: "4px", end: hasFab ? "16px" : "4px", height: hasFab ? 72 : 80 };
          console.log(`${label}: start ${row.start}, end ${row.end}, height ${row.height}px`);
          if (row.start !== expected.start || row.end !== expected.end || row.height !== expected.height) {
            failures.push(`${label}: expected start ${expected.start}, end ${expected.end}, height ${expected.height}px`);
          }
        }

        if (evidence && form === "factory" && direction === "ltr") {
          // Mark the measured end padding on the FAB-free bar for the screenshot.
          await page.evaluate(() => {
            document.querySelectorAll("body > section:not(:first-child)").forEach(stage => stage.remove());
            const bar = document.querySelector<HTMLElement>(".mtrl-bottom-app-bar")!;
            const padding = getComputedStyle(bar).paddingInlineEnd;
            const marker = document.createElement("span");
            marker.setAttribute("aria-hidden", "true");
            marker.style.cssText = "position:absolute;inset-block:0;inset-inline-end:0;pointer-events:none;" +
              "background:var(--mtrl-sys-color-primary);inline-size:" + padding;
            bar.append(marker);
          });
          await page.screenshot({ path: resolve(evidence, `${engine.name()}.png`) });
        }
      }
    }
  } finally {
    await browser.close();
  }
}

assert.deepEqual(failures, [], failures.join("\n"));
console.log("Passed bottom app bar geometry in Chromium and WebKit.");
