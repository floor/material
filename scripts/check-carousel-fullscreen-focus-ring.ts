#!/usr/bin/env bun
/**
 * Carousel full-screen focus ring, custom slides and custom content (#1613, #1697).
 *
 * In Chromium and WebKit, LTR and RTL:
 * 1. a focused full-screen item keeps its outward :focus-visible ring at rest,
 *    and the ring paints in the gap between the two slides mid-scroll, where the
 *    item's own clip would take it (#1613);
 * 2. a 720x320 horizontal multi-browse strip of custom slides keeps its 40px
 *    small item, the author's node a direct child of the item, and its edge
 *    button hit-testable (#1697 round 1);
 * 3. a full-screen item whose direct custom content is a 640x480 image with
 *    `height: 100%` keeps the image's height on every frame of the 450 ms after
 *    a wheel: the item box never shrinks to the visible keyline (#1697 round 2).
 *
 *   bun run scripts/check-carousel-fullscreen-focus-ring.ts
 *
 * Material source: https://m3.material.io/components/carousel/specs (3dp
 * secondary outer focus indicator, 2dp outside the visible item), read 2026-12-14.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Browser, type BrowserContext, type Page } from "playwright";
import { compileString, Logger } from "sass";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;
const css = [compile("themes/baseline"), compile("base/reset"), compile("components/carousel")].join("\n");

const entry = "carousel-fullscreen-focus-ring-entry.ts";
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "carousel-fullscreen-focus-ring",
    setup(build) {
      build.onResolve({ filter: /^carousel-fullscreen-focus-ring-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
      build.onLoad({ filter: /carousel-fullscreen-focus-ring-entry\.ts$/ }, () => ({
        loader: "ts",
        contents: `import { createCarousel } from "./src/components/carousel";\nReflect.set(globalThis, "createCarousel", createCarousel);`,
      }));
    },
  }],
});
assert.ok(bundle.success, String(bundle.logs));
const client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");

const solid = (color: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="${color}"/></svg>`;

const page = (direction: string, host: string): string =>
  `<!doctype html><html data-theme="baseline" dir="${direction}"><head><style>${css}
body { margin: 0; background: #f0f0f0; padding: 16px; }
#host { ${host}; background: #f0f0f0; }</style></head><body>
<button id="before" type="button" style="position:fixed;top:0;left:0;width:1px;height:1px;opacity:0">b</button>
<div id="host"></div><script>${client}</script></body></html>`;

const failures: string[] = [];

/** Counts the ring's pixels in the gap between the red slide and the blue one, down the centre column. */
const ringInGap = async (p: Page, png: Buffer): Promise<{ gap: number; ring: number }> => {
  const b64 = png.toString("base64");
  return p.evaluate(async ({ b64 }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const host = document.getElementById("host")!.getBoundingClientRect();
    const x = Math.round(host.left + host.width / 2);
    const red = (d: Uint8ClampedArray): boolean => d[0]! > 160 && d[1]! < 80 && d[2]! < 80;
    const blue = (d: Uint8ClampedArray): boolean => d[2]! > 160 && d[0]! < 80 && d[1]! < 130;
    let redEnd = -1;
    let blueStart = -1;
    for (let y = Math.ceil(host.top) + 2; y < host.bottom - 2; y++) {
      const d = ctx.getImageData(x, y, 1, 1).data;
      if (red(d)) redEnd = y;
      if (blueStart < 0 && blue(d) && redEnd >= 0) blueStart = y;
    }
    let ring = 0;
    if (redEnd >= 0 && blueStart > redEnd) {
      for (let y = redEnd + 1; y < blueStart; y++) {
        const d = ctx.getImageData(x, y, 1, 1).data;
        if (Math.abs(d[0]! - 98) <= 25 && Math.abs(d[1]! - 91) <= 25 && Math.abs(d[2]! - 113) <= 25) ring++;
      }
    }
    return { gap: blueStart > redEnd ? blueStart - redEnd - 1 : 0, ring };
  }, { b64 });
};

