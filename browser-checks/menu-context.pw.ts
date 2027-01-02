import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import type { MenuComponent } from "../src/components/menu/types";
import type { DeferredMenuComponent } from "../src/components/menu/deferred";
import type { MenuElement } from "../src/elements/menu";
import { engines, test, type Page } from "./fixtures";

type Lab = Window & { mountRow(mode?: string): void; rowMenu: MenuComponent; rowOutcomes: string[]; menu: MenuComponent; deferred: DeferredMenuComponent; clicks: number; selections: number; openings: number; ready: boolean;
  mountDelayedMenu(): void;
  releasePendingTimers?: () => void;
  focusTrace: { keys: string[]; targets: string[]; elapsed: number | null; attempts: string[]; late: boolean };
};
engines("chromium", "firefox", "webkit");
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
      menu.on("open", () => window.openings++);
      menu.on("select", () => window.selections++);
      window.mountDelayedMenu = () => {
        const container = document.createElement("div");
        // A panel can be laid out but inert until its entrance finishes.
        // display:none would filter the item out before either focus attempt.
        container.inert = true;
        document.body.append(container);
        menu.destroy();
        window.menu = createMenu({ opener, container, contextMenu: true, offset: 0, items });
        window.menu.on("open", () => {
          const item = window.menu.element.querySelector('[role="menuitem"]');
          const focus = item.focus;
          item.focus = function (options) {
            window.focusTrace.attempts.push(container.inert ? "inert" : "ready");
            return focus.call(this, options);
          };
          setTimeout(() => { container.inert = false; }, 250);
        });
      };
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
  await page.waitForFunction(() => (window as unknown as Lab).ready);
};
const near = (actual: number, expected: number) => assert(Math.abs(actual - expected) < 2, `expected ${actual} to be near ${expected}`);
const open = (page: Page) => page.waitForFunction(() => (window as unknown as Lab).menu.element.classList.contains("mtrl-menu--visible"));
const active = (page: Page, id: string) => page.waitForFunction(id => document.activeElement?.id === id, id);

