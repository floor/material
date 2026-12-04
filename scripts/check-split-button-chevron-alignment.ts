#!/usr/bin/env bun
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { firefox, webkit } from "playwright";
import * as sass from "sass";
import type * as Material from "../src";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const compile = (entry: string) => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
const measureLayer = ".mtrl-button, .mtrl-button::before, .mtrl-ripple-wave { transition: none !important; }";
const styles = {
  button: compile("components/button") + measureLayer,
  ripple: compile("utilities/ripple") + measureLayer,
  ...Object.fromEntries(["progress", "menu", "split-button"]
    .map(name => [name, compile("components/" + name)])),
};
const entry = [
  'import { createSplitButton } from ' + JSON.stringify(resolve(root, "src/index.ts")) + ';',
  'import { defineSplitButton, registerStyles } from ' + JSON.stringify(resolve(root, "src/elements/index.ts")) + ';',
  'registerStyles(' + JSON.stringify(styles) + ');',
  'defineSplitButton();',
  'window.splitButtonAlignment = createSplitButton;',
].join("\n");
const fixture = "split-button-alignment-entry.ts";
const build = await Bun.build({
  entrypoints: [fixture],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "split-button-alignment",
    setup(plugin) {
      plugin.onResolve({ filter: /^split-button-alignment-entry\.ts$/ }, () => ({ path: resolve(root, fixture) }));
      plugin.onLoad({ filter: /split-button-alignment-entry\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
    },
  }],
});
assert(build.success, String(build.logs));

// Material 3, Split buttons, Measurements: menu icon offset when unselected.
const offsets = { xs: -1, s: -1, m: -2, l: -3, xl: -6 } as const;
const restRadii = { xs: "4px", s: "4px", m: "4px", l: "8px", xl: "12px" } as const;
const activeRadii = { xs: "8px", s: "12px", m: "12px", l: "20px", xl: "20px" } as const;
type Size = keyof typeof offsets;
const inputs = (Object.keys(offsets) as Size[]).flatMap(size =>
  (["ltr", "rtl"] as const).flatMap(direction =>
    (["factory", "element"] as const).flatMap(form =>
      [false, true].map(center => ({ size, direction, form, center })),
    ),
  ),
);

const engine = process.argv.includes("--webkit") ? "webkit" : process.argv.includes("--firefox") ? "firefox" : "chromium";
const options = { reducedMotion: "reduce" as const };
const browser = engine === "chromium" ? undefined : await (engine === "webkit" ? webkit : firefox).launch({ headless: true });
const context = browser
  ? await browser.newContext(options)
  : await launchChromium({ headless: true, ...options });
