import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import type { MenuComponent } from "../src/components/menu/types";
import type { DeferredMenuComponent } from "../src/components/menu/deferred";
import type { MenuElement } from "../src/elements/menu";
import { engines, test, type Page } from "./fixtures";

type Lab = Window & { menu: MenuComponent; deferred: DeferredMenuComponent; clicks: number; selections: number; openings: number; ready: boolean };
engines("chromium", "firefox", "webkit");
test.describe.configure({ timeout: 25_000 });
let server: ReturnType<typeof Bun.serve>;

const html = `<!doctype html><link rel="stylesheet" href="/styles.css">
<style>body{margin:0}button{position:absolute}#anchor{left:100px;top:100px;width:160px;height:80px}
#lazy{left:320px;top:120px}#elementAnchor{left:100px;top:260px}#outside{left:470px;top:320px}#manual{left:325px;top:280px}</style>
<button id="anchor">Actions</button><button id="lazy">Lazy</button><button id="elementAnchor">Element</button>
<button id="outside">Outside</button><button id="manual">Manual</button>
<m-menu id="element" anchor="elementAnchor" context-menu><m-menu-item>First</m-menu-item></m-menu>
<script type="module" src="/entry.js"></script>`;

test.beforeAll(async () => {
  const root = resolve(".");
  const loadPaths = [resolve(root, "src/styles")];
  const css = sass.compileString('@use "main";', { loadPaths, logger: sass.Logger.silent }).css;
  const shadow = sass.compileString('@use "components/menu";', { loadPaths, logger: sass.Logger.silent }).css;
  const entry = resolve(root, "menu-context-entry.ts");
  const bundle = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", plugins: [{ name: "menu-context", setup(plugin) {
    plugin.onResolve({ filter: /menu-context-entry\.ts$/ }, () => ({ path: entry }));
    plugin.onLoad({ filter: /menu-context-entry\.ts$/ }, () => ({ loader: "ts", contents: `
      import { createMenu } from "./src/components/menu";
      import { createDeferredMenu } from "./src/components/menu/deferred";
      import { defineMenu } from "./src/elements/menu";
      import { registerStyles } from "./src/elements/styles";
      import { createTooltip } from "./src/components/tooltip";
      registerStyles({ menu: ${JSON.stringify(shadow)} });
      defineMenu();
      const opener = document.getElementById("anchor");
      const items = [{ id: "first", text: "First" }];
      const menu = createMenu({ opener, contextMenu: true, offset: 0, items });
      const deferred = createDeferredMenu({ opener: document.getElementById("lazy"), contextMenu: true, offset: 0, items });
      createMenu({ opener: document.getElementById("manual"), contextMenu: true, manualOpen: true, items });
      createTooltip({ target: opener, text: "Anchor tooltip", showDelay: 0, hideDelay: 0 });
      Object.assign(window, { menu, deferred, clicks: 0, selections: 0, openings: 0, ready: true });
      opener.addEventListener("click", () => window.clicks++);
      menu.on("open", () => window.openings++);
      menu.on("select", () => window.selections++);
    ` }));
  } }] });
  assert(bundle.success, String(bundle.logs));
  const js = await bundle.outputs[0]!.text();
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/entry.js") return new Response(js, { headers: { "content-type": "text/javascript" } });
    if (path === "/styles.css") return new Response(css, { headers: { "content-type": "text/css" } });
    return new Response(html, { headers: { "content-type": "text/html" } });
  } });
});
test.afterAll(() => server?.stop());

const visit = async (page: Page) => {
  await page.goto(server.url.href);
  await page.waitForFunction(() => (window as Lab).ready);
};
const near = (actual: number, expected: number) => assert(Math.abs(actual - expected) < 2, `expected ${actual} to be near ${expected}`);
const open = (page: Page) => page.waitForFunction(() => (window as Lab).menu.element.classList.contains("mtrl-menu--visible"));
const active = (page: Page, id: string) => page.waitForFunction(id => document.activeElement?.id === id, id);

test("point placement, secondary click, normal activation and keyboard focus return", async ({ page }) => {
  await visit(page);
  const opener = page.locator("#anchor");
  await opener.click();
  assert.deepEqual(await page.evaluate(() => [(window as Lab).clicks, (window as Lab).menu.isOpen()]), [1, false]);
  await opener.click({ button: "right", position: { x: 40, y: 30 } });
  await open(page);
  const style = await page.evaluate(() => [(window as Lab).menu.element.style.left, (window as Lab).menu.element.style.top]);
  near(parseFloat(style[0]!), 140);
  near(parseFloat(style[1]!), 130);
  await page.keyboard.press("Escape");
  await active(page, "anchor");
  for (const key of ["ContextMenu", "Shift+F10"]) {
    await opener.press(key);
    await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "menuitem");
    await page.keyboard.press("Escape");
    await active(page, "anchor");
  }
  await page.evaluate(() => { (window as Lab).menu.openAt(300, 240).open(); });
  await open(page);
  near(await page.evaluate(() => parseFloat((window as Lab).menu.element.style.left)), 100);
  await page.locator("#outside").click();
  await page.locator("#outside").focus();
  await active(page, "outside");
  assert.equal(await page.evaluate(() => (window as Lab).menu.isOpen()), false);
  const native = await page.locator("#manual").evaluate(node => node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })));
  assert.equal(native, true);
});

