/**
 * Slider with-overlap handle outline, in Chromium, Firefox and WebKit: when a range
 * slider's two handles coincide, the painted thumb carries a 1px solid
 * outline in md.sys.color.on-primary (md.comp.slider.with-overlap.handle.outline.width
 * = 1dp and .color = md.sys.color.on-primary; https://m3.material.io/components/sliders/specs,
 * read 2026-12-15; values from the pinned catalogue, read 2026-12-06), and
 * the outline clears when the handles separate or the slider is standard.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { compile as compileSvelte } from "svelte/compiler";

import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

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
console.log("All slider overlap outline checks passed.");
});

// #2306. Moving the lower end past the old upper end must not leave the
// handles clamped to the old range. Each sequence uses a single mounted host.
test("range slider adapters update both ends together", async ({ context }) => {
  const bundle = await Bun.build({
    entrypoints: ["scripts/fixtures/slider-range-adapters.ts"], target: "browser", format: "iife",
    plugins: [{ name: "slider-svelte", setup(build) {
      build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => ({
        contents: compileSvelte(await Bun.file(path).text(), { filename: path, generate: "client" }).js.code,
        loader: "js",
      }));
    } }],
  });
  assert.ok(bundle.success, String(bundle.logs));
  const content = await bundle.outputs[0]!.text();
  const failures: string[] = [];
  for (const adapter of ["react", "vue", "solid", "svelte"]) {
    for (const dir of ["ltr", "rtl"]) {
      const page = await context.newPage();
      await page.setContent(`<html dir="${dir}"><body><main></main></body></html>`);
      await page.addScriptTag({ content });
      const result = await page.evaluate(async (adapter) => {
        type Props = { value?: number; secondValue?: number; min?: number; max?: number; step?: number };
        const { mountSlider } = window as unknown as {
          mountSlider: (adapter: string, initial: Props) => (next: Props) => void;
        };
        const events: string[] = [];
        for (const type of ["input", "change"]) document.addEventListener(type, () => events.push(type), true);
        const defaults = { range: true, min: 0, max: 100, step: 1 };
        const update = mountSlider(adapter, { ...defaults, value: 10, secondValue: 20 });
        const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await frame();
        const slider = document.querySelector<HTMLElement & { value: number; secondValue: number }>("m-slider")!;
        const errors: string[] = [];
        const check = (name: string, low: number, high: number) => {
          if (slider !== document.querySelector("m-slider")) errors.push(name + ": host replaced");
          if (slider.value !== low || slider.secondValue !== high) {
            errors.push(`${name}: got [${slider.value}, ${slider.secondValue}], expected [${low}, ${high}]`);
          }
        };
        const move = async (name: string, props: Props, low = props.value!, high = props.secondValue!) => {
          update({ ...defaults, ...props });
          await frame();
          check(name, low, high);
        };
        check("initial", 10, 20);
        await move("up", { value: 30, secondValue: 40 });
        await move("down", { value: 10, secondValue: 20 });
        await move("reverse prop order", { secondValue: 40, value: 30 });
        await move("overlap", { value: 35, secondValue: 45 });
        await move("equal", { value: 60, secondValue: 60 });
        await move("higher max", { value: 110, secondValue: 130, max: 150 });
        await move("lower min", { value: -30, secondValue: -10, min: -50 });
        await move("narrow", { value: 10, secondValue: 20, min: 10, max: 20, step: 5 });
        await move("remove bounds", { value: 3, secondValue: 42, min: undefined, max: undefined });
        await move("reset", { value: 10, secondValue: 20 });
        await move("lower only", { value: 30 }, 20, 20);
        await move("upper only", { secondValue: 5 }, 20, 20);
        if (events.length) errors.push("unexpected events " + events.join(", "));
        return errors;
      }, adapter);
      failures.push(...result.map(error => `${adapter} ${dir} ${error}`));
      await page.close();
    }
  }
  assert.deepEqual(failures, []);
});
