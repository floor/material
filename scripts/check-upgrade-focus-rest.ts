// Real focus on a declarative control before defining its element.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit, type Page } from "playwright";

const dist = resolve(import.meta.dir, "../dist");
const { renderElement } = await import(pathToFileURL(resolve(dist, "ssr/index.js")).href) as typeof import("../src/ssr/index");
const cases = [
  ["tabs", "Tabs", { value: "a" }, '<m-tab value="a">Flights</m-tab><m-tab value="b">Trips</m-tab>', '[role="tab"][data-value="a"]'],
  ["list", "List", { "aria-label": "Fruit" }, '<m-list-item value="a">Apple</m-list-item><m-list-item value="b">Banana</m-list-item>', '[data-id="a"] > button'],
  ["slider", "Slider", { value: 40, "aria-label": "Volume" }, "", '[role="slider"][data-handle-index="0"]'],
  ["select", "Select", { label: "Pet", value: "cat" }, '<m-select-option value="cat">Cat</m-select-option>', '[role="combobox"]'],
  ["button", "Button", {}, "Save", "button"],
  ["card", "Card", { clickable: true, headline: "Details" }, "Card content", '[role="button"]'],
] as const;

const engines = { chromium, firefox, webkit };
const chosen = process.argv.find(arg => arg.startsWith("--engine="))?.split("=")[1];
assert(!chosen || chosen in engines, `Unknown engine: ${chosen}`);
const serve = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const name = new URL(request.url).pathname;
    if (name.startsWith("/dist/")) {
      const path = resolve(dist, name.slice(6));
      if (path.startsWith(dist + "/")) return new Response(Bun.file(path));
    }
    return new Response("<!doctype html><meta charset=utf-8><body></body>", { headers: { "Content-Type": "text/html" } });
  },
});

async function mount(page: Page, component: string, markup: string) {
  await page.goto(serve.url.href);
  await page.setContent(`<!doctype html><meta charset=utf-8>
    <style>body{margin:20px} main{width:450px} m-card{width:250px}</style>
    <input id="before"><main>${markup}</main><input id="after">
    <script type="module">
    import "/dist/elements/css/${component}.js";
    import { define${cases.find(([name]) => name === component)![1]} as define } from "/dist/elements/${component}.js";
    window.upgradeSubject = define;
    </script>`);
  await page.waitForFunction(() => "upgradeSubject" in window);
}

const remember = (page: Page) => page.evaluate(() => {
  const host = document.getElementById("subject")!;
  const node = host.shadowRoot!.activeElement;
  Object.assign(window, { oldFocusSubject: node });
  return node?.matches(":focus-visible");
});

const upgrade = (page: Page) => page.evaluate(() => {
  const define = (window as unknown as { upgradeSubject: () => void }).upgradeSubject;
  define();
});

const read = (page: Page, selector: string) => page.evaluate(selector => {
  const host = document.getElementById("subject")!;
  const node = host.shadowRoot!.activeElement;
  const old = (window as unknown as { oldFocusSubject: Element | null }).oldFocusSubject;
  return {
    target: !!node?.matches(selector),
    ring: node?.matches(":focus-visible") ?? false,
    replaced: !!old && !old.isConnected,
    document: document.activeElement?.localName,
  };
}, selector);

type Subject = typeof cases[number];
const markup = ([component, , attrs, children]: Subject, id = "subject") =>
  renderElement(`m-${component}`, { id, ...attrs }, children);

async function focus(page: Page, engine: string, selector: string, pointer = false) {
  if (pointer) {
    const control = page.locator(`#subject ${selector}`);
    await control.scrollIntoViewIfNeeded();
    const box = await control.boundingBox();
    assert(box, "the server-rendered control has a box");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  } else {
    await page.locator("#before").focus();
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
      if ((await read(page, selector)).target) break;
    }
  }
  return remember(page);
}

const traced = (page: Page) => page.evaluate(() => {
  const host = document.getElementById("subject")!;
  const events: string[] = [];
  for (const name of ["activate", "change", "input", "click", "open"])
    host.addEventListener(name, () => events.push(name));
  Object.assign(window, { focusEvents: events, upgradeScroll: [scrollX, scrollY] });
});

