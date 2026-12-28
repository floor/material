// The docked search view and Tab (#1464): choosing a suggestion by click,
// Enter or Tab closes the docked view and dispatches close. Tab accepts the
// highlighted suggestion with focus staying in the input; the highlight then
// clears so the next Tab leaves the field and Enter submits the accepted
// value. Shift+Tab never accepts.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { baseStyles, componentStyles, resolveStyleDependencies } from "../scripts/style-manifest";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.describe.configure({ timeout: 20_000 });

type Entry = { type: string; detail: unknown };
type Lab = Window & {
  ready: boolean;
  events: Entry[];
  search: HTMLElement & { show(): void };
};

let server: ReturnType<typeof Bun.serve>;

const compileCss = (sources: readonly string[]): string =>
  compileString(sources.map(source => `@use "${source}";`).join("\n"), {
    loadPaths: [resolve("src/styles")],
    logger: Logger.silent,
  }).css;

test.beforeAll(async () => {
  const searchCss = compileCss(["components/search"]);
  const rippleCss = compileCss(["utilities/ripple"]);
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
            import { defineSearch } from "./src/elements/search";
            import { registerStyles } from "./src/elements/styles";
            registerStyles({
              search: ${JSON.stringify(searchCss)},
              ripple: ${JSON.stringify(rippleCss)},
            });
            defineSearch();
            const search = document.createElement("m-search");
            search.setAttribute("view-mode", "docked");
            search.setAttribute("aria-label", "Search");
            for (const text of ["alpha", "bravo", "charlie"]) {
              const suggestion = document.createElement("m-search-suggestion");
              suggestion.setAttribute("value", text);
              suggestion.textContent = text;
              search.append(suggestion);
            }
            const events: Array<{ type: string; detail: unknown }> = [];
            for (const type of ["input", "change", "select", "open", "close"]) {
              search.addEventListener(type, (event) => {
                events.push({ type, detail: event instanceof CustomEvent ? event.detail : null });
              });
            }
            const w = window as unknown as { events: unknown[]; search: unknown; ready: boolean };
            w.events = events;
            w.search = search;
            w.ready = true;
          `,
        }));
      },
    }],
  });
  assert(script.success, String(script.logs));
  const module = await script.outputs[0]!.text();
  const components = resolveStyleDependencies(["search"]);
  const css = compileCss([...baseStyles, ...components.map(name => componentStyles[name]!.source)]);
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/fixture.js") return new Response(module, { headers: { "content-type": "text/javascript" } });
      if (path === "/fixture.css") return new Response(css, { headers: { "content-type": "text/css" } });
      return new Response(`<!doctype html><html lang="en" data-theme="baseline">
        <head><link rel="stylesheet" href="/fixture.css"></head><body>
        <button id="before" type="button">Before</button>
        <div style="width: 480px"><span id="mount"></span></div>
        <script type="module" src="/fixture.js"></script></body></html>`, { headers: { "content-type": "text/html" } });
    },
  });
});
test.afterAll(() => server?.stop());

const visit = async (page: Page): Promise<void> => {
  await page.goto(server.url.href);
  await page.waitForFunction(() => (window as unknown as Lab).ready);
  await page.evaluate(() => document.getElementById("mount")!.append((window as unknown as Lab).search));
};

const read = (page: Page) => page.evaluate(() => {
  const host = document.querySelector("m-search") as HTMLElement;
  const root = host.shadowRoot as ShadowRoot;
  const input = root.querySelector(".mtrl-search__input") as HTMLInputElement;
  const view = root.querySelector(".mtrl-search") as HTMLElement;
  return {
    value: input.value,
    expanded: view.classList.contains("mtrl-search--view"),
    focusInInput: root.activeElement === input,
    highlighted: !!root.querySelector(".mtrl-search__suggestion-item--selected"),
    descendant: input.hasAttribute("aria-activedescendant"),
    events: (window as unknown as Lab).events.slice(),
  };
});

const open = async (page: Page) => {
  await page.evaluate(() => (window as unknown as Lab).search.show());
  await page.waitForFunction(() => {
    const root = document.querySelector("m-search")?.shadowRoot;
    return !!root
      && root.querySelectorAll('[role="option"]').length > 0
      && root.querySelector(".mtrl-search")?.classList.contains("mtrl-search--view");
  });
  const input = page.locator(".mtrl-search__input");
  await input.focus();
  await page.waitForFunction(() => {
    const root = document.querySelector("m-search")?.shadowRoot as ShadowRoot | null;
    return !!root && root.activeElement === root.querySelector(".mtrl-search__input");
  });
  await page.evaluate(() => { (window as unknown as Lab).events.length = 0; });
  return input;
};

const tabKey = (browserName: string): string => browserName === "webkit" ? "Alt+Tab" : "Tab";

test("Tab accepts the highlighted suggestion, closes the docked view, keeps focus in the input, and frees the next Tab and Enter", async ({ page, browserName }) => {
  await visit(page);
  const input = await open(page);
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(() => !!document.querySelector("m-search")?.shadowRoot?.querySelector(".mtrl-search__suggestion-item--selected"));
  await page.keyboard.press(tabKey(browserName));
  await page.waitForFunction(() => (window as unknown as Lab).events.some(event => event.type === "close"));
  const accepted = await read(page);
  assert.equal(accepted.value, "alpha", "Tab should choose the highlighted suggestion");
  assert.equal(accepted.expanded, false, "the docked view should close after Tab accepts");
  assert.equal(accepted.focusInInput, true, "focus should stay in the input after Tab accepts");
  assert.equal(accepted.highlighted, false, "accepting should clear the highlight");
  assert.equal(accepted.descendant, false, "accepting should clear aria-activedescendant");
  assert.deepEqual(accepted.events, [
    { type: "select", detail: { value: "alpha" } },
    { type: "close", detail: null },
  ], "Tab accepts and dispatches close");

  await input.press("Enter");
  await page.waitForFunction(() => (window as unknown as Lab).events.some(event => event.type === "change"));
  const submitted = await read(page);
  assert.deepEqual(submitted.events, [
    { type: "select", detail: { value: "alpha" } },
    { type: "close", detail: null },
    { type: "change", detail: { value: "alpha" } },
  ], "Enter after accepting submits the value instead of selecting again");

  await page.keyboard.press(tabKey(browserName));
  await page.waitForFunction(() => {
    const root = document.querySelector("m-search")?.shadowRoot as ShadowRoot | null;
    return !!root && root.activeElement !== root.querySelector(".mtrl-search__input");
  });
  assert.equal((await read(page)).focusInInput, false, "the next Tab should leave the input");
});

test("Shift+Tab does not accept a highlighted suggestion", async ({ page, browserName }) => {
  await visit(page);
  await open(page);
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(() => !!document.querySelector("m-search")?.shadowRoot?.querySelector(".mtrl-search__suggestion-item--selected"));
  await page.keyboard.press(`Shift+${tabKey(browserName)}`);
  await page.waitForFunction(() => {
    const root = document.querySelector("m-search")?.shadowRoot as ShadowRoot | null;
    return !!root && root.activeElement !== root.querySelector(".mtrl-search__input");
  });
  const after = await read(page);
  assert.equal(after.value, "", "Shift+Tab should not accept the suggestion");
  assert.equal(after.events.some(event => event.type === "select"), false, "Shift+Tab should not select");
});

test("click and Enter choose a suggestion, close the docked view and dispatch close", async ({ page }) => {
  await visit(page);
  await open(page);
  await page.locator(".mtrl-search__suggestion-item").first().click();
  await page.waitForFunction(() => (window as unknown as Lab).events.some(event => event.type === "close"));
  const clicked = await read(page);
  assert.equal(clicked.value, "alpha");
  assert.equal(clicked.expanded, false, "click should close the docked view");
  assert.deepEqual(clicked.events, [
    { type: "select", detail: { value: "alpha" } },
    { type: "close", detail: null },
  ]);

  const input = await open(page);
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(() => !!document.querySelector("m-search")?.shadowRoot?.querySelector(".mtrl-search__suggestion-item--selected"));
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => (window as unknown as Lab).events.some(event => event.type === "close"));
  const entered = await read(page);
  assert.equal(entered.value, "alpha");
  assert.equal(entered.expanded, false, "Enter should close the docked view");
  assert.equal(entered.focusInInput, true, "focus should stay in the input after Enter accepts");
  assert.deepEqual(entered.events, [
    { type: "select", detail: { value: "alpha" } },
    { type: "close", detail: null },
  ]);

  await input.press("Enter");
  await page.waitForFunction(() => (window as unknown as Lab).events.some(event => event.type === "change"));
  assert.equal((await read(page)).events.filter(event => event.type === "change").length, 1);
});
