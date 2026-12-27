import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { baseStyles, componentStyles, resolveStyleDependencies } from "../scripts/style-manifest";
import { engines, test, type Page } from "./fixtures";

// The docked search view and Tab (#1464): Tab accepts the highlighted
// suggestion, the highlight clears so the next Tab leaves the field and
// Enter submits, Shift+Tab only navigates backwards, and the docked view
// stays open across every accept. The search page states the back icon
// releases focus and returns the bar (read 2026-12-27); the accept rules
// are #1464's, which the unit tests also pin.
engines("chromium", "firefox", "webkit");
test.describe.configure({ timeout: 20_000 });

type Lab = Window & {
  ready: boolean;
  submits: number;
  selections: string[];
  accept: () => void;
};

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const entry = resolve("search-docked-tab-fixture.ts");
  const script = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    plugins: [{
      name: "search-docked-tab-fixture",
      setup(build) {
        build.onResolve({ filter: /search-docked-tab-fixture\.ts$/ }, () => ({ path: entry }));
        build.onLoad({ filter: /search-docked-tab-fixture\.ts$/ }, () => ({
          loader: "ts",
          contents: `
            import createSearch from "./src/components/search/index";
            const search = createSearch({
              viewMode: "docked",
              suggestions: ["alpha", "bravo", "charlie"],
              ariaLabel: "Search",
              onSubmit: () => { (window as typeof Lab).submits++; },
              onSuggestionSelect: (event) => {
                // The callback receives the suggestionSelect SearchEvent;
                // the suggestion rides on it.
                const suggestion = (event as unknown as { suggestion: { text: string } }).suggestion;
                (window as typeof Lab).selections.push(String(suggestion?.text ?? "?"));
              },
            });
            document.body.append(search.element);
            (window as typeof Lab).search = search;
            (window as typeof Lab).submits = 0;
            (window as typeof Lab).selections = [];
            (window as typeof Lab).accept = () => search.expand();
            (window as typeof Lab).ready = true;
          `,
        }));
      },
    }],
  });
  assert(script.success, String(script.logs));
  const module = await script.outputs[0]!.text();
  const components = resolveStyleDependencies(["search"]);
  const sheets = [...baseStyles, ...components.map(name => componentStyles[name]!.source)];
  const css = compileString(sheets.map(path => `@use "${path}";`).join("\n"), {
    loadPaths: [resolve("src/styles")], logger: Logger.silent,
  }).css;
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/fixture.js") return new Response(module, { headers: { "content-type": "text/javascript" } });
    if (path === "/fixture.css") return new Response(css, { headers: { "content-type": "text/css" } });
    return new Response(`<!doctype html><html lang="en" data-theme="baseline"><head>
      <link rel="stylesheet" href="/fixture.css"></head>
      <body><a href="#" id="before">Before</a>
      <script type="module" src="/fixture.js"></script></body></html>`, { headers: { "content-type": "text/html" } });
  } });
});
test.afterAll(() => server?.stop());

type SearchLab = Lab & { search: { element: HTMLElement; expand(): void; getState(): string } };

const visit = async (page: Page) => {
  await page.goto(server.url.href);
  await page.waitForFunction(() => (window as unknown as Lab).ready);
};

