#!/usr/bin/env bun
/** Exercise keyboard focus in constrained time-picker dials through both APIs. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";

const root = resolve(import.meta.dir, "..");
const html = `<!doctype html><html data-theme="baseline"><meta charset="utf-8">
<link rel="stylesheet" href="/dist/styles.css">
<body><main id="mount"></main><script type="module">
import { createTimePicker } from "/dist/components/timepicker/index.js";
import { defineTimepicker } from "/dist/elements/timepicker.js";
import "/dist/elements/css/timepicker.js";
defineTimepicker();
const mount = document.querySelector("#mount");
let picker;
window.mount = ({ api, value, min, max }) => {
  picker?.destroy();
  mount.replaceChildren();
  if (api === "factory") {
    picker = createTimePicker({ type: "dial", format: "12h", minTime: min, maxTime: max, value, open: true });
    mount.append(picker.element);
  } else {
    picker = undefined;
    const element = document.createElement("m-timepicker");
    for (const [name, setting] of Object.entries({ min, max, value, open: "" })) element.setAttribute(name, setting);
    mount.append(element);
  }
};
</script>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/") return new Response(html, { headers: { "content-type": "text/html" } });
    if (path.startsWith("/dist/")) {
      for (const name of [path, `${path}.js`, `${path}/index.js`]) {
        const file = Bun.file(root + name);
        if (await file.exists()) return new Response(file);
      }
    }
    return new Response("", { status: 404 });
  },
});

type API = "factory" | "element";
interface Settings { api: API; value: string; min: string; max: string }
interface Fixture { mount: (settings: Settings) => void }
const field = (page: Page) => page.getByRole("listbox");
const option = (page: Page, name: string) => field(page).getByRole("option", { name, exact: true });
const hour = (value: number) => `Hour ${value} of 12`;
const minute = (value: number) => `Minute ${value} of 60`;

const mount = async (page: Page, settings: Settings) => {
  await page.evaluate(settings => (window as unknown as Fixture).mount(settings), settings);
  await option(page, hour(7)).waitFor();
};
const state = (page: Page) => field(page).evaluate(list => {
  const active = (list.getRootNode() as Document | ShadowRoot).activeElement;
  const opts = [...list.querySelectorAll<HTMLElement>("[role=option]")];
  const stops = opts.filter(item => item.tabIndex === 0);
  return {
    active: active?.getAttribute("aria-label") ?? active?.textContent?.trim() ?? null,
    stops: stops.map(item => item.getAttribute("aria-label")),
    disabled: stops.some(item => item.getAttribute("aria-disabled") === "true"),
    available: opts.filter(item => item.getAttribute("aria-disabled") !== "true").length,
  };
});

const results: string[] = [];
let passed = 0;
try {
  for (const [engine, browserType] of Object.entries({ chromium, firefox, webkit })) {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ reducedMotion: "reduce" });
      await page.goto(server.url.href);
      await page.waitForFunction(() => typeof (window as unknown as Fixture).mount === "function");
      for (const api of ["factory", "element"] as const) {
        const check = async (label: string, run: () => Promise<void>) => {
          try { await run(); passed++; }
          catch (error) { results.push(`${engine} ${api} ${label}: ${(error as Error).message}`); }
        };
        const range = { api, value: "07:24", min: "07:00", max: "09:30" };
        await check("arrows wrap over disabled hours and Tab from AM returns to the enabled stop", async () => {
          await mount(page, range);
          await option(page, hour(7)).focus();
          const visited: Array<string | null> = [];
          for (let i = 0; i < 3; i++) {
            await page.keyboard.press("ArrowRight");
            visited.push((await state(page)).active);
          }
          const arrows = await state(page);
          await page.getByRole("radio", { name: "AM", exact: true }).focus();
          await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
          const tab = await state(page);
          console.log(`${engine} ${api}: ${JSON.stringify({ visited, arrows, tab })}`);
          assert.deepEqual(visited, [hour(8), hour(9), hour(7)]);
          assert.deepEqual([arrows.stops, arrows.disabled], [[hour(7)], false]);
          assert.equal(tab.active, hour(7));
        });
        await check("Enter and Space still refuse a disabled hour", async () => {
          await mount(page, range);
          await option(page, hour(10)).focus();
          for (const key of ["Enter", "Space"]) {
            await page.keyboard.press(key);
            assert.equal(await option(page, hour(7)).getAttribute("aria-selected"), "true", key);
            assert.equal(await option(page, hour(10)).getAttribute("aria-selected"), "false", key);
          }
        });
        await check("reverse arrows and Home/End reach enabled extremes", async () => {
          await mount(page, range);
          await option(page, hour(7)).focus();
          for (const [key, expected] of [["ArrowLeft", 9], ["ArrowUp", 8], ["Home", 7], ["End", 9], ["ArrowDown", 7]] as const) {
            await page.keyboard.press(key);
            const current = await state(page);
            assert.deepEqual([current.active, current.stops, current.disabled], [hour(expected), [hour(expected)], false], key);
          }
        });
        await check("a between-mark minute in range uses itself as the enabled tab stop", async () => {
          await mount(page, { api, value: "07:02", min: "07:02", max: "07:09" });
          await page.getByRole("radio", { name: /^Select minutes:/ }).click();
          const current = await state(page);
          assert.deepEqual([current.stops, current.disabled], [[minute(2)], false]);
          await option(page, minute(2)).focus();
          await page.keyboard.press("ArrowRight");
          assert.equal((await state(page)).active, minute(3), "ArrowRight steps to the next allowed minute in range");
        });
        await check("a narrow range with no 5-minute marks still exposes a legal minute tab stop", async () => {
          await mount(page, { api, value: "07:02", min: "07:02", max: "07:03" });
          await page.getByRole("radio", { name: /^Select minutes:/ }).click();
          const current = await state(page);
          assert.deepEqual([current.stops, current.disabled], [[minute(2)], false]);
          await option(page, minute(2)).focus();
          await page.keyboard.press("ArrowRight");
          assert.equal((await state(page)).active, minute(3), "ArrowRight reaches 07:03 inside the narrow range");
        });
      }
    } finally { await browser.close(); }
  }
} finally { server.stop(true); }

console.log(`${passed}/${passed + results.length} constrained dial focus cases passed`);
for (const result of results) console.error(result);
if (results.length) process.exitCode = 1;
