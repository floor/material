/**
 * Slider with-overlap handle outline, in Chromium and WebKit: when a range
 * slider's two handles coincide, the painted thumb carries a 1px solid
 * outline in md.sys.color.on-primary (md.comp.slider.with-overlap.handle.outline.width
 * = 1dp and .color = md.sys.color.on-primary; https://m3.material.io/components/sliders/specs,
 * read 2026-12-15; values from the pinned catalogue, read 2026-12-06), and
 * the outline clears when the handles separate or the slider is standard.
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
import { createSlider } from ${JSON.stringify(resolve(root, "src/components/slider/index.ts"))};
window.sliderOverlap = { createSlider };
`;
let script: string;
test.beforeAll(async () => {
const build = await Bun.build({
  entrypoints: ["slider-overlap-entry.ts"], target: "browser", format: "iife",
  plugins: [{
    name: "slider-overlap",
    setup(plugin) {
      plugin.onResolve({ filter: /^slider-overlap-entry\.ts$/ }, () => ({ path: "slider-overlap-entry.ts", namespace: "slider-overlap" }));
      plugin.onLoad({ filter: /.*/, namespace: "slider-overlap" }, () => ({ contents: entry, loader: "ts" }));
    },
  }],
});
assert(build.success, String(build.logs));
script = await build.outputs[0]!.text();
});

test("slider overlap", async ({ launchBrowser, browserName }) => {
const engine = { name: () => browserName };
const failures: string[] = [];
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 480, height: 240 }, reducedMotion: "reduce" });
    await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body style="margin:0"></body></html>');
    await page.addStyleTag({ content: compile("main") });
    await page.addScriptTag({ content: script });
    const result = await page.evaluate(async () => {
      type Slider = {
        element: HTMLElement; setValue: (value: number) => Slider; setSecondValue: (value: number) => Slider; destroy: () => void;
      };
      const api = (window as unknown as { sliderOverlap: { createSlider(config: Record<string, unknown>): Slider } }).sliderOverlap;
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const out: string[] = [];
      for (const mode of ["light", "dark"] as const) {
        document.documentElement.dataset.themeMode = mode;
        for (const dir of ["ltr", "rtl"] as const) {
          document.documentElement.dir = dir;
          document.body.replaceChildren();
          const host = document.createElement("div");
          host.style.cssText = "width:320px;padding:24px";
          document.body.append(host);
          const swatch = document.createElement("span");
          swatch.style.color = "var(--mtrl-sys-color-on-primary)";
          document.body.append(swatch);
          const expected = getComputedStyle(swatch).color;
          swatch.remove();
          const slider = api.createSlider({ range: true, value: 76, secondValue: 76, ariaLabel: "Volume" });
          host.append(slider.element);
          await frame();
          const handles = Array.from(slider.element.querySelectorAll<HTMLElement>(".mtrl-slider__handle"));
          if (handles.length !== 2) { out.push(`${mode} ${dir}: ${handles.length} handles`); slider.destroy(); continue; }
          const [first, second] = handles as [HTMLElement, HTMLElement];
          const box = (el: HTMLElement) => el.getBoundingClientRect();
          const a = box(first), b = box(second);
          if (Math.abs(a.left - b.left) > 0.5 || Math.abs(a.width - b.width) > 0.5) out.push(`${mode} ${dir}: handles do not coincide (${a.left} vs ${b.left})`);
          const painted = getComputedStyle(first, "::before");
          const label = `${mode} ${dir}`;
          if (painted.outlineStyle !== "solid") out.push(`${label} overlap: outline-style ${painted.outlineStyle}, expected solid`);
          if (Math.abs(parseFloat(painted.outlineWidth) - 1) > 0.1) out.push(`${label} overlap: outline-width ${painted.outlineWidth}, expected 1px`);
          if (painted.outlineColor !== expected) out.push(`${label} overlap: outline-color ${painted.outlineColor}, expected ${expected}`);
          slider.setSecondValue(80);
          await frame();
          if (getComputedStyle(first, "::before").outlineStyle !== "none") out.push(`${label} separated: outline-style ${getComputedStyle(first, "::before").outlineStyle}, expected none`);
          slider.setSecondValue(76);
          await frame();
          if (getComputedStyle(first, "::before").outlineStyle !== "solid") out.push(`${label} re-overlap: outline-style ${getComputedStyle(first, "::before").outlineStyle}, expected solid`);
          slider.destroy();
          const single = api.createSlider({ value: 76, ariaLabel: "Volume" });
          host.append(single.element);
          await frame();
          const singleHandle = single.element.querySelector<HTMLElement>(".mtrl-slider__handle")!;
          if (getComputedStyle(singleHandle, "::before").outlineStyle !== "none") out.push(`${label} standard: outline-style ${getComputedStyle(singleHandle, "::before").outlineStyle}, expected none`);
          single.destroy();
        }
      }
      document.documentElement.dir = "ltr";
      document.body.replaceChildren();
      return out;
    });
    for (const failure of result) failures.push(`${engine.name()} ${failure}`);
  } finally {
    await browser.close();
  }
  console.log(`${engine.name()}: slider overlap checks completed`);
assert.deepEqual(failures, [], `Slider overlap failures:\n${failures.join("\n")}`);
console.log("All slider overlap outline checks passed across Chromium and WebKit.");
});
