import assert from "node:assert/strict";
import { resolve } from "node:path";

import type { Page } from "./fixtures";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const dist = resolve(process.env.SELECT_TEST_DIST ?? "dist");
const options = [
  { id: "af", text: "Africa" }, { id: "as", text: "Asia" }, { id: "eu", text: "Europe" },
  { id: "am", text: "Americas" }, { id: "oc", text: "Oceania" },
];

const fixture = (kind: string): string => `
import createSelect from "./dist/components/select/index.js";
import "./dist/elements/css/select.js";
import { defineSelect } from "./dist/elements/select.js";
const options = ${JSON.stringify(options)};
const changes = [];
const host = document.getElementById("mount");
const elementMode = ${kind === "element"};
let element, select;
if (elementMode) {
  element = document.createElement("m-select");
  element.setAttribute("label", "Region");
  element.setAttribute("value", "eu");
  for (const option of options) {
    const child = document.createElement("m-select-option");
    child.value = option.id;
    child.setAttribute("value", option.id);
    child.textContent = option.text;
    element.append(child);
  }
  element.addEventListener("change", e => changes.push(e.detail.value));
  host.append(element);
  defineSelect();
} else {
  select = createSelect({ label: "Region", value: "eu", options });
  element = select.element;
  select.on("change", e => changes.push(e.value));
  host.append(element);
}
const root = element.shadowRoot ?? document;
const input = root.querySelector("[role=combobox]");
let openings = 0;
new MutationObserver(records => {
  for (const [index, record] of records.entries()) {
    const expanded = records[index + 1]?.oldValue ?? input.getAttribute("aria-expanded");
    if (record.oldValue === "false" && expanded === "true") openings++;
  }
}).observe(input, { attributes: true, attributeFilter: ["aria-expanded"], attributeOldValue: true });
window.selectState = () => {
  const selected = input.getAttribute("aria-activedescendant");
  const options = [...root.querySelectorAll("[role=option]")];
  return {
    expanded: input.getAttribute("aria-expanded") === "true",
    active: options.find(option => option.id === selected)?.getAttribute("data-id") ?? null,
    optionCount: options.length,
    value: elementMode ? element.value : select.getValue(),
    focused: root.activeElement === input,
    changes: [...changes],
    openings,
  };
};
window.pressWarmLetter = () => {
  const order = ["before keydown"];
  select?.on("open", () => order.push("open"));
  const event = new KeyboardEvent("keydown", { key: "o", bubbles: true, cancelable: true });
  input.dispatchEvent(event);
  order.push("after keydown");
  return { order, prevented: event.defaultPrevented, state: window.selectState() };
};
`;

type Gate = { release(): void; ready: Promise<void>; requests: number };
const gates = new Map<string, Gate>();
let next = 0;
const openGate = (): [string, Gate] => {
  const id = String(next++);
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  const gate = { requests: 0, release, ready };
  gates.set(id, gate);
  return [id, gate];
};

let server: ReturnType<typeof Bun.serve>;
test.beforeAll(() => {
server = Bun.serve({
  hostname: "127.0.0.1", port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    const [, id, ...parts] = url.pathname.split("/");
    const name = parts.join("/");
    if (name === "page.html") return new Response(`<!doctype html><html data-theme="baseline">
      <link rel="stylesheet" href="dist/styles.css"><div id="mount"></div>
      <button id="outside">Outside</button>
      <script type="module" src="fixture.js${url.search}"></script>`, { headers: {"Content-Type":"text/html"} });
    if (name === "fixture.js") return new Response(fixture(url.searchParams.get("mode") ?? ""), {
      headers: {"Content-Type":"text/javascript"},
    });
    if (!name.startsWith("dist/")) return new Response(null, {status:404});
    const path = resolve(dist, name.slice(5));
    if (!path.startsWith(dist + "/")) return new Response(null, {status:404});
    if (name === "dist/components/menu/index.js") {
      const gate = gates.get(id);
      if (gate) {
        gate.requests++;
        await gate.ready;
        // Observe evaluation of the select's import without issuing a second import.
        const source = await Bun.file(path).text();
        return new Response(source + "\nwindow.menuModuleLoaded = true;\n", {
          headers: { "Content-Type": "text/javascript", "Cache-Control": "no-store" },
        });
      }
    }
    return new Response(Bun.file(path), {headers:{"Cache-Control":"no-store"}});
  },
});
});
test.afterAll(() => { server.stop(true); });

type Reading = { expanded: boolean; active: string | null; optionCount: number; value: string; focused: boolean; changes: string[]; openings: number };
declare global {
  interface Window {
    selectState(): Reading;
    pressWarmLetter(): { order: string[]; prevented: boolean; state: Reading };
    menuModuleLoaded?: boolean;
  }
}