try {
  const page = await context.newPage();
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body></body></html>');
  await page.addStyleTag({ content: compile("main") + measureLayer });
  await page.addScriptTag({ content: await build.outputs[0]!.text() });
  const rows = [];
  const trailing = page.locator(".mtrl-split-button__trailing");
  const leading = page.locator(".mtrl-split-button__leading");
  const readTrailing = () => trailing.evaluate(element => ({
    image: getComputedStyle(element).backgroundImage,
    layer: getComputedStyle(element, "::before").opacity,
    ripple: Array.from(element.querySelectorAll(".mtrl-ripple-wave.active"), wave => getComputedStyle(wave).opacity),
  }));
  for (const input of inputs) {
    await page.mouse.move(900, 650);
    const measured = await page.evaluate(({ size, direction, form, center }) => {
      const create = (window as Window & {
        splitButtonAlignment?: typeof Material.createSplitButton;
      }).splitButtonAlignment!;
      document.documentElement.dir = direction;
      document.body.replaceChildren();

      let trailing: HTMLButtonElement;
      let leading: HTMLButtonElement;
      if (form === "factory") {
        const options = { text: "Save", size, ...(center ? { chevronAlignment: "center" as const } : {}) };
        const split = create(options);
        document.body.append(split.element);
        trailing = split.trailingElement;
        leading = split.leadingElement;
      } else {
        const host = document.createElement("m-split-button");
        host.setAttribute("label", "Save");
        host.setAttribute("size", size);
        if (center) host.setAttribute("chevron-alignment", "center");
        document.body.append(host);
        trailing = host.shadowRoot!.querySelector<HTMLButtonElement>(".mtrl-split-button__trailing")!;
        leading = host.shadowRoot!.querySelector<HTMLButtonElement>(".mtrl-split-button__leading")!;
      }
      const glyph = trailing.querySelector(".mtrl-split-button__chevron")!;
      const centerOffset = () => {
        const button = trailing.getBoundingClientRect();
        const icon = glyph.getBoundingClientRect();
        return {
          x: icon.left + icon.width / 2 - (button.left + button.width / 2),
          y: icon.top + icon.height / 2 - (button.top + button.height / 2),
        };
      };
      const layer = (element: HTMLElement) => getComputedStyle(element, "::before").opacity;
      const closed = centerOffset();
      const resting = {
        corners: [getComputedStyle(leading).borderStartEndRadius, getComputedStyle(trailing).borderStartStartRadius],
        layer: layer(trailing),
        image: getComputedStyle(trailing).backgroundImage,
        fill: getComputedStyle(trailing).backgroundColor,
      };
      trailing.click();
      const selected = { leading: getComputedStyle(leading).backgroundImage, fill: getComputedStyle(trailing).backgroundColor };
      return { closed, resting, selected, open: centerOffset(), expanded: trailing.getAttribute("aria-expanded") };
    }, input);
    const rest = await readTrailing();
    await trailing.hover();
    const hover = await readTrailing();
    await page.mouse.down();
    await trailing.locator(".mtrl-ripple-wave.active").waitFor({ state: "attached" });
    const press = await readTrailing();
    await page.mouse.move(900, 650);
    await page.mouse.up();
    await leading.focus();
    await page.keyboard.press("Tab");
    const focus = await readTrailing();
    assert(await trailing.evaluate(element => element.matches(":focus-visible")), "selected trailing button is keyboard focused");
    await leading.hover();
    const hoverCorner = await leading.evaluate(element => getComputedStyle(element).borderStartEndRadius);
    await page.mouse.down();
    const pressCorner = await leading.evaluate(element => getComputedStyle(element).borderStartEndRadius);
    await page.mouse.up();
    rows.push({ ...input, ...measured, rest, hover, press, focus, hoverCorner, pressCorner });
    console.log(engine, JSON.stringify(rows.at(-1)));
  }

  const gradientAlpha = (image: string): number =>
    Number(image.match(/(?:\/\s*([.\d]+)|rgba\([^)]*,\s*([.\d]+))\)/)?.slice(1).find(Boolean) ?? 0);


  const closeEnough = (actual: number, expected: number, label: string) =>
    assert(Math.abs(actual - expected) <= 0.25, label + ": expected " + expected + " px, measured " + actual + " px");
  const styleFailures: string[] = [];
  for (const row of rows) {
    const expected = row.center ? 0 : offsets[row.size] * (row.direction === "rtl" ? -1 : 1);
    const label = [row.form, row.size, row.direction, row.center ? "center" : "default"].join(" ");
    closeEnough(row.closed.x, expected, label + " closed X");
    closeEnough(row.closed.y, 0, label + " closed Y");
    closeEnough(row.open.x, 0, label + " open X");
    closeEnough(row.open.y, 0, label + " open Y");
    assert.equal(row.expanded, "true", label + " expanded");
    if (row.resting.corners.some(corner => corner !== restRadii[row.size])) {
      styleFailures.push(`${label}: both resting corners should be ${restRadii[row.size]}, got ${row.resting.corners.join(", ")}`);
    }
    for (const state of ["rest", "hover", "press", "focus"] as const) {
      const alpha = gradientAlpha(row[state].image);
      if (alpha !== 0.1) styleFailures.push(`${label} ${state}: selected layer should be 0.10, got ${row[state].image}`);
    }
    assert.equal(row.rest.layer, "0", label + " rest interaction layer");
    assert.equal(row.hover.layer, "0.08", label + " hover layer above selection");
    assert.equal(row.focus.layer, "0.1", label + " focus layer above selection");
    assert.deepEqual(row.press.ripple, ["0.1"], label + " press ripple above selection");
    assert.equal(row.hoverCorner, activeRadii[row.size], label + " hover corner");
    assert.equal(row.pressCorner, activeRadii[row.size], label + " press corner");
    assert.equal(row.resting.layer, "0", label + " closed layer");
    assert.equal(row.resting.image, "none", label + " closed selected layer");
    assert.equal(row.selected.leading, "none", label + " leading selected layer");
    assert.equal(row.selected.fill, row.resting.fill, label + " container tone");
  }
  assert.deepEqual(styleFailures, []);
  console.log(`${engine}: split button alignment and rest/selected styles match in all ${rows.length} cases`);
} finally {
  await context.close();
  await browser?.close();
}
