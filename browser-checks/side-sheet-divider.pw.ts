/**
 * The docked side sheet divider, in Chromium and WebKit: a standard sheet
 * paints a 1px divider on its inner edge at full container height in
 * md.sys.color.outline (md.comp.sheet.side.docked.divider.color =
 * md.sys.color.outline; https://m3.material.io/components/side-sheets/specs,
 * read 2026-12-15; values from the pinned catalogue, read 2026-12-06).
 * Modal sheets keep no docked divider.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";

import { engines, test } from "./fixtures";

engines("chromium", "webkit");

const root = resolve(import.meta.dir, "..");
const compile = (entry: string) => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
const entry = `
import { createSideSheet } from ${JSON.stringify(resolve(root, "src/components/side-sheet/index.ts"))};
window.sideSheetDivider = { createSideSheet };
`;
let script: string;
test.beforeAll(async () => {
const build = await Bun.build({
  entrypoints: ["side-sheet-divider-entry.ts"], target: "browser", format: "iife",
  plugins: [{
    name: "side-sheet-divider",
    setup(plugin) {
      plugin.onResolve({ filter: /^side-sheet-divider-entry\.ts$/ }, () => ({ path: "side-sheet-divider-entry.ts", namespace: "side-sheet-divider" }));
      plugin.onLoad({ filter: /.*/, namespace: "side-sheet-divider" }, () => ({ contents: entry, loader: "ts" }));
    },
  }],
});
assert(build.success, String(build.logs));
script = await build.outputs[0]!.text();
});

test("side sheet divider", async ({ launchBrowser, browserName }) => {
const engine = { name: () => browserName };
const failures: string[] = [];
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 }, reducedMotion: "reduce" });
    await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body style="margin:0"></body></html>');
    await page.addStyleTag({ content: compile("main") });
    await page.addScriptTag({ content: script });
    const result = await page.evaluate(async () => {
      type Sheet = { element: HTMLElement; open: () => void; close: () => void; destroy: () => void };
      const api = (window as unknown as { sideSheetDivider: { createSideSheet(config: Record<string, unknown>): Sheet } }).sideSheetDivider;
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const out: string[] = [];
      const near = (a: number, b: number, tolerance = 0.6) => Math.abs(a - b) <= tolerance;
      for (const mode of ["light", "dark"] as const) {
        document.documentElement.dataset.themeMode = mode;
        for (const dir of ["ltr", "rtl"] as const) {
          document.documentElement.dir = dir;
          for (const variant of ["standard", "modal"] as const) {
            for (const position of ["start", "end"] as const) {
              document.body.replaceChildren();
              const sheet = api.createSideSheet({ variant, position, title: "Filters", content: "Body" });
              sheet.open();
              await frame();
              const label = `${mode} ${dir} ${variant} ${position}`;
              const container = sheet.element.querySelector<HTMLElement>(".mtrl-side-sheet__container")!;
              const divider = sheet.element.querySelector<HTMLElement>(".mtrl-side-sheet__divider");
              if (variant === "modal") {
                if (divider) out.push(`${label}: modal mounted a docked divider`);
                sheet.destroy();
                continue;
              }
              if (!divider) {
                out.push(`${label}: missing divider element`);
                sheet.destroy();
                continue;
              }
              const swatch = document.createElement("span");
              swatch.style.backgroundColor = "var(--mtrl-sys-color-outline)";
              document.body.append(swatch);
              const expected = getComputedStyle(swatch).backgroundColor;
              swatch.remove();
              const cs = getComputedStyle(divider);
              const c = container.getBoundingClientRect();
              const d = divider.getBoundingClientRect();
              if (!near(d.width, 1, 0.2)) out.push(`${label}: width ${d.width}, expected 1px`);
              if (!near(d.height, c.height)) out.push(`${label}: height ${d.height}, container ${c.height}`);
              if (!near(d.top, c.top)) out.push(`${label}: top ${d.top}, container ${c.top}`);
              const atInnerLeft = near(d.left, c.left);
              const atInnerRight = near(d.right, c.right);
              if (!atInnerLeft && !atInnerRight) out.push(`${label}: divider not on an inner edge (divider ${d.left}..${d.right}, container ${c.left}..${c.right})`);
              // The inner edge faces the page: the docked edge touches the viewport.
              const dockedLeft = near(c.left, 0);
              if (dockedLeft && !atInnerRight) out.push(`${label}: docked left, divider should be at the inner right edge`);
              if (!dockedLeft && !atInnerLeft) out.push(`${label}: docked right, divider should be at the inner left edge`);
              if (cs.backgroundColor !== expected) out.push(`${label}: divider ${cs.backgroundColor}, expected ${expected}`);
              if (divider.getAttribute("aria-hidden") !== "true") out.push(`${label}: divider not aria-hidden`);
              sheet.destroy();
            }
          }
        }
      }
      document.documentElement.dir = "ltr";
      document.body.replaceChildren();
      return out;
    });
    for (const failure of result) failures.push(`${engine.name()} ${failure}`);
    await page.emulateMedia({ forcedColors: "active" });
    const forced = await page.evaluate(async () => {
      type Sheet = { element: HTMLElement; open: () => void; destroy: () => void };
      const api = (window as unknown as { sideSheetDivider: { createSideSheet(config: Record<string, unknown>): Sheet } }).sideSheetDivider;
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const out: string[] = [];
      document.documentElement.dir = "ltr";
      for (const position of ["start", "end"] as const) {
        document.body.replaceChildren();
        const sheet = api.createSideSheet({ variant: "standard", position, title: "Filters", content: "Body" });
        sheet.open();
        await frame();
        const container = sheet.element.querySelector<HTMLElement>(".mtrl-side-sheet__container")!;
        const divider = sheet.element.querySelector<HTMLElement>(".mtrl-side-sheet__divider")!;
        const swatch = document.createElement("span");
        swatch.style.forcedColorAdjust = "none";
        swatch.style.color = "CanvasText";
        document.body.append(swatch);
        const ink = getComputedStyle(swatch).color;
        swatch.remove();
        const d = getComputedStyle(divider);
        const c = getComputedStyle(container);
        if (!matchMedia("(forced-colors: active)").matches) out.push(`${position}: forced colors did not activate`);
        if (d.backgroundColor !== ink) out.push(`${position}: divider ${d.backgroundColor}, expected CanvasText ${ink}`);
        if (d.backgroundColor === c.backgroundColor) out.push(`${position}: divider matches the container (${d.backgroundColor})`);
        sheet.destroy();
      }
      document.body.replaceChildren();
      return out;
    });
    for (const failure of forced) failures.push(`${engine.name()} forced-colors ${failure}`);
  } finally {
    await browser.close();
  }
  console.log(`${engine.name()}: side sheet divider checks completed`);
assert.deepEqual(failures, [], `Side sheet divider failures:\n${failures.join("\n")}`);
console.log("All side sheet divider checks passed across Chromium and WebKit.");
});
