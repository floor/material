/**
 * Pending menu keyboard cases across split-button and fab-menu factories and
 * custom elements.
 *
 * Converted from scripts/check-pending-menu-keys.ts.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test, type Page } from "./fixtures";

const dist = resolve(process.env.MENU_TEST_DIST ?? "dist");

const items = [
  { id: "alpha", text: "Alpha" },
  { id: "beta", text: "Beta" },
  { id: "birch", text: "Birch" },
];
const modes = ["split-factory", "fab-factory", "fab-element", "split-element"] as const;
type Mode = typeof modes[number];

const fixture = (mode: Mode): string => {
  const split = mode.startsWith("split");
  const name = split ? "split-button" : "fab-menu";
  const factory = mode.endsWith("factory");
  const open = split && factory ? "expand" : "open";
  const close = split && factory ? "collapse" : "close";
  return `
    ${factory ? `import create from "./dist/components/${name}/index.js";` : `
      import "./dist/elements/css/${name}.js";
      import { ${split ? "defineSplitButton" : "defineFabMenu"} as define } from "./dist/elements/${name}.js";`}
    const items = ${JSON.stringify(items)};
    const events = [];
    const mount = document.getElementById("mount");
    let root;
    if (${factory}) {
      const component = create({ ariaLabel: "Actions", text: "Action", presentation: "menu", items });
      component.on("${open}", () => events.push("open"));
      component.on("${close}", () => events.push("close"));
      component.on("select", ({ value }) => events.push("select:" + value));
      mount.append(component.element);
      root = document;
    } else {
      const host = document.createElement("m-${name}");
      host.setAttribute("presentation", "menu");
      host.setAttribute("label", "Action");
      host.setAttribute("aria-label", "Actions");
      for (const item of items) {
        const child = document.createElement("${split ? "m-menu-item" : "m-fab-menu-item"}");
        child.setAttribute("value", item.id);
        child.textContent = item.text;
        host.append(child);
      }
      host.addEventListener("open", () => events.push("open"));
      host.addEventListener("close", () => events.push("close"));
      host.addEventListener("select", ({ detail }) => events.push("select:" + detail.value));
      mount.append(host);
      define();
      root = host.shadowRoot;
    }
    const trigger = root.querySelector(".mtrl-${split ? "split-button__trailing" : "fab-menu__fab"}");
    trigger.focus();
    window.readMenu = () => ({
      open: trigger.getAttribute("aria-expanded") === "true",
      active: root.activeElement === trigger ? "opener" : root.activeElement?.getAttribute("data-id") ?? document.activeElement?.id ?? null,
      popup: !!root.querySelector(".mtrl-menu"),
      events: events.slice(),
    });
  `;
};

type Reading = { open: boolean; active: string | null; popup: boolean; events: string[] };
declare global {
  interface Window {
    readMenu?: () => Reading;
    menuModuleLoaded?: boolean;
  }
}
type Gate = { release(): void; ready: Promise<void>; requests: number };
const gates = new Map<string, Gate>();
let next = 0;
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const [, id, ...parts] = url.pathname.split("/");
      const name = parts.join("/");
      if (name === "page.html") {
        return new Response(`<!doctype html><html data-theme="baseline">
          <link rel="stylesheet" href="dist/styles.css">
          <div id="mount" style="position:absolute;top:250px;left:300px"></div>
          <button id="outside" style="position:absolute;top:470px;left:300px">Outside</button>
          <div id="outside-pointer" style="width:80px;height:40px" onmousedown="event.preventDefault()">Outside pointer</div>
          <script type="module" src="fixture.js${url.search}"></script>`,
        { headers: { "Content-Type": "text/html" } });
      }
      if (name === "fixture.js") {
        if (url.searchParams.get("mode") === "context-deferred") {
          return new Response(`
            import { createDeferredMenu } from "./dist/components/menu/deferred.js";
            const items = ${JSON.stringify(items)};
            const events = [];
            const mount = document.getElementById("mount");
            const trigger = document.createElement("button");
            trigger.id = "opener";
            trigger.textContent = "Context opener";
            mount.append(trigger);
            const menu = createDeferredMenu({ opener: trigger, contextMenu: true, offset: 0, items });
            menu.on("open", () => events.push("open"));
            menu.on("close", () => events.push("close"));
            trigger.focus();
            window.readMenu = () => {
              const popup = document.querySelector(".mtrl-menu");
              const rect = popup?.getBoundingClientRect();
              const openerRect = trigger.getBoundingClientRect();
              return {
                open: menu.isOpen(),
                active: document.activeElement === trigger ? "opener" : document.activeElement?.getAttribute("data-id") ?? document.activeElement?.id ?? null,
                popup: !!popup,
                visible: !!popup?.classList.contains("mtrl-menu--visible"),
                events: events.slice(),
                menuLeft: rect?.left ?? null,
                menuTop: rect?.top ?? null,
                openerLeft: openerRect.left,
                openerBottom: openerRect.bottom,
              };
            };
          `, { headers: { "Content-Type": "text/javascript" } });
        }
        const mode = modes.find(candidate => candidate === url.searchParams.get("mode"));
        return new Response(mode && fixture(mode), { headers: { "Content-Type": "text/javascript" } });
      }
      if (!name.startsWith("dist/")) return new Response(null, { status: 404 });
      const path = resolve(dist, name.slice(5));
      if (!path.startsWith(dist + "/")) return new Response(null, { status: 404 });
      if (name === "dist/components/menu/index.js") {
        const gate = gates.get(id);
        if (gate) {
          gate.requests++;
          await gate.ready;
          return new Response((await Bun.file(path).text()) + "\nwindow.menuModuleLoaded = true;\n", {
            headers: { "Content-Type": "text/javascript", "Cache-Control": "no-store" },
          });
        }
      }
      return new Response(Bun.file(path), { headers: { "Cache-Control": "no-store" } });
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

const read = (page: Page) => page.evaluate(() => window.readMenu!());
const focus = async (page: Page, expected: string) => {
  try {
    await page.waitForFunction(value => window.readMenu?.()?.active === value, expected, { timeout: 1800 });
  } catch {
    assert.equal((await read(page)).active, expected, "focused menu item");
  }
};

type Test = {
  name: string;
  keys: string[];
  active?: string;
  cancel?: "Escape" | "Tab" | "blur" | "pointer";
  selected?: string;
  held?: boolean;
  reopen?: boolean;
};
const cases: Test[] = [
  { name: "Down", keys: ["ArrowDown"], active: "beta" },
  { name: "Up", keys: ["ArrowUp"], active: "birch" },
  { name: "Home", keys: ["End", "Home", "ArrowDown"], active: "beta" },
  { name: "End", keys: ["End"], active: "birch" },
  { name: "Letters", keys: ["b", "i"], active: "birch" },
  { name: "Ordered navigation", keys: ["ArrowDown", "ArrowDown", "End", "ArrowUp"], active: "beta" },
  { name: "Escape", keys: ["ArrowDown"], cancel: "Escape" },
  { name: "Enter chooses once", keys: ["ArrowDown", "Enter", "End", "Enter"], selected: "beta" },
  { name: "Space chooses once", keys: ["b", "i", "Space"], selected: "birch" },
  { name: "Held Enter crosses initial focus", keys: [], held: true },
  { name: "Tab", keys: ["ArrowDown"], cancel: "Tab", active: "outside" },
  { name: "Blur", keys: ["ArrowDown"], cancel: "blur", active: "outside" },
  { name: "Pointer outside", keys: ["ArrowDown"], cancel: "pointer" },
  { name: "Escape and reopen", keys: ["ArrowDown"], cancel: "Escape", reopen: true },
];
const count = modes.length * 3 * cases.length;

test.use({ plainChromium: true });

test("pending menu keyboard cases", async ({ page, browserName }) => {
  const failures: string[] = [];
  let passed = 0;
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const mode of modes) {
    const warm = mode === "split-element"; // Importing the element also imports the menu declaration's factory.
    if (warm) await page.clock.install();
    for (const delay of [0, 32, 64]) {
      for (const testCase of cases) {
        const id = String(next++);
        let release!: () => void;
        const ready = new Promise<void>(resolveReady => { release = resolveReady; });
        const gate = { ready, release, requests: 0 };
        if (!warm) gates.set(id, gate);
        let paused = false;
        try {
          errors.length = 0;
          await page.goto(new URL(`${id}/page.html?mode=${mode}`, server.url).href, { waitUntil: "commit" });
          await page.waitForFunction(() => window.readMenu?.()?.active === "opener", undefined, { timeout: 2500 });
          if (warm) {
            // Drive the pre-focus window without spending it on browser RPCs.
            await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
            paused = true;
          }
          if (testCase.held) await page.keyboard.down("Enter");
          else await page.keyboard.press("Enter");
          const opening = await read(page);
          assert.equal(opening.open, true);
          assert.deepEqual(opening.events, ["open"]);
          if (!warm) assert.deepEqual(opening, { open: true, active: "opener", popup: false, events: ["open"] });
          if (warm) {
            await page.clock.runFor(delay);
            assert.equal((await read(page)).active, "opener", "initial focus has not reached the menu");
          } else if (delay) await Bun.sleep(delay);
          if (testCase.held) await page.keyboard.down("Enter");
          for (const key of testCase.keys) await page.keyboard.press(key);
          if (testCase.cancel) {
            if (testCase.cancel === "blur") await page.locator("#outside").focus();
            else if (testCase.cancel === "pointer") await page.mouse.click(20, 20);
            else await page.keyboard.press(testCase.cancel);
            const closed = await read(page);
            assert.equal(closed.open, false);
            assert.equal(closed.active, testCase.reopen ? "opener" : (testCase.active ?? "opener"));
            assert.deepEqual(closed.events, ["open", "close"]);
            if (testCase.reopen) await page.keyboard.press("Enter");
          }
          gate.release();
          if (paused) {
            await page.clock.resume();
            paused = false;
          }
          if (!warm) {
            await page.waitForFunction(() => window.menuModuleLoaded === true, undefined, { timeout: 2500 });
            assert.equal(gate.requests, 1, "one menu request, including a reopen while it is pending");
          }
          if (testCase.held) {
            await focus(page, "alpha");
            for (const elapsed of [200, 400, 600]) {
              await Bun.sleep(elapsed === 200 ? 80 : 200);
              await page.keyboard.down("Enter");
            }
            assert.equal((await read(page)).active, "alpha");
            assert.deepEqual((await read(page)).events, ["open"]);
            await page.keyboard.up("Enter");
            await page.keyboard.press("Enter");
            await focus(page, "opener");
            assert.deepEqual((await read(page)).events, ["open", "select:alpha", "close"]);
          } else if ((testCase.cancel && !testCase.reopen) || testCase.selected) {
            const expected = ["open", ...(testCase.selected ? ["select:" + testCase.selected] : []), "close"];
            const active = testCase.active ?? "opener";
            await focus(page, active);
            await page.waitForFunction(() => window.readMenu?.()?.open === false, undefined, { timeout: 1800 });
            assert.deepEqual((await read(page)).events, expected);
          } else {
            await focus(page, testCase.active ?? "alpha");
            assert.deepEqual((await read(page)).events, testCase.reopen ? ["open", "close", "open"] : ["open"]);
          }
          assert.deepEqual(errors, []);
          passed++;
        } catch (error) {
          const description = `${browserName} ${mode} ${delay} ms ${testCase.name}`;
          const detail = `${description}: ${String(error)}${errors.length ? `\n${errors.join("\n")}` : ""}`;
          console.error(detail);
          failures.push(description);
        } finally {
          if (paused) await page.clock.resume();
          if (testCase.held) await page.keyboard.up("Enter");
          gate.release();
          gates.delete(id);
        }
      }
    }
  }
  console.log(`${browserName}: ${passed}/${count} pending-menu keyboard cases passed`);
  assert.equal(failures.length, 0, `${failures.length} pending-menu keyboard cases failed`);
});

test("pending ContextMenu and Shift+F10 on a lazy context-menu opener open once beside the focused item", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const key of ["ContextMenu", "Shift+F10"] as const) {
    const id = String(next++);
    let release!: () => void;
    const ready = new Promise<void>(resolveReady => { release = resolveReady; });
    const gate = { ready, release, requests: 0 };
    gates.set(id, gate);
    try {
      errors.length = 0;
      await page.goto(new URL(`${id}/page.html?mode=context-deferred`, server.url).href, { waitUntil: "commit" });
      await page.waitForFunction(() => window.readMenu?.()?.active === "opener", undefined, { timeout: 2500 });
      await page.keyboard.press(key);
      await Bun.sleep(40);
      assert.equal(gate.requests, 1, `${key}: one lazy menu chunk request while pending`);
      gate.release();
      await page.waitForFunction(() => window.menuModuleLoaded === true, undefined, { timeout: 2500 });
      await page.waitForFunction(() => (window.readMenu?.() as { visible?: boolean } | undefined)?.visible === true, undefined, { timeout: 2500 });
      await focus(page, "alpha");
      const reading = await page.evaluate(() => window.readMenu!()) as Reading & { menuLeft: number; menuTop: number; openerLeft: number; openerBottom: number };
      assert.deepEqual(reading.events, ["open"], `${key}: opens once without a double open`);
      assert(Math.abs(reading.menuLeft - reading.openerLeft) <= 2, `${key}: anchored at opener left (${reading.menuLeft} vs ${reading.openerLeft})`);
      assert(Math.abs(reading.menuTop - reading.openerBottom) <= 2, `${key}: anchored at opener bottom (${reading.menuTop} vs ${reading.openerBottom})`);
      await page.keyboard.press("Escape");
      await focus(page, "opener");
      assert.deepEqual((await read(page)).events, ["open", "close"]);
      assert.deepEqual(errors, []);
    } finally {
      gate.release();
      gates.delete(id);
    }
  }
});