for (const [scenario, key] of [
  ["pointer pending", "ContextMenu"],
  ["pointer pending", "Shift+F10"],
  ["opener refocused", "ContextMenu"],
  ["row retains focus", "Shift+F10"],
  ["openAt without event", "ContextMenu"],
  ["delayed container", "Shift+F10"],
] as const) {
  test(`context focus: ${scenario}, ${key}`, async ({ page, browserName }) => {
    await visit(page);
    const row = scenario === "row retains focus";
    const opener = page.locator(row ? "#rowAction" : "#anchor");
    await page.evaluate(scenario => {
      const lab = window as unknown as Lab;
      if (scenario === "delayed container") lab.mountDelayedMenu();
      if (scenario === "row retains focus") {
        lab.mountRow();
        // A list restoring its roving tab stop when a pointer menu takes focus.
        lab.rowMenu.element.addEventListener("focusin", () => document.getElementById("rowAction")!.focus(), { once: true });
      }
      const menu = scenario === "row retains focus" ? lab.rowMenu : lab.menu;
      lab.focusTrace = { keys: [], targets: [], elapsed: null, attempts: [], late: false };
      const trace = lab.focusTrace;
      let openedAt: number | undefined;
      menu.on("open", () => { openedAt = performance.now(); });
      if (scenario === "pointer pending") {
        // Hold the menu's focus timer (controller.ts: 20 ms showTimer + 100 ms
        // focusTimer) until the real keyboard shortcut arrives, so slow machines
        // cannot let the menu take surface focus before the key lands.
        const origSetTimeout = window.setTimeout.bind(window);
        const origClearTimeout = window.clearTimeout.bind(window);
        const held = new Map<number, { cb: (...args: unknown[]) => void; delay?: number; args: unknown[] }>();
        const forwarded = new Map<number, number>();
        let nextId = 1_000_000;
        let armed = false;
        let holding = false;
        menu.on("open", () => {
          if (!armed) {
            armed = true;
            holding = true;
          }
        });
        window.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]): number => {
          if (holding && typeof handler === "function") {
            const id = nextId++;
            held.set(id, { cb: handler as (...a: unknown[]) => void, delay, args });
            return id;
          }
          return origSetTimeout(handler, delay, ...args);
        }) as typeof window.setTimeout;
        window.clearTimeout = ((id?: number) => {
          if (id !== undefined && held.delete(id)) return;
          if (id !== undefined && forwarded.has(id)) {
            const real = forwarded.get(id)!;
            forwarded.delete(id);
            origClearTimeout(real);
            return;
          }
          origClearTimeout(id);
        }) as typeof window.clearTimeout;
        lab.releasePendingTimers = () => {
          if (!holding) return;
          holding = false;
          window.setTimeout = origSetTimeout;
          const entries = [...held];
          held.clear();
          for (const [id, entry] of entries) {
            const real = origSetTimeout(() => {
              forwarded.delete(id);
              entry.cb(...entry.args);
            }, entry.delay);
            forwarded.set(id, real);
          }
          if (forwarded.size === 0) window.clearTimeout = origClearTimeout;
        };
      }
      const name = (target: EventTarget | null) => {
        const node = target as HTMLElement | null;
        return node === menu.element ? "surface" : node?.dataset.id ?? node?.id ?? "none";
      };
      document.addEventListener("keydown", event => {
        trace.keys.push(name(event.target));
        if (openedAt !== undefined) trace.elapsed = Math.round(performance.now() - openedAt);
        if (
          scenario === "pointer pending" &&
          openedAt !== undefined &&
          (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) &&
          menu.element.contains(document.activeElement)
        ) {
          trace.late = true;
        }
      }, true);
      document.addEventListener("focusin", event => trace.targets.push(name(event.target)), true);
    }, scenario);
    await opener.focus();
    if (scenario === "openAt without event") {
      await page.evaluate(() => { (window as unknown as Lab).menu.openAt(140, 130); });
    } else if (scenario !== "delayed container") {
      await opener.click({ button: "right", position: { x: 40, y: 30 } });
      if (row || scenario === "opener refocused") {
        await page.waitForTimeout(400);
        if (!row) await opener.focus();
      }
    }
    await page.keyboard.press(key);
    if (scenario === "pointer pending") {
      await page.evaluate(() => (window as unknown as Lab).releasePendingTimers?.());
    }
    await page.waitForTimeout(400);
    const result = await page.evaluate(row => {
      const lab = window as unknown as Lab;
      const menu = row ? lab.rowMenu : lab.menu;
      const focused = document.activeElement as HTMLElement | null;
      const first = menu.element.querySelector('[role="menuitem"]');
      return {
        open: menu.isOpen(), first: focused === first && !!first,
        focus: focused === menu.element ? "surface" : focused?.dataset.id || focused?.id || focused?.localName,
        visible: !!menu.element.getClientRects().length, inert: !!menu.element.closest("[inert]"), ...lab.focusTrace,
      };
    }, row);
    console.log(browserName, scenario, key, JSON.stringify(result));
    if (scenario === "pointer pending" && result.late) {
      throw new Error(`the key came too late, ${result.elapsed} ms: menu already took focus before ${key} arrived`);
    }
    assert.equal(result.open, true);
    assert.equal(result.visible, true);
    assert.equal(result.inert, false);
    assert.equal(result.first, true, "the keyboard shortcut should focus the first menu item");
  });
}

