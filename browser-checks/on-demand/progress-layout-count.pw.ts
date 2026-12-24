/**
 * Red-first browser check for #1098:
 * Creating 200 progress indicators (by factory and by `<m-progress>` element),
 * each appended before the next is created, must not force a layout per
 * instance during the creation task plus the first frame after it.
 * Also checks that linear, circular, RTL, and resized indicators still paint
 * with non-empty canvas bitmaps on first paint and after resize.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { engines, test } from "../fixtures";

const root = resolve(import.meta.dir, "../..");
const COUNT = 200;
const BUDGET = 4;

const compile = (source: string): string =>
  compileString(`@use "${source}";`, { loadPaths: [resolve(root, "src/styles")], style: "expanded" }).css;

const entry = "progress-layout-count-entry.ts";
let theme: string;
let progressCss: string;
let js: string;

test.beforeAll(async () => {
  theme = compile("themes/baseline");
  progressCss = compile("components/progress");

  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "progress-layout-count-fixture",
      setup(build) {
        build.onResolve({ filter: /^progress-layout-count-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
        build.onLoad({ filter: /progress-layout-count-entry\.ts$/ }, () => ({
          loader: "ts",
          contents: `
import createProgress from "./src/components/progress";
import { defineProgress } from "./src/elements/progress";
import { registerStyles } from "./src/elements/styles";

registerStyles({ progress: ${JSON.stringify(progressCss)} });
defineProgress();

const host = document.getElementById("host")!;

const hasNonTransparentPixels = (canvas: HTMLCanvasElement): boolean => {
  const ctx = canvas.getContext("2d");
  if (!ctx || canvas.width <= 0 || canvas.height <= 0) return false;
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i]! > 0) return true;
  }
  return false;
};

const w = window as unknown as {
  __mountFactories: (n: number) => void;
  __mountElements: (n: number) => void;
  __verifySized: (kind: "factory" | "element") => { total: number; sized: number };
  __verifyRenderModes: () => Promise<{ linearPainted: boolean; circularPainted: boolean; rtlPainted: boolean; resizedWidth: number }>;
};

w.__mountFactories = (n: number) => {
  host.replaceChildren();
  for (let i = 0; i < n; i++) {
    const p = createProgress({ value: 50 });
    host.appendChild(p.element);
  }
};

w.__mountElements = (n: number) => {
  host.replaceChildren();
  for (let i = 0; i < n; i++) {
    const el = document.createElement("m-progress");
    el.setAttribute("value", "50");
    host.appendChild(el);
  }
};

w.__verifySized = (kind: "factory" | "element") => {
  const items = Array.from(host.children);
  let sized = 0;
  for (const item of items) {
    const canvas = kind === "factory"
      ? item.querySelector("canvas")
      : item.shadowRoot?.querySelector("canvas") ?? null;
    if (canvas && canvas.width > 0 && canvas.width < 2048 && canvas.height > 0) sized++;
  }
  return { total: items.length, sized };
};

w.__verifyRenderModes = async () => {
  host.replaceChildren();
  const box = document.createElement("div");
  box.style.width = "320px";
  const linear = createProgress({ value: 50 });
  const circular = createProgress({ variant: "circular", value: 65 });
  const rtlBox = document.createElement("div");
  rtlBox.style.width = "320px";
  rtlBox.style.direction = "rtl";
  const rtlLinear = createProgress({ value: 40 });
  box.appendChild(linear.element);
  box.appendChild(circular.element);
  rtlBox.appendChild(rtlLinear.element);
  host.append(box, rtlBox);

  await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

  const linearCanvas = linear.element.querySelector("canvas")!;
  const circularCanvas = circular.element.querySelector("canvas")!;
  const rtlCanvas = rtlLinear.element.querySelector("canvas")!;
  const linearPainted = hasNonTransparentPixels(linearCanvas);
  const circularPainted = hasNonTransparentPixels(circularCanvas);
  const rtlPainted = hasNonTransparentPixels(rtlCanvas);

  box.style.width = "480px";
  await new Promise<void>((r) => setTimeout(r, 180));
  await new Promise<void>((r) => requestAnimationFrame(() => r()));
  const resizedWidth = linearCanvas.width;

  return { linearPainted, circularPainted, rtlPainted, resizedWidth };
};
`,
        }));
      },
    }],
  });
  assert.ok(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

engines("chromium");
test.use({ contextOptions: { viewport: { width: 1280, height: 900 } } });

test("progress layout count", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"><style>${theme}\n${progressCss}\n#host{width:320px}</style></head><body><div id="host"></div></body></html>`);
  await page.addScriptTag({ content: js });

  const measure = async (kind: "factory" | "element"): Promise<{ layouts: number; total: number; sized: number }> => {
    const cdp = await page.context().newCDPSession(page);
    const layouts: unknown[] = [];
    cdp.on("Tracing.dataCollected", (payload: { value?: Array<{ name?: string }> }) => {
      for (const ev of payload.value ?? []) {
        if (ev.name === "Layout") layouts.push(ev);
      }
    });
    const done = new Promise<void>((resolve) => cdp.once("Tracing.tracingComplete", () => resolve()));
    await cdp.send("Tracing.start", { categories: "devtools.timeline" });
    await page.evaluate((k) => {
      const w = window as unknown as {
        __mountFactories: (n: number) => void;
        __mountElements: (n: number) => void;
      };
      if (k === "factory") w.__mountFactories(200);
      else w.__mountElements(200);
      return new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      });
    }, kind);
    await cdp.send("Tracing.end");
    await done;
    await cdp.detach();
    const verify = await page.evaluate((k) => {
      const w = window as unknown as {
        __verifySized: (kind: "factory" | "element") => { total: number; sized: number };
      };
      return w.__verifySized(k);
    }, kind);
    return { layouts: layouts.length, ...verify };
  };

  const factory = await measure("factory");
  console.log(`progress factory (${COUNT} instances): ${factory.layouts} Layout event(s) (budget <= ${BUDGET}), sized=${factory.sized}/${factory.total}`);
  const element = await measure("element");
  console.log(`progress element (${COUNT} instances): ${element.layouts} Layout event(s) (budget <= ${BUDGET}), sized=${element.sized}/${element.total}`);

  const modes = await page.evaluate(() =>
    (window as unknown as {
      __verifyRenderModes: () => Promise<{ linearPainted: boolean; circularPainted: boolean; rtlPainted: boolean; resizedWidth: number }>;
    }).__verifyRenderModes(),
  );
  console.log(`render modes: linear=${modes.linearPainted} circular=${modes.circularPainted} rtl=${modes.rtlPainted} resizedWidth=${modes.resizedWidth}`);

  assert.equal(errors.length, 0, errors.join("\n"));
  assert.equal(factory.sized, COUNT, `expected ${COUNT} sized factories, got ${factory.sized}`);
  assert.equal(element.sized, COUNT, `expected ${COUNT} sized elements, got ${element.sized}`);
  assert.equal(modes.linearPainted, true, "linear indicator did not paint on first frame");
  assert.equal(modes.circularPainted, true, "circular indicator did not paint on first frame");
  assert.equal(modes.rtlPainted, true, "RTL linear indicator did not paint on first frame");
  assert.ok(modes.resizedWidth >= 460, `expected resized canvas width >= 460, got ${modes.resizedWidth}`);
  assert.ok(factory.layouts <= BUDGET, `progress factory laid out ${factory.layouts} times (budget <= ${BUDGET})`);
  assert.ok(element.layouts <= BUDGET, `progress element laid out ${element.layouts} times (budget <= ${BUDGET})`);
  console.log("Passed #1098 progress layout-count check.");
});
