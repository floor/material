#!/usr/bin/env bun
/**
 * Connected button-group pressed corners, held with a pointer.
 * https://m3.material.io/components/button-groups/specs (2026-11-29):
 * the pressed inner corner is 4dp at xs, s and m, 12dp at l and 16dp at xl.
 * The resting inner corners are 8/8/8/16/20 (XS token ruling, 2026-12-06).
 *
 * The grid reads the settled shape. One xl press is also sampled through the
 * real spring, and the radius must stay above zero the whole way.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";

import { firefox, webkit, type Page } from "playwright";
import { compileString } from "sass";

import { launchChromium } from "./browser-profile";

const repoRoot = resolve(import.meta.dir, "..");
const styles = resolve(repoRoot, "src/styles");
const sheet = (source: string) => compileString(source, { loadPaths: [styles], style: "expanded" }).css;
const ripple = sheet(`@use "utilities/ripple";`);
const documentCss = ripple + sheet(`@use "themes/baseline"; @use "base/reset"; @use "components/button"; @use "components/icon-button"; @use "components/button-group";`);
const shadow = {
  progress: sheet(`@use "components/progress";`),
  button: ripple + sheet(`@use "components/button";`),
  "icon-button": sheet(`@use "components/icon-button";`),
  "button-group": sheet(`@use "components/button-group";`),
};

const bundle = await Bun.build({
  entrypoints: ["button-group-pressed-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^button-group-pressed-entry\.ts$/ }, () => ({ path: "button-group-pressed-entry.ts", namespace: "button-group-pressed" }));
      build.onLoad({ filter: /.*/, namespace: "button-group-pressed" }, () => ({
        contents: `import { createButtonGroup } from ${JSON.stringify(resolve(repoRoot, "src/components/button-group/index.ts"))};
import { defineButtonGroup } from ${JSON.stringify(resolve(repoRoot, "src/elements/button-group.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))};
window.createButtonGroup = createButtonGroup;
window.defineButtonGroup = defineButtonGroup;
window.registerStyles = registerStyles;`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const SIZES = ["xs", "s", "m", "l", "xl"] as const;
type Size = (typeof SIZES)[number];
const PRESSED: Record<Size, number> = { xs: 4, s: 4, m: 4, l: 12, xl: 16 };
const INNER: Record<Size, number> = { xs: 8, s: 8, m: 8, l: 16, xl: 20 };

type Radii = { tl: number; tr: number; br: number; bl: number };
type Reading = Radii & { height: number };

const captureDir = process.env.BUTTON_GROUP_CORNER_CAPTURE;
const mismatches: string[] = [];
const near = (actual: number, expected: number, label: string) => {
  if (!Number.isFinite(actual) || Math.abs(actual - expected) >= 0.75) mismatches.push(`${label}: ${actual}px, expected ${expected}px`);
};

const run = async (page: Page, engine: string) => {
  mismatches.length = 0;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent(`<!doctype html><html lang="en" data-theme="baseline" data-theme-mode="light"><head><meta charset="utf-8"></head><body style="margin:0"></body></html>`);
  await page.addStyleTag({ content: documentCss });
  await page.addStyleTag({ content: ".instant .mtrl-button,.instant .mtrl-icon-button{transition-duration:0s !important}" });
  await page.addScriptTag({ content: `${js}\nwindow.registerStyles(${JSON.stringify(shadow)});\nwindow.defineButtonGroup();` });

  const read = (selector: string) => page.locator(selector).evaluate((el) => {
    const style = getComputedStyle(el);
    const px = (value: string) => Number.parseFloat(value);
    return {
      tl: px(style.borderTopLeftRadius), tr: px(style.borderTopRightRadius),
      br: px(style.borderBottomRightRadius), bl: px(style.borderBottomLeftRadius),
      height: el.getBoundingClientRect().height,
    };
  });

  const hold = async (selector: string, wait: number) => {
    const box = await page.locator(selector).boundingBox();
    assert.ok(box, `${engine}: no box for ${selector}`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(wait);
    const value = await read(selector);
    await page.mouse.up();
    return value;
  };

  const place = async (options: {
    route: "factory" | "element";
    size: Size;
    shape: "round" | "square";
    dir: "ltr" | "rtl";
    density: number;
    selected: boolean;
    orientation?: "horizontal" | "vertical";
    icon?: boolean;
  }) => {
    await page.evaluate((options) => {
      document.documentElement.dir = options.dir;
      const host = document.createElement("div");
      host.id = "case";
      host.className = "instant";
      host.style.setProperty("--mtrl-density", String(options.density));
      document.body.replaceChildren(host);
      if (options.route === "factory") {
        const create = (window as unknown as { createButtonGroup: (config: Record<string, unknown>) => { element: HTMLElement } }).createButtonGroup;
        const buttons = options.icon
          ? [0, 1, 2].map((index) => ({ icon: "<svg></svg>", ariaLabel: `B${index}`, value: `b${index}`, ...(options.selected && index === 1 ? { selected: true } : {}) }))
          : [0, 1, 2].map((index) => ({ text: `B${index}`, value: `b${index}`, ...(options.selected && index === 1 ? { selected: true } : {}) }));
        host.append(create({
          kind: "connected", size: options.size, shape: options.shape,
          orientation: options.orientation ?? "horizontal",
          ...(options.selected ? { selection: "single" } : {}),
          buttons,
        }).element);
      } else {
        const group = document.createElement("m-button-group");
        group.setAttribute("kind", "connected");
        group.setAttribute("size", options.size);
        group.setAttribute("shape", options.shape);
        group.setAttribute("orientation", options.orientation ?? "horizontal");
        if (options.selected) group.setAttribute("selection", "single");
        for (const index of [0, 1, 2]) {
          const item = document.createElement("m-button-group-item");
          item.setAttribute("value", `b${index}`);
          item.textContent = `B${index}`;
          if (options.selected && index === 1) item.setAttribute("selected", "");
          group.append(item);
        }
        host.append(group);
        const style = document.createElement("style");
        style.textContent = ".mtrl-button,.mtrl-icon-button{transition-duration:0s !important}";
        group.shadowRoot?.append(style);
      }
    }, options);
    const root = options.route === "factory" ? "#case .mtrl-button-group" : "#case m-button-group";
    const item = options.icon ? ".mtrl-icon-button" : ".mtrl-button";
    await page.waitForFunction((selector) => {
      const group = document.querySelector(selector);
      const button = group?.querySelector(".mtrl-button, .mtrl-icon-button") ?? group?.shadowRoot?.querySelector(".mtrl-button, .mtrl-icon-button");
      return !!button && button.getBoundingClientRect().width > 0;
    }, root);
    const button = (nth: number) => `#case ${item}:nth-of-type(${nth})`;
    return { first: button(1), middle: button(2), last: button(3) };
  };

  const expectPressed = (where: string, size: Size, shape: "round" | "square", selected: boolean, position: "first" | "middle" | "last", resting: Reading, pressed: Reading) => {
    const target = PRESSED[size];
    const inner = INNER[size];
    const outer = resting.height / 2;
    const corners = (value: Reading) => [value.tl, value.tr, value.br, value.bl];
    if (position === "middle") {
      for (const radius of corners(resting)) near(radius, selected ? outer : inner, `${where} resting`);
    } else {
      const innerPair = position === "first" ? [resting.tr, resting.br] : [resting.tl, resting.bl];
      const outerPair = position === "first" ? [resting.tl, resting.bl] : [resting.tr, resting.br];
      const restOuter = shape === "round" ? outer : size === "xs" ? 4 : inner;
      for (const radius of innerPair) near(radius, inner, `${where} resting inner`);
      for (const radius of outerPair) near(radius, restOuter, `${where} resting outer`);
    }
    if (shape === "square" || position === "middle") {
      for (const radius of corners(pressed)) near(radius, target, `${where} pressed`);
      return;
    }
    const innerPair = position === "first" ? [pressed.tr, pressed.br] : [pressed.tl, pressed.bl];
    const outerPair = position === "first" ? [pressed.tl, pressed.bl] : [pressed.tr, pressed.br];
    for (const radius of innerPair) near(radius, target, `${where} pressed inner`);
    for (const radius of outerPair) near(radius, outer, `${where} pressed outer`);
  };

  const cases: Array<Parameters<typeof place>[0]> = [];
  for (const size of SIZES) {
    for (const shape of ["round", "square"] as const) {
      for (const dir of ["ltr", "rtl"] as const) {
        for (const density of [0, -3]) {
          for (const selected of [false, true]) {
            cases.push({ route: "factory", size, shape, dir, density, selected });
          }
        }
      }
    }
  }
  for (const size of SIZES) cases.push({ route: "element", size, shape: "round", dir: "ltr", density: 0, selected: false });
  for (const shape of ["round", "square"] as const) {
    cases.push({ route: "element", size: "xs", shape, dir: "ltr", density: 0, selected: true });
  }
  cases.push({ route: "element", size: "xs", shape: "square", dir: "ltr", density: 0, selected: false });
  cases.push({ route: "element", size: "xl", shape: "round", dir: "rtl", density: 0, selected: false });
  cases.push({ route: "element", size: "xl", shape: "round", dir: "ltr", density: -3, selected: false });
  cases.push({ route: "element", size: "xl", shape: "square", dir: "ltr", density: 0, selected: true });

  const pressedMiddle: string[] = [];
  for (const options of cases) {
    const selectors = await place(options);
    const resting = {
      first: await read(selectors.first),
      middle: await read(selectors.middle),
      last: await read(selectors.last),
    };
    if (options.route === "factory" && options.size === "xs" && options.dir === "ltr" && options.density === 0 && !options.selected) {
      console.log(`${engine} xs ${options.shape} rest: inner=${resting.middle.tl}px, outer=${resting.first.tl}px`);
      if (captureDir) {
        await page.locator("#case .mtrl-button-group").screenshot({ path: resolve(captureDir, `${engine}-${options.shape}.png`) });
      }
    }
    for (const position of ["first", "middle", "last"] as const) {
      const pressed = await hold(selectors[position], 30);
      if (options.route === "factory" && options.shape === "round" && options.dir === "ltr" && options.density === 0 && !options.selected && position === "middle") {
        pressedMiddle.push(`${options.size}=${pressed.tl}`);
      }
      const where = `${engine} ${options.route} ${options.size} ${options.shape} ${options.dir} density ${options.density}${options.selected ? " selected" : ""} ${position}`;
      expectPressed(where, options.size, options.shape, options.selected, position, resting[position], pressed);
    }
  }
  console.log(`${engine} factory round ltr density 0 middle pressed: ${pressedMiddle.join(" ")}`);

  const vertical = await place({ route: "factory", size: "xl", shape: "round", dir: "ltr", density: 0, selected: false, orientation: "vertical" });
  const verticalPressed = await hold(vertical.middle, 30);
  for (const radius of [verticalPressed.tl, verticalPressed.tr, verticalPressed.br, verticalPressed.bl]) {
    near(radius, PRESSED.xl, `${engine} vertical xl middle pressed`);
  }

  const icons = await place({ route: "factory", size: "l", shape: "round", dir: "ltr", density: 0, selected: false, icon: true });
  const iconPressed = await hold(icons.middle, 30);
  for (const radius of [iconPressed.tl, iconPressed.tr, iconPressed.br, iconPressed.bl]) {
    near(radius, PRESSED.l, `${engine} icon button in an l group pressed`);
  }

  await page.evaluate(() => document.getElementById("case")?.classList.remove("instant"));
  const springSelectors = await place({ route: "factory", size: "xl", shape: "round", dir: "ltr", density: 0, selected: true });
  await page.evaluate(() => document.getElementById("case")?.classList.remove("instant"));
  const box = await page.locator(springSelectors.middle).boundingBox();
  assert.ok(box, `${engine}: no spring target`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const samples = page.evaluate(() => new Promise<number[]>((resolve) => {
    const values: number[] = [];
    const started = performance.now();
    const tick = () => {
      const el = document.querySelector("#case .mtrl-button:nth-child(2)");
      if (el) values.push(Number.parseFloat(getComputedStyle(el).borderTopLeftRadius));
      if (performance.now() - started < 700) requestAnimationFrame(tick);
      else resolve(values);
    };
    requestAnimationFrame(tick);
  }));
  await page.mouse.down();
  const frames = await samples;
  await page.mouse.up();
  const lowest = Math.min(...frames);
  if (!(lowest > 0)) mismatches.push(`${engine}: the xl press drove a corner to ${lowest}px`);
  const settled = frames.at(-1)!;
  near(settled, PRESSED.xl, `${engine} xl selected press after the spring`);
  assert.deepEqual(errors, [], `${engine}: ${errors.join("\n")}`);
  if (mismatches.length) assert.fail(`${engine} ${mismatches.length} mismatch(es):\n${mismatches.join("\n")}`);
  console.log(`${engine}: pressed corners 4/4/4/12/16, spring stayed above zero (lowest ${lowest.toFixed(2)}px)`);
};

const pageOptions = { viewport: { width: 1400, height: 900 }, reducedMotion: "no-preference" as const };

const reports: string[] = [];
const chromiumContext = await launchChromium({ headless: true, ...pageOptions });
try {
  const page = await chromiumContext.newPage();
  try { await run(page, "chromium"); } catch (error) { reports.push(error instanceof Error ? error.message : String(error)); }
  await page.close();
} finally {
  await chromiumContext.close();
}

const engines = process.argv.includes("--firefox") ? { webkit, firefox } : { webkit };
for (const [engine, browserType] of Object.entries(engines)) {
  const browser = await browserType.launch({ headless: true });
  try {
    const page = await browser.newPage(pageOptions);
    try { await run(page, engine); } catch (error) { reports.push(error instanceof Error ? error.message : String(error)); }
    await page.close();
  } finally {
    await browser.close();
  }
}
if (reports.length) assert.fail(reports.join("\n\n"));

console.log("Connected button groups use the pressed corner of their size.");