type Created = { element: HTMLElement };

const checks: Record<string, (p: Page, engine: string, dir: string) => Promise<void>> = {};

/** 1. The outward ring at rest, and in the mid-scroll gap between two slides. */
checks.ring = async (p, engine, dir) => {
  const tag = `${engine} full-screen(ring) ${dir}`;
  const images = ["#c81e1e", "#1e5ac8", "#1ec85a"].map((c) => `data:image/svg+xml,${encodeURIComponent(solid(c))}`);
  await p.setContent(page(dir, "width: 420px; height: 600px"));
  await p.evaluate((images) => {
    const slides = images.map((image) => ({ image }));
    const c = (Reflect.get(globalThis, "createCarousel") as (config: Record<string, unknown>) => Created)(
      { variant: "full-screen", slides },
    );
    document.getElementById("host")!.append(c.element);
  }, images);
  await p.waitForTimeout(150);

  // The focus tells of the keyboard: Tab reaches the item, and :focus-visible with it.
  await p.locator("#before").focus();
  await p.keyboard.press("Tab");
  await p.waitForTimeout(80);
  const focusOf = () => p.evaluate(() =>
    document.activeElement === document.querySelector('.mtrl-carousel__item[data-index="0"]'));
  if (!(await focusOf())) {
    await p.keyboard.press("Tab");
    await p.waitForTimeout(80);
  }
  const rest = await p.evaluate(() => {
    const item = document.querySelector<HTMLElement>('.mtrl-carousel__item[data-index="0"]')!;
    const style = getComputedStyle(item);
    return {
      focused: document.activeElement === item,
      focusVisible: item.matches(":focus-visible"),
      outline: `${style.outlineWidth} ${style.outlineStyle} ${style.outlineOffset}`,
    };
  });
  if (!rest.focused || !rest.focusVisible || rest.outline !== "3px solid 2px") {
    failures.push(`${tag}: outward ring missing at rest (${JSON.stringify(rest)})`);
  }

  // Wheel mid-way; the ring is sampled while the item's own clip is cutting it.
  const box = (await p.locator(".mtrl-carousel__scroller").boundingBox())!;
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.wheel(0, 220);
  const samples: Array<{ gap: number; ring: number }> = [];
  for (let i = 0; i < 6; i++) {
    await p.waitForTimeout(40);
    samples.push(await ringInGap(p, await p.screenshot()));
  }
  const hit = samples.find((s) => s.gap >= 4 && s.ring >= 2);
  console.log(`${tag}: ${samples.map((s) => `gap=${s.gap} ring=${s.ring}`).join(" | ")}`);
  if (!hit) {
    failures.push(`${tag}: outward ring not painted in the mid-scroll gap (${JSON.stringify(samples)})`);
  }
};

/** 2. The 40px horizontal item keeps its custom node a direct child and its button hittable. */
checks.button = async (p, engine, dir) => {
  const tag = `${engine} multi-browse(custom 40px) ${dir}`;
  await p.setContent(page(dir, "width: 720px; height: 320px"));
  await p.evaluate(() => {
    const slides = Array.from({ length: 9 }, (_, i) => {
      const card = document.createElement("div");
      card.className = "card";
      card.style.cssText = "position: relative; width: 100%; height: 100%";
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = String(i);
      button.style.cssText = "position: absolute; inset-inline-start: 6px; top: 45%; width: 30px; height: 24px; padding: 0; border: 0";
      card.append(button);
      return { content: card };
    });
    const c = (Reflect.get(globalThis, "createCarousel") as (config: Record<string, unknown>) => Created)(
      { variant: "multi-browse", slides },
    );
    document.getElementById("host")!.append(c.element);
  });
  await p.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  const res = await p.evaluate(() => {
    const item = document.querySelector<HTMLElement>('.mtrl-carousel__item[data-index="3"]')!;
    const card = item.querySelector<HTMLElement>(".card")!;
    const button = card.querySelector<HTMLButtonElement>("button")!;
    const i = item.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    return {
      itemW: i.width,
      cardW: c.width,
      direct: item.querySelector(":scope > .card") === card,
      hit: document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2) === button,
    };
  });
  console.log(`${tag}: itemW=${res.itemW.toFixed(1)} cardW=${res.cardW.toFixed(1)} direct=${res.direct} hit=${res.hit}`);
  if (Math.abs(res.itemW - 40) > 0.5) failures.push(`${tag}: small item is ${res.itemW.toFixed(2)}px wide, expected 40px`);
  if (Math.abs(res.cardW - res.itemW) > 0.5) failures.push(`${tag}: custom card is ${res.cardW.toFixed(2)}px wide, item is ${res.itemW.toFixed(2)}px`);
  if (!res.direct) failures.push(`${tag}: the custom node is not a direct child of the item`);
  if (!res.hit) failures.push(`${tag}: the edge button's centre is not what the pointer meets`);
};

