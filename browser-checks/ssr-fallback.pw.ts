// browser-checks/ssr-fallback.pw.ts
// Build first. Check parser-created roots, phase-A fallbacks and browser upgrade.
// Converted from scripts/check-ssr-fallback.ts.
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { renderElement } from "../dist/ssr/index.js";
import { cases } from "../scripts/fixtures/preupgrade-cases";
import { checkDeclarativeUpgrade } from "../scripts/check-elements-ssr";
import { test, type Browser, type BrowserContext } from "./fixtures";

type Fixture = { name: string; html: string; fallback: boolean; openFabMenu?: boolean };

type SsrFallbackWindow = Window & {
  ssrParity: { upgrade: () => void };
};

const validEngines = new Set(["chromium", "firefox", "webkit"]);

let js: string;
let fixtures: Fixture[];
let html = "";
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const bundle = await Bun.build({ entrypoints: ["scripts/fixtures/ssr-parity.ts"], target: "browser" });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0].text();
  fixtures = cases.filter(c => c.variant === "default").map(fixture => {
    const source = parseHTML(`<html><body>${fixture.html}</body></html>`).document.body.firstElementChild!;
    return {
      name: fixture.element,
      html: renderElement(`m-${fixture.element}`, Object.fromEntries(Array.from(source.attributes, a => [a.name, a.value])), source.innerHTML),
      fallback: false,
    };
  });
  for (const attributes of [{ open: true }, { open: true, presentation: "list" }]) fixtures.push({
    name: `fab-menu ${JSON.stringify(attributes)}`,
    openFabMenu: attributes.presentation === undefined,
    html: renderElement("m-fab-menu", attributes, '<m-fab-menu-item>A</m-fab-menu-item><m-fab-menu-item>B</m-fab-menu-item>'),
    fallback: false,
  });
  for (const name of ["menu", "split-button"]) fixtures.push({
    name: `${name} nested submenu`,
    html: renderElement(`m-${name}`, {}, '<m-menu-item>A<m-menu-item>B</m-menu-item></m-menu-item>'),
    fallback: true,
  });
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/fixture.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
    return new Response(`<!doctype html><html><head><link rel="stylesheet" href="/styles.css"></head><body>${html}</body></html>`, { headers: { "Content-Type": "text/html" } });
  } });
});

test.afterAll(() => {
  server?.stop(true);
});

test("SSR fallback", async ({ launch, browserName: name }) => {
  assert(validEngines.has(name), `Unknown engine: ${name}`);
  // Chromium keeps its profile inside the worktree (browser-profile.ts);
  // the other engines launch as before.
  const handle = await launch();
  const browser = name === "chromium"
    ? (handle as BrowserContext).browser()!
    : handle as Browser;
  try {
    await checkDeclarativeUpgrade(browser);
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    for (const fixture of fixtures) {
      html = fixture.html;
      await page.goto(server.url.href);
      assert.equal(await page.evaluate(() => !!document.body.firstElementChild?.shadowRoot), !fixture.fallback, `${name}/${fixture.name}: parser root`);
      const before = await page.evaluate(() => document.body.firstElementChild!.innerHTML);
      await page.addScriptTag({ url: `${server.url}fixture.js`, type: "module" });
      await page.waitForFunction(() => !!(window as unknown as SsrFallbackWindow).ssrParity);
      const fabPaint = await page.evaluate((openFabMenu) => {
        const readFab = () => {
          const root = document.body.firstElementChild!.shadowRoot!;
          const surface = root.querySelector(".mtrl-menu--visible");
          if (!surface || getComputedStyle(surface).visibility !== "visible") return null;
          const labels = Array.from(surface.querySelectorAll(".mtrl-menu__item-text"));
          const parts = [root.querySelector(".mtrl-fab-menu__fab")!, surface, ...labels];
          return {
            labels: labels.map(node => node.textContent),
            boxes: parts.flatMap(part => {
              const { x, y, width, height } = part.getBoundingClientRect();
              return [x, y, width, height];
            }),
          };
        };
        const before = openFabMenu ? readFab() : null;
        (window as unknown as SsrFallbackWindow).ssrParity.upgrade();
        return openFabMenu ? [before, readFab()] as const : null;
      }, fixture.openFabMenu);
      if (fixture.openFabMenu) {
        assert(fabPaint?.[0] && fabPaint[1], `${name}/fab-menu: actions draw through definition`);
        const [beforePaint, afterPaint] = fabPaint;
        assert.deepEqual(beforePaint.labels, ["A", "B"]);
        assert.deepEqual(afterPaint.labels, beforePaint.labels);
        const delta = Math.max(...afterPaint.boxes.map((value, index) => Math.abs(value - beforePaint.boxes[index]!)));
        assert(delta <= 0.5, `${name}/fab-menu: first paint after definition moved by ${delta}px`);
        await page.waitForFunction(() => {
          const root = document.body.firstElementChild!.shadowRoot!;
          return !!root.querySelector(".mtrl-menu--visible") && !root.querySelector("[data-mtrl-fab-menu-ssr]");
        });
      }
      await page.waitForFunction(() => !!(document.body.firstElementChild as HTMLElement & { component?: unknown }).component);
      await page.evaluate(async () => { for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame); });
      assert.equal(await page.evaluate(() => document.body.firstElementChild!.querySelectorAll(":scope > template[shadowrootmode]").length), 0, `${name}/${fixture.name}: leftover template`);
      // The upgrade sets the roving tabindex on the toolbar's default-slot
      // targets. The server wrote none, so that light DOM changes.
      if (fixture.name !== "toolbar") assert.equal(await page.evaluate(() => document.body.firstElementChild!.innerHTML), before, `${name}/${fixture.name}: light DOM preserved`);
      assert.deepEqual(errors, [], `${name}/${fixture.name}: browser errors`);
    }
    await page.close();
    console.log(`SSR fallback ${name}: ${fixtures.length} equal, 0 exceptions, 0 failures; early-definition regression passed`);
  } finally {
    await browser.close();
  }
});
