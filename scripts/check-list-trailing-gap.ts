#!/usr/bin/env bun
// The gap between a list item's content and its leading and trailing slots.
// Classic ListItem uses LeadingContentEndPadding and TrailingContentStartPadding,
// both 16dp. Segmented keeps ItemBetweenSpace, 12dp, in either direction.
import assert from "node:assert/strict";
import { resolve } from "node:path";

import { webkit, type Browser, type Page } from "playwright";
import { compileString } from "sass";

import { launchChromium } from "./browser-profile";

const repoRoot = resolve(import.meta.dir, "..");
const css = compileString(`
  @use "themes/baseline";
  @use "components/list";
  @use "components/checkbox";
  @use "components/switch";
  @use "components/icon-button";
`, {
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
        contents: `
          import createList from ${JSON.stringify(resolve(repoRoot, "src/components/list/list.ts"))};
          import createCheckbox from ${JSON.stringify(resolve(repoRoot, "src/components/checkbox/checkbox.ts"))};
          import createSwitch from ${JSON.stringify(resolve(repoRoot, "src/components/switch/switch.ts"))};
          import createIconButton from ${JSON.stringify(resolve(repoRoot, "src/components/icon-button/icon-button.ts"))};
          Object.assign(window, { createList, createCheckbox, createSwitch, createIconButton });
        `,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M12 2 4 20h16z"/></svg>';

const run = async (page: Page, engine: string): Promise<string[]> => {
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body style="margin:0;padding:16px"></body></html>');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: js });
  await page.evaluate((icon) => {
    const { createList, createCheckbox, createSwitch, createIconButton } = window as unknown as {
      createList: typeof import("../src/components/list/list").default;
      createCheckbox: typeof import("../src/components/checkbox/checkbox").default;
      createSwitch: typeof import("../src/components/switch/switch").default;
      createIconButton: typeof import("../src/components/icon-button/icon-button").default;
    };
    const item = { id: "row", headline: "Headline", leading: { type: "icon", content: icon }, trailing: { type: "icon", content: icon } } as const;
    for (const variant of ["standard", "segmented"] as const) {
      const list = createList({ ariaLabel: variant, variant, items: [item] });
      list.element.id = variant;
      document.body.append(list.element);
    }

    const controls = {
      checkbox: createCheckbox({ ariaLabel: "Select" }),
      switch: createSwitch({ ariaLabel: "Enable" }),
      "icon-button": createIconButton({ ariaLabel: "More actions", icon }),
    };
    const list = createList({
      ariaLabel: "Interactive trailing slots",
      variant: "standard",
      items: Object.entries(controls).map(([id, content]) => ({
        id, headline: "Headline", lines: 1, leading: item.leading, trailing: { type: "control", content },
      })),
    });
    list.element.id = "controls";
    document.body.append(list.element);
  }, ICON);

  const measure = async (direction: "ltr" | "rtl") => page.evaluate((dir) => {
    document.documentElement.dir = dir;
    const gap = (row: HTMLElement, from: string, to: string) => {
      const a = row.querySelector(from)!.getBoundingClientRect();
      const b = row.querySelector(to)!.getBoundingClientRect();
      const space = a.right <= b.left + 0.5 ? b.left - a.right : a.left - b.right;
      return space;
    };
    const read = (id: string) => {
      const row = document.querySelector(`#${id} .mtrl-list__item`) as HTMLElement;
      return {
        trailing: gap(row, ".mtrl-list__text", ".mtrl-list__trailing"),
        leading: gap(row, ".mtrl-list__leading", ".mtrl-list__text"),
      };
    };
    const controls = Array.from(document.querySelectorAll<HTMLElement>("#controls .mtrl-list__item"), row => {
      const control = row.querySelector(".mtrl-list__trailing--control > *");
      if (!control || control.getBoundingClientRect().width <= 0) {
        throw new Error(`Missing trailing control for ${row.dataset.id}`);
      }
      return { id: row.dataset.id, gap: gap(row, ".mtrl-list__text", ".mtrl-list__trailing") };
    });
    return { standard: read("standard"), segmented: read("segmented"), controls };
  }, direction);

  const rows: string[] = [];
  const failures: string[] = [];
  const expectGap = (direction: "ltr" | "rtl", label: string, actual: number, expected: number) => {
    rows.push(`${engine} ${direction} ${label} ${actual.toFixed(2)}`);
    if (Math.abs(actual - expected) > 0.02) failures.push(`${engine} ${direction}: ${label} gap ${actual} !== ${expected}`);
  };
  for (const direction of ["ltr", "rtl"] as const) {
    const got = await measure(direction);
    expectGap(direction, "standard leading", got.standard.leading, 16);
    expectGap(direction, "standard trailing", got.standard.trailing, 16);
    expectGap(direction, "segmented leading", got.segmented.leading, 12);
    expectGap(direction, "segmented trailing", got.segmented.trailing, 12);
    assert.deepEqual(got.controls.map(({ id }) => id), ["checkbox", "switch", "icon-button"]);
    for (const { id, gap } of got.controls) expectGap(direction, `standard trailing ${id}`, gap, 16);
  }
  console.log(rows.join("\n"));
  return failures;
};

const failures: string[] = [];

const pageOptions = { viewport: { width: 800, height: 600 }, reducedMotion: "reduce" as const };

const chromiumContext = await launchChromium({ headless: true, ...pageOptions });
try {
  const page = await chromiumContext.newPage();
  try { failures.push(...await run(page, "chromium")); }
  catch (error) { failures.push(`chromium: ${error instanceof Error ? error.message : String(error)}`); }
  finally { await page.close(); }
} finally {
  await chromiumContext.close();
}

const webkitBrowser: Browser = await webkit.launch({ headless: true });
const webkitContext = await webkitBrowser.newContext(pageOptions);
try {
  const page = await webkitContext.newPage();
  try { failures.push(...await run(page, "webkit")); }
  catch (error) { failures.push(`webkit: ${error instanceof Error ? error.message : String(error)}`); }
  finally { await page.close(); }
} finally {
  await webkitBrowser.close();
}

assert.equal(failures.length, 0, `List content gaps\n${failures.join("\n")}`);
console.log("List content gaps match classic 16px and segmented 12px.");