test("Tab accepts the highlighted suggestion, clears the highlight and keeps the docked view open", async ({ page }) => {
  await visit(page);
  const input = page.locator(".mtrl-search__input");
  await input.focus();
  await page.evaluate(() => (window as unknown as SearchLab).accept());
  await input.focus();
  await page.keyboard.press("ArrowDown");
  const highlighted = await page.evaluate(() =>
    document.querySelector(".mtrl-search__suggestion-item--selected")?.textContent?.trim() ?? null);
  assert.ok(highlighted, "ArrowDown should highlight a suggestion");
  await page.keyboard.press("Tab");
  await page.waitForTimeout(300);
  const afterTab = await page.evaluate(() => {
    const search = document.querySelector<HTMLElement>(".mtrl-search")!;
    const inputEl = search.querySelector<HTMLInputElement>(".mtrl-search__input")!;
    return {
      value: inputEl.value,
      expanded: search.classList.contains("mtrl-search--view"),
      focusInInput: document.activeElement === inputEl,
      highlighted: !!search.querySelector(".mtrl-search__suggestion-item--selected"),
      descendant: inputEl.hasAttribute("aria-activedescendant"),
      selections: (window as unknown as SearchLab).selections,
    };
  });
  assert.equal(afterTab.value, highlighted, `Tab should choose the highlighted suggestion, value is "${afterTab.value}"`);
  assert.equal(afterTab.focusInInput, true, "focus should stay in the input after Tab accepts");
  assert.equal(afterTab.expanded, true, "the docked view should stay open after Tab accepts");
  assert.equal(afterTab.highlighted, false, "accepting should clear the highlight");
  assert.equal(afterTab.descendant, false, "accepting should clear aria-activedescendant");
  assert.deepEqual(afterTab.selections, [highlighted], "one selection should be reported");

  // The highlight is cleared, so the next Tab leaves the field instead of
  // being swallowed.
  await page.keyboard.press("Tab");
  await page.waitForTimeout(100);
  const leftField = await page.evaluate(() => document.activeElement?.classList.contains("mtrl-search__input") === false);
  assert.equal(leftField, true, "the next Tab should leave the input");

  // Enter then submits the accepted value instead of selecting again.
  await input.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  const submits = await page.evaluate(() => (window as unknown as SearchLab).submits);
  assert.equal(submits, 1, "Enter should submit the accepted value");
});

test("Shift+Tab navigates backwards without accepting", async ({ page }) => {
  await visit(page);
  const input = page.locator(".mtrl-search__input");
  await input.focus();
  await page.evaluate(() => (window as unknown as SearchLab).accept());
  await input.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+Tab");
  await page.waitForTimeout(100);
  const state = await page.evaluate(() => ({
    selections: (window as unknown as SearchLab).selections,
    focusInInput: document.activeElement?.classList.contains("mtrl-search__input") === true,
  }));
  assert.deepEqual(state.selections, [], "Shift+Tab should not accept a suggestion");
  assert.equal(state.focusInInput, false, "Shift+Tab should navigate backwards out of the input");
});

test("Enter and a click accept a suggestion and keep the docked view open", async ({ page }) => {
  await visit(page);
  const input = page.locator(".mtrl-search__input");
  await input.focus();
  await page.evaluate(() => (window as unknown as SearchLab).accept());
  await input.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  const afterEnter = await page.evaluate(() => ({
    expanded: document.querySelector<HTMLElement>(".mtrl-search")!.classList.contains("mtrl-search--view"),
    highlighted: !!document.querySelector(".mtrl-search__suggestion-item--selected"),
    submits: (window as unknown as SearchLab).submits,
  }));
  assert.equal(afterEnter.expanded, true, "the docked view should stay open after Enter accepts");
  assert.equal(afterEnter.highlighted, false, "Enter should clear the highlight");
  assert.equal(afterEnter.submits, 0, "Enter with a highlight selects instead of submitting");

  await page.evaluate(() => {
    const inputEl = document.querySelector<HTMLInputElement>(".mtrl-search__input")!;
    inputEl.value = "";
    inputEl.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.locator(".mtrl-search__suggestion-item").first().click();
  await page.waitForTimeout(300);
  const afterClick = await page.evaluate(() => ({
    expanded: document.querySelector<HTMLElement>(".mtrl-search")!.classList.contains("mtrl-search--view"),
    value: (document.querySelector<HTMLInputElement>(".mtrl-search__input"))!.value,
  }));
  assert.equal(afterClick.expanded, true, "the docked view should stay open after a suggestion is clicked");
  assert.ok(afterClick.value.length > 0, "a clicked suggestion should fill the input");
});