const checkTrace = (page: Page, selector: string) => page.evaluate(selector => {
  const node = document.getElementById("subject")!.shadowRoot!.querySelector(selector)!;
  const view = window as unknown as { focusEvents: string[]; upgradeScroll: [number, number] };
  return {
    events: view.focusEvents, popup: node.getAttribute("aria-expanded") === "true",
    scrolled: view.upgradeScroll[0] !== scrollX || view.upgradeScroll[1] !== scrollY,
  };
}, selector);

const refusals = [
  ["tabs", "older server markup"],
  ["tabs", "stale marker"],
  ["tabs", "duplicate declaration"],
  ["list", "duplicate declaration"],
  ["list", "matching label without a value"],
  ["list", "removed key"],
  ["card", "disabled replacement"],
  ["select", "inert replacement"],
  ["slider", "changed handle mode"],
  ["button", "intervening focus then removal"],
  ["button", "delayed connection"],
] as const;

async function prepareRefusal(page: Page, reason: typeof refusals[number][1]) {
  await page.evaluate(reason => {
    const host = document.getElementById("subject")!;
    const root = host.shadowRoot!;
    const focused = root.activeElement!;
    switch (reason) {
      case "older server markup":
        focused.removeAttribute("data-mtrl-focus-key");
        break;
      case "stale marker": {
        const b = root.querySelector('[role="tab"][data-value="b"]')!;
        b.remove();
        focused.setAttribute("data-value", "b");
        break;
      }
      case "duplicate declaration":
        host.append(host.firstElementChild!.cloneNode(true));
        break;
      case "matching label without a value": {
        const declaration = host.firstElementChild!;
        declaration.textContent = "a";
        declaration.removeAttribute("value");
        break;
      }
      case "removed key":
        host.firstElementChild!.remove();
        break;
      case "disabled replacement":
        host.setAttribute("disabled", "");
        break;
      case "inert replacement":
        host.setAttribute("inert", "");
        break;
      case "changed handle mode":
        host.setAttribute("range", "");
        host.setAttribute("second-value", "80");
        break;
      case "intervening focus then removal": {
        const append = root.append.bind(root);
        root.append = (...nodes) => {
          append(...nodes);
          if (!root.querySelector("button")) return;
          const outside = document.getElementById("after")!;
          outside.focus();
          outside.remove();
        };
        break;
      }
      case "delayed connection": {
        const define = customElements.define.bind(customElements);
        customElements.define = (name, constructor, options) => {
          const Base = constructor as CustomElementConstructor & { prototype: HTMLElement & { connectedCallback(): void } };
          const connected = Base.prototype.connectedCallback;
          define(name, class extends Base {
            connectedCallback() {
              queueMicrotask(() => connected.call(this));
            }
          }, options);
        };
        break;
      }
    }
  }, reason);
}

async function replaceDuringBuild(page: Page, before: string, newValue: string) {
  await page.evaluate(({ before, newValue }) => {
    const root = document.getElementById("subject")!.shadowRoot!;
    const append = root.append.bind(root);
    root.append = (...nodes) => {
      append(...nodes);
      const current = root.querySelector(before);
      if (!current) return;
      const replacement = current.cloneNode(true) as HTMLElement;
      replacement.setAttribute("data-value", newValue);
      current.replaceWith(replacement);
      Object.assign(window, { replacedDuringBuild: replacement });
    };
  }, { before, newValue });
}

