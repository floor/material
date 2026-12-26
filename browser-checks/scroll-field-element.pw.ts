/**
 * <m-scroll-field> browser check (Chromium and WebKit).
 *
 * Covers the element layer of the standalone Scroll Field:
 *  - registry export, defineAll, legacy `components/scroll-field/element`
 *    re-export and the custom tag prefix
 *  - attributes and live properties reflected both ways (`value`, `values`,
 *    `mode`, `disabled`, `required`, `label`, `error`, `input-mode`,
 *    `allow-text-input`)
 *  - label placement: `label-position` top|bottom and `label-align`
 *    start|center|end on the factory, attributes, properties and methods,
 *    with start/end flipping under RTL
 *  - events (input, change, mode) dispatched once on the host, bubbling and
 *    composed, with their detail
 *  - keyboard, pointer drag, wheel and ARIA
 *  - form association: FormData, required validity, reset defaults, disabled,
 *    disabled fieldset and `<label for>` activation
 *  - SSR declarative shadow root and 0px upgrade
 *  - shadow styles without the document sheet, reduced motion and forced
 *    colors
 *
 *   bun run build && bun run scripts/check-scroll-field-element.ts
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- the page helpers and element casts live inside page.evaluate() blocks. */
// Converted from scripts/check-scroll-field-element.ts: its run per engine is
// one test. It opens several contexts per engine, so it keeps its own code and
// takes the fixture's launch in place of its own launch calls.
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { compile } from "svelte/compiler";
import { renderElement } from "../dist/ssr/index.js";
import { engines, test, type Browser, type BrowserContext, type Page } from "./fixtures";

type Launch = (options?: { viewport?: { width: number; height: number }; reducedMotion?: "no-preference" | "reduce" }) => Promise<Browser | BrowserContext>;

const root = resolve(import.meta.dir, "..");
const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

let ssrMarkup: string;
let server: ReturnType<typeof Bun.serve>;
let baseUrl: string;

