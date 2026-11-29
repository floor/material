#!/usr/bin/env bun
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit } from "playwright";
import * as sass from "sass";
import type * as Material from "../src";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const compile = (entry: string) => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
const styles = {
  ripple: compile("utilities/ripple"),
  ...Object.fromEntries(["button", "progress", "menu", "split-button"]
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
type Size = keyof typeof offsets;
const inputs = (Object.keys(offsets) as Size[]).flatMap(size =>
  (["ltr", "rtl"] as const).flatMap(direction =>
    (["factory", "element"] as const).flatMap(form =>
      [false, true].map(center => ({ size, direction, form, center })),
    ),
  ),
);

const useWebkit = process.argv.includes("--webkit");
const engine = useWebkit ? "webkit" : "chromium";
const options = { reducedMotion: "reduce" as const };
const webkitBrowser = useWebkit ? await webkit.launch({ headless: true }) : undefined;
const context = webkitBrowser
  ? await webkitBrowser.newContext(options)
  : await launchChromium({ headless: true, ...options });
try {
  const page = await context.newPage();
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body></body></html>');
  await page.addStyleTag({ content: compile("main") });
  await page.addScriptTag({ content: await build.outputs[0]!.text() });
  const rows = [];
  for (const input of inputs) {
    const measured = await page.evaluate(({ size, direction, form, center }) => {
      const create = (window as Window & {
        splitButtonAlignment?: typeof Material.createSplitButton;
      }).splitButtonAlignment!;
      document.documentElement.dir = direction;
      document.body.replaceChildren();

      let trailing: HTMLButtonElement;
      if (form === "factory") {
        const options = { text: "Save", size, ...(center ? { chevronAlignment: "center" as const } : {}) };
        const split = create(options);
        document.body.append(split.element);
        trailing = split.trailingElement;
      } else {
        const host = document.createElement("m-split-button");
        host.setAttribute("label", "Save");
        host.setAttribute("size", size);
        if (center) host.setAttribute("chevron-alignment", "center");
        document.body.append(host);
        trailing = host.shadowRoot!.querySelector<HTMLButtonElement>(".mtrl-split-button__trailing")!;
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
      const closed = centerOffset();
      trailing.click();
      return { closed, open: centerOffset(), expanded: trailing.getAttribute("aria-expanded") };
    }, input);
    rows.push({ ...input, ...measured });
    console.log(engine, JSON.stringify(rows.at(-1)));
  }

  const closeEnough = (actual: number, expected: number, label: string) =>
    assert(Math.abs(actual - expected) <= 0.25, label + ": expected " + expected + " px, measured " + actual + " px");
  for (const row of rows) {
    const expected = row.center ? 0 : offsets[row.size] * (row.direction === "rtl" ? -1 : 1);
    const label = [row.form, row.size, row.direction, row.center ? "center" : "default"].join(" ");
    closeEnough(row.closed.x, expected, label + " closed X");
    closeEnough(row.closed.y, 0, label + " closed Y");
    closeEnough(row.open.x, 0, label + " open X");
    closeEnough(row.open.y, 0, label + " open Y");
    assert.equal(row.expanded, "true", label + " expanded");
  }
  console.log(`${engine}: split button chevron alignment matches in all ${rows.length} cases`);
} finally {
  await context.close();
  await webkitBrowser?.close();
}