test("point placement, secondary click, normal activation and keyboard focus return", async ({ page }) => {
  await visit(page);
  const opener = page.locator("#anchor");
  await opener.click();
  assert.deepEqual(await page.evaluate(() => [(window as unknown as Lab).clicks, (window as unknown as Lab).menu.isOpen()]), [1, false]);
  await opener.click({ button: "right", position: { x: 40, y: 30 } });
  await open(page);
  const style = await page.evaluate(() => [(window as unknown as Lab).menu.element.style.left, (window as unknown as Lab).menu.element.style.top]);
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
  await page.evaluate(() => { (window as unknown as Lab).menu.openAt(300, 240).open(); });
  await open(page);
  near(await page.evaluate(() => parseFloat((window as unknown as Lab).menu.element.style.left)), 100);
  await page.locator("#outside").click();
  await page.locator("#outside").focus();
  await active(page, "outside");
  assert.equal(await page.evaluate(() => (window as unknown as Lab).menu.isOpen()), false);
  const native = await page.locator("#manual").evaluate(node => node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })));
  assert.equal(native, true);
});

test("point placement uses client pixels with a zoomed opener", async ({ page }) => {
  await visit(page);
  await page.evaluate(() => {
    document.getElementById("anchor")!.style.zoom = "0.5";
    (window as unknown as Lab).menu.openAt(320, 220);
  });
  await open(page);
  near(await page.evaluate(() => (window as unknown as Lab).menu.element.getBoundingClientRect().left), 320);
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
  assert.equal(await page.evaluate(() => (window as unknown as Lab).openings), 0);
  assert.equal(await trigger.evaluate((node, init) => node.dispatchEvent(new PointerEvent("contextmenu", init)), pointer), false);
  await page.clock.runFor(200);
  assert.equal(await page.evaluate(() => (window as unknown as Lab).openings), 1);
  assert.equal(await page.locator(".mtrl-tooltip--visible").count(), 0);
  const item = page.getByRole("menuitem", { name: "First" });
  await item.dispatchEvent("pointerup", pointer);
  await item.dispatchEvent("click", { ...pointer, detail: 1 });
  assert.deepEqual(await page.evaluate(() => [(window as unknown as Lab).selections, (window as unknown as Lab).clicks, (window as unknown as Lab).menu.isOpen()]), [0, 0, true]);
  await page.keyboard.press("Escape");
  await trigger.dispatchEvent("pointerdown", { ...pointer, pointerId: 8 });
  await trigger.dispatchEvent("pointerup", { ...pointer, pointerId: 8 });
  await trigger.dispatchEvent("click", { detail: 1, clientX: 150, clientY: 145, bubbles: true });
  assert.equal(await page.evaluate(() => (window as unknown as Lab).clicks), 1);
});

test("deferred and custom element menus retain point anchoring", async ({ page }) => {
  await visit(page);
  const retained = await page.evaluate(async () => {
    const lab = window as unknown as Lab;
    const event = new MouseEvent("contextmenu");
    let preserved = false;
    lab.deferred.on("open", payload => { preserved = payload.originalEvent === event; });
    lab.deferred.openAt(270, 210, event);
    await lab.deferred.preload();
    return preserved;
  });
  assert(retained);
  await page.waitForFunction(() => (window as unknown as Lab).deferred.element?.classList.contains("mtrl-menu--visible"));
  near(await page.evaluate(() => parseFloat((window as unknown as Lab).deferred.element!.style.left)), 270);
  const element = page.locator("m-menu");
  await element.evaluate(host => (host as MenuElement).showAt(300, 280));
  const shadowMenu = element.locator(".mtrl-menu--visible");
  await shadowMenu.waitFor({ state: "visible" });
  near(await shadowMenu.evaluate(node => parseFloat((node as HTMLElement).style.left)), 300);
  await page.locator("#elementAnchor").click({ button: "right", position: { x: 15, y: 10 } });
  near(await shadowMenu.evaluate(node => parseFloat((node as HTMLElement).style.left)), 115);
});

const pauseClock = async (page: Page) => {
  const start = new Date("2026-12-23T00:00:00Z");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
};