test.beforeAll(() => {
ssrMarkup = renderElement("m-scroll-field", {
  values: "1,2,3",
  value: "1",
  label: "Hours",
  "label-position": "bottom",
  "label-align": "center",
});

server = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const path = decodeURIComponent(url.pathname);
    if (path === "/favicon.ico") return new Response("", { status: 204 });
    if (path === "/harness.html") {
      const dir = url.searchParams.get("dir") === "rtl" ? "rtl" : "ltr";
      const bare = url.searchParams.get("bare") === "1";
      const sheet = bare ? "" : `<link rel="stylesheet" href="/dist/styles/scroll-field.css">`;
      return new Response(
        `<!doctype html><html lang="en" dir="${dir}" data-theme="baseline"><head><meta charset="utf-8">` +
        `<link rel="stylesheet" href="/dist/styles.css">${sheet}` +
        `<style>body{margin:24px;font-family:sans-serif}#host{display:block}</style></head>` +
        `<body><div id="host"></div><script type="module">` +
        `import * as registry from "/dist/elements/index.js";` +
        `import * as factory from "/dist/components/scroll-field/index.js";` +
        `import * as legacy from "/dist/components/scroll-field/element.js";` +
        `import "/dist/elements/css/scroll-field.js";` +
        `window.__sf = { registry, factory, legacy };` +
        `</script></body></html>`,
        { headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }
    if (path === "/ssr.html") {
      return new Response(
        `<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8">` +
        `<link rel="stylesheet" href="/dist/styles.css"><link rel="stylesheet" href="/dist/styles/scroll-field.css">` +
        `<style>body{margin:24px;font-family:sans-serif}</style></head><body><div id="ssr-host">${ssrMarkup}</div>` +
        `<script type="module">` +
        `import * as registry from "/dist/elements/index.js";` +
        `import "/dist/elements/css/scroll-field.js";` +
        `window.__sf = { registry };` +
        `</script></body></html>`,
        { headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }
    const file = Bun.file(join(root, path));
    if (!(await file.exists())) return new Response("Not found", { status: 404 });
    const ext = path.slice(path.lastIndexOf("."));
    return new Response(file, { headers: { "content-type": mime[ext] ?? "application/octet-stream" } });
  },
});

baseUrl = `http://127.0.0.1:${server.port}`;
});

test.afterAll(() => {
  server?.stop();
});

const failures: string[] = [];

const check = (cond: boolean, msg: string): void => {
  if (!cond) failures.push(msg);
};

const openHarness = async (page: Page, query = ""): Promise<void> => {
  await page.goto(`${baseUrl}/harness.html${query}`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => Boolean((window as unknown as Record<string, unknown>).__sf));
  if (!query.includes("nodefine")) {
    await page.evaluate(() => (window as unknown as Record<string, any>).__sf.registry.defineAll());
  }
};

const frames = (page: Page): Promise<unknown> =>
  page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

const checkRegistration = async (page: Page, engine: string): Promise<void> => {
  await openHarness(page, "?nodefine=1");
  const res = await page.evaluate(() => {
    const w = window as unknown as Record<string, any>;
    const { registry, legacy } = w.__sf;
    const spec = registry.elements.scrollField?.spec;
    const before = {
      hasElement: Boolean(registry.elements.scrollField),
      specName: spec?.name ?? null,
      definedBefore: Boolean(customElements.get("m-scroll-field")),
      legacySameElement: legacy.scrollFieldElement === registry.elements.scrollField,
      legacyDefine: legacy.defineScrollField === registry.defineScrollField,
      attributes: Object.keys(spec?.attributes ?? {}).sort() as string[],
      methods: [...(spec?.methods ?? [])].sort() as string[],
      events: Object.keys(spec?.events ?? {}).sort() as string[],
      model: spec?.model ?? null,
      hasForm: Boolean(spec?.form),
      valuesConfig: spec?.attributes?.values?.config ?? null,
      valueConfig: spec?.attributes?.value?.config ?? null,
    };
    registry.defineAll();
    const prefixTag = legacy.defineScrollField({ prefix: "x" });
    const prefixed = document.createElement("x-scroll-field");
    prefixed.setAttribute("values", "1,2,3");
    prefixed.setAttribute("label", "Hours");
    prefixed.setAttribute("value", "2");
    document.getElementById("host")!.append(prefixed);
    const host = prefixed as HTMLElement & { value?: unknown };
    return {
      ...before,
      definedAfter: Boolean(customElements.get("m-scroll-field")),
      prefixTag,
      prefixDefined: Boolean(customElements.get("x-scroll-field")),
      prefixValue: host.value,
      prefixSelected: prefixed.shadowRoot!.querySelector("[data-selected]")?.textContent?.trim() ?? null,
    };
  });
  check(res.hasElement, `${engine}: registry exports scrollField`);
  check(res.specName === "scroll-field", `${engine}: registry spec name is scroll-field, got ${String(res.specName)}`);
  check(!res.definedBefore, `${engine}: importing the registry defines nothing`);
  check(res.legacySameElement, `${engine}: components/scroll-field/element re-exports the registry element`);
  check(res.legacyDefine, `${engine}: components/scroll-field/element re-exports defineScrollField`);
  for (const name of [
    "allow-text-input", "aria-label", "disabled", "error", "input-mode", "label", "label-align",
    "label-position", "loop", "mode", "required", "size", "sizing", "value", "values",
  ]) {
    check(res.attributes.includes(name), `${engine}: spec declares attribute ${name}`);
  }
  for (const name of [
    "setLabelAlign", "setLabelPosition", "getValue", "setValue", "getValues", "setValues",
    "getMode", "setMode", "toggleMode", "isDisabled", "setDisabled", "setError", "focus", "stop",
  ]) {
    check(res.methods.includes(name), `${engine}: spec exposes method ${name}`);
  }
  check(res.events.join(",") === "change,input,mode", `${engine}: spec events change,input,mode; got ${res.events.join(",")}`);
  check(res.model === "value", `${engine}: model is value, got ${String(res.model)}`);
  check(res.hasForm, `${engine}: spec is form-associated`);
  check(res.valuesConfig === "values" && res.valueConfig === "value", `${engine}: values and value attributes carry config keys for generators (values=${String(res.valuesConfig)}, value=${String(res.valueConfig)})`);
  check(res.definedAfter, `${engine}: defineAll registers m-scroll-field`);
  check(res.prefixTag === "x-scroll-field" && res.prefixDefined, `${engine}: defineScrollField({ prefix }) registers x-scroll-field`);
  check(res.prefixValue === 2, `${engine}: prefixed element value=${String(res.prefixValue)}, expected 2`);
  check(res.prefixSelected === "2", `${engine}: prefixed element selected=${JSON.stringify(res.prefixSelected)}, expected "2"`);
};

const checkReflection = async (page: Page, engine: string): Promise<void> => {
  await openHarness(page);
  const res = await page.evaluate(async () => {
    const wait = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const host = document.getElementById("host")!;
    const selectedOf = (el: Element) => el.shadowRoot!.querySelector("[data-selected]")?.textContent?.trim() ?? null;
    const inputOf = (el: Element) => el.shadowRoot!.querySelector("input") as HTMLInputElement;
    const rootOf = (el: Element) => el.shadowRoot!.querySelector(".mtrl-scroll-field")!;
    const valuesOf = (el: Element & { values?: unknown }) =>
      (Array.isArray(el.values) ? el.values : []).map((item) => typeof item === "object" && item && "value" in item ? (item as { value: unknown }).value : item);

    // Attribute-driven element.
    host.replaceChildren();
    const a = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
    a.setAttribute("values", "1,2,3");
    a.setAttribute("value", "2");
    a.setAttribute("label", "Hours");
    a.setAttribute("size", "small");
    host.append(a);
    await wait();
    const initial = {
      value: a.value, valueAttr: a.getAttribute("value"), values: valuesOf(a),
      mode: a.mode, disabled: a.disabled, disabledAttr: a.hasAttribute("disabled"),
      labelPosition: a.labelPosition, labelAlign: a.labelAlign,
      labelText: a.shadowRoot!.querySelector(".mtrl-scroll-field__field-label")?.textContent,
      selected: selectedOf(a), inputMode: inputOf(a).inputMode, allowTextInput: a.allowTextInput,
      role: a.shadowRoot!.querySelector(".mtrl-scroll-field__container")?.getAttribute("role"),
    };
    a.setAttribute("value", "3");
    await wait();
    const afterValueAttr = { value: a.value, selected: selectedOf(a) };
    a.setAttribute("values", "a,b,c");
    await wait();
    const afterValuesAttr = {
      values: valuesOf(a), value: a.value, valueAttr: a.getAttribute("value"), selected: selectedOf(a),
    };
    a.setAttribute("label", "Minutes");
    await wait();
    const afterLabelAttr = {
      labelText: a.shadowRoot!.querySelector(".mtrl-scroll-field__field-label")?.textContent, value: a.value,
    };
    a.label = "Seconds";
    await wait();
    const afterLabelProp = {
      labelAttr: a.getAttribute("label"), labelText: a.shadowRoot!.querySelector(".mtrl-scroll-field__field-label")?.textContent,
    };
    a.setAttribute("mode", "input");
    await wait();
    const afterModeAttr = {
      mode: a.mode, active: rootOf(a).classList.contains("mtrl-scroll-field--active"), inputFocused: a.shadowRoot!.activeElement === inputOf(a),
    };
    a.setAttribute("mode", "scroll");
    await wait();
    const afterModeScrollAttr = { mode: a.mode, active: rootOf(a).classList.contains("mtrl-scroll-field--active") };
    a.setAttribute("error", "Pick a value");
    await wait();
    const errorEl = a.shadowRoot!.querySelector(".mtrl-scroll-field__error-text") as HTMLElement;
    const afterErrorAttr = {
      text: errorEl.textContent, hidden: errorEl.hidden,
      invalid: a.shadowRoot!.querySelector(".mtrl-scroll-field__container")?.getAttribute("aria-invalid"),
    };
    a.removeAttribute("error");
    await wait();
    const afterErrorRemoved = { hidden: errorEl.hidden, text: errorEl.textContent };
    a.setAttribute("input-mode", "numeric");
    await wait();
    const afterInputModeAttr = inputOf(a).inputMode;
    a.setAttribute("disabled", "");
    await wait();
    const container = a.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    const afterDisabledAttr = {
      disabled: a.disabled, ariaDisabled: container.getAttribute("aria-disabled"), tabIndex: container.tabIndex,
    };
    a.removeAttribute("disabled");
    await wait();
    const afterEnabledAttr = { disabled: a.disabled, attr: a.hasAttribute("disabled"), tabIndex: container.tabIndex };

    // Property/method-driven element.
    host.replaceChildren();
    const b = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
    b.setAttribute("values", "1,2,3");
    b.setAttribute("value", "1");
    b.setAttribute("label", "Hours");
    host.append(b);
    await wait();
    b.value = 3;
    await wait();
    const propValue = { value: b.value, attr: b.getAttribute("value"), selected: selectedOf(b) };
    b.values = [10, 20, 30];
    await wait();
    const propValues = {
      values: valuesOf(b), attr: b.getAttribute("values"), value: b.value, selected: selectedOf(b),
    };
    b.mode = "input";
    await wait();
    const propMode = { mode: b.mode, attr: b.getAttribute("mode"), active: rootOf(b).classList.contains("mtrl-scroll-field--active") };
    b.mode = "scroll";
    await wait();
    b.disabled = true;
    await wait();
    const propDisabled = { disabled: b.disabled, attr: b.hasAttribute("disabled") };
    b.disabled = false;
    await wait();
    b.setDisabled(true);
    await wait();
    const methodDisabled = { disabled: b.isDisabled(), attr: b.hasAttribute("disabled") };
    b.setDisabled(false);
    await wait();
    b.labelPosition = "bottom";
    await wait();
    const propLabelPosition = {
      position: b.labelPosition, attr: b.getAttribute("label-position"), bottom: rootOf(b).classList.contains("mtrl-scroll-field--label-bottom"),
    };
    b.setLabelPosition("top");
    await wait();
    const methodLabelTop = {
      position: b.labelPosition, attr: b.getAttribute("label-position"), bottom: rootOf(b).classList.contains("mtrl-scroll-field--label-bottom"),
    };
    b.labelAlign = "end";
    await wait();
    const propLabelAlign = {
      align: b.labelAlign, attr: b.getAttribute("label-align"), end: rootOf(b).classList.contains("mtrl-scroll-field--label-end"),
    };
    b.setLabelAlign("start");
    await wait();
    const methodLabelStart = {
      align: b.labelAlign, attr: b.getAttribute("label-align"), end: rootOf(b).classList.contains("mtrl-scroll-field--label-end"),
    };
    b.setError("Required");
    await wait();
    const errorElB = b.shadowRoot!.querySelector(".mtrl-scroll-field__error-text") as HTMLElement;
    const methodError = { text: errorElB.textContent, hidden: errorElB.hidden, errorClass: rootOf(b).classList.contains("mtrl-scroll-field--error") };
    b.setError(false);
    await wait();
    const methodErrorOff = { text: errorElB.textContent, hidden: errorElB.hidden, errorClass: rootOf(b).classList.contains("mtrl-scroll-field--error") };

    // allow-text-input is a boolean-value: absent true, "false" false.
    host.replaceChildren();
    const c = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
    c.setAttribute("values", "1,2,3");
    c.setAttribute("label", "Hours");
    c.setAttribute("allow-text-input", "false");
    host.append(c);
    await wait();
    const allowInitial = { attr: c.getAttribute("allow-text-input"), prop: c.allowTextInput };
    c.allowTextInput = true;
    await wait();
    const allowOn = { attr: c.getAttribute("allow-text-input"), prop: c.allowTextInput };
    c.allowTextInput = false;
    await wait();
    const allowOff = { attr: c.getAttribute("allow-text-input"), prop: c.allowTextInput };

    return {
      initial, afterValueAttr, afterValuesAttr, afterLabelAttr, afterLabelProp, afterModeAttr, afterModeScrollAttr,
      afterErrorAttr, afterErrorRemoved, afterInputModeAttr, afterDisabledAttr, afterEnabledAttr,
      propValue, propValues, propMode, propDisabled, methodDisabled, propLabelPosition, methodLabelTop,
      propLabelAlign, methodLabelStart, methodError, methodErrorOff, allowInitial, allowOn, allowOff,
    };
  });
  check(res.initial.value === 2 && res.initial.valueAttr === "2", `${engine}: initial value=${String(res.initial.value)} attr=${String(res.initial.valueAttr)}`);
  check(res.initial.values.join(",") === "1,2,3", `${engine}: initial values=${res.initial.values.join(",")}`);
  check(res.initial.mode === "scroll" && res.initial.disabled === false && !res.initial.disabledAttr, `${engine}: initial mode/disabled`);
  check(res.initial.labelPosition === "top" && res.initial.labelAlign === "start", `${engine}: initial label placement top/start`);
  check(res.initial.labelText === "Hours" && res.initial.selected === "2", `${engine}: initial label/selected ${res.initial.labelText}/${res.initial.selected}`);
  check(res.initial.role === "spinbutton", `${engine}: role=${String(res.initial.role)}`);
  check(res.afterValueAttr.value === 3 && res.afterValueAttr.selected === "3", `${engine}: value attribute moves the state`);
  check(res.afterValuesAttr.values.join(",") === "a,b,c" && res.afterValuesAttr.value === "a" && res.afterValuesAttr.valueAttr === "a" && res.afterValuesAttr.selected === "a", `${engine}: values attribute moves the list and reflects the value`);
  check(res.afterLabelAttr.labelText === "Minutes" && res.afterLabelAttr.value === "a", `${engine}: label attribute updates live and keeps the value`);
  check(res.afterLabelProp.labelAttr === "Seconds" && res.afterLabelProp.labelText === "Seconds", `${engine}: label property writes the attribute`);
  check(res.afterModeAttr.mode === "input" && res.afterModeAttr.active && res.afterModeAttr.inputFocused, `${engine}: mode attribute opens input mode`);
  check(res.afterModeScrollAttr.mode === "scroll" && !res.afterModeScrollAttr.active, `${engine}: mode attribute returns to scroll`);
  check(res.afterErrorAttr.text === "Pick a value" && !res.afterErrorAttr.hidden && res.afterErrorAttr.invalid === "true", `${engine}: error attribute shows the message`);
  check(res.afterErrorRemoved.hidden && res.afterErrorRemoved.text === "", `${engine}: removing error hides it`);
  check(res.afterInputModeAttr === "numeric", `${engine}: input-mode attribute sets ${res.afterInputModeAttr}`);
  check(res.afterDisabledAttr.disabled && res.afterDisabledAttr.ariaDisabled === "true" && res.afterDisabledAttr.tabIndex === -1, `${engine}: disabled attribute disables and leaves the tab order`);
  check(res.afterEnabledAttr.disabled === false && !res.afterEnabledAttr.attr && res.afterEnabledAttr.tabIndex === 0, `${engine}: removing disabled restores it`);
  check(res.propValue.value === 3 && res.propValue.attr === "3" && res.propValue.selected === "3", `${engine}: value property reflects the attribute`);
  check(res.propValues.values.join(",") === "10,20,30" && res.propValues.attr === "[10,20,30]" && res.propValues.value === 10 && res.propValues.selected === "10", `${engine}: values property reflects the attribute`);
  check(res.propMode.mode === "input" && res.propMode.attr === "input" && res.propMode.active, `${engine}: mode property reflects the attribute`);
  check(res.propDisabled.disabled && res.propDisabled.attr, `${engine}: disabled property reflects the attribute`);
  check(res.methodDisabled.disabled && res.methodDisabled.attr, `${engine}: setDisabled reflects the attribute`);
  check(res.propLabelPosition.position === "bottom" && res.propLabelPosition.attr === "bottom" && res.propLabelPosition.bottom, `${engine}: labelPosition property reflects the attribute`);
  check(res.methodLabelTop.position === "top" && res.methodLabelTop.attr === null && !res.methodLabelTop.bottom, `${engine}: setLabelPosition("top") removes the attribute`);
  check(res.propLabelAlign.align === "end" && res.propLabelAlign.attr === "end" && res.propLabelAlign.end, `${engine}: labelAlign property reflects the attribute`);
  check(res.methodLabelStart.align === "start" && res.methodLabelStart.attr === null && !res.methodLabelStart.end, `${engine}: setLabelAlign("start") removes the attribute`);
  check(res.methodError.text === "Required" && !res.methodError.hidden && res.methodError.errorClass, `${engine}: setError(message) shows the error`);
  check(res.methodErrorOff.text === "" && res.methodErrorOff.hidden && !res.methodErrorOff.errorClass, `${engine}: setError(false) hides the error`);
  check(res.allowInitial.attr === "false" && res.allowInitial.prop === false, `${engine}: allow-text-input="false" reads false`);
  check(res.allowOn.attr === "" && res.allowOn.prop === true, `${engine}: allowTextInput=true writes the empty attribute`);
  check(res.allowOff.attr === "false" && res.allowOff.prop === false, `${engine}: allowTextInput=false writes "false"`);
};

const checkEvents = async (page: Page, engine: string): Promise<void> => {
  await openHarness(page);
  await page.evaluate(async () => {
    const w = window as unknown as Record<string, any>;
    const host = document.getElementById("host")!;
    host.replaceChildren();
    const el = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
    el.id = "events";
    el.setAttribute("values", "1,2,3");
    el.setAttribute("value", "1");
    el.setAttribute("label", "Hours");
    host.append(el);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    w.__events = [];
    for (const type of ["change", "input", "mode"]) {
      document.addEventListener(type, (event) => {
        const detail = (event as CustomEvent).detail;
        w.__events.push({
          type: event.type, target: event.target === el, bubbles: event.bubbles, composed: event.composed,
          detail: detail ? { value: detail.value, index: detail.index, mode: detail.mode, final: detail.final } : null,
        });
      });
    }
    const container = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(() => {
    const events = (window as unknown as Record<string, any>).__events as Array<{ type: string; detail?: { final: boolean } }>;
    return events.some(event => event.type === "change" && event.detail?.final === true);
  }, { timeout: 5000 });
  await page.waitForTimeout(250);
  const afterStep = await page.evaluate(() => {
    const w = window as unknown as Record<string, any>;
    const el = document.getElementById("events") as HTMLElement & Record<string, any>;
    return {
      events: w.__events.slice(), value: el.value, valueAttr: el.getAttribute("value"),
      selected: el.shadowRoot!.querySelector("[data-selected]")?.textContent?.trim() ?? null,
    };
  });
  const changes = afterStep.events.filter((event: { type: string }) => event.type === "change");
  const inputs = afterStep.events.filter((event: { type: string }) => event.type === "input");
  check(changes.length === 1, `${engine}: ArrowDown dispatches change once, got ${changes.length}`);
  check(changes[0]?.target && changes[0].bubbles && changes[0].composed, `${engine}: change targets the host, bubbles and is composed`);
  check(changes[0]?.detail?.value === 2 && changes[0].detail.index === 1 && changes[0].detail.mode === "scroll" && changes[0].detail.final === true,
    `${engine}: change detail ${JSON.stringify(changes[0]?.detail)}`);
  check(inputs.every((event: { detail: { final: boolean }; target: boolean; bubbles: boolean; composed: boolean }) =>
    event.detail.final === false && event.target && event.bubbles && event.composed),
    `${engine}: any step input events are final:false on the host`);
  check(afterStep.value === 2 && afterStep.valueAttr === "2" && afterStep.selected === "2", `${engine}: ArrowDown value reflected ${String(afterStep.value)}/${String(afterStep.valueAttr)}`);

  // Enter opens text input (mode event, state, reflects the mode attribute);
  // Escape returns to scroll mode.
  await page.evaluate(() => {
    const el = document.getElementById("events") as HTMLElement;
    (window as unknown as Record<string, any>).__events = [];
    const container = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  await frames(page);
  const inInput = await page.evaluate(() => {
    const el = document.getElementById("events") as HTMLElement & Record<string, any>;
    const input = el.shadowRoot!.querySelector("input") as HTMLInputElement;
    const events = (window as unknown as Record<string, any>).__events as Array<{ type: string; target: boolean; bubbles: boolean; composed: boolean; detail: { mode: string } }>;
    const mode = events.filter(event => event.type === "mode");
    const result = {
      mode,
      modeAttr: el.getAttribute("mode"),
      active: el.shadowRoot!.querySelector(".mtrl-scroll-field")!.classList.contains("mtrl-scroll-field--active"),
      focused: el.shadowRoot!.activeElement === input,
    };
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    return result;
  });
  check(inInput.mode.length === 1 && inInput.mode[0]!.detail.mode === "input" && inInput.mode[0]!.target && inInput.mode[0]!.bubbles && inInput.mode[0]!.composed,
    `${engine}: Enter dispatches mode once with detail.mode=input: ${JSON.stringify(inInput.mode)}`);
  check(inInput.modeAttr === "input" && inInput.active && inInput.focused, `${engine}: Enter sets mode=input, active and focuses the input`);
  await frames(page);
  const afterEscape = await page.evaluate(() => {
    const el = document.getElementById("events") as HTMLElement & Record<string, any>;
    const events = (window as unknown as Record<string, any>).__events as Array<{ type: string; detail: { mode: string } }>;
    const mode = events.filter(event => event.type === "mode");
    return {
      modes: mode.map(event => event.detail.mode), modeAttr: el.getAttribute("mode"),
      active: el.shadowRoot!.querySelector(".mtrl-scroll-field")!.classList.contains("mtrl-scroll-field--active"),
    };
  });
  check(afterEscape.modes.length === 2 && afterEscape.modes[1] === "scroll", `${engine}: Escape dispatches mode scroll, got ${afterEscape.modes.join(",")}`);
  check(afterEscape.modeAttr === "scroll" && !afterEscape.active, `${engine}: Escape returns to scroll and reflects the attribute`);

  // allow-text-input="false" keeps Enter from opening the input.
  const noText = await page.evaluate(async () => {
    const host = document.getElementById("host")!;
    host.replaceChildren();
    const el = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
    el.setAttribute("values", "1,2,3");
    el.setAttribute("allow-text-input", "false");
    el.setAttribute("label", "Hours");
    host.append(el);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const container = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    const modeEvents: string[] = [];
    document.addEventListener("mode", event => modeEvents.push((event as CustomEvent).detail.mode));
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    return { mode: el.mode, active: el.shadowRoot!.querySelector(".mtrl-scroll-field")!.classList.contains("mtrl-scroll-field--active"), modeEvents };
  });
  check(noText.mode === "scroll" && !noText.active && noText.modeEvents.length === 0, `${engine}: allow-text-input=false blocks Enter into input mode`);

  // Wheel scrolling emits input while moving and one final change on rest.
  const wheelBox = await page.evaluate(async () => {
    const host = document.getElementById("host")!;
    host.replaceChildren();
    const el = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
    el.id = "wheel-events";
    el.setAttribute("values", "1,2,3,4");
    el.setAttribute("value", "1");
    el.setAttribute("label", "Hours");
    host.append(el);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const events: unknown[] = [];
    (window as unknown as Record<string, unknown>).__wheelEvents = events;
    for (const type of ["input", "change"]) {
      document.addEventListener(type, (event) => {
        const detail = (event as CustomEvent).detail;
        events.push({
          type: event.type, target: event.target === el, bubbles: event.bubbles, composed: event.composed,
          detail: detail ? { value: detail.value, index: detail.index, mode: detail.mode, final: detail.final } : null,
        });
      });
    }
    const box = el.shadowRoot!.querySelector(".mtrl-scroll-field__container")!.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  });
  await page.mouse.move(wheelBox.x, wheelBox.y);
  await page.mouse.wheel(0, 140);
  await page.waitForFunction(() => {
    const events = (window as unknown as Record<string, any>).__wheelEvents as Array<{ type: string; detail?: { final: boolean } }>;
    return events.some(event => event.type === "input") && events.some(event => event.type === "change" && event.detail?.final === true);
  }, { timeout: 5000 });
  await page.waitForTimeout(200);
  const wheelEvents = await page.evaluate(() => (window as unknown as Record<string, any>).__wheelEvents as Array<{
    type: string; target: boolean; bubbles: boolean; composed: boolean; detail: { value: unknown; index: number; mode: string; final: boolean };
  }>);
  const wheelInputs = wheelEvents.filter(event => event.type === "input");
  const wheelChanges = wheelEvents.filter(event => event.type === "change");
  check(wheelInputs.length >= 1 && wheelInputs.every(event => event.target && event.bubbles && event.composed && event.detail.final === false && event.detail.mode === "scroll"),
    `${engine}: wheel input events are final:false, bubbling and composed on the host (${wheelInputs.length})`);
  check(wheelChanges.length === 1 && wheelChanges[0]!.target && wheelChanges[0]!.bubbles && wheelChanges[0]!.composed && wheelChanges[0]!.detail.final === true,
    `${engine}: wheel rest dispatches change once with final:true (${wheelChanges.length})`);
};

const checkInteraction = async (page: Page, engine: string): Promise<void> => {
  await openHarness(page);
  const setup = await page.evaluate(async () => {
    const host = document.getElementById("host")!;
    host.replaceChildren();
    const el = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
    el.id = "interact";
    el.setAttribute("values", "0,1,2,3,4");
    el.setAttribute("value", "0");
    el.setAttribute("label", "Hours");
    el.setAttribute("loop", "");
    host.append(el);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const container = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    const input = el.shadowRoot!.querySelector("input") as HTMLInputElement;
    const labelEl = el.shadowRoot!.querySelector(".mtrl-scroll-field__field-label") as HTMLLabelElement;
    const box = container.getBoundingClientRect();
    return {
      role: container.getAttribute("role"), tabIndex: container.tabIndex,
      labelledby: container.getAttribute("aria-labelledby"), labelId: labelEl.id, labelFor: labelEl.htmlFor, inputId: input.id,
      ariaValueNow: container.getAttribute("aria-valuenow"), ariaValueText: container.getAttribute("aria-valuetext"),
      box: { x: box.x, y: box.y, width: box.width, height: box.height },
    };
  });
  check(setup.role === "spinbutton" && setup.tabIndex === 0, `${engine}: spinbutton role and tab stop`);
  check(setup.labelId === setup.labelledby && setup.labelFor === setup.inputId && setup.labelledby === setup.labelId,
    `${engine}: label associates with the input and names the spinbutton`);
  check(setup.ariaValueNow === "0" && setup.ariaValueText === "0", `${engine}: initial aria-valuenow=${String(setup.ariaValueNow)} text=${String(setup.ariaValueText)}`);

  const waitSettled = async (expected?: number): Promise<void> => {
    await page.waitForFunction((want) => {
      const el = document.getElementById("interact") as HTMLElement & Record<string, any>;
      const c = el?.component as { isMoving?: () => boolean } | null;
      const root = el?.shadowRoot;
      if (!el || !c || !root) return false;
      const container = root.querySelector(".mtrl-scroll-field__container") as HTMLElement | null;
      const selected = root.querySelector("[data-selected]")?.textContent?.trim() ?? null;
      const aligned = want === null ? selected === container?.getAttribute("aria-valuetext") : el.value === want && selected === String(want);
      return aligned && c.isMoving?.() === false;
    }, expected ?? null, { timeout: 5000 });
  };
  const key = async (key: string): Promise<void> => {
    await page.evaluate((k) => {
      const el = document.getElementById("interact")!;
      const container = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
      container.focus();
      container.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    }, key);
  };
  for (const [k, expected] of [["ArrowDown", 1], ["ArrowUp", 0], ["End", 4], ["ArrowDown", 0], ["Home", 0]] as const) {
    await key(k);
    // The keyboard step suppresses isMoving while its own animation runs;
    // let the spring finish before the next key.
    await page.waitForTimeout(450);
    await waitSettled(expected);
    const state = await page.evaluate(() => {
      const el = document.getElementById("interact") as HTMLElement & Record<string, any>;
      const container = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
      return {
        value: el.value,
        now: container.getAttribute("aria-valuenow"), text: container.getAttribute("aria-valuetext"),
        selected: el.shadowRoot!.querySelector("[data-selected]")?.textContent?.trim() ?? null,
      };
    });
    check(state.value === expected && state.text === String(expected) && state.selected === String(expected),
      `${engine}: ${k} lands on ${expected}, got value=${String(state.value)} text=${String(state.text)} selected=${String(state.selected)}`);
  }

  // Wheel steps the field.
  const beforeWheel = await page.evaluate(() => (document.getElementById("interact") as HTMLElement & Record<string, any>).value);
  const box = setup.box;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 80);
  await page.waitForFunction((before) => {
    const el = document.getElementById("interact") as HTMLElement & Record<string, any>;
    const c = el?.component as { isMoving?: () => boolean } | null;
    return Boolean(c) && el.value !== before && c!.isMoving?.() === false;
  }, beforeWheel, { timeout: 5000 });
  const afterWheel = await page.evaluate(() => {
    const el = document.getElementById("interact") as HTMLElement & Record<string, any>;
    const container = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    return { value: el.value, text: container.getAttribute("aria-valuetext"), selected: el.shadowRoot!.querySelector("[data-selected]")?.textContent?.trim() ?? null };
  });
  check(afterWheel.value !== beforeWheel && afterWheel.text === afterWheel.selected, `${engine}: wheel changes the value and settles aligned (${String(afterWheel.value)}/${afterWheel.selected})`);

  // Pointer drag moves the field and settles on a row.
  const beforeDrag = afterWheel.value as number;
  const liveBox = await page.evaluate(() => {
    const el = document.getElementById("interact")!;
    const r = el.shadowRoot!.querySelector(".mtrl-scroll-field__container")!.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  const cx = liveBox.x + liveBox.width / 2;
  const cy = liveBox.y + liveBox.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(cx, cy - i * 7);
    await page.waitForTimeout(25);
  }
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(450);
  await waitSettled();
  const afterDrag = await page.evaluate(() => {
    const el = document.getElementById("interact") as HTMLElement & Record<string, any>;
    const container = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    return { value: el.value, text: container.getAttribute("aria-valuetext"), selected: el.shadowRoot!.querySelector("[data-selected]")?.textContent?.trim() ?? null };
  });
  check(typeof afterDrag.value === "number" && afterDrag.value !== beforeDrag && afterDrag.text === afterDrag.selected,
    `${engine}: drag changes the value and settles aligned (${String(afterDrag.value)}/${String(afterDrag.selected)})`);
};

const checkLabelPlacement = async (page: Page, engine: string): Promise<void> => {
  await openHarness(page);
  const res = await page.evaluate(async () => {
    const wait = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const { factory } = (window as unknown as Record<string, any>).__sf;
    const host = document.getElementById("host")!;
    type Measure = {
      classes: string[]; labelAbove: boolean; labelBelow: boolean; gap: number; textAlign: string;
      gapLeft: number; gapRight: number; labelFirst: boolean; labelText: string;
    };
    const measure = (root: Element, label: Element, container: Element): Measure => {
      const lr = label.getBoundingClientRect();
      const cr = container.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(label);
      const tr = range.getBoundingClientRect();
      const children = Array.from(root.children);
      return {
        classes: Array.from(root.classList),
        labelAbove: lr.bottom <= cr.top + 0.5,
        labelBelow: lr.top >= cr.bottom - 0.5,
        gap: lr.top >= cr.bottom - 0.5 ? lr.top - cr.bottom : cr.top - lr.bottom,
        textAlign: getComputedStyle(label).textAlign,
        gapLeft: tr.left - lr.left, gapRight: lr.right - tr.right,
        labelFirst: children.indexOf(label) < children.indexOf(container),
        labelText: label.textContent ?? "",
      };
    };
    const factoryCase = async (options: Record<string, unknown>, dir: "ltr" | "rtl" = "ltr") => {
      host.replaceChildren();
      const wrap = document.createElement("div");
      wrap.dir = dir;
      host.append(wrap);
      const sf = factory.createScrollField({ values: [1, 2, 3], value: 1, label: "Hours", ...options });
      wrap.append(sf.element);
      await wait();
      const m = measure(sf.element, sf.element.querySelector(".mtrl-scroll-field__field-label")!, sf.element.querySelector(".mtrl-scroll-field__container")!);
      sf.destroy();
      return m;
    };
    const elementCase = async (attrs: Record<string, string>, dir: "ltr" | "rtl" = "ltr") => {
      host.replaceChildren();
      const wrap = document.createElement("div");
      wrap.dir = dir;
      host.append(wrap);
      const el = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
      el.setAttribute("values", "1,2,3");
      el.setAttribute("label", "Hours");
      for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
      wrap.append(el);
      await wait();
      const m = measure(el.shadowRoot!.querySelector(".mtrl-scroll-field")!, el.shadowRoot!.querySelector(".mtrl-scroll-field__field-label")!, el.shadowRoot!.querySelector(".mtrl-scroll-field__container")!);
      return { m, el };
    };

    const factoryDefault = await factoryCase({});
    const factoryBottom = await factoryCase({ labelPosition: "bottom" });
    const factoryCenter = await factoryCase({ labelAlign: "center" });
    const factoryEnd = await factoryCase({ labelAlign: "end" });
    const factoryBottomCenter = await factoryCase({ labelPosition: "bottom", labelAlign: "center" });
    const factoryRtlStart = await factoryCase({}, "rtl");
    const factoryRtlEnd = await factoryCase({ labelAlign: "end" }, "rtl");
    const factoryRtlBottom = await factoryCase({ labelPosition: "bottom" }, "rtl");

    const elDefault = await elementCase({});
    const elDefaultProps = { labelPosition: elDefault.el.labelPosition, labelAlign: elDefault.el.labelAlign };
    const elBottom = await elementCase({ "label-position": "bottom" });
    const elBottomProps = { labelPosition: elBottom.el.labelPosition, labelAlign: elBottom.el.labelAlign };
    const elCenter = await elementCase({ "label-align": "center" });
    const elCenterProps = { labelPosition: elCenter.el.labelPosition, labelAlign: elCenter.el.labelAlign };
    const elEnd = await elementCase({ "label-align": "end" });
    const elBottomEnd = await elementCase({ "label-position": "bottom", "label-align": "end" });
    const elRtlStart = await elementCase({}, "rtl");
    const elRtlEnd = await elementCase({ "label-align": "end" }, "rtl");
    const elRtlBottom = await elementCase({ "label-position": "bottom", "label-align": "center" }, "rtl");
    const elRtlBottomProps = { labelPosition: elRtlBottom.el.labelPosition, labelAlign: elRtlBottom.el.labelAlign };

    // Live attribute and method updates on one element.
    const live = await elementCase({});
    live.el.setAttribute("label-position", "bottom");
    live.el.setAttribute("label-align", "center");
    await wait();
    const liveBottomCenter = measure(live.el.shadowRoot!.querySelector(".mtrl-scroll-field")!, live.el.shadowRoot!.querySelector(".mtrl-scroll-field__field-label")!, live.el.shadowRoot!.querySelector(".mtrl-scroll-field__container")!);
    live.el.labelPosition = "top";
    live.el.labelAlign = "end";
    await wait();
    const liveTopEnd = measure(live.el.shadowRoot!.querySelector(".mtrl-scroll-field")!, live.el.shadowRoot!.querySelector(".mtrl-scroll-field__field-label")!, live.el.shadowRoot!.querySelector(".mtrl-scroll-field__container")!);
    live.el.setLabelPosition("bottom");
    live.el.setLabelAlign("start");
    await wait();
    const liveMethodBottomStart = measure(live.el.shadowRoot!.querySelector(".mtrl-scroll-field")!, live.el.shadowRoot!.querySelector(".mtrl-scroll-field__field-label")!, live.el.shadowRoot!.querySelector(".mtrl-scroll-field__container")!);
    const liveAttrs = { position: live.el.getAttribute("label-position"), align: live.el.getAttribute("label-align") };

    return {
      factoryDefault, factoryBottom, factoryCenter, factoryEnd, factoryBottomCenter,
      factoryRtlStart, factoryRtlEnd, factoryRtlBottom,
      elDefault: elDefault.m, elDefaultProps, elBottom: elBottom.m, elBottomProps,
      elCenter: elCenter.m, elCenterProps, elEnd: elEnd.m, elBottomEnd: elBottomEnd.m,
      elRtlStart: elRtlStart.m, elRtlEnd: elRtlEnd.m, elRtlBottom: elRtlBottom.m, elRtlBottomProps,
      liveBottomCenter, liveTopEnd, liveMethodBottomStart, liveAttrs,
    };
  });

  const hasClass = (m: { classes: string[] }, suffix: string): boolean => m.classes.some(c => c.endsWith(suffix));
  const centered = (m: { gapLeft: number; gapRight: number }): boolean => Math.abs(m.gapLeft - m.gapRight) <= 2;
  const leftAligned = (m: { gapLeft: number; gapRight: number }): boolean => m.gapLeft + 4 < m.gapRight;
  const rightAligned = (m: { gapLeft: number; gapRight: number }): boolean => m.gapRight + 4 < m.gapLeft;

  // Factory options: default top/start; bottom; center; end.
  const fd = res.factoryDefault;
  check(!hasClass(fd, "--label-bottom") && !hasClass(fd, "--label-center") && !hasClass(fd, "--label-end"), `${engine}: factory default keeps no label modifier class`);
  check(fd.labelAbove && !fd.labelBelow && fd.labelFirst && fd.labelText === "Hours", `${engine}: factory default label sits above the field`);
  check(leftAligned(fd), `${engine}: factory default start label is left aligned in LTR (gaps ${fd.gapLeft.toFixed(1)}/${fd.gapRight.toFixed(1)})`);
  const fb = res.factoryBottom;
  check(hasClass(fb, "--label-bottom") && fb.labelBelow && !fb.labelAbove && !fb.labelFirst, `${engine}: factory labelPosition=bottom puts the label below`);
  check(Math.abs(fb.gap - 8) <= 1, `${engine}: factory bottom label gap ${fb.gap.toFixed(1)}px, expected 8px`);
  const fc = res.factoryCenter;
  check(hasClass(fc, "--label-center") && fc.textAlign === "center" && centered(fc), `${engine}: factory labelAlign=center centers the label (${fc.textAlign}, gaps ${fc.gapLeft.toFixed(1)}/${fc.gapRight.toFixed(1)})`);
  const fe = res.factoryEnd;
  check(hasClass(fe, "--label-end") && rightAligned(fe), `${engine}: factory labelAlign=end aligns right in LTR (gaps ${fe.gapLeft.toFixed(1)}/${fe.gapRight.toFixed(1)})`);
  const fbc = res.factoryBottomCenter;
  check(hasClass(fbc, "--label-bottom") && hasClass(fbc, "--label-center") && fbc.labelBelow && fbc.textAlign === "center" && centered(fbc), `${engine}: factory bottom+center`);
  check(res.factoryRtlStart.labelAbove && rightAligned(res.factoryRtlStart),
    `${engine}: RTL factory start flips right (gaps ${res.factoryRtlStart.gapLeft.toFixed(1)}/${res.factoryRtlStart.gapRight.toFixed(1)})`);
  check(hasClass(res.factoryRtlEnd, "--label-end") && leftAligned(res.factoryRtlEnd),
    `${engine}: RTL factory end flips left (gaps ${res.factoryRtlEnd.gapLeft.toFixed(1)}/${res.factoryRtlEnd.gapRight.toFixed(1)})`);
  check(hasClass(res.factoryRtlBottom, "--label-bottom") && res.factoryRtlBottom.labelBelow, `${engine}: RTL factory bottom sits below`);

  // Element attributes, properties and methods.
  const ed = res.elDefault;
  check(!hasClass(ed, "--label-bottom") && !hasClass(ed, "--label-center") && !hasClass(ed, "--label-end") && ed.labelAbove && ed.labelFirst && leftAligned(ed),
    `${engine}: element default is top/start in LTR`);
  check(res.elDefaultProps.labelPosition === "top" && res.elDefaultProps.labelAlign === "start", `${engine}: element default properties top/start`);
  const eb = res.elBottom;
  check(hasClass(eb, "--label-bottom") && eb.labelBelow && !eb.labelFirst && res.elBottomProps.labelPosition === "bottom", `${engine}: element label-position=bottom`);
  const ec = res.elCenter;
  check(hasClass(ec, "--label-center") && ec.textAlign === "center" && centered(ec) && res.elCenterProps.labelAlign === "center", `${engine}: element label-align=center`);
  const ee = res.elEnd;
  check(hasClass(ee, "--label-end") && rightAligned(ee), `${engine}: element label-align=end aligns right in LTR`);
  const ebe = res.elBottomEnd;
  check(hasClass(ebe, "--label-bottom") && hasClass(ebe, "--label-end") && ebe.labelBelow && rightAligned(ebe), `${engine}: element bottom+end`);
  check(hasClass(res.elRtlStart, "--label-end") === false && rightAligned(res.elRtlStart), `${engine}: RTL element start flips right`);
  check(hasClass(res.elRtlEnd, "--label-end") && leftAligned(res.elRtlEnd), `${engine}: RTL element end flips left`);
  check(hasClass(res.elRtlBottom, "--label-bottom") && hasClass(res.elRtlBottom, "--label-center") && res.elRtlBottom.labelBelow &&
    res.elRtlBottomProps.labelPosition === "bottom" && res.elRtlBottomProps.labelAlign === "center", `${engine}: RTL element bottom+center`);

  // Live updates.
  const lbc = res.liveBottomCenter;
  check(hasClass(lbc, "--label-bottom") && hasClass(lbc, "--label-center") && lbc.labelBelow && lbc.textAlign === "center", `${engine}: live attribute change moves and centers the label`);
  const lte = res.liveTopEnd;
  check(!hasClass(lte, "--label-bottom") && hasClass(lte, "--label-end") && lte.labelAbove && rightAligned(lte), `${engine}: live property change moves the label back on top and to the end`);
  const lm = res.liveMethodBottomStart;
  check(hasClass(lm, "--label-bottom") && !hasClass(lm, "--label-center") && !hasClass(lm, "--label-end") && lm.labelBelow && leftAligned(lm) && res.liveAttrs.position === "bottom" && res.liveAttrs.align === null,
    `${engine}: live method change reflects bottom and removes the default align attribute`);
};

const checkForm = async (page: Page, engine: string): Promise<void> => {
  await openHarness(page);
  // Initial form, change, property change and reset.
  await page.evaluate(async () => {
    const wait = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const host = document.getElementById("host")!;
    host.replaceChildren();
    const form = document.createElement("form");
    form.id = "f";
    const el = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
    el.id = "sf";
    el.setAttribute("name", "hours");
    el.setAttribute("values", "1,2,3");
    el.setAttribute("value", "2");
    el.setAttribute("label", "Hours");
    form.append(el);
    host.append(form);
    await wait();
    const container = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    await wait();
  });
  await page.waitForFunction(() => {
    const el = document.getElementById("sf") as HTMLElement & Record<string, any>;
    const selected = el?.shadowRoot?.querySelector("[data-selected]")?.textContent?.trim();
    return el?.value === 3 && selected === "3";
  }, { timeout: 5000 });
  await page.waitForTimeout(450);
  const stepped = await page.evaluate(() => {
    const form = document.getElementById("f") as HTMLFormElement;
    const el = document.getElementById("sf") as HTMLElement & Record<string, any>;
    return { form: new FormData(form).get("hours"), value: el.value, attr: el.getAttribute("value"), selected: el.shadowRoot!.querySelector("[data-selected]")?.textContent?.trim() };
  });
  check(stepped.form === "3" && stepped.value === 3 && stepped.attr === "3" && stepped.selected === "3", `${engine}: form submits the changed value (${String(stepped.form)})`);

  const propChanged = await page.evaluate(async () => {
    const el = document.getElementById("sf") as HTMLElement & Record<string, any>;
    el.value = 1;
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    return { form: new FormData(document.getElementById("f") as HTMLFormElement).get("hours"), value: el.value, attr: el.getAttribute("value") };
  });
  check(propChanged.form === "1" && propChanged.value === 1 && propChanged.attr === "1", `${engine}: script property change updates the form value`);

  const reset = await page.evaluate(async () => {
    const form = document.getElementById("f") as HTMLFormElement;
    const el = document.getElementById("sf") as HTMLElement & Record<string, any>;
    form.reset();
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    return {
      form: new FormData(form).get("hours"), value: el.value, attr: el.getAttribute("value"),
      selected: el.shadowRoot!.querySelector("[data-selected]")?.textContent?.trim(),
      label: el.shadowRoot!.querySelector(".mtrl-scroll-field__field-label")?.textContent,
    };
  });
  check(reset.form === "2" && reset.value === 2 && reset.attr === "2" && reset.selected === "2" && reset.label === "Hours",
    `${engine}: form.reset() restores the default value (form=${String(reset.form)} value=${String(reset.value)} attr=${String(reset.attr)})`);

  // Required validity, and disabled / fieldset disabled.
  const required = await page.evaluate(async () => {
    const wait = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const host = document.getElementById("host")!;
    host.replaceChildren();
    const form = document.createElement("form");
    const el = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
    el.setAttribute("name", "r");
    el.setAttribute("required", "");
    el.setAttribute("label", "Required");
    form.append(el);
    host.append(form);
    await wait();
    const read = () => ({
      valid: form.checkValidity(), missing: Boolean(el.internals?.validity.valueMissing),
      message: el.internals?.validationMessage ?? "",
      formValid: form.checkValidity(),
    });
    const empty = read();
    el.setAttribute("values", "1,2");
    await wait();
    const filled = read();
    el.setAttribute("values", "");
    await wait();
    const emptyAgain = read();
    el.setAttribute("values", "1,2");
    el.setAttribute("disabled", "");
    await wait();
    const disabled = read();
    el.removeAttribute("disabled");
    form.reset();
    await wait();
    return { empty, filled, emptyAgain, disabled, resetValue: el.value, resetValid: form.checkValidity() };
  });
  check(!required.empty.valid && required.empty.missing && required.empty.message.length > 0, `${engine}: required with no values reports valueMissing (${required.empty.message})`);
  check(required.filled.valid && !required.filled.missing, `${engine}: required with a value is valid`);
  check(!required.emptyAgain.valid && required.emptyAgain.missing, `${engine}: clearing the values reports valueMissing again`);
  check(required.disabled.valid && !required.disabled.missing, `${engine}: disabled required control is barred and valid`);
  check(required.resetValid && required.resetValue === 1, `${engine}: reset after enabled restores the default selection`);

  const disabled = await page.evaluate(async () => {
    const wait = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const host = document.getElementById("host")!;
    host.replaceChildren();
    const form = document.createElement("form");
    form.id = "df";
    const off = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
    off.setAttribute("name", "off");
    off.setAttribute("values", "1,2");
    off.setAttribute("value", "1");
    off.setAttribute("disabled", "");
    off.setAttribute("label", "Off");
    const fs = document.createElement("fieldset");
    const f = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
    f.setAttribute("name", "f");
    f.setAttribute("values", "1,2");
    f.setAttribute("value", "1");
    f.setAttribute("label", "F");
    const fReq = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
    fReq.setAttribute("name", "fe");
    fReq.setAttribute("required", "");
    fReq.setAttribute("label", "FE");
    fs.append(f, fReq);
    form.append(off, fs);
    host.append(form);
    await wait();
    const read = () => Object.fromEntries(new FormData(form));
    const initial = { data: read(), valid: form.checkValidity() };
    fs.disabled = true;
    await wait();
    const fieldsetOff = { data: read(), valid: form.checkValidity(), offAttr: off.hasAttribute("disabled"), fAttr: f.hasAttribute("disabled") };
    off.removeAttribute("disabled");
    await wait();
    const offEnabled = { data: read(), valid: form.checkValidity() };
    fs.disabled = false;
    await wait();
    const fieldsetOn = { data: read(), valid: form.checkValidity() };
    return { initial, fieldsetOff, offEnabled, fieldsetOn };
  });
  check(!("off" in disabled.initial.data) && disabled.initial.data.f === "1" && !disabled.initial.valid, `${engine}: disabled element is omitted; required field inside makes the form invalid`);
  check(!("off" in disabled.fieldsetOff.data) && !("f" in disabled.fieldsetOff.data) && !("fe" in disabled.fieldsetOff.data) && disabled.fieldsetOff.valid && !disabled.fieldsetOff.fAttr,
    `${engine}: disabled fieldset omits its controls, clears their validity and does not touch their disabled attribute`);
  check(disabled.offEnabled.data.off === "1" && !("f" in disabled.offEnabled.data) && disabled.offEnabled.valid, `${engine}: removing disabled on the host submits it while the fieldset stays disabled and bars the rest`);
  check(disabled.fieldsetOn.data.f === "1" && disabled.fieldsetOn.valid === false, `${engine}: enabling the fieldset restores submission and validity`);

  // <label for> activation focuses the element.
  const label = await page.evaluate(async () => {
    const wait = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const host = document.getElementById("host")!;
    host.replaceChildren();
    const lab = document.createElement("label");
    lab.id = "lab";
    lab.htmlFor = "sf-lab";
    lab.textContent = "Hours";
    const el = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
    el.id = "sf-lab";
    el.setAttribute("values", "1,2,3");
    el.setAttribute("label", "Hours");
    host.append(lab, el);
    await wait();
    (lab as unknown as { click: () => void }).click();
    await wait();
    const container = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    return { docActive: document.activeElement === el, shadowActive: el.shadowRoot!.activeElement === container, tabIndex: container.tabIndex };
  });
  check(label.docActive && label.shadowActive && label.tabIndex === 0, `${engine}: <label for> activates and focuses the scroll field`);
};

const checkSsr = async (page: Page, engine: string): Promise<void> => {
  await page.goto(`${baseUrl}/ssr.html`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => Boolean((window as unknown as Record<string, any>).__sf));
  const before = await page.evaluate(() => {
    const host = document.querySelector("#ssr-host m-scroll-field") as HTMLElement & Record<string, any>;
    const root = host?.shadowRoot;
    const rows = root ? Array.from(root.querySelectorAll(".mtrl-scroll-field__item"), row => {
      const r = row.getBoundingClientRect();
      const translateY = new DOMMatrixReadOnly(getComputedStyle(row).transform).m42;
      return { label: row.textContent?.trim(), x: r.x, y: r.y, w: r.width, h: r.height, translateY };
    }).sort((a, b) => a.translateY - b.translateY) : [];
    const label = root?.querySelector(".mtrl-scroll-field__field-label") as HTMLElement | null;
    const container = root?.querySelector(".mtrl-scroll-field__container") as HTMLElement | null;
    const box = host?.getBoundingClientRect();
    return {
      hasShadow: Boolean(root),
      selected: root?.querySelector("[data-selected]")?.textContent?.trim() ?? null,
      rows,
      classes: root?.querySelector(".mtrl-scroll-field") ? Array.from(root.querySelector(".mtrl-scroll-field")!.classList) : [],
      labelBelow: Boolean(label && container && label.getBoundingClientRect().top >= container.getBoundingClientRect().bottom - 0.5),
      labelTextAlign: label ? getComputedStyle(label).textAlign : null,
      box: box ? { x: box.x, y: box.y, w: box.width, h: box.height } : null,
      valueAttr: host?.getAttribute("value") ?? null,
      defined: Boolean(customElements.get("m-scroll-field")),
    };
  });
  check(before.hasShadow && !before.defined, `${engine}: SSR writes a declarative shadow root before upgrade`);
  check(before.selected === "1" && before.rows.length === 3, `${engine}: SSR selected=${String(before.selected)} rows=${before.rows.length}`);
  check(before.classes.some(c => c.endsWith("--label-bottom")) && before.classes.some(c => c.endsWith("--label-center")) && before.labelBelow && before.labelTextAlign === "center",
    `${engine}: SSR carries label-position bottom and label-align center`);

  const after = await page.evaluate(async () => {
    const w = window as unknown as Record<string, any>;
    w.__sf.registry.defineAll();
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const host = document.querySelector("#ssr-host m-scroll-field") as HTMLElement & Record<string, any>;
    const root = host.shadowRoot!;
    const rows = Array.from(root.querySelectorAll(".mtrl-scroll-field__item"), row => {
      const r = row.getBoundingClientRect();
      const translateY = new DOMMatrixReadOnly(getComputedStyle(row).transform).m42;
      return { label: row.textContent?.trim(), x: r.x, y: r.y, w: r.width, h: r.height, translateY };
    }).sort((a, b) => a.translateY - b.translateY);
    const label = root.querySelector(".mtrl-scroll-field__field-label") as HTMLElement;
    const container = root.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    const box = host.getBoundingClientRect();
    return {
      selected: root.querySelector("[data-selected]")?.textContent?.trim() ?? null,
      rows,
      value: host.value, valueAttr: host.getAttribute("value"),
      role: container.getAttribute("role"),
      ariaNow: container.getAttribute("aria-valuenow"), ariaText: container.getAttribute("aria-valuetext"),
      classes: Array.from(root.querySelector(".mtrl-scroll-field")!.classList),
      labelBelow: label.getBoundingClientRect().top >= container.getBoundingClientRect().bottom - 0.5,
      labelTextAlign: getComputedStyle(label).textAlign,
      box: { x: box.x, y: box.y, w: box.width, h: box.height },
    };
  });
  const shifts = before.rows.map((row, index) => Math.max(
    Math.abs(row.x - (after.rows[index]?.x ?? Infinity)),
    Math.abs(row.y - (after.rows[index]?.y ?? Infinity)),
    Math.abs(row.w - (after.rows[index]?.w ?? Infinity)),
    Math.abs(row.h - (after.rows[index]?.h ?? Infinity)),
    Math.abs(row.translateY - (after.rows[index]?.translateY ?? Infinity)),
  ));
  const maxRowShift = Math.max(...shifts);
  const boxShift = before.box && after.box ? Math.max(
    Math.abs(before.box.x - after.box.x), Math.abs(before.box.y - after.box.y),
    Math.abs(before.box.w - after.box.w), Math.abs(before.box.h - after.box.h),
  ) : Infinity;
  console.log(`${engine} SSR scroll-field element: max row shift ${maxRowShift}px, box shift ${boxShift}px`);
  check(maxRowShift <= 0.5, `${engine}: SSR upgrade moves no row (max ${maxRowShift}px)`);
  check(boxShift <= 0.5, `${engine}: SSR upgrade moves the host box ${boxShift}px`);
  check(after.selected === "1" && after.value === 1 && after.valueAttr === "1" && after.role === "spinbutton", `${engine}: SSR upgraded state value=${String(after.value)} role=${String(after.role)}`);
  check(after.ariaNow === "1" && after.ariaText === "1", `${engine}: SSR aria-valuenow=${String(after.ariaNow)} text=${String(after.ariaText)}`);
  check(after.classes.some(c => c.endsWith("--label-bottom")) && after.classes.some(c => c.endsWith("--label-center")) && after.labelBelow && after.labelTextAlign === "center",
    `${engine}: upgraded SSR keeps the label below and centered`);
};

const checkStylesAndMotion = async (engine: string, makeContext: (reducedMotion?: "no-preference" | "reduce") => Promise<BrowserContext>): Promise<void> => {
  // Normal motion: the shadow sheet styles the field without the document's
  // opt-in scroll-field sheet, and the label transition is present.
  const ctx = await makeContext("no-preference");
  try {
    const page = await ctx.newPage();
    await openHarness(page, "?bare=1");
    const bare = await page.evaluate(async () => {
      const w = window as unknown as Record<string, any>;
      w.__sf.registry.defineAll();
      const host = document.getElementById("host")!;
      const el = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
      el.setAttribute("values", "1,2,3");
      el.setAttribute("label", "Hours");
      host.append(el);
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const root = el.shadowRoot!;
      const container = root.querySelector(".mtrl-scroll-field__container") as HTMLElement;
      const label = root.querySelector(".mtrl-scroll-field__label") as HTMLElement;
      const styles = getComputedStyle(container);
      const labelStyle = getComputedStyle(label);
      const box = container.getBoundingClientRect();
      return {
        sheets: root.adoptedStyleSheets.length,
        hostDisplay: getComputedStyle(el).display,
        width: box.width, height: box.height,
        background: styles.backgroundColor,
        radius: styles.borderTopLeftRadius,
        transitionProperty: labelStyle.transitionProperty,
        transitionDuration: labelStyle.transitionDuration,
      };
    });
    check(bare.sheets >= 3, `${engine}: shadow root adopts ${bare.sheets} sheets`);
    check(bare.hostDisplay === "inline-flex", `${engine}: host displays inline-flex, got ${bare.hostDisplay}`);
    check(Math.abs(bare.width - 100) <= 0.5 && Math.abs(bare.height - 120) <= 0.5, `${engine}: bare page small field is ${bare.width}x${bare.height}, expected 100x120`);
    check(bare.background !== "rgba(0, 0, 0, 0)" && bare.background !== "transparent", `${engine}: bare page container has its surface colour (${bare.background})`);
    check(bare.radius !== "0px", `${engine}: bare page container has its corner radius (${bare.radius})`);
    check(bare.transitionProperty.includes("color") && bare.transitionDuration.includes("0.12s"),
      `${engine}: label transition present with motion on (${bare.transitionProperty} / ${bare.transitionDuration})`);

    // Forced colors: the container border is drawn.
    await page.emulateMedia({ forcedColors: "active" });
    const forced = await page.evaluate(async () => {
      const active = matchMedia("(forced-colors: active)").matches;
      const el = document.querySelector("m-scroll-field") as HTMLElement;
      const container = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
      const idle = getComputedStyle(container);
      const idleBorder = { width: idle.borderTopWidth, style: idle.borderTopStyle, color: idle.borderTopColor };
      (el as unknown as { mode: string }).mode = "input";
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const activeStyle = getComputedStyle(container);
      const activeBorder = { width: activeStyle.borderTopWidth, style: activeStyle.borderTopStyle, color: activeStyle.borderTopColor };
      return { active, idleBorder, activeBorder };
    });
    if (forced.active) {
      check(forced.idleBorder.width === "1px" && forced.idleBorder.style === "solid" && forced.idleBorder.color !== "rgba(0, 0, 0, 0)",
        `${engine}: forced colors idle border ${JSON.stringify(forced.idleBorder)}`);
      check(forced.activeBorder.width === "2px" && forced.activeBorder.style === "solid",
        `${engine}: forced colors active border ${JSON.stringify(forced.activeBorder)}`);
    } else {
      check(engine === "webkit", `${engine}: forced-colors media emulation did not activate`);
    }
    await page.close();
  } finally {
    await ctx.close();
  }

  // Reduced motion: the label's colour/size transition is off, and a step
  // commit lands without motion.
  const rm = await makeContext("reduce");
  try {
    const page = await rm.newPage();
    await openHarness(page);
    const motion = await page.evaluate(async () => {
      const w = window as unknown as Record<string, any>;
      w.__sf.registry.defineAll();
      const host = document.getElementById("host")!;
      const el = document.createElement("m-scroll-field") as HTMLElement & Record<string, any>;
      el.setAttribute("values", "1,2,3");
      el.setAttribute("value", "1");
      el.setAttribute("label", "Hours");
      host.append(el);
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const label = el.shadowRoot!.querySelector(".mtrl-scroll-field__label") as HTMLElement;
      const style = getComputedStyle(label);
      const container = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
      container.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
      return {
        reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
        transitionProperty: style.transitionProperty,
        transitionDuration: style.transitionDuration,
        value: el.value, moving: Boolean((el.component as { isMoving?: () => boolean } | null)?.isMoving?.()),
      };
    });
    check(motion.reduced, `${engine}: reduced-motion context is active`);
    // The page's global reduced-motion switch owns transition-property; the
    // component's guard must cut the 120ms duration to 0s.
    check(motion.transitionDuration === "0s",
      `${engine}: reduced motion removes the label transition (${motion.transitionProperty} / ${motion.transitionDuration})`);
    check(motion.value === 2 && motion.moving === false, `${engine}: reduced motion step lands immediately (value=${String(motion.value)} moving=${motion.moving})`);
    await page.close();
  } finally {
    await rm.close();
  }
};

const runEngine = async (engine: "chromium" | "webkit", launch: Launch): Promise<void> => {
  let browser: Browser | undefined;
  const makeContext = async (reducedMotion: "no-preference" | "reduce" = "no-preference"): Promise<BrowserContext> => {
    if (engine === "chromium") return await launch({ viewport: { width: 960, height: 720 }, reducedMotion }) as BrowserContext;
    if (!browser) browser = await launch() as Browser;
    return browser.newContext({ viewport: { width: 960, height: 720 }, reducedMotion });
  };
  const ctx = await makeContext();
  try {
    const page = await ctx.newPage();
    // Every page in this engine starts from the same harness; each check
    // resets the host itself. Registration must run first on a fresh page.
    await checkRegistration(page, engine);
    await checkReflection(page, engine);
    await checkEvents(page, engine);
    await checkInteraction(page, engine);
    await checkLabelPlacement(page, engine);
    await checkForm(page, engine);
    await checkSsr(page, engine);
    await page.close();
  } finally {
    await ctx.close();
  }
  await checkStylesAndMotion(engine, makeContext);
  if (browser) await browser.close();
  console.log(`${engine}: scroll-field element check complete`);
};

// The script ran Chromium, then WebKit.
engines("chromium", "webkit");

test("scroll field element", async ({ launch, browserName }) => {
  await runEngine(browserName as "chromium" | "webkit", launch);

  for (const failure of failures) console.error("FAIL:", failure);
  assert.deepEqual(failures, [], `Scroll-field element browser check: ${failures.length} failures`);
  console.log("Scroll-field element browser check passed in Chromium and WebKit.");
});

// #2305. Exercise the packaged wrappers on a fresh page for each framework.
// Especially on first upgrade, a second sync can hide a lost value.
test("scroll field adapters apply the list and value in one render", async ({ context }) => {
  const result = await Bun.build({
    entrypoints: ["scripts/fixtures/scroll-field-adapters.ts"],
    target: "browser",
    format: "iife",
    plugins: [{ name: "scroll-field-svelte", setup(build) {
      build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => ({
        contents: compile(await Bun.file(path).text(), { filename: path, generate: "client" }).js.code,
        loader: "js",
      }));
    } }],
  });
  assert.ok(result.success, String(result.logs));
  const content = await result.outputs[0]!.text();
  const observations = [];
  for (const adapter of ["react", "vue", "solid", "svelte"]) {
    for (const numeric of [true, false]) {
      const page = await context.newPage();
      await page.setContent("<main></main>");
      await page.addScriptTag({ content });
      const observed = await page.evaluate(async ({ adapter, numeric }) => {
        const events: string[] = [];
        for (const type of ["input", "change"]) document.addEventListener(type, () => events.push(type), true);
        const first = numeric ? { value: 21, values: [16, 17, 18, 19, 20, 21, 22] } : { values: ["°C", "°F"], value: "°F" };
        const next = numeric ? { values: [30, 31, 32], value: 32 } : { value: "cm", values: ["in", "cm"] };
        const update = (window as any).mountField(adapter, first);
        const read = async () => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return (document.querySelector("m-scroll-field") as any).value;
        };
        const initial = await read();
        const field = document.querySelector("m-scroll-field");
        update(next);
        const updated = await read();
        update({ values: ["first", "second"], value: "missing" });
        const fallback = await read();
        return { adapter, numeric, initial, updated, fallback, same: field === document.querySelector("m-scroll-field"), events };
      }, { adapter, numeric });
      observations.push(observed);
      await page.close();
    }
  }
  console.table(observations);
  assert.deepEqual(observations, observations.map(({ adapter, numeric }) => ({
    adapter, numeric, initial: numeric ? 21 : "°F", updated: numeric ? 32 : "cm", fallback: "first", same: true, events: [],
  })));
});
