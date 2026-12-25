// Scroll field focus ring: the keyboard-only ring follows input modality.
//
// A scroll field (standalone or inside a scroll time picker) shows the 3dp
// Secondary ring only on keyboard focus. Opened or focused by mouse, touch or
// script with no prior input, it shows no ring; Enter on an opener, Tab, and
// typing in the field do show it.
//
// https://m3.material.io/components/scroll-fields/specs (States: focused)
// https://m3.material.io/components/time-pickers/accessibility (Keyboard)
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { engines, test, type BrowserContext, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const entry = "scroll-field-focus-ring-entry.ts";

type Surface = "picker-factory" | "picker-element" | "picker-factory-lazy" | "picker-element-lazy" | "field-factory" | "field-element";
type RingState = {
  active: boolean;
  activeTag: string;
  targetFound: boolean;
  attr: boolean;
  focusVisible: boolean;
  outlineStyle: string;
  outlineWidth: string;
  outlineOffset: string;
};
type Fixture = {
  mount(surface: Surface): void;
  scriptOpen(): void;
  readRing(surface: Surface): RingState;
  cleanup(): void;
};

let css: string;
let client: string;
const servers: Array<ReturnType<typeof Bun.serve>> = [];
let baseUrl: string;

test.beforeAll(async () => {
  const compile = (source: string): string => compileString(`@use "${source}";`, {
    loadPaths: [resolve(root, "src/styles")],
    logger: Logger.silent,
  }).css;
  const sheets = {
    progress: compile("components/progress"),
    button: compile("components/button"),
    "icon-button": compile("components/icon-button"),
    timepicker: compile("components/timepicker"),
    "scroll-field": compile("components/scroll-field"),
    ripple: compile("utilities/ripple"),
  };
  css = [compile("themes/baseline"), compile("base/reset"), ...Object.values(sheets)].join("\n");
  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "scroll-field-focus-ring-fixture",
      setup(build) {
        build.onResolve({ filter: /^scroll-field-focus-ring-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
        build.onLoad({ filter: /scroll-field-focus-ring-entry\.ts$/ }, () => ({
          contents: `
            import { createTimePicker } from "./src/components/timepicker";
            import { createScrollField } from "./src/components/scroll-field";
            import { defineTimepicker } from "./src/elements/timepicker";
            import { defineScrollField } from "./src/elements/scroll-field";
            import { registerStyles } from "./src/elements/styles";

            const sheets = ${JSON.stringify(sheets)};
            registerStyles(sheets);
            defineTimepicker();
            defineScrollField();

            const stage = document.getElementById("stage");
            const deepFind = (selector) => {
              const search = (root) => {
                const direct = root.querySelector(selector);
                if (direct) return direct;
                for (const node of root.querySelectorAll("*")) {
                  if (node.shadowRoot) {
                    const found = search(node.shadowRoot);
                    if (found) return found;
                  }
                }
                return null;
              };
              return search(document);
            };
            const deepActive = () => {
              let active = document.activeElement;
              while (active && active.shadowRoot && active.shadowRoot.activeElement) active = active.shadowRoot.activeElement;
              return active;
            };
            const targetFor = (surface) => surface.startsWith("picker")
              ? deepFind(".mtrl-time-picker__hours .mtrl-scroll-field__container") || deepFind(".mtrl-scroll-field__container")
              : deepFind(".mtrl-scroll-field__container");
            let destroy = null;
            const values = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];

            window.__fixture = {
              mount(surface) {
                if (destroy) { destroy(); destroy = null; }
                stage.replaceChildren();
                const trigger = document.createElement("button");
                trigger.id = "trigger";
                trigger.textContent = "Open";
                stage.append(trigger);
                const holder = document.createElement("div");
                holder.id = "holder";
                stage.append(holder);
                const neutral = document.createElement("button");
                neutral.id = "neutral";
                neutral.type = "button";
                neutral.textContent = "Elsewhere";
                stage.append(neutral);
                const lazy = surface.endsWith("-lazy");
                const createPicker = (open) => {
                  if (surface.startsWith("picker-factory")) {
                    const picker = createTimePicker({ type: "scroll", format: "24h", value: "07:30", title: "Alarm" });
                    holder.append(picker.element);
                    trigger.addEventListener("click", () => picker.open());
                    this.scriptOpen = () => picker.open();
                    destroy = () => picker.destroy();
                    if (open) picker.open();
                  } else {
                    const el = document.createElement("m-timepicker");
                    el.setAttribute("type", "scroll");
                    el.setAttribute("format", "24h");
                    el.setAttribute("value", "07:30");
                    el.setAttribute("label", "Alarm");
                    holder.append(el);
                    trigger.addEventListener("click", () => el.show());
                    this.scriptOpen = () => el.show();
                    destroy = () => { el.close(); el.remove(); };
                    if (open) el.show();
                  }
                };
                if (surface.startsWith("picker")) {
                  if (lazy) {
                    trigger.addEventListener("click", () => createPicker(true));
                    this.scriptOpen = () => createPicker(true);
                  } else {
                    createPicker(false);
                  }
                } else if (surface === "field-factory") {
                  const field = createScrollField({ values, value: "3", label: "Hour" });
                  holder.append(field.element);
                  trigger.addEventListener("click", () => field.focus());
                  this.scriptOpen = () => field.focus();
                  destroy = () => field.destroy();
                } else {
                  const el = document.createElement("m-scroll-field");
                  el.setAttribute("values", JSON.stringify(values));
                  el.setAttribute("value", "3");
                  el.setAttribute("label", "Hour");
                  holder.append(el);
                  trigger.addEventListener("click", () => el.focus());
                  this.scriptOpen = () => el.focus();
                  destroy = () => el.remove();
                }
              },
              scriptOpen() {},
              readRing(surface) {
                const target = targetFor(surface);
                const active = deepActive();
                const style = target ? getComputedStyle(target) : null;
                return {
                  active: !!target && active === target,
                  activeTag: active ? active.tagName.toLowerCase() : "none",
                  targetFound: !!target,
                  attr: !!target && target.hasAttribute("data-keyboard-focus"),
                  focusVisible: !!target && target.matches(":focus-visible"),
                  outlineStyle: style ? style.outlineStyle : "",
                  outlineWidth: style ? style.outlineWidth : "",
                  outlineOffset: style ? style.outlineOffset : "",
                };
              },
              cleanup() {
                if (destroy) { destroy(); destroy = null; }
                stage.replaceChildren();
              },
            };
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert.ok(bundle.success, String(bundle.logs));
  client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      return new Response(
        '<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body><div id="stage"></div></body></html>',
        { headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    },
  });
  baseUrl = `http://localhost:${server.port}/`;
  servers.push(server);
});

test.afterAll(() => {
  for (const server of servers) server.stop(true);
});

test.use({ contextOptions: { viewport: { width: 960, height: 760 }, reducedMotion: "reduce", hasTouch: true } });

const frames = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

const mount = async (page: Page, surface: Surface): Promise<void> => {
  await page.evaluate((next) => (window as unknown as { __fixture: Fixture }).__fixture.mount(next as Surface), surface);
  await frames(page);
};

const readRing = (page: Page, surface: Surface): Promise<RingState> =>
  page.evaluate((next) => (window as unknown as { __fixture: Fixture }).__fixture.readRing(next as Surface), surface);

const hasRing = (state: RingState): boolean =>
  state.outlineStyle === "solid" && state.outlineWidth === "3px" && state.outlineOffset === "2px";

const surfaces: Surface[] = [
  "picker-factory", "picker-element", "picker-factory-lazy", "picker-element-lazy", "field-factory", "field-element",
];

const withPage = async (
  context: BrowserContext,
  failures: string[],
  run: (page: Page) => Promise<void>,
): Promise<void> => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(5000);
  try {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: client });
    await run(page);
  } finally {
    await page.evaluate(() => (window as unknown as { __fixture: Fixture }).__fixture.cleanup()).catch(() => {});
    await page.close();
  }
  for (const error of errors) failures.push(`page error: ${error}`);
};

const logState = (engine: string, label: string, state: RingState): void => {
  console.log(`${engine} ${label}: active=${state.active} tag=${state.activeTag} target=${state.targetFound} attr=${state.attr} focusVisible=${state.focusVisible} outline=${state.outlineStyle}/${state.outlineWidth}/${state.outlineOffset}`);
};

const runCase = async (
  context: BrowserContext,
  engine: string,
  surface: Surface,
  modality: "mouse" | "touch" | "enter" | "script",
  failures: string[],
): Promise<void> => {
  const label = `${surface} ${modality}`;
  await withPage(context, failures, async (page) => {
    await mount(page, surface);
    if (modality === "mouse") {
      await page.locator("#trigger").click();
      await frames(page);
    } else if (modality === "touch") {
      await page.locator("#trigger").tap();
      await frames(page);
    } else if (modality === "enter") {
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await frames(page);
    } else {
      // A fresh page has seen no input yet; focus is moved by script alone.
      await page.evaluate(() => (window as unknown as { __fixture: Fixture }).__fixture.scriptOpen());
      await frames(page);
    }
    const state = await readRing(page, surface);
    logState(engine, label, state);
    if (!state.active) failures.push(`${engine} ${label}: target was not focused (${JSON.stringify(state)})`);
    if (modality === "script") {
      // With no input yet, the browser's :focus-visible decides.
      if (state.attr !== state.focusVisible) failures.push(`${engine} ${label}: data-keyboard-focus ${state.attr} must follow :focus-visible ${state.focusVisible} (${JSON.stringify(state)})`);
      if (hasRing(state) !== state.focusVisible) failures.push(`${engine} ${label}: ring ${hasRing(state)} must follow :focus-visible ${state.focusVisible} (${JSON.stringify(state)})`);
      return;
    }
    const expectRing = modality === "enter";
    if (expectRing && !hasRing(state)) failures.push(`${engine} ${label}: expected the 3px ring at 2px, got ${JSON.stringify(state)}`);
    if (!expectRing && hasRing(state)) failures.push(`${engine} ${label}: unexpected focus ring, got ${JSON.stringify(state)}`);
    if (!expectRing && state.attr) failures.push(`${engine} ${label}: unexpected data-keyboard-focus, got ${JSON.stringify(state)}`);
  });
};

test("scroll field focus ring follows input modality", async ({ context, browserName: engine }) => {
  const failures: string[] = [];
  for (const surface of surfaces) {
    for (const modality of ["mouse", "touch", "enter", "script"] as const) {
      await runCase(context, engine, surface, modality, failures);
    }

    // Script focus after a pointer interaction: :focus-visible is false, so
    // no ring may be forced on.
    await withPage(context, failures, async (page) => {
      await mount(page, surface);
      await page.locator("#neutral").click();
      await page.evaluate(() => (window as unknown as { __fixture: Fixture }).__fixture.scriptOpen());
      await frames(page);
      const state = await readRing(page, surface);
      logState(engine, `${surface} script-after-pointer`, state);
      if (!state.active) failures.push(`${engine} ${surface} script-after-pointer: target was not focused (${JSON.stringify(state)})`);
      if (hasRing(state)) failures.push(`${engine} ${surface} script-after-pointer: unexpected focus ring (${JSON.stringify(state)})`);
      if (state.attr) failures.push(`${engine} ${surface} script-after-pointer: unexpected data-keyboard-focus (${JSON.stringify(state)})`);
    });

    // After a pointer focus, pressing a key in the field brings the ring back.
    await withPage(context, failures, async (page) => {
      await mount(page, surface);
      await page.locator("#trigger").click();
      await frames(page);
      const beforeKey = await readRing(page, surface);
      logState(engine, `${surface} pointer-then-key before`, beforeKey);
      if (hasRing(beforeKey)) failures.push(`${engine} ${surface} pointer-then-key: ring already shown before the key: ${JSON.stringify(beforeKey)}`);
      await page.keyboard.press("ArrowDown");
      await frames(page);
      const afterKey = await readRing(page, surface);
      logState(engine, `${surface} pointer-then-key after`, afterKey);
      if (!afterKey.active) failures.push(`${engine} ${surface} pointer-then-key: field lost focus (${JSON.stringify(afterKey)})`);
      if (!hasRing(afterKey)) failures.push(`${engine} ${surface} pointer-then-key: expected the ring after a key, got ${JSON.stringify(afterKey)}`);
    });
  }

  // Direct pointer focus on the standalone fields: click a neighbouring row so
  // the field stays in scroll mode, then a key, then the text-input round trip
  // (pointer focus, Enter to type, Enter back to scroll).
  for (const surface of ["field-factory", "field-element"] as const) {
    await withPage(context, failures, async (page) => {
      await mount(page, surface);
      await page.locator(".mtrl-scroll-field__container").click({ position: { x: 10, y: 10 } });
      await frames(page);
      const clicked = await readRing(page, surface);
      logState(engine, `${surface} direct-click`, clicked);
      if (!clicked.active) failures.push(`${engine} ${surface} direct-click: not focused (${JSON.stringify(clicked)})`);
      if (hasRing(clicked)) failures.push(`${engine} ${surface} direct-click: unexpected ring (${JSON.stringify(clicked)})`);
      if (clicked.attr) failures.push(`${engine} ${surface} direct-click: unexpected data-keyboard-focus (${JSON.stringify(clicked)})`);
      await page.keyboard.press("ArrowDown");
      await frames(page);
      const keyed = await readRing(page, surface);
      logState(engine, `${surface} direct-click-key`, keyed);
      if (!hasRing(keyed)) failures.push(`${engine} ${surface} direct-click-key: expected the ring after ArrowDown, got ${JSON.stringify(keyed)}`);
    });

    await withPage(context, failures, async (page) => {
      await mount(page, surface);
      await page.locator(".mtrl-scroll-field__container").click({ position: { x: 10, y: 10 } });
      await frames(page);
      const pre = await readRing(page, surface);
      logState(engine, `${surface} input-round-trip pre`, pre);
      if (!pre.active) failures.push(`${engine} ${surface} input-round-trip: container not focused before Enter (${JSON.stringify(pre)})`);
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => {
        let active: Element | null = document.activeElement;
        while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
        return active?.tagName.toLowerCase() === "input";
      });
      await page.keyboard.press("5");
      await page.keyboard.press("Enter");
      await frames(page);
      const roundTrip = await readRing(page, surface);
      logState(engine, `${surface} input-round-trip`, roundTrip);
      if (!roundTrip.active) failures.push(`${engine} ${surface} input-round-trip: container not focused on return (${JSON.stringify(roundTrip)})`);
      if (!hasRing(roundTrip)) failures.push(`${engine} ${surface} input-round-trip: expected the ring on return from text input, got ${JSON.stringify(roundTrip)}`);
    });
  }

  assert.deepEqual(failures, []);
  console.log(`${engine}: scroll field focus ring ok`);
});

engines("chromium", "firefox", "webkit");
