import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import type { MenuComponent } from "../src/components/menu/types";
import { engines, test, type Page } from "./fixtures";

type Lab = Window & {
  menu: MenuComponent;
  clicks: number;
  openings: number;
  ready: boolean;
  focusRecord: object[];
  describeTarget(target: EventTarget | null): string | null;
  recordMenuEvent(type: string, target: Element): void;
};
engines("webkit");
test.describe.configure({ timeout: 25_000 });
let server: ReturnType<typeof Bun.serve>;

const html = `<!doctype html><link rel="stylesheet" href="/styles.css">
<style>body{margin:0}button{position:absolute}#anchor{left:100px;top:100px;width:160px;height:80px}
#lazy{left:320px;top:120px}#elementAnchor{left:100px;top:260px}#outside{left:470px;top:320px}#manual{left:325px;top:280px}#rowAction{left:100px;top:380px;width:160px;height:40px}</style>
<button id="anchor">Actions</button><button id="lazy">Lazy</button><button id="elementAnchor">Element</button>
<button id="outside">Outside</button><button id="manual">Manual</button>
<div id="rows"><div id="row" role="listitem" data-id="original"><button id="rowAction" class="mtrl-list__action">Row action</button></div></div>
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
      import { registerHold } from "./src/core/dom/hold";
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
      menu.on("open", () => { window.openings++; window.recordMenuEvent("open", menu.element); });
      menu.on("close", () => window.recordMenuEvent("close", menu.element));
      menu.on("select", () => window.selections++);
      window.mountRow = mode => {
        const rows = document.getElementById("rows");
        const row = document.getElementById("row");
        const action = document.getElementById("rowAction");
        const outcomes = window.rowOutcomes = [];
        const register = (root, kind, target) => registerHold(root, { kind, resolve: () => ({
          target, valid: () => true, commit: () => outcomes.push(kind), cancel() {},
        }) });
        if (mode === "delegated-tooltip") register(rows, "tooltip", row);
        if (mode === "outer-selection") register(rows, "selection", rows);
        if (mode === "primary-tooltip") {
          register(rows, "selection", row);
          register(action, "tooltip", action);
        }
        const rowMenu = window.rowMenu = createMenu({ opener: row, contextMenu: true, offset: 0, items });
        rowMenu.on("open", () => outcomes.push("menu"));
        action.addEventListener("click", () => outcomes.push("click"));
      };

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

// Installed before the page scripts, separately for every repeated test.
function recordFocus(): void {
  const lab = window as Lab;
  const record: object[] = lab.focusRecord = [];
  const describe = lab.describeTarget = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return target === window ? "window" : target === document ? "document" : null;
    return [target.localName, target.id && "#" + target.id, target.getAttribute("role"),
      target.getAttribute("data-id"), target.getAttribute("class")].filter(Boolean).join(" ");
  };
  let task: string | undefined;
  let sequence = 0;
  const log = (type: string, target: EventTarget | null, details = {}) => {
    record.push({ ms: performance.now(), type, target: describe(target), task, ...details });
  };
  lab.recordMenuEvent = log;
  for (const type of ["keydown", "contextmenu", "focusin", "focusout", "blur"]) {
    window.addEventListener(type, event => {
      log(type, event.target, event instanceof KeyboardEvent ? { key: event.key, shift: event.shiftKey }
        : event instanceof FocusEvent ? { related: describe(event.relatedTarget) } : {});
    }, true);
  }
  const run = (name: string, callback: () => void) => {
    const previous = task;
    task = name;
    const before = document.activeElement;
    try {
      callback();
    } finally {
      if (before !== document.activeElement) log("focus-change", document.activeElement, { from: describe(before) });
      task = previous;
    }
  };
  const frame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = callback => {
    const name = "frame " + ++sequence;
    return frame(time => run(name, () => callback(time)));
  };
  const timer = window.setTimeout.bind(window);
  window.setTimeout = ((callback: TimerHandler, delay?: number, ...args: unknown[]) => {
    if (typeof callback !== "function") return timer(callback, delay, ...args);
    const name = "timer " + ++sequence + " (" + (delay ?? 0) + "ms)";
    return timer(() => run(name, () => callback.apply(window, args)), delay);
  }) as typeof window.setTimeout;
}

async function waitForItem(page: Page, key: string): Promise<void> {
  try {
    await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "menuitem", undefined, { timeout: 5000 });
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "TimeoutError") throw error;
    const report = await page.evaluate(key => {
      const { menu, openings, focusRecord, describeTarget } = window as Lab;
      const item = menu.element.querySelector('[role="menuitem"]');
      return {
        key, openings, isOpen: menu.isOpen(), activeElement: describeTarget(document.activeElement),
        ariaHidden: menu.element.getAttribute("aria-hidden"),
        visible: menu.element.classList.contains("mtrl-menu--visible"),
        checkVisibility: item?.checkVisibility?.() ?? null, hasFocus: document.hasFocus(), record: focusRecord,
      };
    }, key);
    console.log(JSON.stringify(report));
    throw error;
  }
}

test("point placement, secondary click, normal activation and keyboard focus return", async ({ page }) => {
  await page.addInitScript(recordFocus);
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
    await waitForItem(page, key);
    await page.keyboard.press("Escape");
    await active(page, "anchor");
  }
});