const cases = [
  { name: "Down", keys: ["ArrowDown", "Enter"], value: "am" },
  { name: "Up", keys: ["ArrowUp", "Enter"], value: "as" },
  { name: "Home", keys: ["Home", "Enter"], value: "af" },
  { name: "End", keys: ["End", "Enter"], value: "oc" },
  { name: "Letters", keys: ["a", "m", "Enter"], value: "am" },
  { name: "Letters then navigation", keys: ["a", "m", "ArrowDown", "Enter"], value: "oc" },
  { name: "Typeahead pauses during load", keys: ["a", "o", "Enter"], value: "oc", pauseAfterFirst: true },
  { name: "Held Enter", keys: ["Enter", "Enter", "Enter", "Enter", "Enter", "Enter"], value: "eu", held: true },
  { name: "Held Enter through readiness", keys: ["Enter", "Enter"], value: "eu", held: true, releaseLate: true },
  { name: "Enter then letters", keys: ["Enter", "a", "m"], value: "eu", checkTypeahead: true },
  { name: "Down Enter Down Enter", keys: ["ArrowDown", "Enter", "ArrowDown", "Enter"], value: "am" },
  { name: "Escape", keys: ["ArrowDown", "Enter", "Escape"], value: "eu", cancel: true },
  { name: "Tab", keys: ["ArrowDown", "Enter", "Tab"], value: "eu", cancel: true, leaves: true },
  { name: "Blur", keys: ["ArrowDown", "Enter"], value: "eu", cancel: true, leaves: true, blur: true },
  { name: "Warm opening letter", keys: ["Escape"], value: "eu", cancel: true, warmLetter: true },
] as const;
const read = (page: Page): Promise<Reading> => page.evaluate(() => window.selectState());
test("select opening keys", async ({ launchBrowser, browserName }) => {
const engine = { name: () => browserName };
const failures: string[] = [];
    const browser = await launchBrowser();
    try {
      const failedBefore = failures.length;
      const page = await browser.newPage();
      const pageErrors: string[] = [];
      page.on("pageerror", error => pageErrors.push(error.message));
      for (const mode of ["factory", "element"]) {
        for (const delay of [0, 32, 64]) {
          for (const test of cases) {
            const [id, gate] = openGate();
            const caseName = `${engine.name()} ${mode} ${delay}ms ${test.name}`;
            try {
              pageErrors.length = 0;
              await page.goto(new URL(`${id}/page.html?mode=${mode}`, server.url).href);
              await page.waitForFunction(() => window.selectState);
              await page.locator('[role="combobox"]').focus();
              assert.equal((await read(page)).focused, true);
              await page.keyboard.press("Enter");
              const opened = await read(page);
              assert.deepEqual([opened.expanded, opened.optionCount, opened.active], [true, 0, null], "menu import held");
              if (delay) await Bun.sleep(delay);
              if ("held" in test) {
                for (const key of test.keys) await page.keyboard.down(key);
                if (!("releaseLate" in test)) await page.keyboard.up("Enter");
              } else {
                for (const [index, key] of test.keys.entries()) {
                  await page.keyboard.press(key);
                  if (index === 0 && "pauseAfterFirst" in test) await Bun.sleep(650);
                }
              }
              if ("blur" in test) await page.locator("#outside").focus();
              const waiting = await read(page);
              assert.deepEqual([waiting.value, waiting.changes], ["eu", []], "no selection before the list exists");
              gate.release();
              await page.waitForFunction(() => window.menuModuleLoaded);
              await page.evaluate(async () => {
                await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
              });
              if ("releaseLate" in test) {
                for (let repeat = 0; repeat < 4; repeat++) await page.keyboard.down("Enter");
                await page.keyboard.up("Enter");
              }
              const done = await read(page);
              assert.deepEqual([done.value, done.changes, done.expanded],
                [test.value, "cancel" in test ? [] : [test.value], false], "keys applied in order");
              assert.equal(done.focused, !("leaves" in test), "focus stays with the current control");
              if ("warmLetter" in test) {
                const immediate = await page.evaluate(() => window.pressWarmLetter());
                const expectedOrder = mode === "factory" ? ["before keydown", "open", "after keydown"] :
                  ["before keydown", "after keydown"];
                assert.deepEqual(immediate.order, expectedOrder, "the open event is synchronous");
                assert.equal(immediate.prevented, true);
                assert.deepEqual([immediate.state.expanded, immediate.state.active], [true, "eu"],
                  "the original option is active when keydown returns");
                await page.waitForFunction(() => window.selectState().active === "oc");
                assert.deepEqual([(await read(page)).value, (await read(page)).changes], ["eu", []],
                  "the next task changes the active option only");
                await page.keyboard.press("Escape");
              } else if ("cancel" in test) {
                await page.locator('[role="combobox"]').focus();
                await page.keyboard.press("Enter");
                const reopened = await read(page);
                assert.deepEqual([reopened.active, reopened.value, reopened.changes],
                  ["eu", "eu", []], "reopen starts with the current option and an empty key queue");
                await page.keyboard.press("Escape");
              }
              if ("checkTypeahead" in test) {
                await page.keyboard.press("Enter");
                await page.keyboard.press("o");
                assert.equal((await read(page)).active, "oc", "discarded letters leave no typeahead buffer");
                await page.keyboard.press("Escape");
              }
              const expectedOpenings = "cancel" in test || "checkTypeahead" in test ? 2 : 1;
              assert.equal((await read(page)).openings, expectedOpenings, "exactly one open per gesture");
              assert.equal(gate.requests, 1, "a warm reopen reuses the original module fetch");
              assert.deepEqual(pageErrors, []);
            } catch (error) {
              failures.push(`${caseName}: ${String(error)}`);
            } finally {
              gate.release();
              gates.delete(id);
            }
          }
        }
      }
      const count = cases.length * 2 * 3;
      console.log(`${engine.name()}: ${count - (failures.length - failedBefore)}/${count} passed`);
    } finally {
      await browser.close();
    }
if (failures.length) throw new Error(failures.join("\n"));
});