for (const activation of ["right-click", "openAt"]) {
  test(`Escape returns from ${activation} to the row action`, async ({ page }) => {
    await visit(page);
    await page.evaluate(() => (window as unknown as Lab).mountRow());
    const action = page.locator("#rowAction");
    await action.focus();
    if (activation === "right-click") await action.click({ button: "right" });
    else await page.evaluate(() => (window as unknown as Lab).rowMenu.openAt(150, 400));
    await page.waitForFunction(() => document.activeElement?.closest(".mtrl-menu"));
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "rowAction");
  });
}

test("Escape returns from right-click on row action instead of a stale focused trailing sibling", async ({ page }) => {
  await visit(page);
  await page.evaluate(() => {
    const row = document.getElementById("row")!;
    row.className = "mtrl-list__item";
    const sibling = document.createElement("button");
    sibling.id = "trailing";
    sibling.textContent = "Options";
    sibling.style.cssText = "top:380px;left:300px;width:100px;height:40px;";
    row.append(sibling);
    sibling.focus();
    (window as unknown as Lab).mountRow();
  });
  await page.locator("#rowAction").click({ button: "right" });
  await page.waitForFunction(() => document.activeElement?.closest(".mtrl-menu"));
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "rowAction");
});

test.describe("native touch input", () => {
  engines("chromium");
  test.use({ contextOptions: { hasTouch: true } });

  for (const [mode, winner] of [
    ["delegated-tooltip", "menu"],
    ["outer-selection", "menu"],
    ["primary-tooltip", "selection"],
  ]) {
    for (const inputType of ["native", "synthetic"]) {
      test(`${inputType} touch arbitrates ${mode}`, async ({ page }) => {
        await pauseClock(page);
        await visit(page);
        await page.evaluate(mode => (window as unknown as Lab).mountRow(mode), mode);
        const action = page.locator("#rowAction");
        await action.focus();
        const cdp = await page.context().newCDPSession(page);
        const touch = { pointerType: "touch", pointerId: 7, isPrimary: true, button: 0, clientX: 150, clientY: 400, bubbles: true, composed: true, cancelable: true };
        if (inputType === "native") await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 150, y: 400 }] });
        else await action.dispatchEvent("pointerdown", touch);
        await page.clock.runFor(499);
        assert.deepEqual(await page.evaluate(() => (window as unknown as Lab).rowOutcomes), []);
        await page.clock.runFor(200);
        if (inputType === "native") await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        else {
          await action.dispatchEvent("pointerup", touch);
          await action.dispatchEvent("click", { ...touch, detail: 1 });
        }
        assert.deepEqual(await page.evaluate(() => (window as unknown as Lab).rowOutcomes), [winner]);
        if (winner === "menu") {
          await page.keyboard.press("Escape");
          assert.equal(await page.evaluate(() => document.activeElement?.id), "rowAction");
        }
      });
    }
  }

  for (const change of ["row identity", "disabled action"]) {
    test(`a pressed row cancels when its ${change} changes`, async ({ page }) => {
      await pauseClock(page);
      await visit(page);
      await page.evaluate(() => (window as unknown as Lab).mountRow());
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 150, y: 400 }] });
      await page.evaluate(change => {
        if (change === "row identity") document.getElementById("row")!.dataset.id = "replacement";
        else document.querySelector<HTMLButtonElement>("#rowAction")!.disabled = true;
      }, change);
      await page.clock.runFor(500);
      assert.deepEqual(await page.evaluate(() => (window as unknown as Lab).rowOutcomes), []);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    });
  }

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
      const { clicks, menu, openings, selections } = window as unknown as Lab;
      return [clicks, menu.isOpen(), openings, selections];
    }), [0, true, 1, 0]);
    await page.keyboard.press("Escape");
    await page.clock.runFor(400);
    await page.touchscreen.tap(150, 145);
    assert.deepEqual(await page.evaluate(() => {
      const { clicks, menu } = window as unknown as Lab;
      return [clicks, menu.isOpen()];
    }), [1, false]);
  });

  test("native touch hold on row action returns focus to it instead of a stale focused trailing sibling", async ({ page }) => {
    await pauseClock(page);
    await visit(page);
    await page.evaluate(() => {
      const row = document.getElementById("row")!;
      row.className = "mtrl-list__item";
      const sibling = document.createElement("button");
      sibling.id = "trailing";
      sibling.textContent = "Options";
      sibling.style.cssText = "top:380px;left:300px;width:100px;height:40px;";
      row.append(sibling);
      sibling.focus();
      (window as unknown as Lab).mountRow();
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 150, y: 400 }] });
    await page.clock.runFor(710);
    assert.equal(await page.evaluate(() => (window as unknown as Lab).rowMenu.isOpen()), true);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.clock.runFor(250);
    assert.deepEqual(await page.evaluate(() => (window as unknown as Lab).rowOutcomes), ["menu"]);
    await page.keyboard.press("Escape");
    await page.clock.runFor(300);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "rowAction");
  });

  test("native touch hold cancels when the pressed row action becomes hidden before commit", async ({ page }) => {
    await pauseClock(page);
    await visit(page);
    await page.evaluate(() => {
      const row = document.getElementById("row")!;
      row.className = "mtrl-list__item";
      (window as unknown as Lab).mountRow();
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 150, y: 400 }] });
    await page.clock.runFor(190);
    await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>("#rowAction")!.hidden = true;
    });
    await page.clock.runFor(520);
    assert.equal(await page.evaluate(() => (window as unknown as Lab).rowMenu.isOpen()), false);
    assert.deepEqual(await page.evaluate(() => (window as unknown as Lab).rowOutcomes), []);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  });
});