test("point placement uses client pixels with a zoomed opener", async ({ page }) => {
  await visit(page);
  await page.evaluate(() => {
    document.getElementById("anchor")!.style.zoom = "0.5";
    (window as Lab).menu.openAt(320, 220);
  });
  await open(page);
  near(await page.evaluate(() => (window as Lab).menu.element.getBoundingClientRect().left), 320);
});

test("one touch hold opens a menu and consumes the compatibility click", async ({ page }) => {
  const start = new Date("2026-12-23T00:00:00Z");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  await visit(page);
  const trigger = page.locator("#anchor");
  const pointer = { pointerType: "touch", pointerId: 7, isPrimary: true, button: 0, clientX: 150, clientY: 145, bubbles: true, composed: true, cancelable: true };
  await trigger.dispatchEvent("pointerdown", pointer);
  await page.clock.runFor(499);
  assert.equal(await page.evaluate(() => (window as Lab).openings), 0);
  assert.equal(await trigger.evaluate((node, init) => node.dispatchEvent(new PointerEvent("contextmenu", init)), pointer), false);
  await page.clock.runFor(200);
  assert.equal(await page.evaluate(() => (window as Lab).openings), 1);
  assert.equal(await page.locator(".mtrl-tooltip--visible").count(), 0);
  const item = page.getByRole("menuitem", { name: "First" });
  await item.dispatchEvent("pointerup", pointer);
  await item.dispatchEvent("click", { ...pointer, detail: 1 });
  assert.deepEqual(await page.evaluate(() => [(window as Lab).selections, (window as Lab).clicks, (window as Lab).menu.isOpen()]), [0, 0, true]);
  await page.keyboard.press("Escape");
  await trigger.dispatchEvent("pointerdown", { ...pointer, pointerId: 8 });
  await trigger.dispatchEvent("pointerup", { ...pointer, pointerId: 8 });
  await trigger.dispatchEvent("click", { detail: 1, clientX: 150, clientY: 145, bubbles: true });
  assert.equal(await page.evaluate(() => (window as Lab).clicks), 1);
});

test("deferred and custom element menus retain point anchoring", async ({ page }) => {
  await visit(page);
  const retained = await page.evaluate(async () => {
    const lab = window as Lab;
    const event = new MouseEvent("contextmenu");
    let preserved = false;
    lab.deferred.on("open", payload => { preserved = payload.originalEvent === event; });
    lab.deferred.openAt(270, 210, event);
    await lab.deferred.preload();
    return preserved;
  });
  assert(retained);
  await page.waitForFunction(() => (window as Lab).deferred.element?.classList.contains("mtrl-menu--visible"));
  near(await page.evaluate(() => parseFloat((window as Lab).deferred.element!.style.left)), 270);
  const element = page.locator("m-menu");
  await element.evaluate(host => (host as MenuElement).showAt(300, 280));
  const shadowMenu = element.locator(".mtrl-menu--visible");
  await shadowMenu.waitFor({ state: "visible" });
  near(await shadowMenu.evaluate(node => parseFloat((node as HTMLElement).style.left)), 300);
  await page.locator("#elementAnchor").click({ button: "right", position: { x: 15, y: 10 } });
  near(await shadowMenu.evaluate(node => parseFloat((node as HTMLElement).style.left)), 115);
});

test.describe("native touch input", () => {
  engines("chromium");
  test.use({ contextOptions: { hasTouch: true } });

  test("a held touch opens the menu and the next tap still activates the opener", async ({ page }) => {
    const start = new Date("2026-12-23T00:00:00Z");
    await page.clock.install({ time: start });
    await page.clock.pauseAt(new Date(start.getTime() + 1000));
    await visit(page);
    const input = await page.context().newCDPSession(page);
    await input.send("Input.dispatchTouchEvent", {
      type: "touchStart", touchPoints: [{ x: 150, y: 145 }],
    });
    await page.clock.runFor(699);
    await open(page);
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    assert.deepEqual(await page.evaluate(() => {
      const { clicks, menu, openings, selections } = window as Lab;
      return [clicks, menu.isOpen(), openings, selections];
    }), [0, true, 1, 0]);
    await page.keyboard.press("Escape");
    await page.clock.runFor(400);
    await page.touchscreen.tap(150, 145);
    assert.deepEqual(await page.evaluate(() => {
      const { clicks, menu } = window as Lab;
      return [clicks, menu.isOpen()];
    }), [1, false]);
  });
});
