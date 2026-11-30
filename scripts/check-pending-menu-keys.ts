import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";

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
const server = Bun.serve({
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
  cancel?: "Escape" | "Enter" | "Space" | "Tab" | "blur" | "pointer";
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
  { name: "Enter toggles", keys: ["ArrowDown"], cancel: "Enter" },
  { name: "Space toggles", keys: ["ArrowDown"], cancel: "Space" },
  { name: "Tab", keys: ["ArrowDown"], cancel: "Tab", active: "outside" },
  { name: "Blur", keys: ["ArrowDown"], cancel: "blur", active: "outside" },
  { name: "Pointer outside", keys: ["ArrowDown"], cancel: "pointer" },
  { name: "Escape and reopen", keys: ["ArrowDown"], cancel: "Escape", reopen: true },
];
const warmCase: Test = { name: "Warm", keys: [] };
const count = 3 * 3 * cases.length + 1;
const failures: string[] = [];
try {
  for (const engine of [chromium, firefox, webkit]) {
    const browser = await engine.launch();
    let passed = 0;
    try {
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      for (const mode of modes) {
        const warm = mode === "split-element"; // Importing the element also imports the menu declaration's factory.
        for (const delay of warm ? [0] : [0, 32, 64]) {
          for (const test of warm ? [warmCase] : cases) {
            const id = String(next++);
            let release!: () => void;
            const ready = new Promise<void>(resolveReady => { release = resolveReady; });
            const gate = { ready, release, requests: 0 };
            if (!warm) gates.set(id, gate);
            try {
              errors.length = 0;
              await page.goto(new URL(`${id}/page.html?mode=${mode}`, server.url).href, { waitUntil: "commit" });
              await page.waitForFunction(() => window.readMenu?.()?.active === "opener", undefined, { timeout: 2500 });
              await page.keyboard.press("Enter");
              if (warm) {
                await focus(page, "alpha");
                await page.keyboard.press("ArrowDown");
                await focus(page, "beta");
                await page.keyboard.press("Escape");
                await focus(page, "opener");
                assert.deepEqual((await read(page)).events, ["open", "close"]);
              } else {
                assert.deepEqual(await read(page), { open: true, active: "opener", popup: false, events: ["open"] });
                if (delay) await Bun.sleep(delay);
                for (const key of test.keys) await page.keyboard.press(key);
                if (test.cancel) {
                  if (test.cancel === "blur") await page.locator("#outside").focus();
                  else if (test.cancel === "pointer") await page.locator("#outside-pointer").click();
                  else await page.keyboard.press(test.cancel);
                  assert.deepEqual(await read(page), { open: false, active: test.reopen ? "opener" : (test.active ?? "opener"), popup: false, events: ["open", "close"] });
                  if (test.reopen) await page.keyboard.press("Enter");
                }
                gate.release();
                await page.waitForFunction(() => window.menuModuleLoaded === true, undefined, { timeout: 2500 });
                assert.equal(gate.requests, 1, "one menu request, including a reopen while it is pending");
                if (test.cancel && !test.reopen) {
                  await page.evaluate(() => new Promise(requestAnimationFrame));
                  assert.deepEqual(await read(page), { open: false, active: test.active ?? "opener", popup: false, events: ["open", "close"] });
                } else {
                  await focus(page, test.active ?? "alpha");
                  assert.deepEqual((await read(page)).events, test.reopen ? ["open", "close", "open"] : ["open"]);
                }
              }
              assert.deepEqual(errors, []);
              passed++;
            } catch (error) {
              const description = `${engine.name()} ${mode} ${delay} ms ${test.name}`;
              const detail = `${description}: ${String(error)}${errors.length ? `\n${errors.join("\n")}` : ""}`;
              console.error(detail);
              failures.push(description);
            } finally {
              gate.release();
              gates.delete(id);
            }
          }
        }
      }
    } finally {
      await browser.close();
    }
    console.log(`${engine.name()}: ${passed}/${count} pending-menu keyboard cases passed`);
  }
} finally {
  server.stop(true);
}
assert.equal(failures.length, 0, `${failures.length} pending-menu keyboard cases failed`);
