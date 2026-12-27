#!/usr/bin/env bun
// The docked search view and Tab (#1464): choosing the highlighted
// suggestion with Tab keeps the docked view open, as Enter and a click
// already do. M3 closes a search view on the back icon, the scrim and
// Escape (m3.material.io/components/search/guidelines, read 2026-12-27);
// accepting a suggestion is not a dismissal. The check drives the three
// engines: docked view expanded, one suggestion highlighted by ArrowDown,
// then Tab — the value is the suggestion's, focus stays in the input and
// the view is still open past the focus-exit collapse delay. Enter and
// click choosing are guarded alongside.
//
//   bun run scripts/check-search-docked-tab.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Browser, type BrowserContext } from "playwright";
import { compileString, Logger } from "sass";

const repoRoot = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, {
    loadPaths: [resolve(repoRoot, "src/styles")],
    style: "expanded",
    logger: Logger.silent,
  }).css;

const themeCss = compile("themes/baseline");
const searchCss = compile("components/search");
const pageCss = [themeCss, searchCss].join("\n");

const bundle = await Bun.build({
  entrypoints: ["search-docked-tab-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^search-docked-tab-entry\.ts$/ }, () => ({
        path: "search-docked-tab-entry.ts",
        namespace: "search-docked-tab",
      }));
      build.onLoad({ filter: /.*/, namespace: "search-docked-tab" }, () => ({
        contents: `import createSearch from ${JSON.stringify(resolve(repoRoot, "src/components/search/index.ts"))};
window.createSearch = createSearch;`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const run = async (target: Browser | BrowserContext, engine: string): Promise<void> => {
  const page = await target.newPage();
  try {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body></body></html>`);
    await page.addStyleTag({ content: pageCss });
    await page.addScriptTag({ content: js });

    const mounted = await page.evaluate(() => {
      const createSearch = (window as unknown as {
        createSearch: (config: Record<string, unknown>) => {
          element: HTMLElement;
          expand(): void;
          isExpanded(): boolean;
        };
      }).createSearch;
      const search = createSearch({
        viewMode: "docked",
        suggestions: ["alpha", "bravo", "charlie"],
        ariaLabel: "Search",
      });
      search.element.id = "search";
      document.body.append(search.element);
      search.expand();
      return search.isExpanded();
    });
    assert(mounted, `${engine}: the search did not mount`);

    // The suggestions keyboard handler installs on a timeout.
    await page.waitForTimeout(50);
    const input = page.locator("#search .mtrl-search__input");
    await input.focus();
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(50);
    const highlighted = await page.evaluate(() => {
      const item = document.querySelector("#search .mtrl-search__suggestion-item--selected");
      return item ? (item.textContent ?? "").trim() : null;
    });
    assert.ok(highlighted, `${engine}: ArrowDown should highlight a suggestion`);

    // Tab accepts the highlighted suggestion.
    await page.keyboard.press("Tab");
    await page.waitForTimeout(300);
    const afterTab = await page.evaluate(() => {
      const search = document.getElementById("search")!;
      const inputEl = search.querySelector<HTMLInputElement>(".mtrl-search__input")!;
      return {
        value: inputEl.value,
        expanded: search.classList.contains("mtrl-search--view"),
        focusInInput: document.activeElement === inputEl,
      };
    });
    assert.equal(afterTab.value, highlighted, `${engine}: Tab should choose the highlighted suggestion, value is "${afterTab.value}"`);
    assert.equal(afterTab.focusInInput, true, `${engine}: focus should stay in the input after Tab accepts a suggestion`);
    assert.equal(afterTab.expanded, true, `${engine}: the docked view should stay open after Tab accepts a suggestion`);

    // Enter accepting a suggestion keeps the view open.
    await page.keyboard.press("Escape");
    await page.waitForTimeout(50);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    const afterEnter = await page.evaluate(() => ({
      expanded: document.getElementById("search")!.classList.contains("mtrl-search--view"),
    }));
    assert.equal(afterEnter.expanded, true, `${engine}: the docked view should stay open after Enter accepts a suggestion`);

    // A click on a suggestion keeps the view open.
    await page.evaluate(() => {
      const inputEl = document.querySelector<HTMLInputElement>("#search .mtrl-search__input")!;
      inputEl.value = "";
      inputEl.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.waitForTimeout(50);
    const item = page.locator("#search .mtrl-search__suggestion-item").first();
    await item.click();
    await page.waitForTimeout(300);
    const afterClick = await page.evaluate(() => ({
      expanded: document.getElementById("search")!.classList.contains("mtrl-search--view"),
      value: (document.querySelector<HTMLInputElement>("#search .mtrl-search__input"))!.value,
    }));
    assert.equal(afterClick.expanded, true, `${engine}: the docked view should stay open after a suggestion is clicked`);
    assert.ok(afterClick.value.length > 0, `${engine}: a clicked suggestion should fill the input`);

    assert.deepEqual(errors, [], `${engine}: unexpected page errors`);
  } finally {
    await page.close();
  }
};

const chromiumContext = await chromium.launch({ headless: true });
try {
  await run(chromiumContext, "chromium");
} finally {
  await chromiumContext.close();
}
const firefoxContext = await firefox.launch({ headless: true });
try {
  await run(firefoxContext, "firefox");
} finally {
  await firefoxContext.close();
}
const webkitBrowser: Browser = await webkit.launch({ headless: true });
try {
  await run(webkitBrowser, "webkit");
} finally {
  await webkitBrowser.close();
}

console.log("Search docked Tab check passed.");