let failures = 0;
let checks = 0;
try {
  for (const [name, engine] of Object.entries(engines)) {
    if (chosen && chosen !== name) continue;
    const browser = await engine.launch();
    const check = async (label: string, run: (page: Page) => Promise<void>) => {
      const page = await browser.newPage({ reducedMotion: "reduce" });
      const pageErrors: string[] = [];
      page.on("pageerror", error => pageErrors.push(error.message));
      try {
        await run(page);
        assert.deepEqual(pageErrors, []);
        checks++;
        console.log(`PASS ${name} ${label}`);
      } catch (error) {
        failures++;
        console.error(`FAIL ${name} ${label}: ${String(error)}`);
      } finally {
        await page.close();
      }
    };
    try {
      for (const subject of cases) {
        const [component, , , , selector] = subject;
        for (const pointer of [false, true]) {
          await check(`${component} ${pointer ? "pointer" : "keyboard"} focus`, async page => {
            await mount(page, component, markup(subject));
            const ring = await focus(page, name, selector, pointer);
            const before = await read(page, selector);
            if (!pointer) assert(before.target && ring, "pre-upgrade keyboard focus is visible");
            await traced(page);
            await upgrade(page);
            const after = await read(page, selector);
            assert.equal(after.target, before.target, "upgrade keeps the browser’s focus choice");
            if (before.target) {
              assert.equal(after.document, `m-${component}`);
              assert.equal(after.ring, ring);
              assert.equal(after.replaced, true);
            }
            assert.deepEqual(await checkTrace(page, selector), { events: [], popup: false, scrolled: false });
          });
        }
      }

      for (const [component, reason] of refusals) {
        await check(`${component} ${reason}`, async page => {
          const subject = cases.find(([name]) => name === component)!;
          await mount(page, component, markup(subject));
          assert(await focus(page, name, subject[4]), "pre-upgrade focus");
          await prepareRefusal(page, reason);
          await upgrade(page);
          const after = await read(page, subject[4]);
          assert.equal(after.replaced, true);
          assert.equal(after.document, "body");
        });
      }

      const tabs = cases[0];
      for (const value of ["a", "elsewhere"]) {
        await check(`tabs synchronous replacement before restore with value ${value}`, async page => {
          await mount(page, "tabs", markup(tabs));
          assert(await focus(page, name, tabs[4]));
          await replaceDuringBuild(page, tabs[4], value);
          await upgrade(page);
          const focusedReplacement = await page.evaluate(() => {
            const replacement: unknown = Reflect.get(window, "replacedDuringBuild");
            if (!(replacement instanceof HTMLElement) || !replacement.isConnected) throw new Error("Expected a connected replacement");
            return document.getElementById("subject")!.shadowRoot!.activeElement === replacement;
          });
          assert.equal(focusedReplacement, value === "a");
          assert.equal((await read(page, tabs[4])).document, value === "a" ? "m-tabs" : "body");
        });
      }

      await check("tabs reorder same-label declarations", async page => {
        const same = '<m-tab value="a">Trip</m-tab><m-tab value="b">Trip</m-tab>';
        await mount(page, "tabs", renderElement("m-tabs", { id: "subject", value: "a" }, same));
        assert(await focus(page, name, tabs[4]));
        await page.locator("#subject").evaluate(host => host.append(host.firstElementChild!));
        await upgrade(page);
        assert.equal((await read(page, tabs[4])).target, true);
      });

      await check("slider upper handle", async page => {
        const range = renderElement("m-slider", { id: "subject", range: true, value: 40, "second-value": 80 });
        const upper = '[role="slider"][data-handle-index="1"]';
        await mount(page, "slider", range);
        assert(await focus(page, name, upper));
        await upgrade(page);
        assert.equal((await read(page, upper)).target, true);
      });

      for (const slotted of [false, true]) {
        await check(`button in a ${slotted ? "slotted" : "nested"} focus scope`, async page => {
          const button = cases[4];
          const template = slotted ? "<slot></slot>" : markup(button);
          const children = slotted ? markup(button) : "";
          await mount(page, "button", `<div id="scope"><template shadowrootmode="open">${template}</template>${children}</div>`);
          const host = page.locator("m-button#subject");
          const activeInRoot = () => host.evaluate(element =>
            element.shadowRoot!.activeElement?.matches(":focus-visible") ?? false);
          await page.locator("#before").focus();
          await page.keyboard.press(name === "webkit" ? "Alt+Tab" : "Tab");
          assert(await activeInRoot(), "keyboard focus entered the declared control");
          await upgrade(page);
          assert(await activeInRoot(), "keyboard focus remained in the same scope");
          await page.keyboard.press(name === "webkit" ? "Alt+Tab" : "Tab");
          assert.equal(await page.evaluate(() => document.activeElement?.id), "after");
        });
      }

      await check("two buttons defined in the same task", async page => {
        const button = cases[4];
        await mount(page, "button", markup(button) + markup(button, "sibling"));
        assert(await focus(page, name, button[4]));
        await upgrade(page);
        assert.equal(await page.evaluate(() => document.activeElement?.id), "subject");
        assert.equal((await read(page, button[4])).target, true);
      });
    } finally {
      await browser.close();
    }
  }
} finally {
  serve.stop(true);
}
console.log(`Focus handoff: ${checks} passed, ${failures} failed`);
assert.equal(failures, 0, "focus handoff failures");
