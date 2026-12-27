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

const fixture = (mode: Mode, presentation: "list" | "menu" = "menu", recordChanges = false): string => {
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
      const component = create({ ariaLabel: "Actions", text: "Action", presentation: "${presentation}", items });
      component.on("${open}", () => events.push("open"));
      component.on("${close}", () => events.push("close"));
      component.on("select", ({ value }) => events.push("select:" + value));
      ${recordChanges && split ? 'component.on("change", () => events.push("change"));' : ""}
      mount.append(component.element);
      root = document;
    } else {
      const host = document.createElement("m-${name}");
      host.setAttribute("presentation", "${presentation}");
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

const eagerModes = ["menu-factory", "menu-submenu", "menu-element"] as const;

const selectModes = ["select-submenu", "select-listbox"] as const;

const eagerFixture = (
  mode: typeof eagerModes[number] | typeof selectModes[number],
  layer: string | null,
): string => `
  import createMenu from "./dist/components/menu/index.js";
  import createSelect from "./dist/components/select/index.js";
  import { defineMenu } from "./dist/elements/menu.js";
  import "./dist/elements/css/menu.js";
  const items = ${JSON.stringify(items)};
  const events = [];
  let trigger = document.createElement("button");
  trigger.id = "opener";
  trigger.type = "button";
  trigger.textContent = "Actions";
  const mount = document.getElementById("mount");
  if (${!mode.startsWith("select-")}) mount.append(trigger);
  let surface;
  let isOpen;
  if (${mode.startsWith("select-")}) {
    const options = items.map((item, index) => ${mode === "select-submenu"} && index === 2
      ? { ...item, hasSubmenu: true, submenu: [{ id: "child", text: "Child" }] } : item);
    const select = createSelect({
      label: "Actions", options,
      ...(${layer === "top"} ? { layer: "top" } : {}),
      ...(${layer === "portal"} ? { menu: { container: document.body } } : {}),
    });
    select.on("open", () => events.push("open"));
    select.on("close", () => events.push("close"));
    select.on("change", ({ value }) => events.push("select:" + value));
    mount.append(select.element);
    trigger = select.textField.input;
    trigger.id = "opener";
    surface = () => document.querySelector(".mtrl-menu");
    isOpen = () => select.isOpen();
  } else if (${mode === "menu-element"}) {
    const host = document.createElement("m-menu");
    host.setAttribute("anchor", trigger.id);
    for (const { id, text } of items) {
      const item = document.createElement("m-menu-item");
      item.setAttribute("value", id);
      item.textContent = text;
      host.append(item);
    }
    host.addEventListener("open", () => events.push("open"));
    host.addEventListener("close", () => events.push("close"));
    host.addEventListener("select", ({ detail }) => events.push("select:" + detail.value));
    mount.append(host);
    defineMenu();
    surface = () => host.shadowRoot.querySelector(".mtrl-menu");
    isOpen = () => host.hasAttribute("open");
  } else {
    if (${mode === "menu-submenu"}) {
      items[2].hasSubmenu = true;
      items[2].submenu = [{ id: "child", text: "Child" }];
    }
    const menu = createMenu({
      opener: trigger, items, ...(${layer === "top"} ? { layer: "top" } : {}),
    });
    menu.on("open", () => events.push("open"));
    menu.on("close", () => events.push("close"));
    menu.on("select", ({ value }) => events.push("select:" + value));
    surface = () => menu.element;
    isOpen = () => menu.isOpen();
  }
  trigger.focus();
  window.readMenu = () => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return {
      open: isOpen(),
      active: active === surface() ? "surface" : active?.getAttribute("data-id") ?? active?.id ?? null,
      popup: !!surface()?.isConnected,
      events: events.slice(),
    };
  };
`;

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
          <input id="outside" aria-label="Outside" style="position:absolute;top:470px;left:300px">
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
        const eager = [...eagerModes, ...selectModes].find(candidate => candidate === url.searchParams.get("mode"));
        if (eager) return new Response(eagerFixture(eager, url.searchParams.get("layer")), { headers: { "Content-Type": "text/javascript" } });
        const mode = modes.find(candidate => candidate === url.searchParams.get("mode"));
        const presentation = url.searchParams.get("presentation") === "list" ? "list" : "menu";
        return new Response(mode && fixture(mode, presentation, url.searchParams.has("recordChanges")), { headers: { "Content-Type": "text/javascript" } });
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

test("eager menu navigation waits for initial focus", async ({ page, browserName }) => {
  const cases = [
    { name: "Down", keys: ["ArrowDown"], active: "beta" },
    { name: "Up", keys: ["ArrowUp"], active: "birch" },
    { name: "Home", keys: ["End", "Home", "ArrowDown"], active: "beta" },
    { name: "End", keys: ["End"], active: "birch" },
    { name: "Two arrows", keys: ["ArrowDown", "ArrowDown"], active: "birch" },
    { name: "Escape", keys: ["ArrowDown", "Escape"], active: "opener", closed: true },
    { name: "Tab", keys: ["ArrowDown", "Tab"], active: "outside", closed: true },
    { name: "Pointer", keys: [], active: "surface", pointer: true },
  ];
  const failures: string[] = [];
  await page.clock.install();
  for (const mode of eagerModes) {
    for (const delay of [0, 40, 80]) {
      for (const { name, keys, active, closed, pointer } of cases) {
        const description = `${browserName} ${mode} ${delay} ms ${name}`;
        await page.goto(new URL(`${next++}/page.html?mode=${mode}`, server.url).href);
        await focus(page, "opener");
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
        try {
          if (pointer) await page.locator("#opener").click();
          else await page.keyboard.press("Enter");
          const opening = await read(page);
          assert.equal(opening.open, true);
          assert.equal(opening.popup, true);
          assert.deepEqual(opening.events, ["open"]);
          if (delay) await page.clock.runFor(delay);
          if (!pointer) {
            assert.equal((await read(page)).active, "opener", "initial focus has not reached the menu");
            for (const key of keys) await page.keyboard.press(key);
            if (!closed) assert.equal((await read(page)).active, "opener", "navigation must wait for initial focus");
          }
          await page.clock.runFor(250);
          const settled = await read(page);
          assert.equal(settled.active, active, "focus after opening settles");
          assert.equal(settled.open, !closed);
          assert.deepEqual(settled.events, closed ? ["open", "close"] : ["open"]);
          if (pointer) {
            await page.keyboard.press("ArrowDown");
            assert.equal((await read(page)).active, "alpha", "the first arrow after pointer open marks the first item");
            await page.keyboard.press("Enter");
            assert.deepEqual((await read(page)).events, ["open", "select:alpha", "close"]);
          }
        } catch (error) {
          failures.push(`${description}: ${String(error)}`);
        } finally {
          await page.clock.resume();
        }
      }
    }
  }
  console.log(`${browserName}: ${eagerModes.length * 3 * cases.length - failures.length} eager-menu keyboard cases passed`);
  assert.equal(failures.length, 0, failures.join("\n"));
});

test("opening menu activation requires queued navigation", async ({ page, browserName }) => {
  const cases = [
    { name: "Double Enter", keys: ["Enter"], active: "alpha" },
    { name: "Double Space", opening: "Space", keys: ["Space"], active: "alpha" },
    { name: "Down then Enter", keys: ["ArrowDown", "Enter"], selected: "beta" },
    { name: "Down then Space", keys: ["ArrowDown", "Space"], selected: "beta" },
    { name: "Type-ahead then Enter", keys: ["b", "Enter"], selected: "beta" },
    { name: "Repeat after Down", keys: ["ArrowDown"], active: "beta", repeat: true },
  ];
  const failures: string[] = [];
  await page.clock.install();
  for (const mode of [...eagerModes, "select-submenu"]) {
    for (const delay of [0, 40, 80]) {
      for (const { name, opening = "Enter", keys, selected, active, repeat } of cases) {
        const description = `${browserName} ${mode} ${delay} ms ${name}`;
        await page.goto(new URL(`${next++}/page.html?mode=${mode}`, server.url).href);
        await focus(page, "opener");
        // Warm the select's lazy module so the measured window begins during
        // the same opening phase for all four kinds of opener.
        if (mode === "select-submenu") {
          await page.evaluate(() => import(new URL("./dist/components/menu/index.js", location.href).href));
        }
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
        try {
          if (repeat) await page.keyboard.down(opening);
          else await page.keyboard.press(opening);
          if (delay) await page.clock.runFor(delay);
          assert.equal((await read(page)).active, "opener", "initial focus has not reached the menu");
          for (const key of keys) await page.keyboard.press(key);
          if (repeat) await page.keyboard.down(opening);
          assert.deepEqual((await read(page)).events, ["open"]);
          await page.clock.runFor(250);
          const settled = await read(page);
          assert.deepEqual(settled.events, selected ? ["open", "select:" + selected, "close"] : ["open"]);
          assert.equal(settled.open, !selected);
          assert.equal(settled.active, selected ? "opener" : active);
        } catch (error) {
          failures.push(`${description}: ${String(error)}`);
        } finally {
          if (repeat) await page.keyboard.up(opening);
          await page.clock.resume();
        }
      }
    }
  }
  console.log(`${browserName}: ${4 * 3 * cases.length - failures.length} opening-menu activation cases passed`);
  assert.equal(failures.length, 0, failures.join("\n"));
});

test("pointer inside an opening popup leaves dismissal to the click", async ({ page, browserName }) => {
  const cases = [
    { mode: "menu-factory", layer: "inline", hold: true },
    { mode: "menu-factory", layer: "top", hold: true },
    { mode: "menu-submenu", layer: "inline", hold: true },
    { mode: "menu-element", layer: "top", hold: true },
    { mode: "select-submenu", layer: "inline", hold: false },
    { mode: "select-submenu", layer: "portal", hold: false },
    { mode: "select-submenu", layer: "top", hold: false },
    { mode: "select-listbox", layer: "inline", hold: false },
    { mode: "select-listbox", layer: "top", hold: false },
  ];
  const failures: string[] = [];
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  for (const { mode, layer, hold } of cases) {
    await page.goto(new URL(`${next++}/page.html?mode=${mode}&layer=${layer}`, server.url).href);
    await focus(page, "opener");
    if (mode.startsWith("select-")) {
      await page.evaluate(() => import(new URL("./dist/components/menu/index.js", location.href).href));
    }
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    try {
      await page.keyboard.press("Enter");
      if (mode !== "select-listbox") await page.keyboard.press("ArrowDown");
      await page.clock.runFor(60);
      const option = page.locator(".mtrl-menu--visible [data-id=alpha]");
      if (hold) {
        // Keep focus on the opener during the press, so blur cannot drop the
        // queue before we verify that pointerdown already did.
        await option.evaluate(item => item.addEventListener("mousedown", event => event.preventDefault(), { once: true }));
      }
      const rect = await option.boundingBox();
      assert.ok(rect, "the menu item is painted while initial focus is pending");
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.mouse.down();
      assert.deepEqual((await read(page)).events, ["open"], "an inside pointerdown must keep the menu open");
      if (hold) {
        await page.clock.runFor(130);
        assert.equal((await read(page)).active, "alpha", "the press drops queued navigation");
      }
      await page.mouse.up();
      await page.clock.runFor(650);
      const settled = await read(page);
      assert.deepEqual(settled.events, ["open", "select:alpha", "close"]);
      assert.equal(settled.active, "opener", "focus returns to the opener after selection");
    } catch (error) {
      failures.push(`${mode} ${layer}: ${String(error)}`);
    } finally {
      await page.mouse.up();
      await page.clock.resume();
    }
  }
  console.log(`${browserName}: ${cases.length - failures.length}/${cases.length} opening-popup pointer cases passed`);
  assert.equal(failures.length, 0, failures.join("\n"));
});

test("split button and FAB keep normal click order during keyboard opening", async ({ page }) => {
  test.setTimeout(30_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  for (const mode of modes) {
    for (const presentation of mode.startsWith("fab") ? ["menu", "list"] : ["menu"]) {
      await page.goto(new URL(`${next++}/page.html?mode=${mode}&presentation=${presentation}&recordChanges`, server.url).href);
      await focus(page, "opener");
      await page.evaluate(() => import(new URL("./dist/components/menu/index.js", location.href).href));
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
      try {
        await page.keyboard.press("Enter");
        if (presentation === "menu") {
          await page.locator(".mtrl-menu").waitFor({ state: "attached", timeout: 1_800 });
        }
        await page.clock.runFor(60);
        const description = `${mode} ${presentation}`;
        const selecting = mode === "split-factory" ? ["open", "change"] : ["open"];
        assert.deepEqual((await read(page)).events, selecting, description);
        if (presentation === "menu") assert.equal((await read(page)).active, "opener", description);
        const option = presentation === "list"
          ? page.locator(".mtrl-fab-menu__item").nth(1)
          : page.locator(".mtrl-menu--visible [data-id=beta]");
        const rect = await option.boundingBox({ timeout: 1_800 });
        assert.ok(rect, description);
        await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
        await page.mouse.down();
        assert.deepEqual((await read(page)).events, selecting, description);
        await page.mouse.up();
        await page.clock.runFor(700);
        const settled = await read(page);
        assert.deepEqual(settled.events, mode === "split-factory"
          ? ["open", "change", "select:beta", "close", "change"]
          : ["open", "select:beta", "close"], description);
        assert.equal(settled.active, "opener", description);
      } finally {
        await page.mouse.up();
        await page.clock.resume();
      }
    }
  }
});