test("delayed restoreFocusToOpener frame from Escape does not steal focus from a reopened menu", async ({ page }) => {
  await visit(page);
  const opener = page.locator("#anchor");
  await opener.click();
  await opener.click({ button: "right", position: { x: 40, y: 30 } });
  await open(page);
  await page.waitForFunction(() => (window as unknown as Lab).menu.element.contains(document.activeElement));
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    const origCancel = window.cancelAnimationFrame.bind(window);
    const queued = new Map<number, FrameRequestCallback>();
    let next = 1;
    w.__rafQueue = queued;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = next++;
      queued.set(id, cb);
      return id;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => {
      if (!queued.delete(id)) origCancel(id);
    }) as typeof window.cancelAnimationFrame;
    w.__flushRaf = () => {
      const list = [...queued];
      queued.clear();
      for (const [, cb] of list) cb(performance.now());
    };
  });
  await page.keyboard.press("Escape");
  const afterEscape = await page.evaluate(() => ({
    open: (window as unknown as Lab).menu.isOpen(),
    queued: ((window as unknown as { __rafQueue: Map<number, unknown> }).__rafQueue).size,
  }));
  assert.equal(afterEscape.open, false);
  assert.equal(afterEscape.queued, 1);
  await opener.press("ContextMenu");
  await page.waitForFunction(
    () => (window as unknown as Lab).menu.isOpen() && document.activeElement?.getAttribute("role") === "menuitem",
    undefined,
    { polling: 10 },
  );
  const beforeFlush = await page.evaluate(() => ({
    activeRole: document.activeElement?.getAttribute("role") ?? null,
    open: (window as unknown as Lab).menu.isOpen(),
  }));
  assert.equal(beforeFlush.open, true);
  assert.equal(beforeFlush.activeRole, "menuitem");
  await page.evaluate(() => (window as unknown as { __flushRaf: () => void }).__flushRaf());
  const afterFlush = await page.evaluate(() => ({
    activeRole: document.activeElement?.getAttribute("role") ?? null,
    open: (window as unknown as Lab).menu.isOpen(),
  }));
  assert.equal(afterFlush.open, true);
  assert.equal(afterFlush.activeRole, "menuitem");
});
