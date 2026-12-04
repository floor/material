#!/usr/bin/env bun
// The gap between a list item's content and its trailing slot.
// Classic ListItem uses TrailingContentStartPadding, 16dp. Segmented keeps
// ItemBetweenSpace, 12dp, in either direction.
import assert from "node:assert/strict";
import { resolve } from "node:path";

import { webkit, type Browser, type Page } from "playwright";
import { compileString } from "sass";

import { launchChromium } from "./browser-profile";

const repoRoot = resolve(import.meta.dir, "..");
const css = compileString(`@use "themes/baseline"; @use "components/list";`, {
  loadPaths: [resolve(repoRoot, "src/styles")],
  style: "expanded",
}).css;

const bundle = await Bun.build({
  entrypoints: ["list-trailing-gap-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^list-trailing-gap-entry\.ts$/ }, () => ({ path: "list-trailing-gap-entry.ts", namespace: "list-trailing-gap" }));
      build.onLoad({ filter: /.*/, namespace: "list-trailing-gap" }, () => ({
        contents: `import createList from ${JSON.stringify(resolve(repoRoot, "src/components/list/list.ts"))};
window.createList = createList;`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M12 2 4 20h16z"/></svg>';

const run = async (page: Page, engine: string): Promise<void> => {
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body style="margin:0;padding:16px"></body></html>');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: js });
  await page.evaluate((icon) => {
    const createList = (window as unknown as {
      createList: (config: object) => { element: HTMLElement };
    }).createList;
    const item = { id: "row", headline: "Headline", leading: { type: "icon", content: icon }, trailing: { type: "icon", content: icon } };
    for (const variant of ["standard", "segmented"] as const) {
      const list = createList({ ariaLabel: variant, variant, items: [item] });
      list.element.id = variant;
      document.body.append(list.element);
    }
  }, ICON);

  const measure = async (direction: "ltr" | "rtl") => page.evaluate((dir) => {
    document.documentElement.dir = dir;
    const gap = (row: HTMLElement, from: string, to: string) => {
      const a = row.querySelector(from)!.getBoundingClientRect();
      const b = row.querySelector(to)!.getBoundingClientRect();
      const space = a.right <= b.left + 0.5 ? b.left - a.right : a.left - b.right;
      return Math.round(space);
    };
    const read = (id: string) => {
      const row = document.querySelector(`#${id} .mtrl-list__item`) as HTMLElement;
      return {
        trailing: gap(row, ".mtrl-list__text", ".mtrl-list__trailing"),
        leading: gap(row, ".mtrl-list__leading", ".mtrl-list__text"),
      };
    };
    return { standard: read("standard"), segmented: read("segmented") };
  }, direction);

  for (const direction of ["ltr", "rtl"] as const) {
    const got = await measure(direction);
    console.log(`${engine} ${direction}: ${JSON.stringify(got)}`);
    assert.equal(got.standard.trailing, 16, `${engine} ${direction}: standard trailing gap`);
    assert.equal(got.segmented.trailing, 12, `${engine} ${direction}: segmented trailing gap`);
    assert.equal(got.standard.leading, 12, `${engine} ${direction}: standard leading gap`);
    assert.equal(got.segmented.leading, 12, `${engine} ${direction}: segmented leading gap`);
  }
};

const pageOptions = { viewport: { width: 800, height: 600 }, reducedMotion: "reduce" as const };

const chromiumContext = await launchChromium({ headless: true, ...pageOptions });
try {
  const page = await chromiumContext.newPage();
  await run(page, "chromium");
  await page.close();
} finally {
  await chromiumContext.close();
}

const webkitBrowser: Browser = await webkit.launch({ headless: true });
const webkitContext = await webkitBrowser.newContext(pageOptions);
try {
  const page = await webkitContext.newPage();
  await run(page, "webkit");
  await page.close();
} finally {
  await webkitBrowser.close();
}

console.log("List trailing gap matches classic 16px and segmented 12px.");