/** 3. A 640x480 image with height:100% keeps its height through the whole wheel motion. */
checks.content = async (p, engine, dir) => {
  const tag = `${engine} full-screen(custom height 100%) ${dir}`;
  const image = `data:image/svg+xml,${encodeURIComponent(solid("#c81e1e"))}`;
  await p.setContent(page(dir, "width: 420px; height: 600px"));
  await p.evaluate((src) => {
    const root = document.getElementById("host")!;
    const photo = new Image();
    photo.src = src;
    photo.style.cssText = "display: block; width: 100%; height: 100%; object-fit: cover";
    const c = (Reflect.get(globalThis, "createCarousel") as (config: Record<string, unknown>) => Created)({
      variant: "full-screen",
      slides: [{ content: photo }, { image: src }, { image: src }, { image: src }],
    });
    root.append(c.element);
    const seen: number[] = [];
    Reflect.set(globalThis, "heights", seen);
    const read = (): void => {
      const photoRect = photo.getBoundingClientRect();
      const hostRect = root.getBoundingClientRect();
      if (photoRect.bottom > hostRect.top + 1 && photoRect.height > 1) seen.push(photoRect.height);
      requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  }, image);
  await p.waitForTimeout(200);
  const box = (await p.locator(".mtrl-carousel__scroller").boundingBox())!;
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.wheel(0, 220);
  await p.waitForTimeout(450);
  const heights = await p.evaluate(() => Reflect.get(globalThis, "heights") as number[]);
  const rest = heights[0] ?? 0;
  const min = Math.min(...heights);
  console.log(`${tag}: rest=${rest.toFixed(2)} min=${min.toFixed(2)} frames=${heights.length}`);
  if (heights.length < 5) failures.push(`${tag}: only ${heights.length} frames sampled`);
  if (Math.abs(rest - 600) > 1) failures.push(`${tag}: the image is ${rest.toFixed(2)}px high at rest, expected 600px`);
  if (min < rest - 1) failures.push(`${tag}: the image shrank to ${min.toFixed(2)}px during the motion; rest is ${rest.toFixed(2)}px`);
};

const run = async (engine: "chromium" | "webkit"): Promise<void> => {
  let browser: Browser | undefined;
  const context: BrowserContext = engine === "chromium"
    ? await launchChromium({ headless: true, viewport: { width: 1100, height: 650 }, deviceScaleFactor: 1 })
    : await (browser = await webkit.launch({ headless: true })).newContext({ viewport: { width: 1100, height: 650 }, deviceScaleFactor: 1 });
  try {
    const p = await context.newPage();
    try {
      for (const dir of ["ltr", "rtl"] as const) {
        for (const name of ["ring", "button", "content"]) {
          await checks[name]!(p, engine, dir);
        }
      }
    } finally {
      await p.close();
    }
  } finally {
    await context.close();
    await browser?.close();
  }
};

await run("chromium");
await run("webkit");

if (failures.length > 0) {
  for (const failure of failures) console.error("FAIL:", failure);
  process.exit(1);
}
console.log("Carousel full-screen focus ring, custom 40px item and custom content checks passed in chromium and webkit.");
