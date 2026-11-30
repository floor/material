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
    import { define${cases.find(([name]) => name === component)?.[1]} as define } from "/dist/elements/${component}.js";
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

let failures = 0;
try {
  for (const [name, engine] of Object.entries(engines)) {
    if (chosen && chosen !== name) continue;
    const browser = await engine.launch();
    try {
      for (const [component, , attrs, children, selector] of cases) {
        const page = await browser.newPage({ reducedMotion: "reduce" });
        try {
          await mount(page, component, renderElement(`m-${component}`, { id: "subject", ...attrs }, children));
          await page.locator("#before").focus();
          await page.keyboard.press(name === "webkit" ? "Alt+Tab" : "Tab");
          assert(await remember(page), `${component}: pre-upgrade keyboard focus is visible`);
          assert(await read(page, selector).then(value => value.target), `${component}: held the expected control`);
          await upgrade(page);
          assert.deepEqual(await read(page, selector), {
            target: true, ring: true, replaced: true, document: `m-${component}`,
          });
          console.log(`PASS ${name} ${component} focus handoff`);
        } catch (error) {
          failures++;
          console.error(`FAIL ${name} ${component}: ${String(error)}`);
        } finally {
          await page.close();
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  serve.stop(true);
}
assert.equal(failures, 0, "focus handoff failures");
