// The elements in a real browser.
//
// Shadow roots, adopted stylesheets, form association, slots and accessible
// names need a browser: JSDOM has no layout, no ElementInternals and no
// accessibility tree. Each element is checked against the factory it wraps,
// rendered in light DOM with the full stylesheet, so a style that fails to
// cross into the shadow root shows as a difference.

import { checkCheckableValues } from "../scripts/check-checkable-values";
import assert from "node:assert/strict";
import { checkDeclarativeUpgrade } from "../scripts/check-elements-ssr";
import { checkPickers } from "../scripts/check-elements-pickers";
import { checkDisabledDefaults, checkRegistryEvents } from "../scripts/check-elements-registry";
import { checkDisabledFieldsets } from "../scripts/check-elements-fieldset";
import { ICON_BUTTON_ICON_SIZES } from "../src/components/icon-button/constants";
import { checkTextFieldLayout, checkTextFieldSearchCancel, checkTextFieldReducedMotion } from "../scripts/check-text-field-browser";
import { checkTextFieldTrailing, trailingActivation, trailingFocus } from "../scripts/check-text-field-trailing";
import { checkTextFieldWarning } from "../scripts/check-text-field-warning";
import { checkRadiosLayout } from "../scripts/check-radios-layout";
import { checkSelectMenu, checkSelectWidth } from "../scripts/check-select-browser";
import { checkToolbarItemShape } from "../scripts/check-toolbar-shape-browser";
import { checkToolbarCollapse } from "../scripts/check-toolbar-collapse-browser";
import { checkBottomAppBarToolbarContrast } from "../scripts/check-bottom-app-bar-toolbar-contrast";
import { checkTabBadge } from "../scripts/check-tab-badge-browser";
import { checkBadge } from "../scripts/check-badge-browser";
import { checkDrawerBadge } from "../scripts/check-drawer-badge-browser";
import { checkFabPlacement } from "../scripts/check-fab-placement-browser";
import { checkButtonIconPosition } from "../scripts/check-button-icon-position";
import { checkSheetVariant } from "../scripts/check-sheet-variant-browser";
import { checkButtonToggle } from "../scripts/check-button-toggle";
import { checkButtonGroupPress } from "../scripts/check-button-group-press-browser";
import { checkDisabledFormButtons, checkFormButtonNames } from "../scripts/check-form-button-browser";
import { checkFocusVisibility } from "../scripts/check-focus-visibility";
import { checkMenuConsumerFocus, checkStalledMenuFocus } from "../scripts/check-menu-opening-focus";
import { checkMenuDensePadding } from "../scripts/check-menu-dense-padding";
import { checkCardActions } from "../scripts/check-card-actions-browser";
import { checkCardActionsGap } from "../scripts/check-card-actions-gap";
import { checkShapeCorners } from "../scripts/check-shape-corners";
import { DEFAULT_OFFSET } from "../src/components/tooltip/types";
import { settle } from "../scripts/browser-settle";
import { engines, test, type Browser, type BrowserContext, type Page } from "./fixtures";

let js: string;
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  // Runs against the build: `bun run build` first, as CI does.
  const bundle = await Bun.build({
    entrypoints: ["scripts/fixtures/elements.ts"],
    target: "browser",
    minify: false,
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0].text();

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/elements.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
      if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
      if (path === "/bottom-app-bar-toolbar.css") return new Response(Bun.file("dist/styles/bottom-app-bar-toolbar.css"));
      if (path === "/menu.css") return new Response(Bun.file("dist/styles/menu.css"));
      if (path === "/away") return new Response("<!doctype html><p>away</p>", { headers: { "Content-Type": "text/html" } });
      if (path === "/restore") {
        // no-store keeps the page out of the back/forward cache, so going back
        // reloads it and the browser restores the form's state into it.
        return new Response(
          `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"></head>
<body><form><m-switch id="r" name="r">Restored</m-switch>
<m-checkbox id="rc" name="rc">Restored checkbox</m-checkbox>
<m-text-field id="rt" name="rt" label="Restored text"></m-text-field></form><a id="go" href="/away">away</a>
<script type="module" src="/elements.js"></script></body></html>`,
          { headers: { "Content-Type": "text/html", "Cache-Control": "no-store" } }
        );
      }
      if (path === "/restore-slider") {
        return new Response(
          `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"></head>
<body><form><m-slider id="rs" name="rs" value="30" aria-label="Restored"></m-slider>
<m-slider id="rr" name="rr" range value="20" second-value="80" aria-label="Restored range"></m-slider></form>
<a id="go" href="/away">away</a><script type="module" src="/elements.js"></script></body></html>`,
          { headers: { "Content-Type": "text/html", "Cache-Control": "no-store" } }
        );
      }
      if (path === "/restore-select") {
        return new Response(
          `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"></head>
<body><form><m-select id="rs" name="rs" label="Restored select" value="a">
<m-select-option value="a">Alpha</m-select-option><m-select-option value="b">Beta</m-select-option></m-select></form>
<a id="go" href="/away">away</a><script type="module" src="/elements.js"></script></body></html>`,
          { headers: { "Content-Type": "text/html", "Cache-Control": "no-store" } }
        );
      }
      if (path === "/restore-radios") {
        return new Response(
          `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"></head>
<body><form><m-radios id="rr" name="rr" value="a" aria-label="Restored radios">
<m-radio value="a">Alpha</m-radio><m-radio value="b">Beta</m-radio></m-radios></form><a id="go" href="/away">away</a>
<script type="module" src="/elements.js"></script></body></html>`,
          { headers: { "Content-Type": "text/html", "Cache-Control": "no-store" } }
        );
      }
      return new Response(
        `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0;font-family:sans-serif}section{padding:8px}.stage{position:relative;height:240px;overflow:auto}</style></head>
<body><main id="host"></main><script type="module" src="/elements.js"></script></body></html>`,
        { headers: { "Content-Type": "text/html" } }
      );
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

type Win = Window & Record<string, unknown>;
/** Icon markup for the icon-only elements, quoted with ' in attributes. */
const ICON = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 4h16v16H4z"/></svg>';

/**
 * One handler reading `value` works on both flavours. Clicks the
 * shadow-root targets of element `id` in turn (a selector and the index of the
 * match) and returns what a factory handler (on the host's component) and a
 * DOM listener each read.
 */
const payloadParity = (page: Page, id: string, event: string, targets: Array<[string, number]>): Promise<{ factory: unknown[]; element: unknown[] }> =>
  page.evaluate(async ({ id, event, targets }) => {
    type Host = HTMLElement & { component: { on: (name: string, handler: (payload: { value: unknown }) => void) => unknown } };
    const host = document.getElementById(id) as Host;
    const read = { factory: [] as unknown[], element: [] as unknown[] };
    const value = (payload: { value: unknown }): void => void read.factory.push(payload.value);
    host.component.on(event, value);
    host.addEventListener(event, (e) => void read.element.push((e as CustomEvent<{ value: unknown }>).detail.value));
    for (const [selector, index] of targets) {
      (host.shadowRoot?.querySelectorAll(selector)[index] as HTMLElement).click();
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    }
    return read;
  }, { id, event, targets });

/**
 * The same proof for a pair of event names, or for an action that is not a
 * click (part 2): `act` runs in the page with `host` in scope, the
 * factory handler listens on `factory` (an expression of `host`), and reads
 * `field`, the element's `value` unless it has another name.
 */
const eventParity = (
  page: Page,
  id: string,
  options: { factoryEvent: string; elementEvent: string; act: string; factory?: string; field?: string },
): Promise<{ factory: unknown[]; element: unknown[] }> =>
  page.evaluate(async ({ id, factoryEvent, elementEvent, act, factory, field }) => {
    type Listener = { on: (name: string, handler: (payload: Record<string, unknown>) => void) => unknown };
    const host = document.getElementById(id) as HTMLElement & { component: unknown };
    const read = { factory: [] as unknown[], element: [] as unknown[] };
    const target = new Function("host", `return ${factory}`)(host) as Listener;
    target.on(factoryEvent, (payload) => void read.factory.push(payload[field]));
    host.addEventListener(elementEvent, (e) => void read.element.push((e as CustomEvent<{ value: unknown }>).detail.value));
    await (new Function("host", `return (async () => { ${act} })()`)(host) as Promise<void>);
    await new Promise((r) => setTimeout(r, 50));
    return read;
  }, { id, act: options.act, factoryEvent: options.factoryEvent, elementEvent: options.elementEvent, factory: options.factory ?? "host.component", field: options.field ?? "value" });

const fresh = async (page: Page, html: string): Promise<void> => {
  await page.evaluate((markup) => {
    const host = document.getElementById("host") as HTMLElement;
    host.innerHTML = markup;
  }, html);
  // connectedCallback runs synchronously; give observers and microtasks a turn
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
};

async function runElements(
  launch: () => Promise<Browser | BrowserContext>,
  browserName: string,
  parts: string[],
): Promise<void> {
const webkitBrowser = browserName === "webkit" ? (await launch()) as Browser : null;
const browser = webkitBrowser ? await webkitBrowser.newContext() : (await launch()) as BrowserContext;
// WebKit's Alt+Tab includes buttons in sequential focus navigation.
const tabKey = webkitBrowser ? "Alt+Tab" : "Tab";
let checks = 0;
const check = (name: string): void => {
  checks++;
  console.log(`  ok ${name}`);
};

try {
  const selected = (part: string): boolean => parts.length === 0 || parts.includes(part);

  if (selected("a")) await checkDeclarativeUpgrade(browser.browser()!);
  const defaultViewport = { width: 900, height: 700 };
  if (selected("menu-opening-focus")) {
    const consumerPage = await browser.browser()!.newPage({ viewport: defaultViewport });
    try {
      await consumerPage.goto(`http://127.0.0.1:${server.port}`);
      await checkMenuConsumerFocus(consumerPage, !!webkitBrowser, check);
    } finally {
      await consumerPage.close();
    }
  }
  const page = await browser.browser()!.newPage({ viewport: defaultViewport });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`http://127.0.0.1:${server.port}`);
  await page.waitForFunction(() => (window as unknown as Win).ready === true);
  if (selected("card-actions-gap")) await checkCardActionsGap(page, !!webkitBrowser, check);
  if (selected("menu-dense-padding")) await checkMenuDensePadding(page, !!webkitBrowser, check);
  if (selected("a")) {
  await checkFocusVisibility(page);
  await checkRadiosLayout(page, "element", check);
  await checkCheckableValues(page, "element");
  await checkRegistryEvents(page, fresh, check);
  await checkDisabledDefaults(page, check);
  await checkDisabledFieldsets(page, check);

  // Each model payload agrees with the public getter during dispatch.
  await fresh(page, `<m-timepicker id="event-time"></m-timepicker>
    <m-select id="event-select" value="a"><m-select-option value="a">Alpha</m-select-option><m-select-option value="">None</m-select-option></m-select>
    <m-radios id="event-radios"><m-radio value="a">Alpha</m-radio><m-radio value="">None</m-radio></m-radios>`);
  {
    const values = await page.evaluate(async () => {
      type TimeHost = HTMLElement & { value: string; component: {
        getValue: () => string;
        on: (name: string, handler: (event: { value: string; draftValue?: string }) => void) => void;
        picker: { getValue: () => string; setType: (type: string) => void; open: () => void; dialogElement: HTMLElement;
          on: (name: string, handler: (event: { value: string; draftValue?: string }) => void) => void };
      } };
      type ChoiceHost = HTMLElement & { value: string | null; component: {
        getValue: () => string | null; on: (name: string, handler: (event: { value: string | null }) => void) => void;
        radios?: Array<{ input: HTMLInputElement }>;
      } };
      const time = document.getElementById("event-time") as TimeHost;
      const select = document.getElementById("event-select") as ChoiceHost;
      const radios = document.getElementById("event-radios") as ChoiceHost;
      const result = { timeFactoryInput: [] as Array<[unknown, unknown, unknown]>, timeInput: [] as Array<[unknown, unknown, unknown]>,
        timeConfirm: [] as Array<[unknown, unknown]>, timeEmptyConfirm: [] as Array<[unknown, unknown]>,
        timeEmptyChange: [] as Array<[unknown, unknown]>, selectFactory: [] as Array<[unknown, unknown]>,
        selectElement: [] as Array<[unknown, unknown]>, radiosFactory: [] as Array<[unknown, unknown]>,
        radiosElement: [] as Array<[unknown, unknown]> };
      const p = time.component.picker;
      p.on("input", (e) => result.timeFactoryInput.push([e.value, p.getValue(), e.draftValue]));
      time.addEventListener("input", (e) => { const d = (e as CustomEvent<{ value: string; draftValue: string }>).detail;
        result.timeInput.push([d.value, time.value, d.draftValue]); });
      time.addEventListener("confirm", (e) => { const d = (e as CustomEvent<{ value: string }>).detail;
        result.timeConfirm.push([d.value, time.value]); });
      select.component.on("change", (e) => result.selectFactory.push([e.value, select.component.getValue()]));
      select.addEventListener("change", (e) => result.selectElement.push([(e as CustomEvent<{ value: string | null }>).detail.value, select.value]));
      radios.component.on("change", (e) => result.radiosFactory.push([e.value, radios.component.getValue()]));
      radios.addEventListener("change", (e) => result.radiosElement.push([(e as CustomEvent<{ value: string | null }>).detail.value, radios.value]));
      p.setType("input");
      p.open();
      const hour = p.dialogElement.querySelector<HTMLInputElement>('[data-type="hour"]')!;
      hour.value = String((Number(hour.value) + 1) % 24);
      hour.dispatchEvent(new Event("change", { bubbles: true }));
      p.dialogElement.querySelector<HTMLElement>('[class~="mtrl-time-picker__confirm"]')!.click();
      const untouched = document.createElement("m-timepicker") as TimeHost;
      document.getElementById("host")!.append(untouched);
      untouched.addEventListener("change", (e) => result.timeEmptyChange.push([(e as CustomEvent<{ value: string }>).detail.value, untouched.value]));
      untouched.addEventListener("confirm", (e) => result.timeEmptyConfirm.push([(e as CustomEvent<{ value: string }>).detail.value, untouched.value]));
      untouched.component.picker.open();
      untouched.component.picker.dialogElement.querySelector<HTMLElement>('[class~="mtrl-time-picker__confirm"]')!.click();
      // The select's listbox is a chunk it loads on the first open
      // (components/menu/on-demand.ts): press the field, wait for the listbox
      // the press began, then press the option without a value.
      select.shadowRoot!.querySelector<HTMLInputElement>("input")!.click();
      const deadline = performance.now() + 10000;
      let empty: HTMLElement | null = null;
      while (!(empty = select.shadowRoot!.querySelector<HTMLElement>('[data-id=""]'))) {
        if (performance.now() > deadline) throw new Error("the first press did not open the select's listbox");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      empty.click();
      radios.component.radios![0].input.click();
      radios.component.radios![1].input.click();
      return result;
    });
    assert.equal(values.timeFactoryInput.length, 1);
    assert.equal(values.timeFactoryInput[0][0], values.timeFactoryInput[0][1]);
    assert.notEqual(values.timeFactoryInput[0][2], values.timeFactoryInput[0][0]);
    assert.deepEqual(values.timeInput, [["", "", values.timeFactoryInput[0][2]]]);
    assert.equal(values.timeConfirm.length, 1);
    assert.equal(values.timeConfirm[0][0], values.timeConfirm[0][1]);
    assert.equal(values.timeEmptyChange.length, 1);
    assert.equal(values.timeEmptyChange[0][0], values.timeEmptyChange[0][1]);
    assert.deepEqual(values.timeEmptyConfirm, values.timeEmptyChange);
    assert.deepEqual(values.selectFactory, [[null, null]]);
    assert.deepEqual(values.selectElement, [[null, null]]);
    // 3.0.0: the factory reports null for the option without a value, as the element does
    assert.deepEqual(values.radiosFactory, [["a", "a"], [null, null]]);
    assert.deepEqual(values.radiosElement, [["a", "a"], [null, null]]);
    check("time input/confirm, select empty id and radio empty id match getters inside factory and element handlers");
  }

  // ---------------------------------------------------------------- registration
  {
    const result = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: Record<string, (o?: object) => string> };
      const again = w.mtrl.defineSwitch();
      const custom = w.mtrl.defineSwitch({ prefix: "x" });
      return {
        again,
        custom,
        m: !!customElements.get("m-switch"),
        x: !!customElements.get("x-switch"),
        tab: !!customElements.get("m-tab"),
      };
    });
    assert.deepEqual(result, { again: "m-switch", custom: "x-switch", m: true, x: true, tab: true });
    check("define is idempotent and takes a prefix");
  }

  // ---------------------------------------------------------------- switch
  await fresh(
    page,
    `<form id="f"><m-switch id="s" name="wifi" value="yes">Wi-Fi</m-switch>
     <label for="s" id="outer">Outer label</label>
     <m-switch id="d" name="bt" checked>Bluetooth</m-switch></form>
     <section id="factory"></section>`
  );
  {
    const sw = page.getByRole("switch", { name: "Wi-Fi" });
    assert.equal(await sw.count(), 1, "the slotted text names the inner switch");
    check("switch: slotted label is the accessible name");

    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      document.getElementById("s")?.addEventListener("change", (e) => {
        (w.events as unknown[]).push({ detail: { ...(e as CustomEvent).detail, nativeEvent: (e as CustomEvent).detail.nativeEvent instanceof Event }, target: (e.target as Element).id });
      });
    });
    await sw.click();
    let state = await page.evaluate(() => {
      const w = window as unknown as Win;
      const s = document.getElementById("s") as HTMLElement & { checked: boolean };
      const form = new FormData(document.getElementById("f") as HTMLFormElement);
      return { events: w.events, checked: s.checked, wifi: form.get("wifi"), bt: form.get("bt") };
    });
    assert.deepEqual(state.events, [{ detail: { checked: true, value: true, valueAttribute: "yes", nativeEvent: true }, target: "s" }]);
    assert.equal(state.checked, true);
    assert.equal(state.wifi, "yes");
    assert.equal(state.bt, "on");
    check("switch: a click dispatches one change from the host, and the form sees the value");

    state = await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      const s = document.getElementById("s") as HTMLElement & { checked: boolean };
      s.checked = false;
      const form = new FormData(document.getElementById("f") as HTMLFormElement);
      return { events: w.events, checked: s.checked, wifi: form.get("wifi"), bt: form.get("bt") };
    });
    assert.deepEqual(state.events, []);
    assert.equal(state.checked, false);
    assert.equal(state.wifi, null);
    check("switch: setting the property fires no event and updates the form value");

    // The methods are silent too; the model still follows them
    // (form value, dirty) without the event, and reset returns to the default.
    const methods = await page.evaluate(() => {
      type Switch = HTMLElement & { checked: boolean; toggle(): void; check(): void; uncheck(): void };
      const d = document.getElementById("d") as Switch;
      const form = document.getElementById("f") as HTMLFormElement;
      const events: string[] = [];
      const listen = (e: Event): void => void events.push(e.type);
      for (const type of ["change", "input"]) d.addEventListener(type, listen);
      const state = (): [boolean, FormDataEntryValue | null] => [d.checked, new FormData(form).get("bt")];
      d.uncheck();
      const unchecked = state();
      d.toggle();
      const toggled = state();
      d.uncheck();
      // Dirty: the default no longer moves the live state.
      d.removeAttribute("checked");
      d.setAttribute("checked", "");
      const dirty = state();
      form.reset();
      const reset = state();
      for (const type of ["change", "input"]) d.removeEventListener(type, listen);
      return { events, unchecked, toggled, dirty, reset };
    });
    assert.deepEqual(methods, {
      events: [],
      unchecked: [false, null],
      toggled: [true, "on"],
      dirty: [false, null],
      reset: [true, "on"],
    });
    check("switch: toggle(), check() and uncheck() fire no event; the form value, dirty state and reset follow them");

    await page.click("#outer");
    assert.equal(await page.evaluate(() => (document.getElementById("s") as HTMLElement & { checked: boolean }).checked), true);
    check("switch: an outer <label for> toggles it");

    // The slot's attribute is a real property.
    const label = await page.evaluate(async () => {
      type Labelled = HTMLElement & { label: string | null };
      const slotted = document.getElementById("s") as Labelled;
      const named = document.createElement("m-switch") as Labelled;
      named.id = "named";
      named.setAttribute("label", "Before");
      document.getElementById("f")?.append(named);
      const read = { slotted: slotted.label, named: named.label };
      named.label = "Airplane mode";
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return { read, attribute: named.getAttribute("label"), own: Object.prototype.hasOwnProperty.call(named, "label") };
    });
    assert.deepEqual(label, { read: { slotted: "Wi-Fi", named: "Before" }, attribute: "Airplane mode", own: false });
    assert.equal(await page.getByRole("switch", { name: "Airplane mode" }).count(), 1);
    await page.evaluate(() => document.getElementById("named")?.remove());
    check("switch: the label property reads the label and sets the attribute and the text");

    const reset = await page.evaluate(() => {
      (document.getElementById("f") as HTMLFormElement).reset();
      const get = (id: string): boolean => (document.getElementById(id) as HTMLElement & { checked: boolean }).checked;
      return { s: get("s"), d: get("d") };
    });
    assert.deepEqual(reset, { s: false, d: true });
    check("switch: form.reset() restores the checked attribute");

    const validity = await page.evaluate(() => {
      const s = document.getElementById("s") as HTMLElement;
      s.setAttribute("required", "");
      const form = document.getElementById("f") as HTMLFormElement;
      const invalid = form.checkValidity();
      (s as HTMLElement & { checked: boolean }).checked = true;
      return { invalid, valid: form.checkValidity() };
    });
    assert.deepEqual(validity, { invalid: false, valid: true });
    check("switch: required reports validity to the form");

    const disabled = await page.evaluate(() => {
      const s = document.getElementById("s") as HTMLElement;
      s.setAttribute("disabled", "");
      return s.shadowRoot?.querySelector("input")?.disabled;
    });
    assert.equal(disabled, true);
    check("switch: the disabled attribute disables the inner input");

    // Error updates through setError; supporting text never ends it
    const errors = await page.evaluate(() => {
      const s = document.getElementById("s") as HTMLElement & { component: { isError: () => boolean } };
      s.removeAttribute("disabled");
      const state = () => {
        const input = s.shadowRoot?.querySelector("input") as HTMLInputElement;
        const root = s.shadowRoot?.querySelector('[class*="mtrl-switch"]') as HTMLElement;
        return [s.component.isError(), root.className.includes("switch--error"), input.getAttribute("aria-invalid")];
      };
      const out: unknown[] = [state()];
      s.setAttribute("error", "");
      out.push(state());
      s.setAttribute("supporting-text", "Offline");
      out.push(state());
      s.setAttribute("supporting-text", "Still offline");
      out.push(state());
      s.removeAttribute("supporting-text");
      out.push(state());
      s.removeAttribute("error");
      out.push(state());
      return out;
    });
    assert.deepEqual(errors, [
      [false, false, null],
      [true, true, "true"],
      [true, true, "true"],
      [true, true, "true"],
      [true, true, "true"],
      [false, false, null],
    ]);
    check("switch: the error attribute sets and clears the error; changing or removing supporting-text keeps it");

    // Same look as the factory in light DOM with the full stylesheet.
    const parity = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createSwitch: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createSwitch({ label: "Bluetooth", checked: true });
      document.getElementById("factory")?.append(factory.element);
      const element = (document.getElementById("d") as HTMLElement).shadowRoot?.firstElementChild as HTMLElement;
      const measure = (root: HTMLElement): Record<string, string | number> => {
        const track = root.querySelector('[class*="switch__track"]') as HTMLElement;
        const label = root.querySelector("label") as HTMLElement;
        const t = track.getBoundingClientRect();
        return {
          trackW: t.width, trackH: t.height,
          trackBg: getComputedStyle(track).backgroundColor,
          labelColor: getComputedStyle(label).color,
          labelFont: getComputedStyle(label).font,
        };
      };
      return { factory: measure(factory.element), element: measure(element) };
    });
    assert.deepEqual(parity.element, parity.factory);
    check("switch: renders as the factory does with the global stylesheet");
  }

  // A switch with no label is its own target: the 12px gap belongs between a
  // label and the track and there is none, so the root is the 52px track wide
  // and 48px tall with the 32px track centred — M3 "Switch" -> Specs ->
  // Measurements (m3-switch.txt:52): Track 32x52dp, "Target: Size 48dp", and no
  // height for a label row; its accessibility section (m3-switch.txt:130) calls
  // 48x48 CSS pixels "our best practice". A labelled root keeps the 56px row
  // (the root's 4px above and below the 48px container) and hugs label + 12px +
  // track, so its measured layout below must not move. A switch whose only text
  // is its supporting text is not unlabelled: its helper stands where the label
  // would, so the 12px gap and the 56px row stay — what origin/main gave it
  // before the unlabelled fix. The sweep at 1dc3bc72 measured the unlabelled
  // root at 64 = 12 + 52 and the labelled one at 105.19 = 41.19 + 64
  // (analysis/sweep/switch/measure.json).
  {
    const dirs = ["ltr", "rtl"] as const;
    const states = ["unchecked", "checked", "disabled"] as const;
    const elements = (dir: string): string => {
      const sw = (id: string, state: string): string =>
        `<m-switch id="${id}" aria-label="Switch"${state === "checked" ? " checked" : ""}${state === "disabled" ? " disabled" : ""}></m-switch>`;
      return (
        states.map((state) => sw(`u-${dir}-${state}`, state)).join("") +
        states.map((state) => `<div style="width:52px">${sw(`s-${dir}-${state}`, state)}</div>`).join("") +
        `<m-switch id="l-${dir}">Label</m-switch>` +
        `<m-switch id="h-${dir}" aria-label="Switch" supporting-text="Helps"></m-switch>`
      );
    };
    await fresh(
      page,
      `${dirs.map((dir) => `<div dir="${dir}">${elements(dir)}</div>`).join("")}<section id="factory"></section>`
    );

    const measured = await page.evaluate(
      ({ dirs, states }: { dirs: string[]; states: string[] }) => {
        type Box = { left: number; top: number; right: number; bottom: number };
        const w = window as unknown as Win & { mtrl: { createSwitch: (c: object) => { element: HTMLElement } } };
        const factory = document.getElementById("factory") as HTMLElement;
        const r2 = (n: number): number => Math.round(n * 100) / 100;
        const show = (r: Box): string => `[${r2(r.left)}, ${r2(r.top)}, ${r2(r.right)}, ${r2(r.bottom)}]`;
        /** The element's component root inside its shadow root (the host is what the page holds). */
        const inner = (host: HTMLElement): HTMLElement => (host.shadowRoot?.firstElementChild as HTMLElement) ?? host;
        const trackOf = (root: HTMLElement): HTMLElement => root.querySelector('[class*="switch__track"]') as HTMLElement;
        const failures: string[] = [];
        const labelFailures: string[] = [];
        const supportFailures: string[] = [];

        /** The unlabelled contract: a 52 x 48 root, the track flush with it
            horizontally and centred vertically, and — with a slot — the track
            inside the slot. */
        const unlabelled = (root: HTMLElement, slot: HTMLElement | null, what: string): void => {
          const rootRect = root.getBoundingClientRect();
          const trackRect = trackOf(root).getBoundingClientRect();
          if (Math.abs(rootRect.width - 52) > 0.5) failures.push(`${what}: root is ${r2(rootRect.width)}px wide (want 52)`);
          if (Math.abs(rootRect.height - 48) > 0.5) failures.push(`${what}: root is ${r2(rootRect.height)}px tall (want 48)`);
          if (Math.abs(trackRect.left - rootRect.left) > 0.5 || Math.abs(trackRect.right - rootRect.right) > 0.5) {
            failures.push(`${what}: track ${show(trackRect)} is not flush with the root ${show(rootRect)} horizontally`);
          }
          const dy = Math.abs((trackRect.top + trackRect.bottom - rootRect.top - rootRect.bottom) / 2);
          if (dy > 0.5) failures.push(`${what}: track ${show(trackRect)} is ${r2(dy)}px off the root ${show(rootRect)} vertically`);
          if (slot) {
            const slotRect = slot.getBoundingClientRect();
            if (
              trackRect.left < slotRect.left - 0.5 || trackRect.right > slotRect.right + 0.5 ||
              trackRect.top < slotRect.top - 0.5 || trackRect.bottom > slotRect.bottom + 0.5
            ) {
              failures.push(`${what}: track ${show(trackRect)} runs outside the 52px slot ${show(slotRect)}`);
            }
          }
        };

        // The labelled layout the fix must keep: the root hugs the label, the
        // 12px gap and the 52px track. Every expectation below is derived from
        // the label's own rendered width in this run (root = label + 64, the far
        // insets 64), so it holds on any machine's sans-serif. The word "Label"
        // rendered 41.19px here; that number is not asserted.
        const labelled = (root: HTMLElement, position: "start" | "end", what: string): void => {
          const rootRect = root.getBoundingClientRect();
          const rtl = getComputedStyle(root).direction === "rtl";
          const trackRect = trackOf(root).getBoundingClientRect();
          const labelRect = (root.querySelector(".mtrl-switch__label") as HTMLElement).getBoundingClientRect();
          const labelW = r2(labelRect.width);
          /** A rect edge's inset from the root's, on the inline axis. */
          const inset = (rect: Box, side: "start" | "end"): number => {
            if (side === "start") return rtl ? rootRect.right - rect.right : rect.left - rootRect.left;
            return rtl ? rect.left - rootRect.left : rootRect.right - rect.right;
          };
          const got = {
            rootW: r2(rootRect.width),
            rootH: r2(rootRect.height),
            labelStart: r2(inset(labelRect, "start")),
            labelEnd: r2(inset(labelRect, "end")),
            trackStart: r2(inset(trackRect, "start")),
            trackEnd: r2(inset(trackRect, "end")),
            trackTop: r2(trackRect.top - rootRect.top),
          };
          // start: label [0, labelW], gap 12, track [labelW + 12, ...]. end: the
          // row is reversed — track [0, 52], gap, label [64, ...]. The row is
          // 56 tall (4 + the 48px container + 4), so the track starts 12 in.
          const want = position === "start"
            ? { rootW: labelW + 64, rootH: 56, labelStart: 0, labelEnd: 64, trackStart: labelW + 12, trackEnd: 0, trackTop: 12 }
            : { rootW: labelW + 64, rootH: 56, labelStart: 64, labelEnd: 0, trackStart: 0, trackEnd: labelW + 12, trackTop: 12 };
          const off = (a: number, b: number): boolean => Math.abs(a - b) > 0.5;
          if (
            off(got.rootW, want.rootW) || off(got.rootH, want.rootH) ||
            off(got.labelStart, want.labelStart) || off(got.labelEnd, want.labelEnd) ||
            off(got.trackStart, want.trackStart) || off(got.trackEnd, want.trackEnd) ||
            off(got.trackTop, want.trackTop)
          ) {
            labelFailures.push(
              `${what}: root ${got.rootW}x${got.rootH} (want ${want.rootW}x${want.rootH}), ` +
                `label start ${got.labelStart} / end ${got.labelEnd} (want ${want.labelStart} / ${want.labelEnd}), ` +
                `track start ${got.trackStart} / end ${got.trackEnd} / top ${got.trackTop} (want ${want.trackStart} / ${want.trackEnd} / ${want.trackTop})`
            );
          }
        };

        /** A switch whose only text is its supporting text: the helper takes
            the label's place, so the labelled row and its 12px gap must hold
            — origin/main's layout for this switch before the unlabelled fix,
            which the guard must not reach. As the labelled rows: every
            expectation is derived from the helper's own rendered width in
            this run, so no font is pinned. */
        const supporting = (root: HTMLElement, what: string): void => {
          const rootRect = root.getBoundingClientRect();
          const rtl = getComputedStyle(root).direction === "rtl";
          const trackRect = trackOf(root).getBoundingClientRect();
          const helperRect = (root.querySelector(".mtrl-switch__helper") as HTMLElement).getBoundingClientRect();
          const helperW = r2(helperRect.width);
          /** A rect edge's inset from the root's, on the inline axis. */
          const inset = (rect: Box, side: "start" | "end"): number => {
            if (side === "start") return rtl ? rootRect.right - rect.right : rect.left - rootRect.left;
            return rtl ? rect.left - rootRect.left : rootRect.right - rect.right;
          };
          const got = {
            rootW: r2(rootRect.width),
            rootH: r2(rootRect.height),
            helperStart: r2(inset(helperRect, "start")),
            helperEnd: r2(inset(helperRect, "end")),
            trackStart: r2(inset(trackRect, "start")),
            trackEnd: r2(inset(trackRect, "end")),
            trackTop: r2(trackRect.top - rootRect.top),
            gap: r2(rtl ? helperRect.left - trackRect.right : trackRect.left - helperRect.right),
          };
          // The labelled row with the helper standing where the label would:
          // root = helper + 64 (the 12px gap and the 52px track), 56 tall, the
          // track 12 in.
          const want = {
            rootW: helperW + 64, rootH: 56, helperStart: 0, helperEnd: 64,
            trackStart: helperW + 12, trackEnd: 0, trackTop: 12, gap: 12,
          };
          const off = (a: number, b: number): boolean => Math.abs(a - b) > 0.5;
          if (
            off(got.rootW, want.rootW) || off(got.rootH, want.rootH) ||
            off(got.helperStart, want.helperStart) || off(got.helperEnd, want.helperEnd) ||
            off(got.trackStart, want.trackStart) || off(got.trackEnd, want.trackEnd) ||
            off(got.trackTop, want.trackTop) || off(got.gap, want.gap)
          ) {
            supportFailures.push(
              `${what}: root ${got.rootW}x${got.rootH} (want ${want.rootW}x${want.rootH}), ` +
                `helper start ${got.helperStart} / end ${got.helperEnd} (want 0 / 64), gap ${got.gap} (want 12), ` +
                `track start ${got.trackStart} / end ${got.trackEnd} / top ${got.trackTop} (want ${want.trackStart} / 0 / 12)`
            );
          }
        };

        /** A shrink-to-fit holder, as the sweep's page: the root's width:100%
            must resolve to its content, not to a block's width. */
        const hold = (dir: string, child: HTMLElement): HTMLElement => {
          const holder = document.createElement("div");
          holder.dir = dir;
          holder.style.display = "inline-block";
          holder.append(child);
          factory.append(holder);
          return child;
        };
        /** A 52px wide slot: the whole track must stay inside it. */
        const slot = (dir: string, child: HTMLElement, what: string): void => {
          const box = document.createElement("div");
          box.dir = dir;
          box.style.width = "52px";
          box.append(child);
          factory.append(box);
          unlabelled(inner(child), box, `${what} in a 52px slot`);
        };

        for (const dir of dirs) {
          for (const state of states) {
            unlabelled(inner(document.getElementById(`u-${dir}-${state}`) as HTMLElement), null, `element ${dir} ${state}`);
            const slotted = document.getElementById(`s-${dir}-${state}`) as HTMLElement;
            unlabelled(inner(slotted), slotted.parentElement as HTMLElement, `element ${dir} ${state} in a 52px slot`);
            unlabelled(
              hold(dir, w.mtrl.createSwitch({ checked: state === "checked", disabled: state === "disabled" }).element),
              null,
              `factory ${dir} ${state}`
            );
            slot(dir, w.mtrl.createSwitch({ checked: state === "checked", disabled: state === "disabled" }).element, `factory ${dir} ${state}`);
          }
          labelled(inner(document.getElementById(`l-${dir}`) as HTMLElement), "start", `element ${dir} labelled`);
          labelled(hold(dir, w.mtrl.createSwitch({ label: "Label" }).element), "start", `factory ${dir} labelled`);
          labelled(hold(dir, w.mtrl.createSwitch({ label: "Label", labelPosition: "end" }).element), "end", `factory ${dir} labelled-end`);
          supporting(inner(document.getElementById(`h-${dir}`) as HTMLElement), `element ${dir} with supporting text`);
          supporting(hold(dir, w.mtrl.createSwitch({ supportingText: "Helps" }).element), `factory ${dir} with supporting text`);
        }
        return { failures, labelFailures, supportFailures };
      },
      { dirs: [...dirs], states: [...states] }
    );
    for (const line of [...measured.failures, ...measured.labelFailures, ...measured.supportFailures]) console.log(`  FAIL ${line}`);
    assert.deepEqual(measured.failures, [], "the unlabelled switch must be the 52px track wide and 48px tall, the track inside a 52px slot");
    assert.deepEqual(measured.labelFailures, [], "the labelled layout must not move");
    assert.deepEqual(measured.supportFailures, [], "a switch with supporting text and no label keeps the gap to the track and the labelled row");
    check("switch: an unlabelled switch is its 52 x 48 track box, the track inside a 52px slot, and the labelled layout is unchanged");
    check("switch: a switch with supporting text and no label keeps its 12px gap and the labelled row");
  }

  // ---------------------------------------------------------------- button
  await fresh(
    page,
    `<form id="f" onsubmit="event.preventDefault(); window.submits = (window.submits || 0) + 1">
       <m-button id="b" type="submit" variant="filled">Save</m-button>
       <m-button id="plain">Cancel</m-button>
       <m-button id="attr" label="From attribute" variant="outlined"></m-button>
     </form><section id="factory"></section>`
  );
  {
    assert.equal(await page.getByRole("button", { name: "Save" }).count(), 1);
    assert.equal(await page.getByRole("button", { name: "From attribute" }).count(), 1);
    check("button: slotted and attribute labels are accessible names");

    await page.getByRole("button", { name: "Save" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    assert.equal(await page.evaluate(() => (window as unknown as Win).submits), 1);
    check("button: type=submit submits the host's form; a plain button does not");

    await page.evaluate(() => document.getElementById("b")?.setAttribute("disabled", ""));
    await page.getByRole("button", { name: "Save" }).click({ force: true });
    assert.equal(await page.evaluate(() => (window as unknown as Win).submits), 1);
    check("button: disabled does not submit");

    await page.evaluate(() => document.getElementById("attr")?.setAttribute("label", "Renamed"));
    assert.equal(await page.getByRole("button", { name: "Renamed" }).count(), 1);
    check("button: a label attribute change updates the name");

    // The slot's attribute is a real property, as `label` is on a native <option>.
    const label = await page.evaluate(async () => {
      type Labelled = HTMLElement & { label: string | null };
      const attr = document.getElementById("attr") as Labelled;
      const slotted = document.getElementById("plain") as Labelled;
      const read = { attr: attr.label, slotted: slotted.label };
      attr.label = "By property";
      const late = document.createElement("m-button") as Labelled;
      late.id = "late";
      document.getElementById("f")?.append(late);
      late.label = "Set late";
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return {
        read,
        own: Object.prototype.hasOwnProperty.call(attr, "label"),
        attribute: attr.getAttribute("label"),
        after: attr.label,
        late: late.getAttribute("label"),
      };
    });
    assert.deepEqual(label, {
      read: { attr: "Renamed", slotted: "Cancel" },
      own: false,
      attribute: "By property",
      after: "By property",
      late: "Set late",
    });
    assert.equal(await page.getByRole("button", { name: "By property" }).count(), 1);
    assert.equal(await page.getByRole("button", { name: "Set late" }).count(), 1);
    check("button: the label property reads the label and sets the attribute and the text, also on an empty button");

    const parity = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createButton: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createButton({ text: "Cancel" });
      document.getElementById("factory")?.append(factory.element);
      const element = (document.getElementById("plain") as HTMLElement).shadowRoot?.querySelector("button") as HTMLElement;
      const measure = (el: HTMLElement): Record<string, string | number> => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return { w: Math.round(r.width), h: Math.round(r.height), bg: s.backgroundColor, color: s.color, radius: s.borderRadius, font: s.font };
      };
      return { factory: measure(factory.element), element: measure(element) };
    });
    assert.deepEqual(parity.element, parity.factory);
    check("button: renders as the factory does with the global stylesheet");

    // A toggle button's change crosses to the host with the button's value,
    // the getter's value read inside the listener. The element has no toggle
    // attribute yet, so the toggle comes from scoped global defaults.
    const toggled = await page.evaluate(() => {
      type Host = HTMLElement & { component: { getValue: () => string } };
      const w = window as unknown as Win & { mtrl: { setComponentDefaults: (name: string, config: object) => void } };
      w.mtrl.setComponentDefaults("button", { toggle: true });
      try {
        const host = document.createElement("m-button") as Host;
        host.setAttribute("value", "bold");
        host.textContent = "Bold";
        document.getElementById("factory")?.append(host);
        const seen: unknown[] = [];
        host.addEventListener("change", (e) => seen.push([(e as CustomEvent).detail, host.component.getValue()]));
        const inner = host.shadowRoot?.querySelector("button") as HTMLElement;
        inner.click();
        inner.click();
        host.remove();
        return seen;
      } finally {
        w.mtrl.setComponentDefaults("button", {});
      }
    });
    assert.deepEqual(toggled, [[{ selected: true, value: "bold" }, "bold"], [{ selected: false, value: "bold" }, "bold"]]);
    check("button: a toggle button's change reaches the host with { selected, value }, value as getValue() reads it");
  }

  if (webkitBrowser) {
    console.log("  skip button disclosure accessibility tree in WebKit (CDP requires Chromium)");
  } else {
    await fresh(page, `
      <m-button id="disclosure" aria-expanded="false" aria-controls="panel" aria-describedby="hint">Show details</m-button>
      <section id="panel">Details</section>
      <p id="hint">Additional details</p>
    `);
    const client = await page.context().newCDPSession(page);
    try {
      const disclosureAX = async () => {
        const { nodes } = await client.send("Accessibility.getFullAXTree");
        const buttons = nodes.filter((node) => !node.ignored && node.role?.value === "button" && node.name?.value === "Show details");
        assert.equal(buttons.length, 1, "the shadow button is the sole disclosure control");
        return buttons[0]!;
      };
      const expanded = (node: Awaited<ReturnType<typeof disclosureAX>>) =>
        node.properties?.find((property) => property.name === "expanded")?.value.value;
      const collapsed = await disclosureAX();
      assert.equal(expanded(collapsed), false, "the native disclosure button is initially collapsed in the accessibility tree");
      assert.equal(collapsed.description?.value, "Additional details", "the description crosses the shadow boundary");

      const setExpanded = (value: string | null) => page.locator("#disclosure").evaluate((host, state) => {
        if (state === null) host.removeAttribute("aria-expanded");
        else host.setAttribute("aria-expanded", state);
      }, value);
      await setExpanded("true");
      assert.equal(expanded(await disclosureAX()), true, "a host update exposes the expanded state on the native button");
      await setExpanded(null);
      assert.equal(expanded(await disclosureAX()), undefined, "removing the host attribute clears the expanded state");
      assert.equal(await page.locator("#disclosure").evaluate((host) => {
        const button = host.shadowRoot?.querySelector("button") as HTMLButtonElement & { ariaControlsElements?: Element[] };
        return button.ariaControlsElements?.[0] === document.getElementById("panel");
      }), true, "the native button references the controlled element in the document");
      check("button: Chromium exposes disclosure state and resolves ARIA references across the shadow boundary");
    } finally {
      await client.detach();
    }
  }

  // Measure logical insets in both directions. Small container styles keep
  // 16px on both sides; small text buttons keep their asymmetric insets.
  // Extra-small insets mirror, with a 4px icon-to-label gap.
  {
    const variants = ["filled", "elevated", "tonal", "outlined", "text"];
    const button = (variant: string, size: string) =>
      `<m-button variant="${variant}" size="${size}" icon='${ICON}' data-variant="${variant}" data-size="${size}">Save</m-button>`;
    const row = variants.flatMap((variant) => ["xs", "s"].map((size) => button(variant, size))).join("");
    await fresh(page, `<div id="bi-ltr">${row}</div><div id="bi-rtl" dir="rtl">${row}</div>`);
    type Inset = { surface: string; variant: string; size: string; dir: string; start: number; end: number; gap: number };
    const insets = await page.evaluate(async (icon) => {
      const w = window as unknown as Win & { mtrl: { createButton: (c: object) => { element: HTMLElement } } };
      const variants = ["filled", "elevated", "tonal", "outlined", "text"];
      for (const id of ["bi-ltr", "bi-rtl"]) {
        const host = document.getElementById(id) as HTMLElement;
        for (const variant of variants) {
          for (const size of ["xs", "s"]) {
            const factory = w.mtrl.createButton({ text: "Save", icon, variant, size });
            factory.element.dataset.surface = "factory";
            factory.element.dataset.variant = variant;
            factory.element.dataset.size = size;
            host.append(factory.element);
          }
          // iconPosition reaches withIcon through the button config and adds __icon--end.
          const trailing = w.mtrl.createButton({ text: "Save", icon, variant, size: "s", iconPosition: "end" });
          trailing.element.dataset.surface = "factory";
          trailing.element.dataset.place = "end";
          trailing.element.dataset.variant = variant;
          host.append(trailing.element);
        }
      }
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const px = (n: number): number => Math.round(n);
      const read = (button: HTMLElement, surface: string, variant: string, size: string, dir: string) => {
        const iconBox = button.querySelector(".mtrl-button__icon")!.getBoundingClientRect();
        const labelBox = button.querySelector(".mtrl-button__text")!.getBoundingClientRect();
        const root = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        const rtl = style.direction === "rtl";
        const borderStart = parseFloat(rtl ? style.borderRightWidth : style.borderLeftWidth) || 0;
        const borderEnd = parseFloat(rtl ? style.borderLeftWidth : style.borderRightWidth) || 0;
        const start = (rtl ? root.right - iconBox.right : iconBox.left - root.left) - borderStart;
        const end = (rtl ? labelBox.left - root.left : root.right - labelBox.right) - borderEnd;
        const gap = rtl ? iconBox.left - labelBox.right : labelBox.left - iconBox.right;
        return { surface, variant, size, dir, start: px(start), end: px(end), gap: px(gap) };
      };
      const rows: Inset[] = [];
      for (const id of ["bi-ltr", "bi-rtl"]) {
        const host = document.getElementById(id) as HTMLElement;
        const dir = id === "bi-rtl" ? "rtl" : "ltr";
        for (const element of host.querySelectorAll("m-button")) {
          const button = element.shadowRoot?.querySelector("button") as HTMLElement;
          rows.push(read(button, "element", element.dataset.variant!, element.dataset.size!, dir));
        }
        for (const button of host.querySelectorAll<HTMLElement>("[data-surface=factory]:not([data-place=end])")) {
          rows.push(read(button, "factory", button.dataset.variant!, button.dataset.size!, dir));
        }
      }
      const trailing: Inset[] = [];
      for (const id of ["bi-ltr", "bi-rtl"]) {
        const host = document.getElementById(id) as HTMLElement;
        const dir = id === "bi-rtl" ? "rtl" : "ltr";
        for (const button of host.querySelectorAll<HTMLElement>("[data-place=end]")) {
          const iconBox = button.querySelector(".mtrl-button__icon--end")!.getBoundingClientRect();
          const labelBox = button.querySelector(".mtrl-button__text")!.getBoundingClientRect();
          const root = button.getBoundingClientRect();
          const style = getComputedStyle(button);
          const rtl = style.direction === "rtl";
          const borderStart = parseFloat(rtl ? style.borderRightWidth : style.borderLeftWidth) || 0;
          const borderEnd = parseFloat(rtl ? style.borderLeftWidth : style.borderRightWidth) || 0;
          const start = (rtl ? root.right - labelBox.right : labelBox.left - root.left) - borderStart;
          const end = (rtl ? iconBox.left - root.left : root.right - iconBox.right) - borderEnd;
          trailing.push({
            surface: "factory", variant: button.dataset.variant!, size: "s", dir,
            start: px(start), end: px(end), gap: 0,
          });
        }
      }
      return { rows, trailing };
    }, ICON);
    const key = (row: Inset) => `${row.surface} ${row.variant} ${row.size} ${row.dir}`;
    const byKey = new Map(insets.rows.map((row) => [key(row), row]));
    const failures: string[] = [];
    for (const surface of ["factory", "element"]) {
      for (const variant of variants) {
        for (const size of ["xs", "s"]) {
          const ltr = byKey.get(`${surface} ${variant} ${size} ltr`);
          const rtl = byKey.get(`${surface} ${variant} ${size} rtl`);
          assert.ok(ltr && rtl, `missing inset for ${surface} ${variant} ${size}`);
          if (size === "s") {
            const start = variant === "text" ? 12 : 16;
            for (const row of [ltr, rtl]) {
              if (row.start !== start || row.end !== 16) {
                failures.push(`button inset A: ${surface} ${variant} s ${row.dir} start ${row.start} end ${row.end} (expected start ${start} end 16)`);
              }
            }
          } else if (rtl.start !== ltr.start || rtl.end !== ltr.end) {
            failures.push(`button inset A: ${surface} ${variant} xs ltr start ${ltr.start} end ${ltr.end}; rtl start ${rtl.start} end ${rtl.end}`);
          }
          if (size === "xs") {
            for (const row of [ltr, rtl]) {
              if (row.gap !== 4) failures.push(`button inset B: ${surface} ${variant} xs ${row.dir} gap ${row.gap} (expected 4)`);
            }
          }
        }
      }
    }
    for (const row of insets.trailing) {
      const end = row.variant === "text" ? 12 : 16;
      if (row.start !== 16 || row.end !== end) {
        failures.push(`button inset end: ${row.surface} ${row.variant} s ${row.dir} start ${row.start} end ${row.end} (expected start 16 end ${end})`);
      }
    }
    for (const line of failures) console.log(line);
    assert.deepEqual(failures, []);
    check("button: icon insets match in both directions, and the extra-small icon gap is 4");
  }

  // ---------------------------------------------------------------- icon button
  await fresh(
    page,
    `<form id="f" onsubmit="event.preventDefault(); window.submits = (window.submits || 0) + 1">
       <m-icon-button id="ib" aria-label="Favorite" toggle value="fav" icon='${ICON}'></m-icon-button>
       <m-icon-button id="is" type="submit" aria-label="Send" icon='${ICON}'></m-icon-button>
       <m-icon-button id="ip" variant="filled" aria-label="Plain" icon='${ICON}'></m-icon-button>
       <m-icon-button id="iq" variant="filled" aria-label="Untouched" icon='${ICON}'></m-icon-button>
     </form><section id="factory"></section>`
  );
  {
    assert.equal(await page.getByRole("button", { name: "Favorite", pressed: false }).count(), 1);
    assert.equal(await page.getByRole("button", { name: "Send" }).count(), 1);
    check("icon button: aria-label is the accessible name, toggle sets aria-pressed");

    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      w.clicks = 0;
      const ib = document.getElementById("ib");
      // `change`. 3.0.0 dispatches no `toggle` beside it: the listener stays, to show it never fires.
      ib?.addEventListener("change", (e) => (w.events as unknown[]).push({ change: (e as CustomEvent).detail }));
      ib?.addEventListener("toggle", (e) => (w.events as unknown[]).push({ toggle: (e as CustomEvent).detail }));
      ib?.addEventListener("click", () => (w.clicks = (w.clicks as number) + 1));
    });
    await page.getByRole("button", { name: "Favorite" }).click();
    let state = await page.evaluate(() => {
      const w = window as unknown as Win;
      const ib = document.getElementById("ib") as HTMLElement & { selected: boolean };
      return { events: w.events, clicks: w.clicks, selected: ib.selected };
    });
    // Change carries the button's value beside selected.
    assert.deepEqual(state, { events: [{ change: { selected: true, value: "fav" } }], clicks: 1, selected: true });
    assert.equal(await page.getByRole("button", { name: "Favorite", pressed: true }).count(), 1);
    check("icon button: a click dispatches one change from the host with { selected, value } and no toggle; click stays native");

    state = await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      const ib = document.getElementById("ib") as HTMLElement & { selected: boolean };
      ib.selected = false;
      return { events: w.events, clicks: w.clicks, selected: ib.selected };
    });
    assert.deepEqual(state, { events: [], clicks: 1, selected: false });
    assert.equal(await page.getByRole("button", { name: "Favorite", pressed: false }).count(), 1);
    check("icon button: setting selected fires no event");

    const updated = await page.evaluate(() => {
      const ib = document.getElementById("ib") as HTMLElement & { component: { element: HTMLElement } };
      const before = ib.component;
      ib.setAttribute("variant", "outlined");
      ib.setAttribute("aria-label", "Like");
      return { same: ib.component === before, outlined: ib.component.element.classList.contains("mtrl-icon-button--outlined") };
    });
    assert.deepEqual(updated, { same: true, outlined: true });
    assert.equal(await page.getByRole("button", { name: "Like" }).count(), 1);
    check("icon button: variant and aria-label attributes update the component in place");

    await page.evaluate(() => ((window as unknown as Win).submits = 0));
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByRole("button", { name: "Plain" }).click();
    assert.equal(await page.evaluate(() => (window as unknown as Win).submits), 1);
    check("icon button: type=submit submits the host's form; a plain one does not");

    const parity = await page.evaluate((icon) => {
      const w = window as unknown as Win & { mtrl: { createIconButton: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createIconButton({ icon, variant: "filled", ariaLabel: "Untouched" });
      document.getElementById("factory")?.append(factory.element);
      const element = (document.getElementById("iq") as HTMLElement).shadowRoot?.querySelector("button") as HTMLElement;
      const measure = (el: HTMLElement): Record<string, string | number> => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        const svg = el.querySelector("svg") as SVGElement;
        return {
          w: Math.round(r.width), h: Math.round(r.height), bg: s.backgroundColor, color: s.color, radius: s.borderRadius,
          iconW: Math.round(svg.getBoundingClientRect().width),
        };
      };
      return { factory: measure(factory.element), element: measure(element) };
    }, ICON);
    assert.deepEqual(parity.element, parity.factory);
    check("icon button: renders as the factory does with the global stylesheet");
  }

  // A shadow root adopts the host's sheet, the ripple's and the
  // component's; the page reset that zeroes a button's padding
  // (src/styles/base/_reset.scss) is in none of them, so Chrome's user-agent
  // padding (1px 6px) survives on the inner button and the icon, a shrinkable
  // flex item, is drawn under its size token where the container has no room
  // for both. Every variant, size and width, against the factory twin, which
  // the page's global stylesheet does reach.
  const iconButtonCases = ["standard", "filled", "tonal", "outlined"].flatMap((variant) =>
    ["xs", "s", "m", "l", "xl"].flatMap((size) =>
      ["narrow", "default", "wide"].map((width) => ({ variant, size, width }))));
  await fresh(
    page,
    `${iconButtonCases
      .map((c, i) => `<m-icon-button id="ip-${i}" aria-label="Icon" variant="${c.variant}" size="${c.size}" width="${c.width}" icon='${ICON}'></m-icon-button>`)
      .join("")}<section id="factory"></section>`
  );
  {
    const measured = await page.evaluate(
      ({ cases, icon, tokens }) => {
        type TwinWin = Window & { mtrl: { createIconButton: (c: object) => { element: HTMLElement } } };
        const w = window as unknown as TwinWin;
        const factory = document.getElementById("factory") as HTMLElement;
        const tenth = (value: number): number => Math.round(value * 10) / 10;
        const iconBox = (button: HTMLElement): { w: number; h: number } => {
          const rect = (button.querySelector("svg") as SVGElement).getBoundingClientRect();
          return { w: rect.width, h: rect.height };
        };
        const differences = new Set<string>();
        const failures: string[] = [];
        for (const [index, c] of cases.entries()) {
          const host = document.getElementById(`ip-${index}`) as HTMLElement;
          const element = host.shadowRoot?.querySelector("button") as HTMLElement;
          const twin = w.mtrl.createIconButton({ icon, variant: c.variant, size: c.size, width: c.width, ariaLabel: "Icon" }).element;
          // The element's button is a flex item of the host, which is the
          // control's own inline-flex box. Blockified display and automatic
          // minimums belong to that context, not to the page reset, so the
          // twin gets the same context rather than being compared as a block.
          const holder = document.createElement("span");
          holder.style.display = "inline-flex";
          factory.append(holder);
          holder.append(twin);
          // Every standard property the element's button computes differently
          // from the factory twin's: the page reset's work, which the shadow
          // sheet has to repeat for the two to render alike.
          const elementStyle = getComputedStyle(element);
          const twinStyle = getComputedStyle(twin);
          for (let i = 0; i < elementStyle.length; i++) {
            const name = elementStyle[i];
            if (name.startsWith("--")) continue;
            if (elementStyle.getPropertyValue(name) !== twinStyle.getPropertyValue(name)) differences.add(name);
          }
          const token = (tokens as Record<string, number>)[c.size.toUpperCase()];
          const elementIcon = iconBox(element);
          const twinIcon = iconBox(twin);
          const padding = `${elementStyle.paddingTop} ${elementStyle.paddingRight} ${elementStyle.paddingBottom} ${elementStyle.paddingLeft}`;
          const noPadding =
            elementStyle.paddingTop === "0px" &&
            elementStyle.paddingRight === "0px" &&
            elementStyle.paddingBottom === "0px" &&
            elementStyle.paddingLeft === "0px";
          const twinSized = Math.abs(elementIcon.w - twinIcon.w) <= 0.5 && Math.abs(elementIcon.h - twinIcon.h) <= 0.5;
          const tokenSized = Math.abs(elementIcon.w - token) <= 0.5 && Math.abs(elementIcon.h - token) <= 0.5;
          if (!noPadding || !twinSized || !tokenSized) {
            failures.push(
              `${c.variant} ${c.size} ${c.width}: element icon ${tenth(elementIcon.w)}x${tenth(elementIcon.h)} ` +
                `(padding ${padding}), factory icon ${tenth(twinIcon.w)}x${tenth(twinIcon.h)}, token ${token}`
            );
          }
        }
        return { failures, differences: [...differences].sort() };
      },
      { cases: iconButtonCases, icon: ICON, tokens: ICON_BUTTON_ICON_SIZES }
    );
    if (measured.failures.length > 0) {
      for (const line of measured.failures) console.log(`  FAIL ${line}`);
      console.log(`  FAIL the inner button's computed properties that differ from the factory twin's: ${measured.differences.join(", ") || "none"}`);
    }
    assert.deepEqual(measured.failures, []);
    assert.deepEqual(measured.differences, []);
    check("icon button: every variant, size and width keeps the icon at its size token, as the factory does");
  }

  // ---------------------------------------------------------------- fab
  await checkFabPlacement(page, check);
  await fresh(
    page,
    `<form id="f" onsubmit="event.preventDefault(); window.submits = (window.submits || 0) + 1">
       <m-fab id="fb" aria-label="Compose" icon='${ICON}'></m-fab>
       <m-fab id="fs" type="submit" aria-label="Submit" icon='${ICON}'></m-fab>
       <m-fab id="fp" aria-label="Plain" icon='${ICON}'></m-fab>
     </form><section id="factory"></section>`
  );
  {
    assert.equal(await page.getByRole("button", { name: "Compose" }).count(), 1);
    check("fab: aria-label is the accessible name");

    const clicks = await page.evaluate(async () => {
      const fb = document.getElementById("fb") as HTMLElement;
      let count = 0;
      fb.addEventListener("click", () => count++);
      (fb.shadowRoot?.querySelector("button") as HTMLElement).click();
      return count;
    });
    assert.equal(clicks, 1);
    check("fab: a click reaches the host once, not re-dispatched");

    const updated = await page.evaluate(() => {
      const fb = document.getElementById("fb") as HTMLElement & { component: { element: HTMLButtonElement } };
      fb.setAttribute("variant", "tertiary");
      const tertiary = fb.component.element.classList.contains("mtrl-fab--tertiary");
      fb.setAttribute("disabled", "");
      return { tertiary, disabled: fb.component.element.disabled };
    });
    assert.deepEqual(updated, { tertiary: true, disabled: true });
    check("fab: a variant change recreates it, disabled disables the inner button");

    await page.evaluate(() => ((window as unknown as Win).submits = 0));
    await page.getByRole("button", { name: "Submit" }).click();
    assert.equal(await page.evaluate(() => (window as unknown as Win).submits), 1);
    check("fab: type=submit submits the host's form");

    const parity = await page.evaluate((icon) => {
      const w = window as unknown as Win & { mtrl: { createFab: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createFab({ icon, ariaLabel: "Plain" });
      document.getElementById("factory")?.append(factory.element);
      const element = (document.getElementById("fp") as HTMLElement).shadowRoot?.querySelector("button") as HTMLElement;
      const measure = (el: HTMLElement): Record<string, string | number> => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return { w: Math.round(r.width), h: Math.round(r.height), bg: s.backgroundColor, color: s.color, radius: s.borderRadius, shadow: s.boxShadow };
      };
      return { factory: measure(factory.element), element: measure(element) };
    }, ICON);
    assert.deepEqual(parity.element, parity.factory);
    check("fab: renders as the factory does with the global stylesheet");
  }

  // ---------------------------------------------------------------- extended fab
  await fresh(
    page,
    `<form id="f"><input id="txt" value="a">
       <m-extended-fab id="eb" icon='${ICON}'>Compose</m-extended-fab>
       <m-extended-fab id="ea" label="From attribute"></m-extended-fab>
       <m-extended-fab id="er" type="reset">Clear</m-extended-fab>
       <m-extended-fab id="ep">Untouched</m-extended-fab>
     </form><section id="factory"></section>`
  );
  {
    assert.equal(await page.getByRole("button", { name: "Compose" }).count(), 1);
    assert.equal(await page.getByRole("button", { name: "From attribute" }).count(), 1);
    // #232: the factory no longer copies text into aria-label, so the inner
    // button carries none and is named by the slotted text itself.
    for (const [id, name] of [["eb", "Compose"], ["ep", "Untouched"]]) {
      assert.equal(
        await page.evaluate((id) => document.getElementById(id)?.shadowRoot?.querySelector("button")?.hasAttribute("aria-label"), id),
        false,
        `#${id}'s inner button has no aria-label`
      );
      assert.equal(await page.locator(`#${id}`).getByRole("button", { name, exact: true }).count(), 1);
    }
    check("extended fab: slotted and attribute labels are accessible names");

    await page.evaluate(() => document.getElementById("ea")?.setAttribute("label", "Renamed"));
    assert.equal(await page.getByRole("button", { name: "Renamed" }).count(), 1);
    const size = await page.evaluate(() => {
      const eb = document.getElementById("eb") as HTMLElement & { component: { element: HTMLElement } };
      eb.setAttribute("size", "large");
      return eb.component.element.classList.contains("mtrl-extended-fab--large");
    });
    assert.equal(size, true);
    check("extended fab: label and size attribute changes update it");

    await page.fill("#txt", "b");
    await page.getByRole("button", { name: "Clear" }).click();
    assert.equal(await page.inputValue("#txt"), "a");
    check("extended fab: type=reset resets the host's form");

    const clicks = await page.evaluate(() => {
      const eb = document.getElementById("eb") as HTMLElement;
      let count = 0;
      eb.addEventListener("click", () => count++);
      (eb.shadowRoot?.querySelector("button") as HTMLElement).click();
      return count;
    });
    assert.equal(clicks, 1);
    check("extended fab: a click reaches the host once, not re-dispatched");

    // Collapse and expand leave the shadow root, from the host, once each
    const toggles = await page.evaluate(() => {
      const eb = document.getElementById("eb") as HTMLElement & { collapse: () => void; expand: () => void };
      const seen: string[] = [];
      for (const type of ["collapse", "expand"]) eb.addEventListener(type, (e) => seen.push(`${type}:${(e.target as Element).id}`));
      eb.collapse();
      eb.expand();
      return seen;
    });
    assert.deepEqual(toggles, ["collapse:eb", "expand:eb"]);
    check("extended fab: collapse and expand are dispatched from the host, once each");

    const parity = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createExtendedFab: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createExtendedFab({ text: "Untouched" });
      document.getElementById("factory")?.append(factory.element);
      const element = (document.getElementById("ep") as HTMLElement).shadowRoot?.querySelector("button") as HTMLElement;
      const measure = (el: HTMLElement): Record<string, string | number> => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return { w: Math.round(r.width), h: Math.round(r.height), bg: s.backgroundColor, color: s.color, radius: s.borderRadius, font: s.font };
      };
      return { factory: measure(factory.element), element: measure(element) };
    });
    assert.deepEqual(parity.element, parity.factory);
    check("extended fab: renders as the factory does with the global stylesheet");
  }

  await checkFormButtonNames(page, check);
  await checkDisabledFormButtons(page, check);

  // ---------------------------------------------------------------- fab corners
  // A FAB in a corner keeps that corner in every state. The state layer sets
  // `position: relative` on its host; written inside a state rule that is
  // (0,2,0), so it outranked the corner class (0,1,0) and the button left its
  // corner for the flow while hovered, focused or pressed. Both components,
  // element and factory, four corners, left-to-right and right-to-left.
  const corners = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;
  const fabState = (id: string): Promise<{ position: string; box: number[] }> =>
    page.evaluate((id) => {
      const host = document.getElementById(id) as HTMLElement;
      const el = (host.shadowRoot?.querySelector("button") as HTMLElement | null) ?? host;
      const r = el.getBoundingClientRect();
      return { position: getComputedStyle(el).position, box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] };
    }, id);
  const deepFocus = (): Promise<{ id: string | null; focusVisible: boolean } | null> =>
    page.evaluate(() => {
      let el: Element | null = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      if (!el || el === document.body) return null;
      const root = el.getRootNode();
      const host = (root instanceof ShadowRoot ? root.host : el) as HTMLElement;
      return { id: host.id || null, focusVisible: el.matches(":focus-visible") };
    });
  const focusByTab = async (id: string): Promise<boolean> => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    for (let press = 0; press < 8; press++) {
      await page.keyboard.press(tabKey);
      const active = await deepFocus();
      if (active?.id === id) return active.focusVisible;
    }
    return false;
  };
  for (const dir of ["ltr", "rtl"] as const) {
    for (const [kind, tag] of [["fab", "m-fab"], ["extended-fab", "m-extended-fab"]] as const) {
      const label = (corner: string): string => (kind === "fab" ? `Fab ${corner}` : `Ext ${corner}`);
      for (const form of ["element", "factory"] as const) {
        const ids = corners.map((corner) => `${kind}-${form}-${corner}`);
        const markup = form === "element"
          ? corners.map((corner, index) => kind === "fab"
              ? `<${tag} id="${ids[index]}" position="${corner}" aria-label="${label(corner)}" icon='${ICON}'></${tag}>`
              : `<${tag} id="${ids[index]}" position="${corner}" icon='${ICON}'>${label(corner)}</${tag}>`
            ).join("")
          : `<section id="factory"></section>`;
        await fresh(page, `<div dir="${dir}">${markup}</div>`);
        if (form === "factory") {
          await page.evaluate(({ kind, corners, icon }) => {
            const w = window as unknown as Win & {
              mtrl: { createFab: (config: object) => { element: HTMLElement }; createExtendedFab: (config: object) => { element: HTMLElement } };
            };
            for (const corner of corners) {
              const made = kind === "fab"
                ? w.mtrl.createFab({ position: corner, icon, ariaLabel: `Fab ${corner}` })
                : w.mtrl.createExtendedFab({ position: corner, icon, text: `Ext ${corner}` });
              made.element.id = `${kind}-factory-${corner}`;
              document.getElementById("factory")?.append(made.element);
            }
          }, { kind, corners: [...corners], icon: ICON });
          await settle(page);
        }
        for (const [index] of corners.entries()) {
          const id = ids[index]!;
          const rest = await fabState(id);
          assert.equal(rest.position, "fixed", `${id}: the corner class is not fixed at rest`);
          const [left, top, width, height] = rest.box;
          const centre = { x: left + width / 2, y: top + height / 2 };
          await page.mouse.move(centre.x, centre.y);
          await settle(page);
          const hovered = await fabState(id);
          assert.deepEqual(hovered, rest, `${id} left its corner while hovered: ${JSON.stringify(hovered)}`);
          await page.mouse.move(450, 350);
          assert.equal(await focusByTab(id), true, `${id}: Tab does not focus it with :focus-visible`);
          const focused = await fabState(id);
          assert.deepEqual(focused, rest, `${id} left its corner while focused: ${JSON.stringify(focused)}`);
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await page.mouse.move(centre.x, centre.y);
          await page.mouse.down();
          const pressed = await fabState(id);
          await page.mouse.up();
          assert.deepEqual(pressed, rest, `${id} left its corner while pressed: ${JSON.stringify(pressed)}`);
          await page.mouse.move(450, 350);
        }
        check(`${kind} (${form}, ${dir}): every corner keeps its position and box at rest, hovered, focused and pressed`);
      }
    }
  }

  // ---------------------------------------------------------------- checkbox
  await fresh(
    page,
    `<form id="f"><m-checkbox id="c" name="agree" value="yes">Agree</m-checkbox>
     <label for="c" id="outer">Outer label</label>
     <m-checkbox id="d" name="news" checked>News</m-checkbox></form>
     <section id="factory"></section>`
  );
  {
    const box = page.getByRole("checkbox", { name: "Agree" });
    assert.equal(await box.count(), 1, "the slotted text names the inner checkbox");
    check("checkbox: slotted label is the accessible name");

    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      document.getElementById("c")?.addEventListener("change", (e) => {
        (w.events as unknown[]).push({ detail: { ...(e as CustomEvent).detail, nativeEvent: (e as CustomEvent).detail.nativeEvent instanceof Event }, target: (e.target as Element).id });
      });
    });
    await box.click();
    let state = await page.evaluate(() => {
      const w = window as unknown as Win;
      const c = document.getElementById("c") as HTMLElement & { checked: boolean };
      const form = new FormData(document.getElementById("f") as HTMLFormElement);
      return { events: w.events, checked: c.checked, agree: form.get("agree"), news: form.get("news") };
    });
    assert.deepEqual(state.events, [{ detail: { checked: true, value: true, valueAttribute: "yes", nativeEvent: true }, target: "c" }]);
    assert.equal(state.checked, true);
    assert.equal(state.agree, "yes");
    assert.equal(state.news, "on");
    check("checkbox: a click dispatches one change from the host, and the form sees the value");

    state = await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      const c = document.getElementById("c") as HTMLElement & { checked: boolean };
      c.checked = false;
      const form = new FormData(document.getElementById("f") as HTMLFormElement);
      return { events: w.events, checked: c.checked, agree: form.get("agree"), news: form.get("news") };
    });
    assert.deepEqual(state.events, []);
    assert.equal(state.checked, false);
    assert.equal(state.agree, null);
    check("checkbox: setting the property fires no event and updates the form value");

    const mixed = await page.evaluate(() => {
      const w = window as unknown as Win;
      const c = document.getElementById("c") as HTMLElement & { indeterminate: boolean };
      c.indeterminate = true;
      const input = c.shadowRoot?.querySelector("input") as HTMLInputElement;
      return { events: w.events, indeterminate: c.indeterminate, input: input.indeterminate };
    });
    assert.deepEqual(mixed, { events: [], indeterminate: true, input: true });
    await box.click();
    const cleared = await page.evaluate(() => {
      const c = document.getElementById("c") as HTMLElement & { indeterminate: boolean; checked: boolean };
      return { indeterminate: c.indeterminate, checked: c.checked };
    });
    assert.deepEqual(cleared, { indeterminate: false, checked: true });
    check("checkbox: indeterminate is a live property, cleared by a click");

    // Space on a mixed box activates it as a click does
    await page.evaluate(() => {
      const w = window as unknown as Win;
      const c = document.getElementById("c") as HTMLElement & { indeterminate: boolean; checked: boolean };
      c.checked = false;
      c.indeterminate = true;
      w.events = [];
    });
    await box.focus();
    await page.keyboard.press("Space");
    const keyed = await page.evaluate(() => {
      const w = window as unknown as Win;
      const c = document.getElementById("c") as HTMLElement & { indeterminate: boolean; checked: boolean };
      return {
        checked: c.checked,
        indeterminate: c.indeterminate,
        mixedClass: !!c.shadowRoot?.querySelector('[class*="checkbox--indeterminate"]'),
        events: w.events,
      };
    });
    assert.deepEqual(keyed, {
      checked: true, indeterminate: false, mixedClass: false,
      events: [{ detail: { checked: true, value: true, valueAttribute: "yes", nativeEvent: true }, target: "c" }],
    });
    check("checkbox: Space on a mixed box checks it, clears the mixed state and class, and dispatches one change");

    await page.evaluate(() => ((document.getElementById("c") as HTMLElement & { checked: boolean }).checked = false));
    await page.click("#outer");
    assert.equal(await page.evaluate(() => (document.getElementById("c") as HTMLElement & { checked: boolean }).checked), true);
    check("checkbox: an outer <label for> toggles it");

    const reset = await page.evaluate(() => {
      (document.getElementById("f") as HTMLFormElement).reset();
      const get = (id: string): boolean => (document.getElementById(id) as HTMLElement & { checked: boolean }).checked;
      return { c: get("c"), d: get("d") };
    });
    assert.deepEqual(reset, { c: false, d: true });
    check("checkbox: form.reset() restores the checked attribute");

    const validity = await page.evaluate(() => {
      const c = document.getElementById("c") as HTMLElement;
      c.setAttribute("required", "");
      const form = document.getElementById("f") as HTMLFormElement;
      const invalid = form.checkValidity();
      (c as HTMLElement & { checked: boolean }).checked = true;
      return { invalid, valid: form.checkValidity() };
    });
    assert.deepEqual(validity, { invalid: false, valid: true });
    check("checkbox: required reports validity to the form");

    const attributes = await page.evaluate(() => {
      const c = document.getElementById("c") as HTMLElement;
      c.setAttribute("error", "");
      c.setAttribute("disabled", "");
      const input = c.shadowRoot?.querySelector("input") as HTMLInputElement;
      return { invalid: input.getAttribute("aria-invalid"), disabled: input.disabled };
    });
    assert.deepEqual(attributes, { invalid: "true", disabled: true });
    check("checkbox: error and disabled attributes reach the inner input");

    const parity = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createCheckbox: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createCheckbox({ label: "News", checked: true });
      document.getElementById("factory")?.append(factory.element);
      const element = (document.getElementById("d") as HTMLElement).shadowRoot?.firstElementChild as HTMLElement;
      const measure = (root: HTMLElement): Record<string, string | number> => {
        const input = root.querySelector("input") as HTMLElement;
        const icon = root.querySelector('[class*="checkbox__icon"]') as HTMLElement;
        const label = root.querySelector("label") as HTMLElement;
        const b = input.getBoundingClientRect();
        const l = label.getBoundingClientRect();
        return {
          boxW: b.width, boxH: b.height, labelW: Math.round(l.width), labelH: Math.round(l.height),
          boxBg: getComputedStyle(input).backgroundColor,
          boxBorder: getComputedStyle(input).border,
          iconColor: getComputedStyle(icon).color,
          labelColor: getComputedStyle(label).color,
          labelFont: getComputedStyle(label).font,
        };
      };
      return { factory: measure(factory.element), element: measure(element) };
    });
    assert.deepEqual(parity.element, parity.factory);
    check("checkbox: renders as the factory does with the global stylesheet");

    // The check icon, built with DOM APIs, is the DOM its old markup
    // parsed to, in the browser too (the svg's xmlns in the XMLNS namespace).
    const icon = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createCheckbox: (c: object) => { element: HTMLElement } } };
      const built = w.mtrl.createCheckbox({ label: "Icon" }).element.querySelector('[class*="checkbox__icon"]') as HTMLElement;
      const reference = document.createElement("span");
      reference.className = built.className;
      reference.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
      <path d="M9.55 14.6L6.35 11.4l-1.9 1.9L9.55 18.4l10.9-10.9-1.9-1.9z"/>
    </svg>
  `;
      return built.isEqualNode(reference);
    });
    assert.equal(icon, true);
    check("checkbox: the check icon is the DOM its markup parsed to");

    // The form state stays exact and synchronous, while a checkbox
    // that stays valid does not set its validity again on every set.
    const sync = await page.evaluate(() => {
      const form = document.createElement("form");
      form.innerHTML = '<m-checkbox name="plain">Plain</m-checkbox><m-checkbox name="needed" required>Needed</m-checkbox>';
      document.body.append(form);
      const [plain, needed] = Array.from(form.children) as Array<HTMLElement & { checked: boolean }>;
      const proto = ElementInternals.prototype;
      const original = proto.setValidity;
      let calls = 0;
      proto.setValidity = function (this: ElementInternals, ...args: Parameters<ElementInternals["setValidity"]>) {
        calls++;
        return original.apply(this, args);
      };
      const reads: Array<[boolean, boolean, string | null, string | null]> = [];
      try {
        for (let i = 0; i < 20; i++) plain.checked = i % 2 === 0;
        const plainCalls = calls;
        for (const value of [true, false, true]) {
          needed.checked = value;
          // read at once, in the same task
          const data = new FormData(form);
          reads.push([!needed.matches(":invalid"), form.checkValidity(), data.get("needed") as string | null, data.get("plain") as string | null]);
        }
        return { plainCalls, reads };
      } finally {
        proto.setValidity = original;
        form.remove();
      }
    });
    assert.ok(sync.plainCalls <= 1, `a valid checkbox set its validity ${sync.plainCalls} times in 20 sets`);
    assert.deepEqual(sync.reads, [
      [true, true, "on", null],
      [false, false, null, null],
      [true, true, "on", null],
    ]);
    check("checkbox: a set leaves validity and FormData exact at once, and a valid one skips setting it again");
  }

  // A checkbox with no label is its own 48x48 target (M3 "Checkbox" -> Specs
  // -> Measurements: "Target size 48dp", "Icon alignment Center-aligned",
  // "State-layer size 40dp"; Compose centres the 18dp box in the 48dp minimum
  // interactive size). A labelled root instead hugs box + 12px + label, so it
  // has no free space and keeps the box at the inline-start: its measured
  // layout below must not move.
  {
    const dirs = ["ltr", "rtl"] as const;
    const states = ["unchecked", "checked", "indeterminate", "disabled"] as const;
    const elements = (dir: string): string =>
      states
        .map(
          (state) =>
            `<m-checkbox id="u-${dir}-${state}" aria-label="Check"${state === "checked" ? " checked" : ""}${state === "disabled" ? " disabled" : ""}></m-checkbox>`
        )
        .join("") + `<m-checkbox id="l-${dir}">Label</m-checkbox>`;
    await fresh(
      page,
      `${dirs.map((dir) => `<div dir="${dir}">${elements(dir)}</div>`).join("")}<section id="factory"></section>`
    );

    const measured = await page.evaluate(
      ({ dirs, states }: { dirs: string[]; states: string[] }) => {
        type Box = { left: number; top: number; right: number; bottom: number };
        type Cb = HTMLElement & { indeterminate: boolean };
        const w = window as unknown as Win & { mtrl: { createCheckbox: (c: object) => { element: HTMLElement } } };
        const factory = document.getElementById("factory") as HTMLElement;
        const r2 = (n: number): number => Math.round(n * 100) / 100;
        const show = (r: Box): string => `[${r2(r.left)}, ${r2(r.top)}, ${r2(r.right)}, ${r2(r.bottom)}]`;
        /** The element's component root inside its shadow root (the host is what the page holds). */
        const inner = (host: HTMLElement): HTMLElement => (host.shadowRoot?.firstElementChild as HTMLElement) ?? host;
        /** The state layer is the icon's ::before: inset -13px on the icon's padding box (2px border), 40x40. */
        const layerRect = (icon: HTMLElement): Box => {
          const iconRect = icon.getBoundingClientRect();
          const outer = getComputedStyle(icon);
          const layer = getComputedStyle(icon, "::before");
          return {
            left: iconRect.left + parseFloat(outer.borderLeftWidth) + parseFloat(layer.left),
            top: iconRect.top + parseFloat(outer.borderTopWidth) + parseFloat(layer.top),
            right: iconRect.left + parseFloat(outer.borderLeftWidth) + parseFloat(layer.left) + parseFloat(layer.width),
            bottom: iconRect.top + parseFloat(outer.borderTopWidth) + parseFloat(layer.top) + parseFloat(layer.height),
          };
        };
        const failures: string[] = [];
        const layerFailures: string[] = [];
        const labelFailures: string[] = [];

        const centred = (root: HTMLElement, what: string): void => {
          const rootRect = root.getBoundingClientRect();
          const icon = root.querySelector(".mtrl-checkbox__icon") as HTMLElement;
          const iconRect = icon.getBoundingClientRect();
          const dx = Math.abs((iconRect.left + iconRect.right - rootRect.left - rootRect.right) / 2);
          const dy = Math.abs((iconRect.top + iconRect.bottom - rootRect.top - rootRect.bottom) / 2);
          if (dx > 0.5 || dy > 0.5) {
            failures.push(
              `${what}: box ${show(iconRect)} is off the root ${show(rootRect)} (centre by ${r2(dx)}px, ${r2(dy)}px)`
            );
          }
          const layer = layerRect(icon);
          if (layer.left < rootRect.left - 0.5 || layer.right > rootRect.right + 0.5 || layer.top < rootRect.top - 0.5 || layer.bottom > rootRect.bottom + 0.5) {
            layerFailures.push(`${what}: state layer ${show(layer)} is not inside the root ${show(rootRect)}`);
          }
        };

        // The labelled layout the fix must keep, as the sweep at 1dc3bc72 measured it
        // (analysis/sweep/checkbox/measure.json, case "label": identical for the
        // factory and the element and in both directions; the commits to 47a3ebcd are
        // rename, docs and CI only). The pinned pixels carry no font: the box at the
        // start, the label 30px in (the 18px box + the 12px gap), nothing after the
        // label. The root's width and the box's end inset are derived from the label's
        // own rendered width in this run (root = 30 + width, end = width + 12), so the
        // check holds on any machine's sans-serif. The word "Label" rendered 41.19px
        // here; that number is not asserted.
        const labelled = (root: HTMLElement, what: string): void => {
          const rootRect = root.getBoundingClientRect();
          const rtl = getComputedStyle(root).direction === "rtl";
          const iconRect = (root.querySelector(".mtrl-checkbox__icon") as HTMLElement).getBoundingClientRect();
          const labelRect = (root.querySelector(".mtrl-checkbox__label") as HTMLElement).getBoundingClientRect();
          const labelW = r2(labelRect.width);
          const got = {
            rootW: r2(rootRect.width),
            boxStart: r2(rtl ? rootRect.right - iconRect.right : iconRect.left - rootRect.left),
            boxEnd: r2(rtl ? iconRect.left - rootRect.left : rootRect.right - iconRect.right),
            labelStart: r2(rtl ? rootRect.right - labelRect.right : labelRect.left - rootRect.left),
            labelEnd: r2(rtl ? labelRect.left - rootRect.left : rootRect.right - labelRect.right),
          };
          const want = { rootW: 30 + labelW, boxStart: 0, boxEnd: labelW + 12, labelStart: 30, labelEnd: 0 };
          const off = (a: number, b: number): boolean => Math.abs(a - b) > 0.5;
          if (
            off(got.rootW, want.rootW) || off(got.boxStart, want.boxStart) || off(got.boxEnd, want.boxEnd) ||
            off(got.labelStart, want.labelStart) || off(got.labelEnd, want.labelEnd)
          ) {
            labelFailures.push(
              `${what}: root ${got.rootW} (want 30 + label ${labelW}), box start ${got.boxStart} / end ${got.boxEnd} (want 0 / ${want.boxEnd}), ` +
                `label start ${got.labelStart} / end ${got.labelEnd} (want 30 / 0)`
            );
          }
        };

        const hold = (dir: string, child: HTMLElement): HTMLElement => {
          const holder = document.createElement("div");
          holder.dir = dir;
          holder.append(child);
          factory.append(holder);
          return child;
        };
        for (const dir of dirs) {
          for (const state of states) {
            const host = document.getElementById(`u-${dir}-${state}`) as Cb;
            if (state === "indeterminate") host.indeterminate = true;
            centred(inner(host), `element ${dir} ${state}`);
            const twin = hold(
              dir,
              w.mtrl.createCheckbox({
                ariaLabel: "Check",
                checked: state === "checked",
                indeterminate: state === "indeterminate",
                disabled: state === "disabled",
              }).element
            );
            centred(twin, `factory ${dir} ${state}`);
          }
          labelled(inner(document.getElementById(`l-${dir}`) as HTMLElement), `element ${dir} labelled`);
          labelled(hold(dir, w.mtrl.createCheckbox({ label: "Label" }).element), `factory ${dir} labelled`);
        }
        return { failures, layerFailures, labelFailures };
      },
      { dirs: [...dirs], states: [...states] }
    );
    for (const line of [...measured.failures, ...measured.layerFailures, ...measured.labelFailures]) console.log(`  FAIL ${line}`);
    assert.deepEqual(measured.failures, [], "the box must be centred in an unlabelled root");
    assert.deepEqual(measured.layerFailures, [], "the state layer must lie inside an unlabelled root");
    assert.deepEqual(measured.labelFailures, [], "the labelled layout must not move");
    check("checkbox: an unlabelled box is centred in its 48px target, its state layer inside it, and the labelled layout is unchanged");
  }

  // ---------------------------------------------------------------- slider
  await fresh(
    page,
    `<form id="f"><m-slider id="s" name="volume" value="30" aria-label="Volume"></m-slider>
     <m-slider id="r" name="price" range value="20" second-value="80" aria-label="Price"></m-slider>
     <fieldset id="fs"><m-slider id="d" name="off" value="50" aria-label="Off"></m-slider></fieldset></form>
     <section id="factory"></section>`
  );
  {
    type Slider = HTMLElement & { value: number; secondValue: number | null };
    const volume = page.getByRole("slider", { name: "Volume", exact: true });
    assert.equal(await volume.count(), 1, "aria-label names the inner slider handle");
    assert.equal(await volume.getAttribute("aria-valuenow"), "30");
    check("slider: aria-label names the handle, which carries role and value");

    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      for (const id of ["s", "r"]) {
        for (const type of ["input", "change"]) {
          document.getElementById(id)?.addEventListener(type, (e) => {
            (w.events as unknown[]).push({ type, detail: (e as CustomEvent).detail, target: (e.target as Element).id });
          });
        }
      }
    });
    const read = (): Promise<Record<string, unknown>> =>
      page.evaluate(() => {
        const w = window as unknown as Win;
        const s = document.getElementById("s") as Slider;
        const form = new FormData(document.getElementById("f") as HTMLFormElement);
        const events = w.events;
        w.events = [];
        return { events, value: s.value, attribute: s.getAttribute("value"), volume: form.get("volume") };
      });

    await volume.focus();
    await page.keyboard.press("ArrowRight");
    assert.deepEqual(await read(), {
      events: [
        { type: "input", detail: { value: 31 }, target: "s" },
        { type: "change", detail: { value: 31 }, target: "s" },
      ],
      value: 31,
      attribute: "30",
      volume: "31",
    });
    check("slider: a key dispatches input then change from the host; the form sees the value, the attribute stays");

    const box = await page.evaluate(() => {
      const root = (document.getElementById("s") as HTMLElement).shadowRoot as ShadowRoot;
      const r = (root.querySelector('[class*="slider__container"]') as HTMLElement).getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    await page.mouse.move(box.x + box.w * 0.6, box.y + box.h / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.w * 0.75, box.y + box.h / 2, { steps: 4 });
    await page.mouse.up();
    const dragged = await read();
    const events = dragged.events as Array<{ type: string; detail: { value: number } }>;
    assert.ok(events.length >= 3, "input on press and while moving, change on release");
    assert.ok(events.slice(0, -1).every((e) => e.type === "input"));
    const last = events[events.length - 1];
    assert.equal(last.type, "change");
    assert.equal(last.detail.value, dragged.value);
    assert.ok(Math.abs(Number(dragged.value) - 75) <= 2, `dragged to about 75, got ${dragged.value}`);
    assert.equal(dragged.volume, String(dragged.value));
    check("slider: a drag dispatches input while moving and change on release");

    await page.evaluate(() => ((document.getElementById("s") as Slider).value = 10));
    const set = await read();
    const now = await volume.getAttribute("aria-valuenow");
    assert.deepEqual({ ...set, now }, { events: [], value: 10, attribute: "30", volume: "10", now: "10" });
    check("slider: setting the value property fires no event and updates the handle and the form value");

    await page.evaluate(() => document.getElementById("s")?.setAttribute("max", "20"));
    assert.equal(await volume.getAttribute("aria-valuemax"), "20");
    await page.evaluate(() => document.getElementById("s")?.removeAttribute("max"));
    check("slider: min, max and step update in place");

    await page.evaluate(() => (document.getElementById("f") as HTMLFormElement).reset());
    assert.equal((await read()).value, 30);
    check("slider: form.reset() restores the value attribute");

    // Range: two handles, both ends in the form under the host's name.
    const min = page.getByRole("slider", { name: "Price minimum", exact: true });
    const max = page.getByRole("slider", { name: "Price maximum", exact: true });
    assert.deepEqual([await min.count(), await max.count()], [1, 1]);
    const prices = (): Promise<FormDataEntryValue[]> =>
      page.evaluate(() => new FormData(document.getElementById("f") as HTMLFormElement).getAll("price"));
    assert.deepEqual(await prices(), ["20", "80"]);
    await page.evaluate(() => ((document.getElementById("r") as Slider).secondValue = 70));
    assert.deepEqual(await prices(), ["20", "70"]);
    await max.focus();
    await page.keyboard.press("ArrowLeft");
    const range = await page.evaluate(() => {
      const w = window as unknown as Win;
      const r = document.getElementById("r") as Slider;
      const events = w.events;
      w.events = [];
      return { events, value: r.value, second: r.secondValue };
    });
    assert.deepEqual(range, {
      events: [
        { type: "input", detail: { value: 20, secondValue: 69 }, target: "r" },
        { type: "change", detail: { value: 20, secondValue: 69 }, target: "r" },
      ],
      value: 20,
      second: 69,
    });
    assert.deepEqual(await prices(), ["20", "69"]);
    await page.evaluate(() => (document.getElementById("f") as HTMLFormElement).reset());
    assert.deepEqual(await prices(), ["20", "80"]);
    check("slider: range names both handles, submits both ends under its name, and resets both");

    const toggled = await page.evaluate(() => {
      const s = document.getElementById("s") as Slider;
      s.value = 40;
      // The value is dirty now, so the second end's default only counts at creation.
      s.setAttribute("second-value", "90");
      s.setAttribute("range", "");
      const handles = s.shadowRoot?.querySelectorAll('[role="slider"]').length;
      const result = { handles, value: s.value, second: s.secondValue };
      s.removeAttribute("range");
      s.removeAttribute("second-value");
      return result;
    });
    assert.deepEqual(toggled, { handles: 2, value: 40, second: 90 });
    check("slider: the range attribute recreates it with a second handle, keeping the value");

    const disabled = await page.evaluate(() => {
      const d = document.getElementById("d") as Slider;
      const handle = (): HTMLElement => d.shadowRoot?.querySelector('[role="slider"]') as HTMLElement;
      const inForm = (): boolean => new FormData(document.getElementById("f") as HTMLFormElement).has("off");
      d.setAttribute("show-value", "");
      const state = () => ({
        aria: handle().getAttribute("aria-disabled"), tab: handle().tabIndex, inForm: inForm(),
        focused: d.shadowRoot?.activeElement === handle(),
        bubble: !!d.shadowRoot?.querySelector(".mtrl-slider__value--visible"),
      });
      handle().focus();
      const before = state();
      (document.getElementById("fs") as HTMLFieldSetElement).disabled = true;
      const fieldset = state();
      (document.getElementById("fs") as HTMLFieldSetElement).disabled = false;
      handle().focus();
      const refocused = state();
      d.setAttribute("disabled", "");
      const attribute = state();
      return { before, fieldset, refocused, attribute };
    });
    assert.deepEqual(disabled, {
      before: { aria: "false", tab: 0, inForm: true, focused: true, bubble: true },
      fieldset: { aria: "true", tab: -1, inForm: false, focused: false, bubble: false },
      refocused: { aria: "false", tab: 0, inForm: true, focused: true, bubble: true },
      attribute: { aria: "true", tab: -1, inForm: false, focused: false, bubble: false },
    });
    await page.getByRole("slider", { name: "Off", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.evaluate(() => (document.getElementById("d") as Slider).value), 50);
    check("slider: disabled by attribute or fieldset, it loses focus, hides the bubble, leaves the form and ignores keys");

    const parity = await page.evaluate(async () => {
      const w = window as unknown as Win & { mtrl: { createSlider: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createSlider({ value: 30, ticks: true, step: 10, size: "M", color: "tertiary" });
      document.getElementById("factory")?.append(factory.element);
      const s = document.getElementById("s") as Slider;
      s.setAttribute("ticks", "");
      s.setAttribute("step", "10");
      s.setAttribute("size", "m");
      s.setAttribute("color", "tertiary");
      s.value = 30;
      // Same width as the factory's, which sits in a padded section.
      s.style.width = `${factory.element.getBoundingClientRect().width}px`;
      const element = s.shadowRoot?.firstElementChild as HTMLElement;
      // The track measures its length once laid out, which a ResizeObserver reports
      // in the frame after the append; then the handle moves with a transition.
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      await frame();
      await frame();
      await Promise.all([factory.element, element].flatMap((root) => root.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => a))));
      const measure = (root: HTMLElement): Record<string, string | number> => {
        const handle = root.querySelector('[class*="slider__handle"]') as HTMLElement;
        const track = root.querySelector('[class*="slider__track"]') as HTMLElement;
        const active = root.querySelector('[class*="slider__segment--active"]') as HTMLElement;
        const origin = root.getBoundingClientRect();
        const h = handle.getBoundingClientRect();
        const a = active.getBoundingClientRect();
        return {
          rootW: origin.width, rootH: origin.height,
          handleX: h.x - origin.x, handleW: h.width, handleH: h.height,
          trackH: track.getBoundingClientRect().height, activeW: a.width,
          ticks: root.querySelectorAll('[class*="slider__tick"]').length,
          handleBg: getComputedStyle(handle, "::before").backgroundColor,
          activeBg: getComputedStyle(active).backgroundColor,
          trackRadius: getComputedStyle(track).borderRadius,
        };
      };
      return { factory: measure(factory.element), element: measure(element), host: s.getBoundingClientRect().height };
    });
    assert.deepEqual(parity.element, parity.factory);
    assert.equal(parity.host, parity.element.rootH, "the host is the slider's height");
    check("slider: renders as the factory does with the global stylesheet, after in-place attribute updates");

    const restorePage = await browser.newPage();
    await restorePage.goto(`http://127.0.0.1:${server.port}/restore-slider`);
    await restorePage.waitForFunction(() => (window as unknown as Win).ready === true);
    await restorePage.getByRole("slider", { name: "Restored", exact: true }).focus();
    await restorePage.keyboard.press("End");
    await restorePage.getByRole("slider", { name: "Restored range minimum", exact: true }).focus();
    await restorePage.keyboard.press("ArrowRight");
    await restorePage.click("#go");
    await restorePage.waitForURL(/\/away$/);
    await restorePage.goBack();
    await restorePage.waitForFunction(() => (window as unknown as Win).ready === true);
    const values = (): number[] =>
      ["rs", "rr"].flatMap((id) => {
        const s = document.getElementById(id) as HTMLElement & { value: number; secondValue: number | null };
        return s.secondValue === null ? [s.value] : [s.value, s.secondValue];
      });
    await restorePage.waitForFunction(() => {
      const s = document.getElementById("rs") as HTMLElement & { value: number };
      return s.value === 100;
    }, undefined, { timeout: 5_000 }).catch(() => undefined);
    const restored = await restorePage.evaluate(values);
    await restorePage.close();
    assert.deepEqual(restored, [100, 21, 80], "going back restores both sliders' values");
    check("slider: going back restores the value, and both ends of a range");
  }

  // ---------------------------------------------------------------- text field
  await fresh(
    page,
    `<form id="f"><m-text-field id="t" name="email" label="Email" value="a@b.c" required></m-text-field>
     <label for="t" id="outer">Outer label</label>
     <m-text-field id="p" name="plain" label="Plain" value="first"></m-text-field>
     <m-text-field id="o" name="notes" label="Notes" variant="outlined" supporting-text="Optional"></m-text-field>
     <fieldset id="fs"><m-text-field id="in" name="inner" label="Inner"></m-text-field></fieldset></form>
     <section id="factory"></section>`
  );
  {
    const field = page.getByRole("textbox", { name: "Email*", exact: true });
    assert.equal(await field.count(), 1, "the label attribute names the inner input");
    check("text field: the label attribute is the accessible name");

    type TextHost = HTMLElement & { value: string; component: unknown };
    for (const variant of ["filled", "outlined"]) for (const type of ["text", "multiline"]) {
      await page.evaluate(({ variant, type }) => {
        const host = document.createElement("m-text-field");
        host.id = "keyboard-hints";
        for (const [key, value] of Object.entries({ variant, type, label: "Keyboard code", value: "1234", inputmode: "numeric", enterkeyhint: "done" })) host.setAttribute(key, value);
        document.getElementById("factory")!.append(host);
      }, { variant, type });
      const input = page.locator("#keyboard-hints").getByRole("textbox", { name: "Keyboard code", exact: true });
      assert.equal(await input.getAttribute("inputmode"), "numeric");
      assert.equal(await input.getAttribute("enterkeyhint"), "done");
      await input.focus();
      const updated = await page.evaluate(() => {
        const host = document.getElementById("keyboard-hints")!;
        const root = host.shadowRoot!;
        const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")!;
        host.setAttribute("inputmode", "decimal"); host.setAttribute("enterkeyhint", "next");
        const changed = { same: root.querySelector("input, textarea") === input, focused: root.activeElement === input, value: input.value, mode: input.getAttribute("inputmode"), hint: input.getAttribute("enterkeyhint") };
        host.removeAttribute("inputmode"); host.removeAttribute("enterkeyhint");
        const removed = { same: root.querySelector("input, textarea") === input, focused: root.activeElement === input, value: input.value, mode: input.getAttribute("inputmode"), hint: input.getAttribute("enterkeyhint") };
        host.remove();
        return { changed, removed };
      });
      assert.deepEqual(updated, { changed: { same: true, focused: true, value: "1234", mode: "decimal", hint: "next" }, removed: { same: true, focused: true, value: "1234", mode: null, hint: null } });
    }
    check("text field: keyboard hint creation, live update/removal retain native input, focus and value in both variants and text/textarea");

    let state = await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      const t = document.getElementById("t") as HTMLElement & { value: string };
      for (const type of ["input", "change"]) {
        t.addEventListener(type, (e) => {
          (w.events as unknown[]).push({ type, custom: e instanceof CustomEvent, detail: (e as CustomEvent).detail });
        });
      }
      const before = t.value;
      t.value = "live@b.c";
      const form = new FormData(document.getElementById("f") as HTMLFormElement);
      return { before, value: t.value, attribute: t.getAttribute("value"), email: form.get("email"), events: w.events };
    });
    assert.deepEqual(state, { before: "a@b.c", value: "live@b.c", attribute: "a@b.c", email: "live@b.c", events: [] });
    check("text field: the value attribute is the default, the value property the live value, set silently");

    await field.fill("");
    await page.evaluate(() => ((window as unknown as Win).events = []));
    await field.pressSequentially("hi");
    await field.press(tabKey);
    state = await page.evaluate(() => {
      const w = window as unknown as Win;
      const t = document.getElementById("t") as HTMLElement & { value: string };
      const form = new FormData(document.getElementById("f") as HTMLFormElement);
      return { value: t.value, email: form.get("email"), events: w.events } as typeof state;
    });
    assert.deepEqual(state.events, [
      { type: "input", custom: true, detail: { value: "h" } },
      { type: "input", custom: true, detail: { value: "hi" } },
      { type: "change", custom: true, detail: { value: "hi" } },
    ]);
    assert.equal(state.email, "hi");
    check("text field: typing dispatches one input per keystroke and change on commit, and the form sees the value");

    const defaults = await page.evaluate(() => {
      const t = document.getElementById("t") as HTMLElement & { value: string };
      const p = document.getElementById("p") as HTMLElement & { value: string };
      t.setAttribute("value", "new@b.c");
      p.setAttribute("value", "second");
      return { t: t.value, p: p.value };
    });
    assert.deepEqual(defaults, { t: "hi", p: "second" });
    check("text field: a new value attribute moves the value until the field is edited, as natively");

    const reset = await page.evaluate(() => {
      (document.getElementById("f") as HTMLFormElement).reset();
      const get = (id: string): string => (document.getElementById(id) as HTMLElement & { value: string }).value;
      return { t: get("t"), p: get("p") };
    });
    assert.deepEqual(reset, { t: "new@b.c", p: "second" });
    check("text field: form.reset() restores the value attribute");

    // An autofill fills the input without an input event and starts
    // the stylesheet's onAutoFillStart animation; the label then floats, as
    // over a typed value. Simulated: the value set silently, the animation's
    // animationstart dispatched, as Chromium's :autofill would. The float
    // comes from the stylesheet (the value's :not(:placeholder-shown), and
    // :has(:autofill)), not from the script's autofill check, which only
    // reports it (unit-tested); this guards the behaviour, whatever drives it.
    const autofill = await page.evaluate(async () => {
      const make = (value: string): HTMLElement => {
        const host = document.createElement("m-text-field");
        host.setAttribute("label", "Autofill");
        if (value) host.setAttribute("value", value);
        document.body.append(host);
        return host;
      };
      const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));
      const empty = make("");
      const filled = make("typed");
      await frame();
      const label = (host: HTMLElement): string => {
        const el = host.shadowRoot?.querySelector('[class*="text-field__label"]') as HTMLElement;
        const style = getComputedStyle(el);
        return `${style.transform} ${style.top}`;
      };
      const resting = label(empty);
      const input = empty.shadowRoot?.querySelector("input") as HTMLInputElement;
      input.value = "ada@example.com";
      input.dispatchEvent(new AnimationEvent("animationstart", { animationName: "onAutoFillStart" }));
      // past the label's float transition
      await new Promise((r) => setTimeout(r, 600));
      const result = { floated: label(empty) !== resting, likeTyped: label(empty) === label(filled) };
      empty.remove();
      filled.remove();
      return result;
    });
    assert.deepEqual(autofill, { floated: true, likeTyped: true });
    check("text field: an autofill floats the label, as a typed value does");

    const validity = await page.evaluate(() => {
      const t = document.getElementById("t") as HTMLElement & { value: string };
      const form = document.getElementById("f") as HTMLFormElement;
      t.value = "";
      const missing = form.checkValidity();
      t.value = "x";
      const filled = form.checkValidity();
      t.removeAttribute("required");
      t.value = "";
      return { missing, filled, optional: form.checkValidity() };
    });
    assert.deepEqual(validity, { missing: false, filled: true, optional: true });
    await page.evaluate(() => document.getElementById("t")?.setAttribute("type", "email"));
    const optionalField = page.getByRole("textbox", { name: "Email", exact: true });
    await optionalField.fill("");
    await optionalField.pressSequentially("nope");
    const typed = await page.evaluate(() => {
      const t = document.getElementById("t") as HTMLElement & { value: string };
      const form = document.getElementById("f") as HTMLFormElement;
      const invalid = form.checkValidity();
      const input = t.shadowRoot?.querySelector("input") as HTMLInputElement;
      return { invalid, type: input.type, value: t.value };
    });
    assert.deepEqual(typed, { invalid: false, type: "email", value: "nope" });
    check("text field: required and type constraints report validity to the form, and type recreates keeping the value");

    await page.evaluate(() => ((document.getElementById("t") as HTMLElement & { value: string }).value = ""));
    await page.click("#outer");
    const focused = await page.evaluate(() => {
      const t = document.getElementById("t") as HTMLElement;
      return { host: document.activeElement === t, input: t.shadowRoot?.activeElement === t.shadowRoot?.querySelector("input") };
    });
    assert.deepEqual(focused, { host: true, input: true });
    await page.keyboard.type("ok");
    assert.equal(await page.evaluate(() => (document.getElementById("t") as HTMLElement & { value: string }).value), "ok");
    check("text field: an outer <label for> focuses the input");

    const selected = await page.evaluate(() => {
      // Email inputs have no selection range: the plain field shows it.
      const p = document.getElementById("p") as HTMLElement & { select: () => void };
      p.select();
      const input = p.shadowRoot?.querySelector("input") as HTMLInputElement;
      return [input.selectionStart, input.selectionEnd];
    });
    assert.deepEqual(selected, [0, 6]);
    check("text field: select() selects the text");

    await page.evaluate(() => {
      const p = document.getElementById("p") as HTMLElement;
      p.setAttribute("readonly", "");
      p.setAttribute("disabled", "");
    });
    const readonly = page.getByRole("textbox", { name: "Plain", exact: true });
    const disabled = await page.evaluate(() => {
      const p = document.getElementById("p") as HTMLElement;
      const input = p.shadowRoot?.querySelector("input") as HTMLInputElement;
      const form = new FormData(document.getElementById("f") as HTMLFormElement);
      const result = { disabled: input.disabled, readOnly: input.readOnly, submitted: form.has("plain") };
      p.removeAttribute("disabled");
      return result;
    });
    assert.deepEqual(disabled, { disabled: true, readOnly: true, submitted: false });
    await readonly.pressSequentially("zz");
    assert.equal(await page.evaluate(() => (document.getElementById("p") as HTMLElement & { value: string }).value), "second");
    const fieldset = await page.evaluate(() => {
      const fs = document.getElementById("fs") as HTMLFieldSetElement;
      const input = (document.getElementById("in") as HTMLElement).shadowRoot?.querySelector("input") as HTMLInputElement;
      fs.disabled = true;
      const off = input.disabled;
      fs.disabled = false;
      return { off, on: input.disabled };
    });
    assert.deepEqual(fieldset, { off: true, on: false });
    check("text field: disabled, readonly and a disabled fieldset reach the inner input");

    const error = await page.evaluate(() => {
      const o = document.getElementById("o") as HTMLElement & { setError: (e: boolean, m?: string) => void };
      const root = o.shadowRoot?.firstElementChild as HTMLElement;
      const input = root.querySelector("input") as HTMLInputElement;
      const helper = (): string | null => root.querySelector('[class*="text-field__helper"]')?.className ?? null;
      o.setAttribute("error", "");
      const on = { invalid: input.getAttribute("aria-invalid"), root: root.className.includes("--error"), helper: helper() };
      o.setAttribute("supporting-text", "Required field");
      const text = { helper: helper(), content: root.querySelector('[class*="text-field__helper"]')?.textContent, root: root.className.includes("--error") };
      o.removeAttribute("supporting-text");
      const noText = { helper: helper(), root: root.className.includes("--error") };
      o.removeAttribute("error");
      const off = { invalid: input.getAttribute("aria-invalid"), root: root.className.includes("--error") };
      o.setError(true, "Bad");
      const message = root.querySelector('[class*="text-field__helper"]')?.textContent;
      o.setError(false);
      return { on, text, noText, off, message };
    });
    assert.deepEqual(error, {
      on: { invalid: "true", root: true, helper: "mtrl-text-field__helper mtrl-text-field__helper--error" },
      text: { helper: "mtrl-text-field__helper mtrl-text-field__helper--error", content: "Required field", root: true },
      noText: { helper: null, root: true },
      off: { invalid: null, root: false },
      message: "Bad",
    });
    check("text field: the error attribute and setError() show the error state");

    const inPlace = await page.evaluate(async () => {
      const o = document.getElementById("o") as TextHost;
      const before = o.component;
      o.setAttribute("variant", "filled");
      o.setAttribute("prefix-text", "$");
      o.setAttribute("leading-icon", "<svg viewBox='0 0 24 24'></svg>");
      o.setAttribute("placeholder", "Write");
      o.setAttribute("maxlength", "5");
      const root = o.shadowRoot?.firstElementChild as HTMLElement;
      const input = root.querySelector("input") as HTMLInputElement;
      const updated = {
        kept: o.component === before,
        filled: root.className.includes("text-field--filled"),
        prefix: root.querySelector('[class*="text-field__prefix"]')?.textContent,
        icon: !!root.querySelector('[class*="text-field__leading-icon"] svg'),
        placeholder: input.placeholder,
        maxLength: input.maxLength,
      };
      o.value = "typed";
      o.setAttribute("label", "Remarks");
      return { ...updated, recreated: o.component !== before, value: o.value };
    });
    assert.deepEqual(inPlace, {
      kept: true, filled: true, prefix: "$", icon: true, placeholder: "Write", maxLength: 5, recreated: true, value: "typed",
    });
    assert.equal(await page.getByRole("textbox", { name: "Remarks", exact: true }).count(), 1);
    check("text field: attributes with a setter update in place; label recreates keeping the value");

    const multiline = await page.evaluate(async () => {
      const host = document.getElementById("factory") as HTMLElement;
      host.innerHTML = `<m-text-field id="m" type="multiline" label="Bio" value="Hello"></m-text-field>`;
      const m = document.getElementById("m") as HTMLElement & { value: string };
      const area = m.shadowRoot?.querySelector("textarea") as HTMLTextAreaElement;
      const result = { value: m.value, area: area.value };
      host.innerHTML = "";
      return result;
    });
    assert.deepEqual(multiline, { value: "Hello", area: "Hello" });
    check("text field: type=multiline renders a textarea with the default value");

    const parity = await page.evaluate(async () => {
      const w = window as unknown as Win & { mtrl: { createTextField: (c: object) => { element: HTMLElement } } };
      const host = document.getElementById("factory") as HTMLElement;
      host.innerHTML = `<m-text-field id="pf" label="Name" value="Ada" supporting-text="Help"></m-text-field>
        <m-text-field id="po" variant="outlined" label="Name" supporting-text="Help"></m-text-field>`;
      const filled = w.mtrl.createTextField({ label: "Name", value: "Ada", supportingText: "Help" });
      const outlined = w.mtrl.createTextField({ variant: "outlined", label: "Name", supportingText: "Help" });
      host.append(filled.element, outlined.element);
      await new Promise((r) => setTimeout(r, 50));
      const measure = (root: HTMLElement): Record<string, string | number> => {
        const input = root.querySelector("input") as HTMLElement;
        const label = root.querySelector("label") as HTMLElement;
        const helper = root.querySelector('[class*="text-field__helper"]') as HTMLElement;
        const r = root.getBoundingClientRect();
        const i = input.getBoundingClientRect();
        const l = label.getBoundingClientRect();
        const style = getComputedStyle(input);
        return {
          w: Math.round(r.width), h: Math.round(r.height), inputH: Math.round(i.height),
          labelX: Math.round(l.left - r.left), labelY: Math.round(l.top - r.top),
          inputBg: style.backgroundColor, inputColor: style.color, inputFont: style.font, inputBorder: style.border,
          inputRadius: style.borderRadius, labelColor: getComputedStyle(label).color, labelFont: getComputedStyle(label).font,
          helperColor: getComputedStyle(helper).color, helperFont: getComputedStyle(helper).font,
        };
      };
      const shadow = (id: string): HTMLElement =>
        (document.getElementById(id) as HTMLElement).shadowRoot?.firstElementChild as HTMLElement;
      return {
        filled: { factory: measure(filled.element), element: measure(shadow("pf")) },
        outlined: { factory: measure(outlined.element), element: measure(shadow("po")) },
      };
    });
    assert.deepEqual(parity.filled.element, parity.filled.factory);
    assert.deepEqual(parity.outlined.element, parity.outlined.factory);
    check("text field: renders as the factory does with the global stylesheet, filled and outlined");

    // <m-navigation-bar> renders as the factory does with the global
    // stylesheet, and a click on a destination dispatches change once with its value
    const navBar = await page.evaluate(async (icon) => {
      const w = window as unknown as Win & { mtrl: { createNavigationBar: (c: object) => { element: HTMLElement; destroy: () => void } } };
      const host = document.getElementById("factory") as HTMLElement;
      host.innerHTML = `<div style="width:400px"><m-navigation-bar id="nb" value="home" aria-label="Main">
        <m-navigation-bar-item value="home" icon='${icon}' badge="3">Home</m-navigation-bar-item>
        <m-navigation-bar-item value="search" icon='${icon}'>Search</m-navigation-bar-item>
        <m-navigation-bar-item value="library" icon='${icon}' href="#library">Library</m-navigation-bar-item>
      </m-navigation-bar></div><div id="nbf" style="width:400px"></div>`;
      const factory = w.mtrl.createNavigationBar({ ariaLabel: "Main", items: [
        { id: "home", label: "Home", icon, badge: "3", active: true },
        { id: "search", label: "Search", icon },
        { id: "library", label: "Library", icon, href: "#library" },
      ] });
      (document.getElementById("nbf") as HTMLElement).append(factory.element);
      await new Promise((r) => setTimeout(r, 400));
      const measure = (root: HTMLElement) => {
        const r = root.getBoundingClientRect();
        return {
          landmark: [root.tagName, root.getAttribute("aria-label")],
          height: Math.round(r.height),
          items: [...root.querySelectorAll<HTMLElement>(".mtrl-navigation-bar__item")].map((item) => {
            const indicator = item.querySelector(".mtrl-navigation-bar__indicator")!.getBoundingClientRect();
            const label = item.querySelector(".mtrl-navigation-bar__label") as HTMLElement;
            return {
              tag: item.tagName, current: item.getAttribute("aria-current"), name: item.getAttribute("aria-label"),
              x: Math.round(item.getBoundingClientRect().left - r.left), indicator: [Math.round(indicator.width), Math.round(indicator.height)],
              label: [getComputedStyle(label).color, getComputedStyle(label).font],
            };
          }),
        };
      };
      const element = document.getElementById("nb") as HTMLElement;
      const inShadow = element.shadowRoot?.querySelector(".mtrl-navigation-bar") as HTMLElement;
      const result = { element: measure(inShadow), factory: measure(factory.element), changes: [] as string[] };
      element.addEventListener("change", (event) => result.changes.push((event as CustomEvent).detail.value));
      (inShadow.querySelector('[data-id="search"]') as HTMLElement).click();
      result.changes.push(`value:${(element as HTMLElement & { value: string }).value}`);
      factory.destroy();
      host.innerHTML = "";
      return result;
    }, ICON);
    assert.deepEqual(navBar.element, navBar.factory, "the element renders as the factory");
    assert.deepEqual(navBar.changes, ["search", "value:search"]);
    check("navigation bar: renders as the factory does with the global stylesheet; a click dispatches change with the value");

    // Inside the shadow root too, a resting label is all the
    // input area shows — no placeholder (even disabled), no prefix or suffix —
    // and the affixes appear once the label floats.
    const resting = await page.evaluate(async () => {
      const host = document.getElementById("factory") as HTMLElement;
      const attrs = 'label="Name" placeholder="Enter your name" prefix-text="$" suffix-text="USD" supporting-text="Help"';
      host.innerHTML = ["filled", "outlined"].flatMap((variant) => [
        `<m-text-field id="r-${variant}" variant="${variant}" ${attrs}></m-text-field>`,
        `<m-text-field id="d-${variant}" variant="${variant}" ${attrs} disabled></m-text-field>`,
        `<m-text-field id="v-${variant}" variant="${variant}" ${attrs} value="12"></m-text-field>`,
      ]).join("");
      await new Promise((r) => setTimeout(r, 300));
      const read = (id: string) => {
        const root = (document.getElementById(id) as HTMLElement).shadowRoot?.firstElementChild as HTMLElement;
        const input = root.querySelector("input") as HTMLInputElement;
        const opacity = (part: string) => Number(getComputedStyle(root.querySelector(`[class*="text-field__${part}"]`) as HTMLElement).opacity);
        return { placeholder: getComputedStyle(input, "::placeholder").webkitTextFillColor, prefix: opacity("prefix"), suffix: opacity("suffix") };
      };
      const ids = ["filled", "outlined"].flatMap((v) => [`r-${v}`, `d-${v}`, `v-${v}`]);
      const result = Object.fromEntries(ids.map((id) => [id, read(id)]));
      host.innerHTML = "";
      return result;
    });
    for (const variant of ["filled", "outlined"]) {
      for (const id of [`r-${variant}`, `d-${variant}`]) {
        assert.equal(resting[id]!.placeholder, "rgba(0, 0, 0, 0)", `${id}: the placeholder shows under the resting label`);
        assert.deepEqual([resting[id]!.prefix, resting[id]!.suffix], [0, 0], `${id}: the affixes show beside the resting label`);
      }
      assert.deepEqual([resting[`v-${variant}`]!.prefix, resting[`v-${variant}`]!.suffix], [1, 1], `v-${variant}: the floated label's affixes are hidden`);
    }
    check("text field: a resting label shows alone, enabled or disabled; the prefix and suffix appear as it floats");

    // The layout against the M3 measurements, inside the shadow root
    await checkTextFieldLayout(page, "element");
    check("text field: the layout at the M3 measurements, 112 fields, in both directions");
    await checkTextFieldReducedMotion(page, "element", null);
    check("text field: the filled indicator's fade stops with reduced motion");
    if (webkitBrowser) {
      console.log("  skip text field native search cancel button in WebKit (reading its user-agent shadow root requires CDP)");
    } else {
      await checkTextFieldSearchCancel(page, "element");
      check("text field: a search field's own trailing icon hides the browser's clear button");
    }

    // The select's menu in the top layer, inside the shadow root: its width, its
    // selected option's mark in both directions, and its colours
    await checkSelectMenu(page, "element");
    await checkSelectWidth(page, "element");
    check("select: the menu is its field's width, the selected mark at the item's end in both directions, the selected option on secondary-container");

    // The required attribute moves the input's required and the label's asterisk together
    const required = await page.evaluate(() => {
      const host = document.getElementById("factory") as HTMLElement;
      host.innerHTML = '<m-text-field id="rq" label="Email"></m-text-field>';
      const element = document.getElementById("rq") as HTMLElement;
      const read = () => {
        const root = element.shadowRoot?.firstElementChild as HTMLElement;
        return [root.querySelector("input")!.required, !!root.querySelector('label [class*="text-field__required"]')];
      };
      const states = [read()];
      element.setAttribute("required", "");
      states.push(read());
      element.removeAttribute("required");
      states.push(read());
      host.innerHTML = "";
      return states;
    });
    assert.deepEqual(required, [[false, false], [true, true], [false, false]]);
    check("text field: required toggles the input's required and the label's asterisk");

    // #234: the outline leaves a notch for the floated label. The label used
    // to be painted with a background copied from the nearest ancestor, which
    // found document.body from inside a shadow root and covered any surface
    // that is not one flat colour.
    await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createTextField: (c: object) => { element: HTMLElement } } };
      const host = document.getElementById("factory") as HTMLElement;
      host.innerHTML = `<div style="background: rgb(200, 230, 255); padding: 24px; display: grid; gap: 24px; width: 320px">
        <m-text-field id="na" variant="outlined" label="Element label" value="Ada"></m-text-field>
        <div id="nb"></div>
        <m-text-field id="nc" variant="outlined" label="Empty"></m-text-field>
        <div dir="rtl"><m-text-field id="nd" variant="outlined" label="Right to left" value="Ada"></m-text-field></div>
      </div>`;
      const factory = w.mtrl.createTextField({ variant: "outlined", label: "Factory label", value: "Ada" });
      (document.getElementById("nb") as HTMLElement).append(factory.element);
    });
    // placement, the label's float and the border-colour transition
    await settle(page);
    type Box = { left: number; right: number; top: number; bottom: number; width: number };
    const notches = await page.evaluate(() => {
      // A missing segment measures as nothing, so the label is judged first
      const box = (el: Element | null): Box => {
        const { left, right, top, bottom, width } = el?.getBoundingClientRect() ?? new DOMRect();
        return { left, right, top, bottom, width };
      };
      const measure = (root: HTMLElement) => {
        const label = root.querySelector("label") as HTMLElement;
        const part = (name: string): HTMLElement | null => root.querySelector(`[class*="text-field__outline-${name}"]`);
        const color = (el: HTMLElement | null, side: "Top" | "Bottom"): string =>
          el ? getComputedStyle(el)[`border${side}Color`] : "missing";
        const notch = part("notch");
        return {
          root: box(root), label: box(label), notch: box(notch),
          labelBackground: getComputedStyle(label).backgroundColor,
          notchTop: color(notch, "Top"),
          notchBottom: color(notch, "Bottom"),
          leadingTop: color(part("leading"), "Top"),
          trailingTop: color(part("trailing"), "Top"),
        };
      };
      const shadow = (id: string): HTMLElement =>
        (document.getElementById(id) as HTMLElement).shadowRoot?.firstElementChild as HTMLElement;
      const light = (document.getElementById("nb") as HTMLElement).firstElementChild as HTMLElement;
      return { element: measure(shadow("na")), factory: measure(light), empty: measure(shadow("nc")), rtl: measure(shadow("nd")) };
    });
    // Pixels on the top edge: the Expressive outlined field draws one
    // continuous ring, so the top edge is drawn across the label's span, and
    // the label floats inside over the transparent container: the card shows
    // through beside it.
    const png = (await page.screenshot()).toString("base64");
    const edge = (n: typeof notches.element, x: number): [number, number] => [x, Math.round(n.root.top)];
    const points = [
      edge(notches.element, notches.element.label.left - 2), edge(notches.element, notches.element.root.right - 30),
      edge(notches.factory, notches.factory.label.left - 2), edge(notches.factory, notches.factory.root.right - 30),
      edge(notches.rtl, notches.rtl.label.right + 2), edge(notches.rtl, notches.rtl.root.left + 30),
      edge(notches.empty, notches.empty.label.left),
      [Math.round(notches.element.label.right + 8), Math.round(notches.element.root.top + 12)],
    ];
    const pixels = await page.evaluate(async ({ png, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d") as CanvasRenderingContext2D;
      context.drawImage(image, 0, 0);
      return points.map(([x, y]) => Array.from(context.getImageData(Math.floor(x), Math.floor(y), 1, 1).data.slice(0, 3)).join(","));
    }, { png, points });
    const CARD = "200,230,255";
    const TRANSPARENT = "rgba(0, 0, 0, 0)";
    for (const [name, n] of [["element", notches.element], ["factory", notches.factory], ["rtl", notches.rtl]] as const) {
      assert.equal(n.labelBackground, TRANSPARENT, `${name}: nothing is painted behind the label`);
      assert.notEqual(n.notchTop, TRANSPARENT, `${name}: the continuous top edge is drawn`);
      assert.notEqual(n.notchBottom, TRANSPARENT, `${name}: the bottom edge is drawn`);
      // Expressive draws the ring on the notch segment, inset 0 over the field.
      assert(Math.abs(n.notch.left - n.root.left) < 1 && Math.abs(n.notch.right - n.root.right) < 1, `${name}: the ring spans the field`);
      assert(n.label.top > n.root.top && n.label.bottom < n.root.bottom, `${name}: the label floats inside the container`);
    }
    // M3 Expressive: the label sits 16dp in, inside the container
    assert(Math.abs(notches.element.label.left - notches.element.root.left - 16) < 1, "the label starts 16dp in");
    assert(notches.rtl.label.left > notches.rtl.root.left + notches.rtl.root.width / 2, "rtl: the label is on the right");
    assert(Math.abs(notches.rtl.root.right - notches.rtl.label.right - 16) < 1, "rtl: the label ends 16dp in from the right");
    assert.notEqual(notches.empty.notchTop, TRANSPARENT, "empty and unfocused: the top edge is drawn");
    assert.equal(notches.empty.notchTop, notches.empty.trailingTop, "empty and unfocused: the top edge is one colour");
    assert(pixels.slice(0, 6).every((p) => p !== CARD), `top-edge pixels are drawn across the label ${pixels}`);
    assert.notEqual(pixels[6], CARD, "empty and unfocused: the top edge is drawn where the label rests");
    assert.equal(pixels[7], CARD, `the transparent container shows the card beside the inside label (${pixels[7]})`);
    check("text field: outlined draws a continuous ring with the label inside on a coloured card, in shadow DOM, light DOM and rtl");

    const focusNotch = await page.evaluate(async () => {
      const c = document.getElementById("nc") as HTMLElement;
      const root = c.shadowRoot?.firstElementChild as HTMLElement;
      const notch = root.querySelector('[class*="text-field__outline-notch"]') as HTMLElement;
      const label = root.querySelector("label") as HTMLElement;
      c.focus();
      await new Promise((r) => setTimeout(r, 400));
      const focused = { top: getComputedStyle(notch).borderTopColor, width: notch.getBoundingClientRect().width, label: label.getBoundingClientRect().width };
      c.blur();
      await new Promise((r) => setTimeout(r, 400));
      return { focused, blurred: getComputedStyle(notch).borderTopColor };
    });
    assert.notEqual(focusNotch.focused.top, TRANSPARENT, "focus keeps the continuous ring drawn");
    assert.equal(focusNotch.focused.top, focusNotch.blurred, "focus keeps the outline-variant ring colour");
    assert(focusNotch.focused.width >= focusNotch.focused.label, "the ring spans the focused label");
    assert.notEqual(focusNotch.blurred, TRANSPARENT, "blur on an empty field draws the rest ring");
    await page.evaluate(() => ((document.getElementById("factory") as HTMLElement).innerHTML = ""));
    check("text field: focus keeps the continuous outline-variant ring of an empty outlined field and blur keeps it");

    // Forced colours repaints a declared-`transparent` border in the
    // line's own colour, so with the notch open the top line was drawn through
    // the floated label. In the mode the floated label must be clear of the
    // line, and the outline must still be drawn: the leading and trailing
    // segments' top borders and every segment's bottom read computed, because
    // the input's own forced border paints the same rows the top and bottom
    // edges do and cannot stand in for them. The floated label is held from a
    // value, from the input's own state (a value set with no event, which the
    // script has not seen), and in the focused, error, disabled, required and
    // multiline states. Its own context, forced colours being one.
    const forcedContext = await browser.browser()!.newContext({ forcedColors: "active", deviceScaleFactor: 1, viewport: { width: 900, height: 1200 } });
    const forcedPage = await forcedContext.newPage();
    await forcedPage.goto(`http://127.0.0.1:${server.port}`);
    await forcedPage.waitForFunction(() => (window as unknown as Win).ready === true);
    const forcedFields = await forcedPage.evaluate(async () => {
      const w = window as unknown as Win & { mtrl: { createTextField: (c: object) => { element: HTMLElement; input: HTMLInputElement } } };
      const host = document.getElementById("host") as HTMLElement;
      const attrs = 'variant="outlined" label="Label" value="Ada" style="width:280px"';
      host.innerHTML = `<div style="padding:24px;display:grid;gap:24px;width:280px;box-sizing:content-box">
          <div id="fc-fl"></div>
          <m-text-field id="fc-el" ${attrs}></m-text-field>
        </div>
        <div dir="rtl" style="padding:24px;display:grid;gap:24px;width:280px;box-sizing:content-box">
          <div id="fc-fr"></div>
          <m-text-field id="fc-er" ${attrs}></m-text-field>
        </div>
        <div id="fc-states" style="padding:24px;display:grid;gap:24px;width:280px;box-sizing:content-box"></div>`;
      for (const id of ["fc-fl", "fc-fr"]) {
        const factory = w.mtrl.createTextField({ variant: "outlined", label: "Label", value: "Ada" });
        factory.element.style.width = "280px";
        (document.getElementById(id) as HTMLElement).append(factory.element);
      }
      // The floated label from the input's own state, and each outlined state
      // the mode must keep clear: focused (the 2px line), error, disabled,
      // required (the asterisk) and multiline.
      const stateBox = document.getElementById("fc-states") as HTMLElement;
      const stateField = (id: string, config: object) => {
        const field = w.mtrl.createTextField({ variant: "outlined", label: "Label", ...config });
        field.element.id = id;
        field.element.style.width = "280px";
        stateBox.append(field.element);
        return field;
      };
      const noEvent = stateField("fc-nv", {});
      const focused = stateField("fc-foc", {});
      stateField("fc-err", { error: true, value: "Ada" });
      stateField("fc-dis", { disabled: true, value: "Ada" });
      stateField("fc-req", { required: true, value: "Ada" });
      stateField("fc-ml", { type: "multiline", value: "Ada" });
      // placement.ts, the labels' float and the border transitions
      await new Promise((r) => setTimeout(r, 600));
      // A value with no event floats the label and opens the notch through the
      // input's own state: the script's --notched is never set, so the
      // stylesheet's fallback selector is what must leave the label clear in
      // the mode. Focus follows placement for the same reason: the class the
      // script reads arrives with the browser's focus.
      noEvent.input.value = "Ada";
      focused.input.focus({ preventScroll: true });
      await new Promise((r) => setTimeout(r, 400));
      const box = (el: Element): { left: number; right: number; top: number; bottom: number } => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return { left, right, top, bottom };
      };
      const edge = (el: HTMLElement): { top: string; topWidth: number; bottom: string; bottomWidth: number } => {
        const style = getComputedStyle(el);
        return {
          top: style.borderTopStyle,
          topWidth: parseFloat(style.borderTopWidth),
          bottom: style.borderBottomStyle,
          bottomWidth: parseFloat(style.borderBottomWidth),
        };
      };
      const measure = (id: string) => {
        const field = document.getElementById(id) as HTMLElement;
        const root = (field.shadowRoot?.firstElementChild as HTMLElement | null) ?? field;
        const label = root.querySelector("label") as HTMLElement;
        const segment = (part: string): HTMLElement => root.querySelector(`[class*="text-field__outline-${part}"]`) as HTMLElement;
        return {
          root: box(root),
          label: box(label),
          line: getComputedStyle(segment("leading")).borderTopColor,
          edges: {
            leading: edge(segment("leading")),
            notch: edge(segment("notch")),
            trailing: edge(segment("trailing")),
          },
        };
      };
      return {
        "factory ltr": measure("fc-fl"),
        "factory rtl": measure("fc-fr"),
        "element ltr": measure("fc-el"),
        "element rtl": measure("fc-er"),
        "value with no event": measure("fc-nv"),
        focused: measure("fc-foc"),
        error: measure("fc-err"),
        disabled: measure("fc-dis"),
        required: measure("fc-req"),
        multiline: measure("fc-ml"),
      };
    });
    const forcedPng = (await forcedPage.screenshot()).toString("base64");
    const forced = await forcedPage.evaluate(async ({ png, fields }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d") as CanvasRenderingContext2D;
      context.drawImage(image, 0, 0);
      const px = (x: number, y: number): number[] =>
        Array.from(context.getImageData(Math.floor(x), Math.floor(y), 1, 1).data.slice(0, 3));
      const drawn = (style: string, width: number): boolean => style !== "none" && width >= 1;
      // Match the painted border, including fractional CSS alpha over the
      // surrounding background. Engines can serialize that colour as color(srgb …).
      const swatch = document.createElement("canvas");
      swatch.width = swatch.height = 1;
      const paint = swatch.getContext("2d")!;
      const composite = (colour: string, background: number[]): number[] => {
        paint.fillStyle = `rgb(${background.join(",")})`;
        paint.fillRect(0, 0, 1, 1);
        paint.fillStyle = colour;
        paint.fillRect(0, 0, 1, 1);
        return Array.from(paint.getImageData(0, 0, 1, 1).data.slice(0, 3));
      };
      const near = (pixel: number[], expected: number[]): boolean =>
        pixel.every((value, index) => Math.abs(value - expected[index]!) <= 16);
      return Object.entries(fields).map(([name, field]) => {
        const { left, right, top, bottom } = field.root;
        const row = Math.round(top);
        const middle = Math.round((top + bottom) / 2);
        const topColour = composite(field.line, px(left - 1, row));
        const leftColour = composite(field.line, px(left - 1, middle));
        const rightColour = composite(field.line, px(right, middle));
        let run = 0;
        let longest = 0;
        for (let x = Math.ceil(field.label.left); x <= Math.floor(field.label.right); x++) {
          run = near(px(x, row), topColour) ? run + 1 : 0;
          longest = Math.max(longest, run);
        }
        return {
          name,
          line: field.line,
          inside: field.label.top > field.root.top && field.label.bottom < field.root.bottom,
          longest,
          width: Math.floor(field.label.right) - Math.ceil(field.label.left) + 1,
          drawn: {
            "the left edge": near(px(left, middle), leftColour),
            "the right edge": near(px(right - 1, middle), rightColour),
            "the bottom edge": drawn(field.edges.notch.bottom, field.edges.notch.bottomWidth),
          },
        };
      });
    }, { png: forcedPng, fields: forcedFields });
    const forcedFailures: string[] = [];
    for (const field of forced) {
      const edges = Object.entries(field.drawn);
      const missing = edges.filter(([, isDrawn]) => !isDrawn).map(([edge]) => edge);
      console.log(`  forced colours ${field.name}: the top edge runs ${field.longest}px of ${field.width}px across the inside label; ${edges.length - missing.length}/${edges.length} edges drawn`);
      if (!field.inside) forcedFailures.push(`${field.name}: the label is not inside the container`);
      if (field.longest < field.width - 2) forcedFailures.push(`${field.name}: the continuous top edge is not drawn across the label (${field.longest}px of ${field.width}px in ${field.line})`);
      if (missing.length > 0) forcedFailures.push(`${field.name}: the outline is not drawn on ${missing.join(", ")}`);
    }
    for (const line of forcedFailures) console.log(`  FAIL ${line}`);
    assert.deepEqual(forcedFailures, [], "forced colours: the continuous ring is drawn above the inside label");
    await forcedContext.close();
    // :autofill and :-webkit-autofill cannot be produced from a page: the
    // browser fills a field, not a script (Playwright does not autofill). The
    // two selectors are asserted on the compiled sheets instead: in the mode,
    // each opens the notch with no top edge. `border-top-style:none` on the
    // input-state selectors exists only inside the media query, so the exact
    // rule is what is looked for — factory sheet and element sheet alike.
    // Expressive keeps the continuous ring's top edge painted in the mode;
    // the 3.16 opt-in opens the legacy notch through the same custom property.
    const forcedOpen = "border-top-style:var(--mtrl-text-field-outline-open-style, solid)";
    for (const file of ["dist/styles.css", "dist/elements/css/text-field.css"]) {
      const sheet = await Bun.file(file).text();
      assert(sheet.includes(forcedOpen), `forced colours: ${file} keeps the ring top edge solid by default`);
    }
    check("text field: in forced colours the continuous ring is drawn above the inside label");

    // A [dir='rtl'] ancestor outside a shadow root is invisible to the
    // stylesheet inside it, so the mirroring must follow the --rtl class
    // placement.ts sets from the computed direction. Four fields under
    // <div dir="rtl"> — filled and outlined, each a factory in the light DOM
    // and an <m-text-field> — each with a label, a value and both icons, and a
    // filled element carrying a prefix and a suffix besides, and one with a
    // leading icon and a prefix. Each of those two has a twin without the
    // ancestor, as the mirror to swap with.
    const mirror = await page.evaluate(async (icon) => {
      const w = window as unknown as Win & { mtrl: { createTextField: (c: object) => { element: HTMLElement } } };
      const host = document.getElementById("factory") as HTMLElement;
      const attrs = `label="Right to left" value="Ada" leading-icon='${icon}' trailing-icon='${icon}'`;
      host.innerHTML = `<div dir="rtl" style="display:grid;gap:24px;width:320px">
        <div id="m-filled-factory"></div>
        <div id="m-outlined-factory"></div>
        <m-text-field id="m-filled-element" variant="filled" ${attrs}></m-text-field>
        <m-text-field id="m-outlined-element" variant="outlined" ${attrs}></m-text-field>
        <m-text-field id="m-affix-element" variant="filled" label="Amount" value="12" prefix-text="$" suffix-text="USD"></m-text-field>
        <m-text-field id="m-icon-prefix-element" variant="filled" label="Amount" value="12" prefix-text="$" leading-icon='${icon}'></m-text-field>
      </div>
      <div style="display:grid;gap:24px;width:320px">
        <m-text-field id="m-affix-twin" variant="filled" label="Amount" value="12" prefix-text="$" suffix-text="USD"></m-text-field>
        <m-text-field id="m-icon-prefix-twin" variant="filled" label="Amount" value="12" prefix-text="$" leading-icon='${icon}'></m-text-field>
      </div>`;
      (document.getElementById("m-filled-factory") as HTMLElement).append(
        w.mtrl.createTextField({ variant: "filled", label: "Right to left", value: "Ada", leadingIcon: icon, trailingIcon: icon }).element,
      );
      (document.getElementById("m-outlined-factory") as HTMLElement).append(
        w.mtrl.createTextField({ variant: "outlined", label: "Right to left", value: "Ada", leadingIcon: icon, trailingIcon: icon }).element,
      );
      // placement, the class toggle and the label's transition
      await new Promise((r) => setTimeout(r, 500));
      const round = (n: number): number => Math.round(n * 100) / 100;
      const box = (el: Element | null): { left: number; right: number; width: number } => {
        const { left, right, width } = el?.getBoundingClientRect() ?? new DOMRect();
        return { left: round(left), right: round(right), width: round(width) };
      };
      const measure = (id: string) => {
        const wrapper = document.getElementById(id) as HTMLElement;
        const root = (wrapper.shadowRoot?.firstElementChild as HTMLElement | null) ?? (wrapper.firstElementChild as HTMLElement);
        const part = (name: string): HTMLElement | null => root.querySelector(`[class*="text-field__${name}"]`);
        const input = root.querySelector("input") as HTMLInputElement;
        const style = getComputedStyle(input);
        return {
          field: box(root), label: box(root.querySelector("label")),
          leading: box(part("leading-icon")), trailing: box(part("trailing-icon")),
          prefix: box(part("prefix")), suffix: box(part("suffix")),
          fieldDirection: getComputedStyle(root).direction,
          inputDirection: style.direction,
          inputDir: input.getAttribute("dir"),
          paddingLeft: round(parseFloat(style.paddingLeft)), paddingRight: round(parseFloat(style.paddingRight)),
        };
      };
      return {
        "filled factory": measure("m-filled-factory"), "outlined factory": measure("m-outlined-factory"),
        "filled element": measure("m-filled-element"), "outlined element": measure("m-outlined-element"),
        "filled element, prefix and suffix": measure("m-affix-element"), affixTwin: measure("m-affix-twin"),
        "filled element, leading icon and prefix": measure("m-icon-prefix-element"), iconPrefixTwin: measure("m-icon-prefix-twin"),
      };
    }, ICON);
    type Measured = (typeof mirror)[keyof typeof mirror];
    const line = (name: string, m: Measured): string =>
      `${name}: label [${m.label.left}, ${m.label.right}], leading [${m.leading.left}, ${m.leading.right}], ` +
      `trailing [${m.trailing.left}, ${m.trailing.right}], field ${m.fieldDirection}, input ${m.inputDirection}, padding ${m.paddingLeft}/${m.paddingRight}` +
      (m.prefix.width ? `, prefix [${m.prefix.left}, ${m.prefix.right}]` : "") + (m.suffix.width ? `, suffix [${m.suffix.left}, ${m.suffix.right}]` : "");
    const rtlFailures: string[] = [];
    const mirrorFailure = (name: string, m: Measured, withIcons: boolean): void => {
      const middle = m.field.left + m.field.width / 2;
      const inside = (edge: number, ref: number): boolean => Math.abs(edge - ref) <= 1.5;
      if (!(m.label.left > middle))
        rtlFailures.push(`${name}: the label's left edge ${m.label.left} is not in the right half (past ${middle})`);
      if (withIcons) {
        if (m.leading.left <= middle || !inside(m.leading.right, m.field.right - 12))
          rtlFailures.push(`${name}: the leading icon [${m.leading.left}, ${m.leading.right}] is not at the right edge (12 from ${m.field.right})`);
        if (m.trailing.right >= middle || !inside(m.trailing.left, m.field.left + 12))
          rtlFailures.push(`${name}: the trailing icon [${m.trailing.left}, ${m.trailing.right}] is not at the left edge (12 from ${m.field.left})`);
      }
      if (m.fieldDirection !== "rtl") rtlFailures.push(`${name}: the field's computed direction is ${m.fieldDirection}`);
      if (m.inputDir !== "auto") rtlFailures.push(`${name}: the input's dir attribute is ${m.inputDir}`);
      if (withIcons && m.inputDirection !== "ltr")
        rtlFailures.push(`${name}: the input's Latin value renders ${m.inputDirection}`);
    };
    for (const [name, m, withIcons] of [
      ["filled factory", mirror["filled factory"], true],
      ["outlined factory", mirror["outlined factory"], true],
      ["filled element", mirror["filled element"], true],
      ["outlined element", mirror["outlined element"], true],
      ["filled element, prefix and suffix", mirror["filled element, prefix and suffix"], false],
      ["filled element, leading icon and prefix", mirror["filled element, leading icon and prefix"], false],
    ] as const) {
      console.log(`  rtl ${line(name, m)}`);
      mirrorFailure(name, m, withIcons);
      // Both icons inset the text by 52 on their sides (12dp, the 24dp icon,
      // 16dp): mirrored, the pair is still 52/52.
      if (withIcons && (m.paddingLeft !== 52 || m.paddingRight !== 52))
        rtlFailures.push(`${name}: the input's padding ${m.paddingLeft}/${m.paddingRight} is not the icons' 52/52`);
    }
    const affix = mirror["filled element, prefix and suffix"];
    if (affix.prefix.left <= affix.field.left + affix.field.width / 2 || !(Math.abs(affix.field.right - affix.prefix.right - 16) <= 1.5))
      rtlFailures.push(`filled element, prefix and suffix: the prefix [${affix.prefix.left}, ${affix.prefix.right}] is not at the right edge`);
    if (affix.suffix.right >= affix.field.left + affix.field.width / 2 || !(Math.abs(affix.suffix.left - affix.field.left - 16) <= 1.5))
      rtlFailures.push(`filled element, prefix and suffix: the suffix [${affix.suffix.left}, ${affix.suffix.right}] is not at the left edge`);
    if (Math.abs(affix.paddingRight - mirror.affixTwin.paddingLeft) > 0.5 || Math.abs(affix.paddingLeft - mirror.affixTwin.paddingRight) > 0.5)
      rtlFailures.push(`filled element, prefix and suffix: the input's padding ${affix.paddingLeft}/${affix.paddingRight} is not the twin's ${mirror.affixTwin.paddingRight}/${mirror.affixTwin.paddingLeft} swapped`);
    // The icon, the prefix, then the text, from the right: the prefix 52dp
    // in, and the input's padding the left-to-right twin's, swapped
    const iconPrefix = mirror["filled element, leading icon and prefix"];
    if (Math.abs(iconPrefix.field.right - iconPrefix.leading.right - 12) > 0.5)
      rtlFailures.push(`filled element, leading icon and prefix: the leading icon [${iconPrefix.leading.left}, ${iconPrefix.leading.right}] is not 12 from the right edge`);
    if (Math.abs(iconPrefix.field.right - iconPrefix.prefix.right - 52) > 0.5)
      rtlFailures.push(`filled element, leading icon and prefix: the prefix [${iconPrefix.prefix.left}, ${iconPrefix.prefix.right}] is not 52 from the right edge`);
    if (Math.abs(iconPrefix.paddingRight - mirror.iconPrefixTwin.paddingLeft) > 0.5 || Math.abs(iconPrefix.paddingLeft - mirror.iconPrefixTwin.paddingRight) > 0.5)
      rtlFailures.push(`filled element, leading icon and prefix: the input's padding ${iconPrefix.paddingLeft}/${iconPrefix.paddingRight} is not the twin's ${mirror.iconPrefixTwin.paddingRight}/${mirror.iconPrefixTwin.paddingLeft} swapped`);
    assert.deepEqual(rtlFailures, [], rtlFailures.join("\n"));
    await page.evaluate(() => ((document.getElementById("factory") as HTMLElement).innerHTML = ""));
    check("text field: mirrors under dir=rtl in the light DOM and across the shadow boundary, filled and outlined");

    const layout = await page.evaluate(() => {
      const host = document.getElementById("factory") as HTMLElement;
      host.innerHTML = `<m-text-field id="w" label="Wide" style="width:400px"></m-text-field>`;
      const w = document.getElementById("w") as HTMLElement;
      const inline = getComputedStyle(w).display;
      const width = (w.shadowRoot?.firstElementChild as HTMLElement).getBoundingClientRect().width;
      w.focus();
      const focused = w.shadowRoot?.activeElement?.tagName;
      w.blur();
      const blurred = w.shadowRoot?.activeElement ?? null;
      host.innerHTML = "";
      return { inline, width, focused, blurred };
    });
    assert.deepEqual(layout, { inline: "inline-block", width: 400, focused: "INPUT", blurred: null });
    check("text field: an inline-block host whose width the field fills; focus() and blur() reach the input");

    // [#60] `hidden` on an icon part must hide it. The parts' own
    // `display: flex` is an author rule, so it beats the user agent's
    // `[hidden] { display: none }` and the icon stays displayed — a hidden
    // interactive icon keeps its 40px box. The padding the icon's presence
    // reserved stays: M3 has no hidden-icon state ("Left/right padding with
    // icons 12dp", "Padding between icons and text 16dp"), and Compose's icon
    // slot keeps its room whatever it draws. Factory and element, both icons
    // and an interactive trailing one; the no-icon field is the reference.
    const iconHidden = await page.evaluate(async (icon) => {
      const w = window as unknown as Win & { mtrl: { createTextField: (c: object) => { element: HTMLElement } } };
      const host = document.getElementById("factory") as HTMLElement;
      host.innerHTML = `<m-text-field id="h-both" variant="filled" label="Both" value="Ada" leading-icon='${icon}' trailing-icon='${icon}'></m-text-field>
        <m-text-field id="h-none" variant="filled" label="None" value="Ada"></m-text-field>`;
      const factoryBoth = w.mtrl.createTextField({ variant: "filled", label: "Both", value: "Ada", leadingIcon: icon, trailingIcon: icon });
      const factoryButton = w.mtrl.createTextField({ variant: "filled", label: "Clear", value: "Ada", trailingIcon: icon, trailingIconLabel: "Clear" });
      const factoryNone = w.mtrl.createTextField({ variant: "filled", label: "None", value: "Ada" });
      host.append(factoryBoth.element, factoryButton.element, factoryNone.element);
      await new Promise((r) => setTimeout(r, 50));
      const rootOf = (el: HTMLElement): HTMLElement => (el.shadowRoot?.firstElementChild as HTMLElement | null) ?? el;
      const iconsOf = (root: HTMLElement): HTMLElement[] =>
        ["leading-icon", "trailing-icon"]
          .map((part) => root.querySelector(`[class*="text-field__${part}"]`) as HTMLElement | null)
          .filter((el): el is HTMLElement => el !== null);
      const pads = (root: HTMLElement): number[] => {
        const style = getComputedStyle(root.querySelector("input") as HTMLInputElement);
        return [style.paddingLeft, style.paddingRight].map((p) => Math.round(parseFloat(p) * 100) / 100);
      };
      const fields: Array<[string, HTMLElement]> = [
        ["factory, both icons", factoryBoth.element],
        ["factory, interactive trailing", factoryButton.element],
        ["factory, no icon", factoryNone.element],
        ["element, both icons", document.getElementById("h-both") as HTMLElement],
        ["element, no icon", document.getElementById("h-none") as HTMLElement],
      ];
      const before: Record<string, number[]> = {};
      for (const [name, el] of fields) before[name] = pads(rootOf(el));
      for (const [, el] of fields) for (const el2 of iconsOf(rootOf(el))) el2.hidden = true;
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const after: Record<string, { display: string[]; box: number[][]; padding: number[] }> = {};
      for (const [name, el] of fields) {
        const root = rootOf(el);
        after[name] = {
          display: iconsOf(root).map((el2) => getComputedStyle(el2).display),
          box: iconsOf(root).map((el2) => {
            const r = el2.getBoundingClientRect();
            return [Math.round(r.width * 100) / 100, Math.round(r.height * 100) / 100];
          }),
          padding: pads(root),
        };
      }
      return { before, after };
    }, ICON);
    const hiddenFailures: string[] = [];
    for (const [name, { display, box, padding }] of Object.entries(iconHidden.after)) {
      display.forEach((value, i) => {
        if (value !== "none") hiddenFailures.push(`${name}: hidden icon ${i} computes display: ${value}`);
      });
      box.forEach(([width, height], i) => {
        if (width !== 0 || height !== 0) hiddenFailures.push(`${name}: hidden icon ${i} is ${width}x${height}`);
      });
      const [start, end] = iconHidden.before[name];
      if (padding[0] !== start || padding[1] !== end)
        hiddenFailures.push(`${name}: the input's padding moved ${start}/${end} -> ${padding[0]}/${padding[1]}`);
      console.log(`  hidden icon ${name}: padding ${start}/${end} -> ${padding[0]}/${padding[1]}, ${display.length} icon(s) ${display.join("/")}`);
    }
    assert.deepEqual(hiddenFailures, [], hiddenFailures.join("\n"));
    check("text field: a leading or trailing icon with hidden is not displayed, and the padding it reserved stays (#60)");
  }

  // ---------------------------------------------------------------- tabs
  await fresh(
    page,
    `<m-tabs id="t" value="t2"><m-tab value="t1">Flights</m-tab><m-tab value="t2">Trips</m-tab>
     <m-tab value="t3" badge="3">Hotels</m-tab></m-tabs>`
  );
  {
    assert.equal(await page.getByRole("tab").count(), 3);
    assert.equal(await page.getByRole("tab", { name: "Trips", selected: true }).count(), 1);
    check("tabs: children declare the tabs, value selects one");

    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      document.getElementById("t")?.addEventListener("change", (e) => (w.events as unknown[]).push((e as CustomEvent).detail));
    });
    await page.getByRole("tab", { name: "Flights" }).click();
    let state = await page.evaluate(() => ({
      events: (window as unknown as Win).events,
      value: (document.getElementById("t") as HTMLElement & { value: string }).value,
    }));
    assert.deepEqual(state, { events: [{ value: "t1" }], value: "t1" });
    check("tabs: a click dispatches change with the value");

    state = await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      const t = document.getElementById("t") as HTMLElement & { value: string };
      t.value = "t3";
      return { events: w.events, value: t.value };
    });
    assert.deepEqual(state, { events: [], value: "t3" });
    check("tabs: setting value fires no event");

    await page.evaluate(() => {
      const tab = document.createElement("m-tab");
      tab.setAttribute("value", "t4");
      tab.textContent = "Cars";
      document.getElementById("t")?.append(tab);
    });
    await page.waitForFunction(() => document.getElementById("t")?.shadowRoot?.querySelectorAll('[role="tab"]').length === 4);
    assert.equal(await page.getByRole("tab", { name: /Hotels/, selected: true }).count(), 1);
    check("tabs: a new child tab is added and the selection is kept");
  }

  // ---------------------------------------------------------------- sharing
  await fresh(page, `<section id="a"></section>`);
  {
    const shared = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: Record<string, (o?: object) => string> };
      const make = (): HTMLElement => {
        const el = document.createElement("m-switch");
        el.textContent = "Shared";
        document.getElementById("a")?.append(el);
        return el;
      };
      const a = make();
      // Framework adapters call define() on every mount.
      w.mtrl.defineSwitch();
      w.mtrl.defineSwitch();
      const b = make();
      const sheetsA = a.shadowRoot?.adoptedStyleSheets ?? [];
      const sheetsB = b.shadowRoot?.adoptedStyleSheets ?? [];
      return { count: sheetsA.length, same: sheetsA.length === sheetsB.length && sheetsA.every((sheet, i) => sheet === sheetsB[i]) };
    });
    assert.ok(shared.count > 0);
    assert.equal(shared.same, true, "every instance adopts the same stylesheet objects");
    check("styles: instances share one stylesheet per entry, however often define() runs");
  }

  // ---------------------------------------------------------------- tabs updates
  await fresh(
    page,
    `<m-tabs id="t" value="t1"><m-tab value="t1">Flights</m-tab><m-tab value="t2" badge="3">Trips</m-tab>
     <m-tab value="t3">Hotels</m-tab></m-tabs>`
  );
  {
    await page.getByRole("tab", { name: "Flights", exact: true }).focus();
    const before = await page.evaluate(() => {
      const t = document.getElementById("t") as HTMLElement & { component: unknown };
      (window as unknown as Record<string, unknown>).__tabs = { component: t.component, focused: t.shadowRoot?.activeElement };
      return t.shadowRoot?.activeElement?.textContent?.trim();
    });
    assert.equal(before, "Flights");

    await page.evaluate(() => {
      const tabs = document.querySelectorAll("#t m-tab");
      tabs[1].setAttribute("badge", "4");
      tabs[2].textContent = "Stays";
      tabs[2].setAttribute("disabled", "");
    });
    await settle(page);
    const after = await page.evaluate(() => {
      const t = document.getElementById("t") as HTMLElement & {
        component: { getTabs: () => Array<{ getBadge: () => string }> };
      };
      const kept = (window as unknown as Record<string, { component: unknown; focused: unknown }>).__tabs;
      const buttons = [...(t.shadowRoot?.querySelectorAll('[role="tab"]') ?? [])] as HTMLElement[];
      return {
        sameComponent: t.component === kept.component,
        sameFocus: t.shadowRoot?.activeElement === kept.focused,
        // The label, not the button: the badge now sits in the button, on the label or icon
        labels: buttons.map((b) => (b.querySelector(".mtrl-button__text") ?? b).textContent?.replace(/\s+/g, " ").trim()),
        badges: t.component.getTabs().map((tab) => tab.getBadge()),
        disabled: buttons.map((b) => b.hasAttribute("disabled") || b.getAttribute("aria-disabled") === "true"),
      };
    });
    assert.deepEqual(after.sameComponent, true, "a child update does not rebuild the tabs");
    assert.deepEqual(after.sameFocus, true, "the focused tab keeps focus");
    assert.equal(after.labels[1], "Trips");
    assert.equal(after.badges[1], "4");
    assert.equal(after.labels[2], "Stays");
    assert.deepEqual(after.disabled, [false, false, true]);
    check("tabs: badge, text and disabled changes update in place and keep focus");

    await page.evaluate(() => {
      const tab = document.createElement("m-tab");
      tab.setAttribute("value", "t9");
      tab.textContent = "Cars";
      const t = document.getElementById("t") as HTMLElement;
      t.insertBefore(tab, t.children[1]);
      t.children[3].remove();
    });
    await settle(page);
    const reordered = await page.evaluate(() => {
      const t = document.getElementById("t") as HTMLElement & { value: string };
      const buttons = [...(t.shadowRoot?.querySelectorAll('[role="tab"]') ?? [])] as HTMLElement[];
      return { labels: buttons.map((b) => b.textContent?.replace(/\s*\d+$/, "").trim()), value: t.value };
    });
    assert.deepEqual(reordered, { labels: ["Flights", "Cars", "Trips"], value: "t1" });
    check("tabs: an insertion in the middle and a removal keep order and selection");

    // Frameworks that set a custom element's props as properties (Solid does, always)
    // must reach the attributes <m-tabs> reads.
    const declared = await page.evaluate(async () => {
      const tab = document.createElement("m-tab") as HTMLElement & { value: string; disabled: boolean; badge: string };
      tab.value = "t7";
      tab.badge = "2";
      tab.disabled = true;
      tab.textContent = "Trains";
      document.getElementById("t")?.append(tab);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const t = document.getElementById("t") as HTMLElement & {
        component: { getTabs: () => Array<{ getValue: () => string; getBadge: () => string }> };
      };
      const last = t.component.getTabs().at(-1);
      return { attributes: [tab.getAttribute("value"), tab.getAttribute("badge"), tab.hasAttribute("disabled")], value: last?.getValue(), badge: last?.getBadge() };
    });
    assert.deepEqual(declared, { attributes: ["t7", "2", true], value: "t7", badge: "2" });
    check("tabs: <m-tab> properties write the attributes the tabs read");

    // A framework that renders before the elements are defined (Solid on the client
    // registers them on mount) sets properties on plain, not yet upgraded elements.
    const early = await page.evaluate(async () => {
      const w = window as unknown as { mtrl: { defineTabs: (o?: object) => string } };
      const tabs = document.createElement("late-tabs") as HTMLElement & { value?: string };
      for (const [value, label] of [["first", "First"], ["second", "Second"]]) {
        const tab = document.createElement("late-tab") as HTMLElement & { value?: string };
        tab.value = value;
        tab.textContent = label;
        tabs.append(tab);
      }
      document.getElementById("host")?.append(tabs);
      w.mtrl.defineTabs({ prefix: "late" });
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const upgraded = tabs as HTMLElement & { component: { getTabs: () => Array<{ getValue: () => string }> } };
      return upgraded.component.getTabs().map((tab) => tab.getValue());
    });
    assert.deepEqual(early, ["first", "second"]);
    check("tabs: <m-tab> values set before the elements are defined are kept");
  }

  // ---------------------------------------------------------------- radios
  await fresh(
    page,
    `<form id="f"><m-radios id="g" name="size" value="m" aria-label="Size">
       <m-radio value="s">Small</m-radio><m-radio value="m">Medium</m-radio><m-radio value="l" label="Large"></m-radio>
     </m-radios>
     <fieldset id="fs"><m-radios id="o" name="other"><m-radio value="x">Ex</m-radio><m-radio value="y" disabled>Why</m-radio></m-radios></fieldset>
     </form><section id="factory"></section>`
  );
  {
    type Radios = HTMLElement & { value: string | null; component: unknown };
    const group = page.getByRole("radiogroup", { name: "Size" });
    assert.equal(await group.count(), 1);
    const radios = group.getByRole("radio");
    assert.equal(await radios.count(), 3);
    for (const [name, checked] of [["Small", false], ["Medium", true], ["Large", false]] as const) {
      assert.equal(await group.getByRole("radio", { name, exact: true, checked }).count(), 1, name);
    }
    check("radios: a radiogroup named by aria-label; children declare the radios, value checks one");

    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      document.getElementById("g")?.addEventListener("change", (e) => {
        (w.events as unknown[]).push({ detail: (e as CustomEvent).detail, target: (e.target as Element).id });
      });
    });
    await group.getByText("Small", { exact: true }).click();
    let state = await page.evaluate(() => {
      const w = window as unknown as Win;
      const g = document.getElementById("g") as HTMLElement & { value: string | null };
      const form = new FormData(document.getElementById("f") as HTMLFormElement);
      return { events: w.events, value: g.value, attribute: g.getAttribute("value"), size: form.get("size"), other: form.get("other") };
    });
    assert.deepEqual(state, { events: [{ detail: { value: "s" }, target: "g" }], value: "s", attribute: "m", size: "s", other: null });
    check("radios: a click dispatches one change from the host; the live value moves, the attribute stays");

    // On macOS, WebKit selects a radio on click without moving keyboard focus.
    // https://bugs.webkit.org/show_bug.cgi?id=236725
    if (webkitBrowser) await group.getByRole("radio", { checked: true }).focus();
    await page.keyboard.press("ArrowDown");
    state = await page.evaluate(() => {
      const w = window as unknown as Win;
      const g = document.getElementById("g") as HTMLElement & { value: string | null };
      const form = new FormData(document.getElementById("f") as HTMLFormElement);
      return { events: w.events, value: g.value, attribute: g.getAttribute("value"), size: form.get("size"), other: form.get("other") };
    });
    assert.deepEqual((state.events as unknown[]).at(-1), { detail: { value: "m" }, target: "g" });
    assert.equal(state.size, "m");
    assert.equal(await group.getByRole("radio", { name: "Medium", exact: true, checked: true }).count(), 1);
    check("radios: an arrow key moves the selection in the shadow root and dispatches change");

    await page.keyboard.press(tabKey);
    await page.keyboard.press(`Shift+${tabKey}`);
    const focused = await page.evaluate(() => {
      const g = document.getElementById("g") as HTMLElement;
      return { host: document.activeElement === g, value: (g.shadowRoot?.activeElement as HTMLInputElement | null)?.value };
    });
    assert.deepEqual(focused, { host: true, value: "m" }, "tabbing into the group lands on the checked radio");
    check("radios: the group is one tab stop, landing on the checked radio");

    const silent = await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      const g = document.getElementById("g") as HTMLElement & { value: string | null };
      g.value = "l";
      const after = { value: g.value, size: new FormData(document.getElementById("f") as HTMLFormElement).get("size") };
      g.value = null;
      return {
        events: w.events, after, cleared: g.value, attribute: g.getAttribute("value"),
        size: new FormData(document.getElementById("f") as HTMLFormElement).get("size"),
      };
    });
    assert.deepEqual(silent, { events: [], after: { value: "l", size: "l" }, cleared: null, attribute: "m", size: null });
    check("radios: setting value fires no event and updates the form value; null clears it");

    const reset = await page.evaluate(() => {
      (document.getElementById("f") as HTMLFormElement).reset();
      const value = (id: string): string | null => (document.getElementById(id) as HTMLElement & { value: string | null }).value;
      return { g: value("g"), o: value("o"), size: new FormData(document.getElementById("f") as HTMLFormElement).get("size") };
    });
    assert.deepEqual(reset, { g: "m", o: null, size: "m" });
    check("radios: form.reset() restores the value attribute");

    const validity = await page.evaluate(() => {
      const o = document.getElementById("o") as HTMLElement & { value: string | null };
      o.setAttribute("required", "");
      const form = document.getElementById("f") as HTMLFormElement;
      const invalid = form.checkValidity();
      const missing = (o as HTMLElement & { internals?: ElementInternals }).internals?.validity.valueMissing;
      o.value = "x";
      const valid = form.checkValidity();
      o.value = null;
      o.removeAttribute("required");
      return { invalid, missing, valid, released: form.checkValidity() };
    });
    assert.deepEqual(validity, { invalid: false, missing: true, valid: true, released: true });
    check("radios: required reports a missing value to the form until one is selected");

    const disabled = await page.evaluate(() => {
      const inputs = (id: string): boolean[] =>
        [...((document.getElementById(id) as HTMLElement).shadowRoot?.querySelectorAll("input") ?? [])].map((i) => i.disabled);
      const initial = inputs("o");
      const fieldset = document.getElementById("fs") as HTMLFieldSetElement;
      fieldset.disabled = true;
      const inFieldset = inputs("o");
      fieldset.disabled = false;
      const reenabled = inputs("o");
      const g = document.getElementById("g") as HTMLElement;
      g.setAttribute("disabled", "");
      const group = inputs("g");
      const submitted = new FormData(document.getElementById("f") as HTMLFormElement).get("size");
      g.removeAttribute("disabled");
      return { initial, inFieldset, reenabled, group, submitted, after: inputs("g") };
    });
    assert.deepEqual(disabled, {
      initial: [false, true], inFieldset: [true, true], reenabled: [false, true],
      group: [true, true, true], submitted: null, after: [false, false, false],
    });
    check("radios: a disabled child, the disabled attribute and a disabled fieldset reach the inputs");

    const before = await page.evaluate(() => {
      const g = document.getElementById("g") as Radios;
      (window as unknown as Record<string, unknown>).__radios = g.component;
      g.value = "l";
      const radios = g.querySelectorAll("m-radio");
      radios[0].textContent = "Tiny";
      radios[1].setAttribute("disabled", "");
      const extra = document.createElement("m-radio");
      extra.setAttribute("value", "xl");
      extra.textContent = "Huge";
      g.append(extra);
      radios[2].remove(); // the selected one
      return null;
    });
    assert.equal(before, null);
    await settle(page);
    const updated = await page.evaluate(() => {
      const g = document.getElementById("g") as Radios;
      const inputs = [...(g.shadowRoot?.querySelectorAll("input") ?? [])];
      return {
        same: g.component === (window as unknown as Record<string, unknown>).__radios,
        values: inputs.map((i) => i.value),
        disabled: inputs.map((i) => i.disabled),
        value: g.value,
        size: new FormData(document.getElementById("f") as HTMLFormElement).get("size"),
      };
    });
    assert.deepEqual(updated, { same: true, values: ["s", "m", "xl"], disabled: [false, true, false], value: null, size: null });
    for (const name of ["Tiny", "Medium", "Huge"]) assert.equal(await group.getByRole("radio", { name, exact: true }).count(), 1, name);
    check("radios: children relabelled, disabled, added and removed update the group in place; removing the selection clears the form value");

    const reordered = await page.evaluate(async () => {
      const g = document.getElementById("g") as Radios;
      g.value = "xl";
      g.prepend(g.children[2]);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const inputs = [...(g.shadowRoot?.querySelectorAll("input") ?? [])];
      return {
        rebuilt: g.component !== (window as unknown as Record<string, unknown>).__radios,
        values: inputs.map((i) => i.value), value: g.value, checked: inputs.map((i) => i.checked),
      };
    });
    assert.deepEqual(reordered, { rebuilt: true, values: ["xl", "s", "m"], value: "xl", checked: [true, false, false] });
    check("radios: a reorder rebuilds the group and keeps the selection");

    const declared = await page.evaluate(async () => {
      const g = document.getElementById("g") as Radios & { component: { radios: Array<{ config: { value: string; label: string; disabled?: boolean } }> } };
      const radio = document.createElement("m-radio") as HTMLElement & { value: string; label: string; disabled: boolean };
      radio.value = "xs";
      radio.label = "Extra small";
      radio.disabled = true;
      g.append(radio);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const last = g.component.radios.at(-1)?.config;
      return { attributes: [radio.getAttribute("value"), radio.getAttribute("label"), radio.hasAttribute("disabled")], last: { ...last } };
    });
    assert.deepEqual(declared, { attributes: ["xs", "Extra small", true], last: { value: "xs", label: "Extra small", disabled: true } });
    check("radios: <m-radio> properties write the attributes the group reads");

    const early = await page.evaluate(async () => {
      const w = window as unknown as { mtrl: { defineRadios: (o?: object) => string } };
      const radios = document.createElement("late-radios") as HTMLElement & { value?: string | null };
      for (const [value, label] of [["first", "First"], ["second", "Second"]]) {
        const radio = document.createElement("late-radio") as HTMLElement & { value?: string; label?: string };
        radio.value = value;
        radio.label = label;
        radios.append(radio);
      }
      radios.value = "second";
      document.getElementById("host")?.append(radios);
      w.mtrl.defineRadios({ prefix: "late" });
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const upgraded = radios as HTMLElement & { value: string | null; component: { radios: Array<{ config: { value: string; label: string } }> } };
      return { options: upgraded.component.radios.map((r) => `${r.config.value}:${r.config.label}`), value: upgraded.value };
    });
    assert.deepEqual(early, { options: ["first:First", "second:Second"], value: "second" });
    check("radios: <m-radio> and <m-radios> properties set before the elements are defined are kept");

    const parity = await page.evaluate(async () => {
      const w = window as unknown as Win & { mtrl: { createRadios: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createRadios({
        name: "parity", value: "x", options: [{ value: "x", label: "Ex" }, { value: "y", label: "Why", disabled: true }],
      });
      document.getElementById("factory")?.append(factory.element);
      // Built checked, as the factory is: a selection made afterwards is mid-transition.
      const element = document.createElement("m-radios");
      element.setAttribute("value", "x");
      element.innerHTML = '<m-radio value="x">Ex</m-radio><m-radio value="y" disabled>Why</m-radio>';
      document.getElementById("factory")?.before(element);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const root = element.shadowRoot?.firstElementChild as HTMLElement;
      const measure = (group: HTMLElement): Array<Record<string, string | number>> =>
        [...group.querySelectorAll('[class*="radios__item"]')].map((item) => {
          const circle = item.querySelector('[class*="radios__circle"]') as HTMLElement;
          const text = item.querySelector('[class*="radios__text"]') as HTMLElement;
          // The label, not the item, which stretches to its container's width.
          const box = (item.querySelector("label") as HTMLElement).getBoundingClientRect();
          const c = circle.getBoundingClientRect();
          return {
            w: Math.round(box.width), h: Math.round(box.height), circleW: c.width, circleH: c.height,
            border: getComputedStyle(circle).borderColor,
            dot: getComputedStyle(circle, "::after").backgroundColor,
            textColor: getComputedStyle(text).color, font: getComputedStyle(text).font,
          };
        });
      return { factory: measure(factory.element), element: measure(root) };
    });
    assert.equal(parity.element.length, 2);
    assert.deepEqual(parity.element, parity.factory);
    check("radios: renders as the factory does with the global stylesheet");
  }

  // ---------------------------------------------------------------- button group
  await fresh(
    page,
    `<m-button-group id="al" selection="single" value="b" aria-label="Alignment">
       <m-button-group-item value="a">Left</m-button-group-item>
       <m-button-group-item value="b">Center</m-button-group-item>
       <m-button-group-item value="c" label="Right"></m-button-group-item>
     </m-button-group>
     <m-button-group id="fm" selection="multi" aria-label="Format">
       <m-button-group-item value="bold" selected>Bold</m-button-group-item>
       <m-button-group-item value="italic">Italic</m-button-group-item>
       <m-button-group-item value="under" icon="${ICON}" aria-label="Underline"></m-button-group-item>
     </m-button-group>
     <m-button-group id="ac" aria-label="Actions">
       <m-button-group-item value="copy">Copy</m-button-group-item>
       <m-button-group-item value="paste" disabled>Paste</m-button-group-item>
     </m-button-group>
     <section id="factory"></section>`
  );
  {
    type Group = HTMLElement & { value: string | string[] | null; component: unknown };
    const alignment = page.getByRole("group", { name: "Alignment" });
    assert.equal(await alignment.count(), 1);
    for (const [name, pressed] of [["Left", false], ["Center", true], ["Right", false]] as const) {
      assert.equal(await alignment.getByRole("button", { name, exact: true, pressed }).count(), 1, name);
    }
    const format = page.getByRole("group", { name: "Format" });
    assert.equal(await format.getByRole("button", { name: "Bold", pressed: true }).count(), 1);
    assert.equal(await format.getByRole("button", { name: "Underline", pressed: false }).count(), 1, "an icon item is named by aria-label");
    check("button group: a group named by aria-label; items declare the buttons, value and selected press them");

    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      for (const id of ["al", "fm", "ac"]) {
        for (const type of ["change", "action"]) {
          document.getElementById(id)?.addEventListener(type, (e) => {
            (w.events as unknown[]).push({ type, detail: (e as CustomEvent).detail, target: (e.target as Element).id });
          });
        }
      }
    });
    const events = (): Promise<unknown[]> =>
      page.evaluate(() => {
        const w = window as unknown as Win;
        const list = w.events as unknown[];
        w.events = [];
        return list;
      });
    const live = (id: string): Promise<{ value: unknown; attribute: string | null }> =>
      page.evaluate((id) => {
        const g = document.getElementById(id) as Group;
        return { value: g.value, attribute: g.getAttribute("value") };
      }, id);

    await alignment.getByRole("button", { name: "Left" }).click();
    assert.deepEqual(await events(), [
      { type: "action", detail: { value: "a", index: 0 }, target: "al" },
      { type: "change", detail: { value: "a" }, target: "al" },
    ]);
    assert.deepEqual(await live("al"), { value: "a", attribute: "b" });
    check("button group: a click dispatches action and change from the host; the live value moves, the attribute stays");

    await alignment.getByRole("button", { name: "Right" }).focus();
    await page.keyboard.press("Enter");
    assert.deepEqual(await events(), [
      { type: "action", detail: { value: "c", index: 2 }, target: "al" },
      { type: "change", detail: { value: "c" }, target: "al" },
    ]);
    await page.keyboard.press(`Shift+${tabKey}`);
    await page.keyboard.press("Space");
    assert.deepEqual((await events()).at(-1), { type: "change", detail: { value: "b" }, target: "al" });
    assert.equal(await alignment.getByRole("button", { name: "Center", pressed: true }).count(), 1);
    check("button group: Enter and Space press the focused button in the shadow root");

    await format.getByRole("button", { name: "Italic" }).click();
    assert.deepEqual((await events()).at(-1), { type: "change", detail: { value: ["bold", "italic"] }, target: "fm" });
    assert.deepEqual((await live("fm")).value, ["bold", "italic"]);
    check("button group: a multi group's value is an array");

    await page.getByRole("group", { name: "Actions" }).getByRole("button", { name: "Copy" }).click();
    assert.deepEqual(await events(), [{ type: "action", detail: { value: "copy", index: 0 }, target: "ac" }]);
    assert.equal((await live("ac")).value, null, "a group without selection has no value");
    check("button group: without selection a press dispatches action only");

    const silent = await page.evaluate(() => {
      const al = document.getElementById("al") as Group;
      const fm = document.getElementById("fm") as Group;
      al.value = "a";
      const one = al.value;
      al.value = null;
      fm.value = ["under", "bold"];
      const pressed = [...(fm.shadowRoot?.querySelectorAll("button") ?? [])].map((b) => b.getAttribute("aria-pressed"));
      return { one, cleared: al.value, multi: fm.value, pressed };
    });
    assert.deepEqual(silent, { one: "a", cleared: null, multi: ["bold", "under"], pressed: ["true", "false", "true"] });
    assert.deepEqual(await events(), []);
    check("button group: setting value fires no event; null clears a single group, an array sets a multi one");

    const disabled = await page.evaluate(() => {
      const ac = document.getElementById("ac") as HTMLElement;
      const states = (): boolean[] => [...(ac.shadowRoot?.querySelectorAll("button") ?? [])].map((b) => b.disabled);
      const initial = states();
      ac.setAttribute("disabled", "");
      const group = states();
      ac.removeAttribute("disabled");
      return { initial, group, after: states() };
    });
    assert.deepEqual(disabled, { initial: [false, true], group: [true, true], after: [false, true] });
    await page.getByRole("group", { name: "Actions" }).getByRole("button", { name: "Paste" }).click({ force: true });
    assert.deepEqual(await events(), [], "a disabled button dispatches nothing");
    await page.evaluate(() => document.querySelector('#ac [value="paste"]')?.removeAttribute("disabled"));
    await settle(page);
    const reenabled = await page.evaluate(() => {
      const ac = document.getElementById("ac") as HTMLElement;
      const states = (): boolean[] => [...(ac.shadowRoot?.querySelectorAll("button") ?? [])].map((b) => b.disabled);
      const item = states();
      ac.setAttribute("disabled", "");
      ac.removeAttribute("disabled");
      return { item, group: states() };
    });
    // The factory's enable() would disable Paste again: it was disabled at creation.
    assert.deepEqual(reenabled, { item: [false, false], group: [false, false] });
    check("button group: a disabled item and the disabled attribute reach the buttons, and enabling keeps each item's own state");

    const inPlace = await page.evaluate(async () => {
      const al = document.getElementById("al") as Group;
      (window as unknown as Record<string, unknown>).__group = al.component;
      al.value = "c";
      const items = al.querySelectorAll("m-button-group-item");
      items[0].textContent = "Start";
      items[1].setAttribute("disabled", "");
      items[2].setAttribute("icon", '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>');
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const buttons = [...(al.shadowRoot?.querySelectorAll("button") ?? [])];
      return {
        same: al.component === (window as unknown as Record<string, unknown>).__group,
        disabled: buttons.map((b) => b.disabled),
        icon: !!buttons[2].querySelector("svg"),
        value: al.value,
      };
    });
    assert.deepEqual(inPlace, { same: true, disabled: [false, true, false], icon: true, value: "c" });
    assert.equal(await alignment.getByRole("button", { name: "Start", exact: true }).count(), 1);
    check("button group: items relabelled, disabled and given an icon update the group in place");

    const rebuilt = await page.evaluate(async () => {
      const al = document.getElementById("al") as Group;
      const item = document.createElement("m-button-group-item");
      item.setAttribute("value", "j");
      item.textContent = "Justify";
      al.append(item);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const added = {
        rebuilt: al.component !== (window as unknown as Record<string, unknown>).__group,
        labels: [...(al.shadowRoot?.querySelectorAll("button") ?? [])].map((b) => b.textContent?.trim()),
        value: al.value,
      };
      al.querySelector('[value="a"]')?.remove();
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const buttons = [...(al.shadowRoot?.querySelectorAll("button") ?? [])];
      return { added, count: buttons.length, value: al.value, pressed: buttons.map((b) => b.getAttribute("aria-pressed")) };
    });
    assert.deepEqual(rebuilt, {
      added: { rebuilt: true, labels: ["Start", "Center", "Right", "Justify"], value: "c" },
      count: 3,
      value: "c",
      pressed: ["false", "true", "false"],
    });
    assert.deepEqual(await events(), []);
    check("button group: items added and removed rebuild the group, keeping the live selection, without events");

    const declared = await page.evaluate(async () => {
      const al = document.getElementById("al") as Group;
      const item = document.createElement("m-button-group-item") as HTMLElement & { value: string; label: string; disabled: boolean };
      item.value = "x";
      item.label = "Extra";
      item.disabled = true;
      al.append(item);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const last = [...(al.shadowRoot?.querySelectorAll("button") ?? [])].at(-1) as HTMLButtonElement;
      return { attributes: [item.getAttribute("value"), item.getAttribute("label"), item.hasAttribute("disabled")], last: [last.textContent?.trim(), last.disabled] };
    });
    assert.deepEqual(declared, { attributes: ["x", "Extra", true], last: ["Extra", true] });
    check("button group: <m-button-group-item> properties write the attributes the group reads");

    const early = await page.evaluate(async () => {
      const w = window as unknown as { mtrl: { defineButtonGroup: (o?: object) => string } };
      const group = document.createElement("late-button-group") as HTMLElement & { value?: unknown; selection?: string };
      for (const [value, label] of [["first", "First"], ["second", "Second"]]) {
        const item = document.createElement("late-button-group-item") as HTMLElement & { value?: string; label?: string };
        item.value = value;
        item.label = label;
        group.append(item);
      }
      group.setAttribute("selection", "single");
      group.value = "second";
      document.getElementById("host")?.append(group);
      w.mtrl.defineButtonGroup({ prefix: "late" });
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const buttons = [...(group.shadowRoot?.querySelectorAll("button") ?? [])];
      return { labels: buttons.map((b) => b.textContent?.trim()), value: (group as Group).value };
    });
    assert.deepEqual(early, { labels: ["First", "Second"], value: "second" });
    check("button group: item and group properties set before the elements are defined are kept");

    const dirty = await page.evaluate(async () => {
      const frame = (): Promise<unknown> => new Promise((r) => requestAnimationFrame(() => r(null)));
      const host = document.getElementById("host") as HTMLElement;
      const make = (): Group => {
        const g = document.createElement("m-button-group") as Group;
        g.setAttribute("selection", "multi");
        g.setAttribute("aria-label", "Dirty group");
        g.innerHTML = '<m-button-group-item value="p">P</m-button-group-item><m-button-group-item value="q">Q</m-button-group-item>';
        host.replaceChildren(g);
        return g;
      };
      let g = make();
      g.setAttribute("value", "p,q");
      const clean = g.value;
      g.querySelector("m-button-group-item")?.setAttribute("selected", "");
      g.removeAttribute("value");
      await frame();
      const byItem = g.value;
      (g.shadowRoot?.querySelectorAll("button")[1] as HTMLButtonElement).click();
      g.setAttribute("value", "q");
      const afterUser = g.value;
      g.querySelectorAll("m-button-group-item")[1].setAttribute("selected", "");
      await frame();
      const afterItem = g.value;
      g = make();
      g.value = ["q"];
      g.setAttribute("value", "p");
      return { clean, byItem, afterUser, afterItem, afterScript: g.value };
    });
    assert.deepEqual(dirty, { clean: ["p", "q"], byItem: ["p"], afterUser: ["p", "q"], afterItem: ["p", "q"], afterScript: ["q"] });
    check("button group: value and selected are defaults, until the user or a script changes the selection");

    await fresh(page, `<section id="factory"></section>`);
    const parity = await page.evaluate(async () => {
      const w = window as unknown as Win & { mtrl: { createButtonGroup: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createButtonGroup({
        selection: "single", variant: "tonal", ariaLabel: "Factory",
        buttons: [{ value: "a", text: "Left", selected: true }, { value: "b", text: "Center" }, { value: "c", text: "Right", disabled: true }],
      });
      document.getElementById("factory")?.append(factory.element);
      const element = document.createElement("m-button-group");
      element.setAttribute("selection", "single");
      element.setAttribute("variant", "tonal");
      element.setAttribute("value", "a");
      element.innerHTML = '<m-button-group-item value="a">Left</m-button-group-item><m-button-group-item value="b">Center</m-button-group-item><m-button-group-item value="c" disabled>Right</m-button-group-item>';
      document.getElementById("factory")?.before(element);
      await new Promise((r) => setTimeout(r, 400));
      const measure = (group: HTMLElement): Array<Record<string, string | number>> =>
        [...group.querySelectorAll("button")].map((button) => {
          const box = button.getBoundingClientRect();
          const style = getComputedStyle(button);
          return {
            w: Math.round(box.width), h: Math.round(box.height), background: style.backgroundColor, color: style.color,
            radius: style.borderRadius, font: style.font,
          };
        });
      const root = element.shadowRoot?.firstElementChild as HTMLElement;
      return { factory: measure(factory.element), element: measure(root) };
    });
    assert.equal(parity.element.length, 3);
    assert.deepEqual(parity.element, parity.factory);
    check("button group: renders as the factory does with the global stylesheet");

    await fresh(
      page,
      `<m-button-group id="ps" selection="single" value="a" aria-label="Single">
         <m-button-group-item value="a">A</m-button-group-item><m-button-group-item value="b">B</m-button-group-item>
       </m-button-group>
       <m-button-group id="pm" selection="multi" aria-label="Multi">
         <m-button-group-item value="a">A</m-button-group-item><m-button-group-item value="b">B</m-button-group-item>
       </m-button-group>`
    );
    const single = await payloadParity(page, "ps", "change", [["button", 1], ["button", 0]]);
    assert.deepEqual(single, { factory: ["b", "a"], element: ["b", "a"] });
    const multi = await payloadParity(page, "pm", "change", [["button", 1], ["button", 0], ["button", 1]]);
    assert.deepEqual(multi, { factory: [["b"], ["a", "b"], ["a"]], element: [["b"], ["a", "b"], ["a"]] });
    check("button group: a change handler reading value reads the same on the factory and the element");
  }

  // ---------------------------------------------------------------- button group press, labels stay whole
  // Motion on: a width that starts at `auto` cannot ride the spatial spring,
  // so a neighbour's width used to jump while its padding was still easing and
  // the truncated label showed an ellipsis. Sample every frame from pointer
  // down until the release animation has finished.
  {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    try {
      const sizes = ["xs", "s", "m", "l", "xl"] as const;
      const labels = ["Bold", "Italic", "Underline"] as const;
      type Sample = { scroll: number; client: number; width: number; paddingLeft: number; paddingRight: number };
      type Frame = { phase: "press" | "release"; groupWidth: number; buttons: Sample[] };
      const failures: string[] = [];
      const worst = new Map<string, string>();

      const markup = (options: { size: string; kind?: string; icon?: boolean }): string => {
        const items = labels.map((label) => {
          const icon = options.icon ? ` icon='${ICON}'` : "";
          return `<m-button-group-item value="${label.toLowerCase()}"${icon}>${label}</m-button-group-item>`;
        }).join("");
        const kind = options.kind ? ` kind="${options.kind}"` : "";
        return `<m-button-group id="press" variant="outlined" size="${options.size}"${kind} aria-label="Format">${items}</m-button-group>`;
      };

      const install = (hold: "one" | "two" = "one"): Promise<void> => page.evaluate((hold) => {
        const host = document.getElementById("press") as HTMLElement;
        const buttons = [...(host.shadowRoot?.querySelectorAll("button") ?? [])] as HTMLButtonElement[];
        const group = buttons[0]?.parentElement as HTMLElement;
        const state = { frames: [] as Array<{ phase: "press" | "release"; groupWidth: number; buttons: Array<{ scroll: number; client: number; width: number; paddingLeft: number; paddingRight: number }> }>, phase: "press" as "press" | "release", pressSettled: false, done: false, presses: 0 };
        (window as unknown as { __pressProbe: typeof state }).__pressProbe = state;
        const sample = (): void => {
          state.frames.push({
            phase: state.phase,
            groupWidth: group.getBoundingClientRect().width,
            buttons: buttons.map((button) => {
              const label = (button.querySelector('[class*="__text"]') as HTMLElement | null) ?? button;
              const style = getComputedStyle(button);
              return {
                scroll: label.scrollWidth,
                client: label.clientWidth,
                width: button.getBoundingClientRect().width,
                paddingLeft: parseFloat(style.paddingLeft),
                paddingRight: parseFloat(style.paddingRight),
              };
            }),
          });
        };
        const active = (): boolean => buttons.some((button) => button.getAnimations().some((animation) => {
          const playState = animation.playState as string;
          return playState === "running" || playState === "pending";
        }));
        const loop = (): void => {
          sample();
          const going = active();
          // A second press has to land before the first release spring ends, so
          // that gesture stays open until both presses have been released.
          const held = hold === "one" || state.presses >= 2;
          if (state.phase === "press" && !going && held) state.pressSettled = true;
          if (state.phase === "release" && !going && held) {
            state.done = true;
            return;
          }
          requestAnimationFrame(loop);
        };
        const release = (): void => {
          state.phase = "release";
        };
        group.addEventListener("pointerdown", () => {
          state.presses += 1;
          state.phase = "press";
          state.pressSettled = false;
          if (state.presses === 1) requestAnimationFrame(loop);
        });
        document.addEventListener("pointerup", release);
        document.addEventListener("pointercancel", release);
      }, hold);

      const buttonBox = async (name: string): Promise<{ x: number; y: number }> => {
        const button = page.locator("#press").getByRole("button", { name, exact: true });
        await button.scrollIntoViewIfNeeded();
        const box = await button.boundingBox();
        if (!box) throw new Error(`no box for ${name}`);
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      };
      const framesOf = (): Promise<Frame[]> =>
        page.evaluate(() => (window as unknown as { __pressProbe: { frames: Frame[] } }).__pressProbe.frames);
      const settled = (): Promise<unknown> =>
        page.waitForFunction(() => (window as unknown as { __pressProbe: { pressSettled: boolean } }).__pressProbe.pressSettled);
      const finished = (): Promise<unknown> =>
        page.waitForFunction(() => (window as unknown as { __pressProbe: { done: boolean } }).__pressProbe.done);

      const press = async (name: string): Promise<Frame[]> => {
        await install();
        const box = await buttonBox(name);
        await page.mouse.move(box.x, box.y);
        await page.mouse.down();
        try {
          await settled();
        } finally {
          await page.mouse.up();
        }
        await finished();
        return framesOf();
      };

      const judge = (id: string, name: string, frames: Frame[]): void => {
        const base = frames.find((frame) => frame.phase === "press")?.groupWidth ?? 0;
        let worstShort = 0;
        let worstButton = "";
        let worstFrame = 0;
        let shortFrames = 0;
        let groupDrift = 0;
        frames.forEach((frame, index) => {
          frame.buttons.forEach((sample, indexButton) => {
            const short = sample.scroll - sample.client;
            if (short > worstShort) {
              worstShort = short;
              worstButton = labels[indexButton] ?? "";
              worstFrame = index;
            }
            if (short > 0) shortFrames += 1;
          });
          if (frame.phase === "press") groupDrift = Math.max(groupDrift, Math.abs(frame.groupWidth - base));
        });
        const pressFrames = frames.filter((frame) => frame.phase === "press").length;
        console.log(`  pressProbe ${id} press ${name}: worst ${worstShort}px (${worstButton || "none"} frame ${worstFrame}), ${pressFrames} press frames, ${frames.length - pressFrames} release frames, group drift ${groupDrift.toFixed(2)}px`);
        const previous = worst.get(id);
        const previousPx = previous ? Number.parseInt(previous, 10) : 0;
        if (worstShort > previousPx) worst.set(id, `${worstShort}px ${worstButton} while ${name} pressed, frame ${worstFrame}, ${shortFrames} frames`);
        else if (!previous) worst.set(id, "0");
        if (worstShort > 0) failures.push(`${id} press ${name}: ${worstButton} short by ${worstShort}px at frame ${worstFrame} (${shortFrames} frames)`);
        if (groupDrift > 1) failures.push(`${id} press ${name}: group width moved ${groupDrift.toFixed(2)}px during the press`);
        if (id === "l" && name === "Bold") {
          const last = [...frames].reverse().find((frame) => frame.phase === "press");
          const neighbour = last?.buttons[1];
          if (!neighbour || !(neighbour.paddingLeft < neighbour.paddingRight - 0.5)) {
            failures.push(`l press Bold: facing padding did not shrink on the left (${neighbour?.paddingLeft} / ${neighbour?.paddingRight})`);
          }
        }
      };

      const runCase = async (id: string, html: string): Promise<void> => {
        await fresh(page, html);
        for (const name of labels) judge(id, name, await press(name));
      };

      const inlineCleared = (): Promise<unknown> => page.waitForFunction(() => {
        const host = document.getElementById("press") as HTMLElement;
        const buttons = [...(host.shadowRoot?.querySelectorAll("button") ?? [])] as HTMLElement[];
        return buttons.length > 0 && buttons.every((button) => button.style.width === "" && button.style.minWidth === "");
      });

      for (const size of sizes) await runCase(size, markup({ size }));
      await runCase("l icon", markup({ size: "l", icon: true }));
      await runCase("l connected", markup({ size: "l", kind: "connected" }));

      await fresh(page, markup({ size: "l" }));
      judge("l relabel", "Bold", await press("Bold"));
      await inlineCleared();
      const beforeRelabel = await page.evaluate(() => {
        const host = document.getElementById("press") as HTMLElement;
        const button = host.shadowRoot?.querySelector("button") as HTMLElement;
        return button.getBoundingClientRect().width;
      });
      await page.evaluate(() => {
        const item = document.querySelector("#press m-button-group-item") as HTMLElement;
        item.textContent = "ExtraBold";
      });
      await page.waitForFunction(() => {
        const host = document.getElementById("press") as HTMLElement;
        return host.shadowRoot?.querySelector("button")?.textContent?.includes("ExtraBold") === true;
      });
      const afterRelabel = await page.evaluate(() => {
        const host = document.getElementById("press") as HTMLElement;
        const button = host.shadowRoot?.querySelector("button") as HTMLElement;
        return { width: button.getBoundingClientRect().width, inline: button.style.width };
      });
      console.log(`  pressProbe relabel: ${beforeRelabel.toFixed(2)}px -> ${afterRelabel.width.toFixed(2)}px inline "${afterRelabel.inline}"`);
      if (afterRelabel.inline !== "") failures.push(`relabel: inline width stayed "${afterRelabel.inline}"`);
      if (afterRelabel.width <= beforeRelabel + 1) failures.push(`relabel: width ${afterRelabel.width.toFixed(2)} did not grow from ${beforeRelabel.toFixed(2)}`);
      judge("l relabel", "ExtraBold", await press("ExtraBold"));

      await fresh(page, markup({ size: "l" }));
      await install("two");
      const bold = await buttonBox("Bold");
      await page.mouse.move(bold.x, bold.y);
      await page.mouse.down();
      await page.waitForFunction(() => (window as unknown as { __pressProbe: { frames: unknown[] } }).__pressProbe.frames.length >= 3);
      await page.mouse.up();
      const italic = await buttonBox("Italic");
      await page.mouse.move(italic.x, italic.y);
      await page.mouse.down();
      try {
        await settled();
      } finally {
        await page.mouse.up();
      }
      await finished();
      judge("l second press", "Italic", await framesOf());

      await fresh(page, markup({ size: "l" }));
      await install();
      const cancelAt = await buttonBox("Bold");
      await page.mouse.move(cancelAt.x, cancelAt.y);
      await page.mouse.down();
      await settled();
      await page.evaluate(() => document.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true })));
      await page.mouse.up();
      await finished();
      judge("l pointercancel", "Bold", await framesOf());

      await fresh(page, markup({ size: "l" }));
      await install();
      const outsideAt = await buttonBox("Underline");
      await page.mouse.move(outsideAt.x, outsideAt.y);
      await page.mouse.down();
      await settled();
      await page.mouse.move(8, 8);
      await page.mouse.up();
      await finished();
      judge("l outside", "Underline", await framesOf());

      await fresh(page, markup({ size: "l" }).replace("value=\"bold\"", "value=\"bold\" disabled"));
      // A disabled button does not receive a real pointer, so dispatch one.
      // pressExpand must ignore it: the button's width stays put.
      await install();
      await page.evaluate(() => {
        const host = document.getElementById("press") as HTMLElement;
        const button = host.shadowRoot?.querySelector("button") as HTMLElement;
        button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      });
      await settled();
      await page.evaluate(() => document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })));
      await finished();
      const disabledFrames = await framesOf();
      judge("l disabled", "Bold", disabledFrames);
      const disabledDrift = disabledFrames.filter((frame) => frame.phase === "press").reduce((drift, frame, index, all) => {
        const first = all[0]?.buttons[0]?.width ?? frame.buttons[0]?.width ?? 0;
        return Math.max(drift, Math.abs((frame.buttons[0]?.width ?? first) - first));
      }, 0);
      if (disabledDrift > 1) failures.push(`l disabled: pressed button width moved ${disabledDrift.toFixed(2)}px`);

      await fresh(page, `<div dir="rtl">${markup({ size: "l" })}</div>`);
      const rtlFrames = await press("Bold");
      judge("l rtl", "Bold", rtlFrames);
      const rtlLast = [...rtlFrames].reverse().find((frame) => frame.phase === "press");
      const rtlNeighbour = rtlLast?.buttons[1];
      if (!rtlNeighbour || !(rtlNeighbour.paddingRight < rtlNeighbour.paddingLeft - 0.5)) {
        failures.push(`l rtl: facing padding did not shrink on the right (${rtlNeighbour?.paddingLeft} / ${rtlNeighbour?.paddingRight})`);
      }
      for (const name of ["Italic", "Underline"] as const) judge("l rtl", name, await press(name));

      await page.emulateMedia({ reducedMotion: "reduce" });
      await runCase("l reduced", markup({ size: "l" }));
      await inlineCleared();
      await page.emulateMedia({ reducedMotion: "no-preference" });

      console.log(`  pressProbe worst: ${[...worst.entries()].map(([id, detail]) => `${id} ${detail}`).join("; ")}`);
      assert.equal(failures.length, 0, `button group press:\n${failures.join("\n")}`);
      check("button group: a press never ellipsizes a label, at every size, with motion on");
    } finally {
      await page.emulateMedia({ reducedMotion: null });
    }
  }

  // ---------------------------------------------------------------- chips
  await fresh(
    page,
    `<button id="before">before</button>
     <m-chips id="ch" aria-label="Filters" value="veg,fish">
       <m-chip value="veg">Vegetarian</m-chip>
       <m-chip value="fish">Fish</m-chip>
       <m-chip value="gf" label="Gluten free"></m-chip>
       <m-chip value="na" disabled>Unavailable</m-chip>
     </m-chips>
     <button id="after">after</button>
     <m-chips id="so" selection="single" aria-label="Sort">
       <m-chip value="new" selected>Newest</m-chip><m-chip value="old">Oldest</m-chip>
     </m-chips>
     <m-chips id="ss" selection="single" aria-label="Single selection">
       <m-chip value="first" selected>First</m-chip><m-chip value="last" selected>Last</m-chip>
     </m-chips>
     <m-chips id="to" aria-label="Recipients" value="ada,bob">
       <m-chip variant="input" value="ada">Ada</m-chip><m-chip variant="input" value="bob">Bob</m-chip>
     </m-chips>
     <section id="factory"></section>`
  );
  {
    type Chips = HTMLElement & { value: string | string[] | null; component: unknown };
    const filters = page.getByRole("grid", { name: "Filters" });
    assert.equal(await filters.count(), 1);
    for (const [name, selected] of [["Vegetarian", true], ["Fish", true], ["Gluten free", false], ["Unavailable", false]] as const) {
      assert.equal(await filters.getByRole("gridcell", { name, exact: true, selected }).count(), 1, name);
    }
    const sort = page.getByRole("grid", { name: "Sort" });
    assert.equal(await sort.getByRole("gridcell", { name: "Newest", selected: true }).count(), 1);
    const single = page.getByRole("grid", { name: "Single selection" });
    assert.equal(await single.getByRole("gridcell", { name: "First", selected: false }).count(), 1);
    assert.equal(await single.getByRole("gridcell", { name: "Last", selected: true }).count(), 1);
    assert.equal(await page.evaluate(() => (document.getElementById("ss") as Chips).value), "last");
    check("chips: the last selected declaration wins in a single-select set");
    check("chips: a grid named by aria-label; chips declare the cells, value and selected select them");

    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      for (const id of ["ch", "so", "to"]) {
        for (const type of ["change", "remove"]) {
          document.getElementById(id)?.addEventListener(type, (e) => {
            const target = e.target as Chips;
            (w.events as unknown[]).push(type === "remove"
              ? { type, detail: (e as CustomEvent).detail, target: target.id, currentValue: target.value }
              : { type, detail: (e as CustomEvent).detail, target: target.id });
          });
        }
      }
    });
    const events = (): Promise<unknown[]> =>
      page.evaluate(() => {
        const w = window as unknown as Win;
        const list = w.events as unknown[];
        w.events = [];
        return list;
      });
    const live = (id: string): Promise<{ value: unknown; attribute: string | null }> =>
      page.evaluate((id) => {
        const c = document.getElementById(id) as Chips;
        return { value: c.value, attribute: c.getAttribute("value") };
      }, id);

    await filters.getByRole("gridcell", { name: "Gluten free" }).click();
    assert.deepEqual(await events(), [{ type: "change", detail: { value: ["veg", "fish", "gf"] }, target: "ch" }]);
    assert.deepEqual(await live("ch"), { value: ["veg", "fish", "gf"], attribute: "veg,fish" });
    const ring = await page.evaluate(() => {
      const cell = (document.getElementById("ch") as HTMLElement).shadowRoot?.activeElement as HTMLElement;
      return { cell: cell.getAttribute("role"), pointer: [...cell.classList].some((c) => c.endsWith("chip--pointer-focus")) };
    });
    assert.deepEqual(ring, { cell: "gridcell", pointer: true }, "a click focuses the cell without the keyboard ring");
    check("chips: a click dispatches one change from the host, draws no focus ring; the live value moves, the attribute stays");

    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Space");
    assert.deepEqual(await events(), [{ type: "change", detail: { value: ["veg", "gf"] }, target: "ch" }]);
    const keyboard = await page.evaluate(() => {
      const cell = (document.getElementById("ch") as HTMLElement).shadowRoot?.activeElement as HTMLElement;
      return [...cell.classList].some((c) => c.endsWith("chip--pointer-focus"));
    });
    assert.equal(keyboard, false, "keyboard focus shows the ring");
    check("chips: the arrows move between cells and Space toggles the focused one");

    await page.locator("#before").focus();
    await page.keyboard.press(tabKey);
    const entered = await page.evaluate(() => (document.getElementById("ch") as HTMLElement).shadowRoot?.activeElement?.textContent);
    await page.keyboard.press(tabKey);
    const left = await page.evaluate(() => document.activeElement?.id);
    assert.deepEqual({ entered, left }, { entered: "Fish", left: "after" });
    check("chips: the set is one tab stop, landing on the last focused chip");

    await sort.getByRole("gridcell", { name: "Oldest" }).click();
    assert.deepEqual(await events(), [{ type: "change", detail: { value: "old" }, target: "so" }]);
    assert.equal((await live("so")).value, "old");
    check("chips: a single-select set's value is one value");

    const silent = await page.evaluate(() => {
      const ch = document.getElementById("ch") as Chips;
      const so = document.getElementById("so") as Chips;
      ch.value = ["gf", "veg"];
      so.value = null;
      const cleared = so.value;
      so.value = "new";
      return { multi: ch.value, cleared, single: so.value };
    });
    assert.deepEqual(silent, { multi: ["veg", "gf"], cleared: null, single: "new" });
    assert.deepEqual(await events(), []);
    check("chips: setting value fires no event; null clears the selection");

    await filters.getByRole("gridcell", { name: "Unavailable" }).click({ force: true });
    await page.evaluate(() => document.querySelector('#ch [value="na"]')?.removeAttribute("disabled"));
    await settle(page);
    const enabled = await filters.getByRole("gridcell", { name: "Unavailable" }).getAttribute("aria-disabled");
    await page.evaluate(() => document.querySelector('#ch [value="na"]')?.setAttribute("disabled", ""));
    await settle(page);
    assert.deepEqual({ events: await events(), enabled }, { events: [], enabled: "false" });
    assert.equal(await filters.getByRole("gridcell", { name: "Unavailable" }).getAttribute("aria-disabled"), "true");
    check("chips: a disabled chip dispatches nothing; disabled updates in place");

    const recipients = page.getByRole("grid", { name: "Recipients" });
    await recipients.getByRole("button", { name: "Remove Bob" }).click();
    assert.deepEqual(await events(), [{ type: "remove", detail: { value: ["ada"], chipValue: "bob" }, target: "to", currentValue: ["ada"] }]);
    await page.evaluate(() => {
      const ada = document.querySelector('#to [value="ada"]') as HTMLElement;
      ada.textContent = "Ada L.";
    });
    await settle(page);
    const lingering = await page.evaluate(() => [...(document.getElementById("to")?.shadowRoot?.querySelectorAll('[role="gridcell"]') ?? [])].map((c) => c.textContent));
    assert.deepEqual(lingering, ["Ada L."], "a removed chip stays removed while its <m-chip> is there");
    await recipients.getByRole("button", { name: "Remove Ada L." }).focus();
    await page.keyboard.press("Delete");
    assert.deepEqual(await events(), [{ type: "remove", detail: { value: [], chipValue: "ada" }, target: "to", currentValue: [] }]);
    const readded = await page.evaluate(async () => {
      const to = document.getElementById("to") as HTMLElement;
      to.replaceChildren();
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      to.innerHTML = '<m-chip variant="input" value="bob">Bob</m-chip>';
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return [...(to.shadowRoot?.querySelectorAll('[role="gridcell"]') ?? [])].map((c) => c.textContent);
    });
    assert.deepEqual(readded, ["Bob"]);
    assert.deepEqual(await events(), [], "declarations removing chips dispatch no remove");
    check("chips: removing an input chip, by its button or Delete, dispatches remove; a new <m-chip> brings it back");

    const inPlace = await page.evaluate(async () => {
      const ch = document.getElementById("ch") as Chips;
      (window as unknown as Record<string, unknown>).__chips = ch.component;
      const chips = ch.querySelectorAll("m-chip");
      chips[0].textContent = "Veggie";
      chips[2].setAttribute("icon", '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>');
      const extra = document.createElement("m-chip");
      extra.setAttribute("value", "nuts");
      extra.textContent = "Nut free";
      ch.append(extra);
      chips[2].remove(); // a selected one
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return {
        same: ch.component === (window as unknown as Record<string, unknown>).__chips,
        cells: [...(ch.shadowRoot?.querySelectorAll('[role="gridcell"]') ?? [])].map((c) => c.textContent),
        value: ch.value,
      };
    });
    assert.deepEqual(inPlace, { same: true, cells: ["Veggie", "Fish", "Unavailable", "Nut free"], value: ["veg"] });
    assert.equal(await filters.getByRole("gridcell", { name: "Veggie", exact: true, selected: true }).count(), 1, "a relabelled cell is named by its new label");
    assert.deepEqual(await events(), []);
    check("chips: chips relabelled, added and removed update the set in place, without events");

    const reordered = await page.evaluate(async () => {
      const ch = document.getElementById("ch") as Chips;
      ch.value = ["nuts"];
      ch.prepend(ch.children[3]);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return {
        rebuilt: ch.component !== (window as unknown as Record<string, unknown>).__chips,
        cells: [...(ch.shadowRoot?.querySelectorAll('[role="gridcell"]') ?? [])].map((c) => c.textContent),
        value: ch.value,
      };
    });
    assert.deepEqual(reordered, { rebuilt: true, cells: ["Nut free", "Veggie", "Fish", "Unavailable"], value: ["nuts"] });
    check("chips: a reorder rebuilds the set and keeps the selection");

    const declared = await page.evaluate(async () => {
      const ch = document.getElementById("ch") as Chips;
      const chip = document.createElement("m-chip") as HTMLElement & { value: string; label: string; variant: string; elevated: boolean };
      chip.value = "tip";
      chip.label = "Tip";
      chip.variant = "assist";
      chip.elevated = true;
      ch.append(chip);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const last = [...(ch.shadowRoot?.querySelectorAll('[role="gridcell"]') ?? [])].at(-1) as HTMLElement;
      return {
        attributes: [chip.getAttribute("value"), chip.getAttribute("label"), chip.getAttribute("variant"), chip.hasAttribute("elevated")],
        classes: ["chip--assist", "chip--elevated"].map((name) => [...last.classList].some((c) => c.endsWith(name))),
      };
    });
    assert.deepEqual(declared, { attributes: ["tip", "Tip", "assist", true], classes: [true, true] });
    check("chips: <m-chip> properties write the attributes the set reads");

    const early = await page.evaluate(async () => {
      const w = window as unknown as { mtrl: { defineChips: (o?: object) => string } };
      const set = document.createElement("late-chips") as HTMLElement & { value?: unknown };
      for (const [value, label] of [["first", "First"], ["second", "Second"]]) {
        const chip = document.createElement("late-chip") as HTMLElement & { value?: string; label?: string };
        chip.value = value;
        chip.label = label;
        set.append(chip);
      }
      set.value = ["second"];
      document.getElementById("host")?.append(set);
      w.mtrl.defineChips({ prefix: "late" });
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const cells = [...(set.shadowRoot?.querySelectorAll('[role="gridcell"]') ?? [])];
      return { labels: cells.map((c) => c.textContent), value: (set as Chips).value };
    });
    assert.deepEqual(early, { labels: ["First", "Second"], value: ["second"] });
    check("chips: <m-chip> and <m-chips> properties set before the elements are defined are kept");

    const layout = await page.evaluate(() => {
      const ch = document.getElementById("ch") as HTMLElement;
      const root = ch.shadowRoot?.firstElementChild as HTMLElement;
      const component = (ch as Chips).component;
      ch.setAttribute("scrollable", "");
      ch.setAttribute("label", "Diet");
      ch.setAttribute("aria-label", "Diet filters");
      const classes = ["chips--scrollable", "chips--with-label"].map((name) => [...root.classList].some((c) => c.endsWith(name)));
      return { classes, labelled: !!root.getAttribute("aria-labelledby"), same: (ch as Chips).component === component };
    });
    assert.deepEqual(layout, { classes: [true, true], labelled: true, same: true });
    check("chips: scrollable, label and aria-label update the set in place");

    // A refused deselect changes nothing, so the host dispatches nothing.
    const refusedDeselect = await page.evaluate(async () => {
      const frame = (): Promise<unknown> => new Promise((r) => requestAnimationFrame(() => r(null)));
      const host = document.createElement("m-chips") as Chips;
      host.setAttribute("selection-required", "");
      host.setAttribute("aria-label", "Required");
      host.innerHTML = `<m-chip value="only" selected>Only</m-chip>`;
      const seen: string[] = [];
      for (const type of ["change", "click"]) host.addEventListener(type, () => seen.push(type));
      document.body.append(host);
      await frame();
      (host.shadowRoot?.querySelector('[role="gridcell"]') as HTMLElement).click();
      await frame();
      const result = { seen, value: host.value };
      host.remove();
      return result;
    });
    assert.deepEqual(refusedDeselect, { seen: ["click"], value: ["only"] });
    check("chips: a refused deselect in a selection-required set dispatches no change");

    const dirty = await page.evaluate(async () => {
      const frame = (): Promise<unknown> => new Promise((r) => requestAnimationFrame(() => r(null)));
      const host = document.getElementById("host") as HTMLElement;
      const make = (): Chips => {
        const c = document.createElement("m-chips") as Chips;
        c.setAttribute("aria-label", "Dirty chips");
        c.innerHTML = '<m-chip value="p">P</m-chip><m-chip value="q">Q</m-chip>';
        host.replaceChildren(c);
        return c;
      };
      let c = make();
      c.setAttribute("value", "p,q");
      const clean = c.value;
      c.querySelector("m-chip")?.setAttribute("selected", "");
      c.removeAttribute("value");
      await frame();
      const byChip = c.value;
      (c.shadowRoot?.querySelectorAll('[role="gridcell"]')[1] as HTMLElement).click();
      c.setAttribute("value", "q");
      const afterUser = c.value;
      c.querySelectorAll("m-chip")[1].setAttribute("selected", "");
      await frame();
      const afterChip = c.value;
      c = make();
      c.value = ["q"];
      c.setAttribute("value", "p");
      return { clean, byChip, afterUser, afterChip, afterScript: c.value };
    });
    assert.deepEqual(dirty, { clean: ["p", "q"], byChip: ["p"], afterUser: ["p", "q"], afterChip: ["p", "q"], afterScript: ["q"] });
    check("chips: value and selected are defaults, until the user or a script changes the selection");

    await fresh(
      page,
      `<m-chips id="cs" selection="single" aria-label="Single"><m-chip value="a" selected>A</m-chip><m-chip value="b">B</m-chip></m-chips>
       <m-chips id="cm" aria-label="Multi"><m-chip value="a">A</m-chip><m-chip value="b">B</m-chip></m-chips>`
    );
    const chipsSingle = await payloadParity(page, "cs", "change", [['[data-value="b"]', 0], ['[data-value="a"]', 0]]);
    assert.deepEqual(chipsSingle, { factory: ["b", "a"], element: ["b", "a"] });
    const chipsMulti = await payloadParity(page, "cm", "change", [['[data-value="b"]', 0], ['[data-value="a"]', 0], ['[data-value="b"]', 0]]);
    assert.deepEqual(chipsMulti, { factory: [["b"], ["a", "b"], ["a"]], element: [["b"], ["a", "b"], ["a"]] });
    check("chips: a change handler reading value reads the same on the factory and the element");

    await fresh(page, `<section id="factory"></section>`);
    const parity = await page.evaluate(async () => {
      const w = window as unknown as Win & { mtrl: { createChips: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createChips({
        ariaLabel: "Factory",
        chips: [
          { value: "a", label: "Alpha", selected: true }, { value: "b", label: "Beta" },
          { type: "assist", value: "c", label: "Gamma", elevated: true }, { type: "input", value: "d", label: "Delta" },
          { value: "e", label: "Epsilon", disabled: true },
        ],
      });
      document.getElementById("factory")?.append(factory.element);
      const element = document.createElement("m-chips");
      element.setAttribute("value", "a");
      element.innerHTML = '<m-chip value="a">Alpha</m-chip><m-chip value="b">Beta</m-chip>' +
        '<m-chip variant="assist" value="c" elevated>Gamma</m-chip><m-chip variant="input" value="d">Delta</m-chip>' +
        '<m-chip value="e" disabled>Epsilon</m-chip>';
      document.getElementById("factory")?.before(element);
      await new Promise((r) => setTimeout(r, 400));
      const measure = (set: HTMLElement): Array<Record<string, string | number>> =>
        [...set.querySelectorAll('[role="gridcell"]')].map((chip) => {
          const box = chip.getBoundingClientRect();
          const style = getComputedStyle(chip);
          const label = chip.querySelector('[class*="chip__label"]') as HTMLElement;
          return {
            w: Math.round(box.width), h: Math.round(box.height), background: style.backgroundColor, border: style.borderColor,
            shadow: style.boxShadow, radius: style.borderRadius, color: getComputedStyle(label).color, font: getComputedStyle(label).font,
          };
        });
      const root = element.shadowRoot?.firstElementChild as HTMLElement;
      return { factory: measure(factory.element), element: measure(root) };
    });
    assert.equal(parity.element.length, 5);
    assert.deepEqual(parity.element, parity.factory);
    check("chips: renders as the factory does with the global stylesheet");
  }

  // ---------------------------------------------------------------- chips: the secondary action's 88 px floor
  // Keep the 88 px layout floor and the 30 px secondary target separate
  // from the label. Factory chips sit alone, element chips reserve row gaps.
  await fresh(
    page,
    `<div><m-chips id="sec-in-ltr" aria-label="Input chips left to right">
       <m-chip variant="input" value="ok">OK</m-chip>
       <m-chip variant="input" value="label">Label</m-chip>
       <m-chip variant="input" value="long">A considerably longer chip label</m-chip>
     </m-chips></div>
     <div dir="rtl"><m-chips id="sec-in-rtl" aria-label="Input chips right to left">
       <m-chip variant="input" value="ok">OK</m-chip>
       <m-chip variant="input" value="label">Label</m-chip>
       <m-chip variant="input" value="long">A considerably longer chip label</m-chip>
     </m-chips></div>
     <section id="factory"></section>`
  );
  {
    const measured = await page.evaluate(async () => {
      type Factory = { element: HTMLElement };
      const w = window as unknown as Win & { mtrl: {
        createInputChip: (c: object) => Factory;
        createFilterChip: (c: object) => Factory;
      } };
      // The factory chips: input chips, and filter chips whose trailing icon has
      // its own action (the factory's onTrailingClick; the element has no
      // attribute for a trailing action).
      const factory = document.getElementById("factory") as HTMLElement;
      const wraps: Array<[string, HTMLElement]> = [];
      for (const dir of ["ltr", "rtl"] as const) {
        const wrap = document.createElement("div");
        if (dir === "rtl") wrap.setAttribute("dir", "rtl");
        for (const label of ["OK", "Label", "A considerably longer chip label"]) {
          wrap.append(w.mtrl.createInputChip({ label }).element);
          wrap.append(w.mtrl.createFilterChip({ label, onTrailingClick: () => {} }).element);
        }
        factory.append(wrap);
        wraps.push([dir, wrap]);
      }
      await new Promise((r) => requestAnimationFrame(() => r(null)));

      type Case = { api: string; dir: string; kind: string; root: HTMLElement; area: DocumentOrShadowRoot };
      const cases: Case[] = [];
      for (const [dir, id] of [["ltr", "sec-in-ltr"], ["rtl", "sec-in-rtl"]] as const) {
        const shadow = (document.getElementById(id) as HTMLElement).shadowRoot as ShadowRoot;
        for (const root of Array.from(shadow.querySelectorAll('[class~="mtrl-chip"]'))) {
          cases.push({ api: "element", dir, kind: "input", root: root as HTMLElement, area: shadow });
        }
      }
      for (const [dir, wrap] of wraps) {
        for (const root of Array.from(wrap.querySelectorAll('[class~="mtrl-chip"]'))) {
          const kind = root.querySelector(".mtrl-chip__remove") ? "input" : "filter trailing action";
          cases.push({ api: "factory", dir, kind, root: root as HTMLElement, area: document });
        }
      }

      const round = (value: number): string => value.toFixed(2);
      const failures: string[] = [];
      const boundaries: string[] = [];
      for (const { api, dir, kind, root, area } of cases) {
        const label = root.querySelector('[class~="mtrl-chip__label"]')?.textContent ?? "";
        const where = `${api} ${dir} ${kind} "${label}"`;
        const rect = root.getBoundingClientRect();
        const width = rect.width;
        const issues: string[] = [];
        const secondaryWidth = 34;
        const secondaryHeight = 48;
        if (width < 88) issues.push(`${round(width)} px wide (the floor is 88)`);
        // The target stays flush with the chip's inline end.
        const secondary = root.querySelector(".mtrl-chip__remove, .mtrl-chip__trailing-action") as HTMLElement | null;
        if (secondary) {
          const target = getComputedStyle(secondary, "::before");
          const targetWidth = parseFloat(target.width);
          const targetHeight = parseFloat(target.height);
          if (Math.round(targetWidth) !== secondaryWidth || Math.round(targetHeight) !== secondaryHeight) {
            issues.push(`the secondary target is ${targetWidth} x ${targetHeight} (expected ${secondaryWidth} x ${secondaryHeight})`);
          }
          const endInset = parseFloat(target.getPropertyValue("inset-inline-end"));
          const button = secondary.getBoundingClientRect();
          const chipEnd = dir === "ltr" ? rect.right : rect.left;
          const buttonEnd = dir === "ltr" ? button.right : button.left;
          const flush = Math.abs(chipEnd - buttonEnd);
          if (Math.abs(targetWidth - secondaryWidth) > 0.01 || Math.abs(endInset) > 0.01 || flush > 0.01) {
            issues.push(`the target's box is not [${round(width - secondaryWidth)}, ${round(width)}] along the reading direction: ${round(targetWidth)} px wide, inset-inline-end ${round(endInset)}, the button's end ${round(flush)} px from the chip's end`);
          }
        } else {
          issues.push("the chip is missing its remove or trailing button");
        }
        // (c) the two regions tile the centre line; (d) neither takes hits inside
        // the other. Find the boundary between them: walk the centre line in
        // 0.05 px steps from 8 px before the box's edge (W - 30) to 8 px after it,
        // in the direction of reading, and take b, the last point the chip's own
        // action still answers. The target's hit region begins at b, and
        // 0 <= (W - 30) - b <= 1: the box's edge, or at most the one pixel
        // Chromium adds to the box's left (measured 2026-10-02; the stylesheet
        // places the box exactly, (b)) -- never past the box's edge, and a target
        // that grows fails. The probes then sample the regions clear of the
        // boundary, the scan every half pixel of the line.
        const boundary = width - secondaryWidth;
        const x = (fromStart: number): number => (dir === "ltr" ? rect.left + fromStart : rect.right - fromStart);
        const hit = (fromStart: number): string => {
          const el = area.elementFromPoint(x(fromStart), rect.top + rect.height / 2);
          if (!el) return "nothing";
          if (el !== root && !root.contains(el)) return "another element";
          if (el.closest(".mtrl-chip__remove, .mtrl-chip__trailing-action")) return "the secondary control";
          if (el.closest(".mtrl-chip__action")) return "the primary action";
          return `${el.localName} (neither)`;
        };
        const expect = (fromStart: number, wanted: string): void => {
          const got = hit(fromStart);
          if (got !== wanted) issues.push(`a hit ${round(fromStart)} px from the start (${round(width - fromStart)} from the end) returns ${got} (expected ${wanted})`);
        };
        expect(4, "the primary action");
        expect(boundary / 2, "the primary action");
        expect(width - 24, "the secondary control");
        expect(width - 4, "the secondary control");
        // The boundary, found rather than skipped: b is the walk's last sample
        // returning the action, every later one the secondary control.
        const step = 0.05;
        const walkFrom = boundary - 8;
        const walkTo = boundary + 8;
        const samples = Math.round((walkTo - walkFrom) / step);
        let b: number | null = null;
        let walkIssue: string | null = null;
        for (let i = 0; i <= samples; i++) {
          const at = walkFrom + i * step;
          const got = hit(at);
          if (got === "the primary action") continue;
          if (got !== "the secondary control") {
            walkIssue = `a hit ${round(at)} px from the start (${round(width - at)} from the end) in the boundary walk returns ${got}`;
          } else if (i === 0) {
            walkIssue = `the walk starts on the secondary control at ${round(at)} px from the start, before the action's region has ended`;
          } else {
            // Floating-point dust off the 0.05 grid, no more: b is placed
            // within the step.
            b = Math.round((at - step) * 1e6) / 1e6;
          }
          break;
        }
        if (walkIssue !== null) issues.push(walkIssue);
        else if (b === null) issues.push(`no hit between ${round(walkFrom)} and ${round(walkTo)} px from the start returns the secondary control`);
        else {
          // Rounded off the 0.05 grid: fractional chip widths leave
          // floating-point dust, no more.
          const off = Math.round((boundary - b) * 1e6) / 1e6;
          if (off < 0 || off > 1) issues.push(`the hit boundary is ${round(b)} px from the start, ${round(off)} px before the box's edge (0 to 1 expected)`);
        }
        boundaries.push(`  chips ${where}: the box is [${round(boundary)}, ${round(width)}], the hit boundary is ${b === null ? "not found" : `${round(b)} px from the start`}`);
        // (e) the half-pixel scan, which excludes only the one physical pixel
        // Chromium's hit testing adds on the left of the target's box (measured
        // 2026-10-02: the hit region is one pixel wider than the 30 px box on its
        // left; the stylesheet places the box exactly). Left to right that pixel
        // is (W - 31, W - 30] from the start; right to left it lies just outside
        // the chip's end, past where this scan stops. Skipping exactly it keeps a
        // later engine that drops the pixel passing (0 is in range) and fails a
        // target that grows.
        const boxLeft = x(dir === "ltr" ? width - secondaryWidth : width);
        for (let px = 0; px + 0.5 < width; px++) {
          const at = px + 0.5;
          if (at < 1 || at > width - 1) continue; // the chip's own ends
          if (x(at) > boxLeft - 1 && x(at) <= boxLeft) continue; // the one extra pixel
          const got = hit(at);
          const wanted = at < boundary ? "the primary action" : "the secondary control";
          if (got !== wanted) issues.push(`the centre line at ${round(at)} px from the start is ${got}, inside the ${wanted === "the primary action" ? "secondary control's" : "primary action's"} region`);
        }
        if (issues.length > 0) failures.push(`chips ${where}: ${issues.join("; ")}`);
      }
      return { failures, cases: cases.length, boundaries };
    });
    assert.equal(measured.cases, 18, "the chips under test");
    for (const line of measured.boundaries) console.log(line);
    for (const line of measured.failures) console.log(`  FAIL ${line}`);
    assert.deepEqual(measured.failures, []);
    check("chips: a chip with a secondary action keeps the 88 px floor, its 34 px remove lane, and the two regions tile");
  }

  // ---------------------------------------------------------------- text field: the trailing icon button's 48 px target
  // M3 "Text fields" -> Specs: an interactive trailing icon is an icon button
  // with a 48 x 48 dp target (checkTextFieldA11y measures the 40 dp round state
  // layer it centres in). The target must sit on the button's centre in both
  // directions: measured it 48 px to the left in RTL, where the
  // `touch-target` mixin's inline-start inset met a physical translate.
  //
  // The mixin's live users, `git grep -n "touch-target" -- src/styles`:
  //   components/_text-field.scss:917   @include m.touch-target(48px);  <- this button
  //   components/_checkbox.scss:243     // @include m.touch-target;  (commented; the 48px box is raised instead)
  //   components/_switch.scss:328       // @include m.touch-target;  (commented; the 48px box is raised instead)
  //   components/_button.scss:240       height: v.button('touch-target');   (the token, not the mixin)
  //   components/_split-button.scss:211 height: v.button("touch-target");   (the token, not the mixin)
  //   abstract/_config.scss:26, abstract/_mixins.scss:353, abstract/_variables.scss:345  (the export, the definition, the token)
  // so the button is the only target the mixin draws, and it is measured here
  // in both directions, on the factory and on `<m-text-field>` through its
  // `trailing-icon-label` attribute.
  await fresh(page, `<section id="tt-field"></section>`);
  {
    const measured = await page.evaluate(async () => {
      type Factory = { element: HTMLElement };
      const w = window as unknown as Win & { mtrl: { createTextField: (c: object) => Factory } };
      const icon = '<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="8"/></svg>';
      const host = document.getElementById("tt-field") as HTMLElement;
      type Case = { where: string; button: HTMLElement | null; area: DocumentOrShadowRoot };
      const cases: Case[] = [];
      for (const dir of ["ltr", "rtl"] as const) {
        const wrap = document.createElement("div");
        if (dir === "rtl") wrap.setAttribute("dir", "rtl");
        wrap.style.cssText = "width:320px;padding:24px";
        const field = w.mtrl.createTextField({ variant: "outlined", label: "Email", trailingIcon: icon, trailingIconLabel: "Clear" });
        wrap.append(field.element);
        const el = document.createElement("m-text-field");
        el.setAttribute("variant", "outlined");
        el.setAttribute("label", "Email");
        el.setAttribute("trailing-icon", icon);
        el.setAttribute("trailing-icon-label", "Clear");
        wrap.append(el);
        host.append(wrap);
        cases.push({ where: `factory ${dir}`, button: field.element.querySelector(".mtrl-text-field__trailing-icon--button"), area: document });
        cases.push({ where: `element ${dir}`, button: (el.shadowRoot as ShadowRoot).querySelector(".mtrl-text-field__trailing-icon--button"), area: el.shadowRoot as ShadowRoot });
      }
      await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => requestAnimationFrame(() => r(null)));

      const round = (value: number): number => Math.round(value * 100) / 100;
      const failures: string[] = [];
      const lines: string[] = [];
      for (const { where, button, area } of cases) {
        if (!button) {
          failures.push(`text field trailing target ${where}: no button`);
          continue;
        }
        const rect = button.getBoundingClientRect();
        const target = getComputedStyle(button, "::after");
        // The ::after has no node of its own: its box is read from the computed
        // used values (Chrome resolves the inset to a physical left/top) plus
        // the transform.
        const matrix = new DOMMatrixReadOnly(target.transform);
        const box = {
          left: rect.left + parseFloat(target.left) + matrix.m41,
          top: rect.top + parseFloat(target.top) + matrix.m42,
          right: rect.left + parseFloat(target.left) + matrix.m41 + parseFloat(target.width),
          bottom: rect.top + parseFloat(target.top) + matrix.m42 + parseFloat(target.height),
          width: parseFloat(target.width),
          height: parseFloat(target.height),
        };
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = box.left + box.width / 2 - cx;
        const dy = box.top + box.height / 2 - cy;
        const issues: string[] = [];
        if (Math.abs(box.width - 48) > 0.01 || Math.abs(box.height - 48) > 0.01) {
          issues.push(`the target is ${round(box.width)} x ${round(box.height)} (expected 48 x 48)`);
        }
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          issues.push(`the target's centre is (${round(dx)}, ${round(dy)}) px from the button's centre (expected within 1)`);
        }
        // The hit region answers from the button's edge out to the box's edge
        // and no further: walking outward in 0.25 px steps, the first sample
        // that stops reaching the button is the box's edge, within the one
        // pixel Chromium's hit testing adds beyond a box's left and top
        // (measured 2026-10-02; the chips case above documents it).
        const reaches = (x: number, y: number): boolean => {
          const el = area.elementFromPoint(x, y);
          return !!el && (el === button || button.contains(el));
        };
        const stops: string[] = [];
        const sides: Array<[string, (d: number) => [number, number], number]> = [
          ["left", (d) => [rect.left - d, cy], rect.left - box.left],
          ["right", (d) => [rect.right + d, cy], box.right - rect.right],
          ["top", (d) => [cx, rect.top - d], rect.top - box.top],
          ["bottom", (d) => [cx, rect.bottom + d], box.bottom - rect.bottom],
        ];
        for (const [side, at, reach] of sides) {
          if (reach < 0.5) {
            issues.push(`the box does not reach past the button's ${side} edge (${round(reach)} px)`);
            stops.push(`${side} -`);
            continue;
          }
          let stop: number | null = null;
          for (let i = 1; i * 0.25 <= reach + 4; i++) {
            const d = round(i * 0.25);
            if (!reaches(...at(d))) { stop = d; break; }
          }
          stops.push(`${side} ${stop === null ? "none" : round(stop)}`);
          if (stop === null || stop < reach - 0.5 || stop > reach + 1.5) {
            issues.push(`the ${side} hit stops at ${stop === null ? `nowhere within ${round(reach + 4)}` : `${round(stop)}`} px where the box's edge is ${round(reach)} px out (want ${round(Math.max(reach - 0.5, 0.25))} to ${round(reach + 1.5)})`);
          }
        }
        lines.push(`  text field trailing target ${where}: button [${round(rect.left)}, ${round(rect.top)}, ${round(rect.right)}, ${round(rect.bottom)}], target box [${round(box.left)}, ${round(box.top)}, ${round(box.right)}, ${round(box.bottom)}], offset (${round(dx)}, ${round(dy)}), hit stops ${stops.join(", ")}`);
        if (issues.length > 0) failures.push(`text field trailing target ${where}: ${issues.join("; ")}`);
      }
      return { failures, lines, cases: cases.length };
    });
    assert.equal(measured.cases, 4, "the cases under test");
    for (const line of measured.lines) console.log(line);
    for (const line of measured.failures) console.log(`  FAIL ${line}`);
    assert.deepEqual(measured.failures, []);
    check("text field: the trailing icon button's 48 px target is centred on the button in both directions");
  }

  // ---------------------------------------------------------------- text field: the trailing icon's label attribute
  // `<m-text-field trailing-icon-label>` is the element's spelling of the
  // factory's `trailingIconLabel`: with it the trailing icon is a button named
  // by the value, reachable by assistive technology, and the 48 px target case
  // above measures it on the element too. Without it — and with an empty
  // value, which the factory reads as no label — the icon stays a decorative
  // span hidden from assistive technology. A change of the label updates the
  // existing icon through the factory setter. Activating the button dispatches
  // `trailing` from the host.
  await fresh(page, `<m-text-field id="tl" label="Email" trailing-icon='${ICON}'></m-text-field>`);
  {
    type TrailingHost = HTMLElement & { value: string };
    const partState = (): Promise<unknown> =>
      page.evaluate(() => {
        const host = document.getElementById("tl") as TrailingHost;
        // The exact class: `[class*=…]` also matches the field's own
        // `--with-trailing-icon` modifier.
        const node = (host.shadowRoot as ShadowRoot).querySelector(".mtrl-text-field__trailing-icon");
        return {
          tag: node?.tagName ?? null,
          hidden: node?.getAttribute("aria-hidden") ?? null,
          name: node?.getAttribute("aria-label") ?? null,
          type: (node as HTMLButtonElement | null)?.type ?? null,
        };
      });
    const namedButtons = (name: string): Promise<number> => page.getByRole("button", { name }).count();
    const value = (): Promise<string> => page.evaluate(() => (document.getElementById("tl") as TrailingHost).value);
    const set = (attribute: string, next: string | null): Promise<void> =>
      page.evaluate(({ attribute, next }) => {
        const host = document.getElementById("tl");
        if (next === null) host?.removeAttribute(attribute);
        else host?.setAttribute(attribute, next);
      }, { attribute, next });

    assert.deepEqual(await partState(), { tag: "SPAN", hidden: "true", name: null, type: null });
    assert.equal(await namedButtons("Clear"), 0);
    check("text field: without the label the trailing icon is a decorative span, not a button (element)");

    await set("trailing-icon-label", "");
    assert.deepEqual(await partState(), { tag: "SPAN", hidden: "true", name: null, type: null });
    check("text field: an empty trailing-icon-label stays decorative (element, as the factory)");

    await page.evaluate(() => {
      (document.getElementById("tl") as TrailingHost).value = "typed";
    });
    await set("trailing-icon-label", "Clear");
    assert.deepEqual(await partState(), { tag: "BUTTON", hidden: null, name: "Clear", type: "button" });
    assert.equal(await namedButtons("Clear"), 1);
    assert.equal(await value(), "typed");
    check("text field: setting trailing-icon-label after upgrade makes the button, named by its value, and keeps the value (element)");

    await set("trailing-icon-label", "Show password");
    assert.deepEqual(await partState(), { tag: "BUTTON", hidden: null, name: "Show password", type: "button" });
    assert.equal(await namedButtons("Show password"), 1);
    assert.equal(await namedButtons("Clear"), 0);
    check("text field: changing trailing-icon-label changes the button's accessible name (element)");

    await set("trailing-icon-label", null);
    assert.deepEqual(await partState(), { tag: "SPAN", hidden: "true", name: null, type: null });
    assert.equal(await namedButtons("Show password"), 0);
    assert.equal(await value(), "typed");
    check("text field: removing trailing-icon-label makes the icon decorative again, and keeps the value (element)");
  }

  // Click, Enter and Space dispatch `trailing`. Renaming a focused button
  // keeps that button, the input and document.activeElement.
  await fresh(page, `<m-text-field id="tl-act" label="Password" type="password" value="secret" trailing-icon='${ICON}' trailing-icon-label="Show password"></m-text-field>`);
  {
    const activation = await trailingActivation(page, "tl-act");
    assert.deepEqual(activation.events, [
      { value: "secret", eventType: "click", bubbles: true, composed: true },
      { value: "secret", eventType: "click", bubbles: true, composed: true },
      { value: "secret", eventType: "click", bubbles: true, composed: true },
    ]);
    check("text field: click, Enter and Space each dispatch trailing with the value, bubbling and composed");

    const focus = await trailingFocus(page, "tl-act");
    assert.deepEqual(focus, {
      focusedBefore: true,
      sameButton: true,
      oldConnected: true,
      sameInput: true,
      focusedAfter: true,
      activeSame: true,
      documentActive: "M-TEXT-FIELD",
      label: "Hide password",
      value: "secret",
    });
    check("text field: renaming the focused trailing button keeps the button, the input and focus");
  }

  await checkTextFieldTrailing(browser.browser()!, check);
  await checkTextFieldWarning(browser.browser()!);
  check("text field: an unlabeled trailing listener warns once in development, never in production");

  // ---------------------------------------------------------------- progress
  await fresh(
    page,
    `<section><m-progress id="p" value="30" aria-label="Uploading photo"></m-progress></section>
     <section><m-progress id="pc" variant="circular" indeterminate aria-label="Syncing"></m-progress></section>
     <section id="factory"></section>`
  );
  {
    const inner = (id: string): Promise<Record<string, string | null>> =>
      page.evaluate((id) => {
        const root = (document.getElementById(id) as HTMLElement).shadowRoot?.firstElementChild as HTMLElement;
        return { now: root.getAttribute("aria-valuenow"), max: root.getAttribute("aria-valuemax") };
      }, id);
    assert.equal(await page.getByRole("progressbar", { name: "Uploading photo" }).count(), 1);
    assert.equal(await page.getByRole("progressbar", { name: "Syncing" }).count(), 1);
    assert.deepEqual(await inner("p"), { now: "30", max: "100" });
    assert.deepEqual(await inner("pc"), { now: null, max: "100" });
    check("progress: a progressbar named by aria-label, with the value attributes the factory sets");

    await page.evaluate(() => document.getElementById("p")?.setAttribute("value", "60"));
    assert.equal((await inner("p")).now, "60");
    assert.equal(await page.evaluate(() => (document.getElementById("p") as HTMLElement & { value: number }).value), 60);
    check("progress: a value attribute change updates aria-valuenow and the live value");

    const live = await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      const p = document.getElementById("p") as HTMLElement & { value: number; indeterminate: boolean };
      for (const name of ["change", "complete"]) p.addEventListener(name, (e) => (w.events as unknown[]).push(e.type));
      const root = p.shadowRoot?.firstElementChild as HTMLElement;
      p.value = 80;
      const now = root.getAttribute("aria-valuenow");
      p.indeterminate = true;
      const indeterminate = root.getAttribute("aria-valuenow");
      p.indeterminate = false;
      return { now, indeterminate, back: root.getAttribute("aria-valuenow"), value: p.value, events: w.events };
    });
    assert.deepEqual(live, { now: "80", indeterminate: null, back: "80", value: 80, events: [] });
    check("progress: setting value and indeterminate updates it and fires no event");

    await page.evaluate(() => document.getElementById("p")?.setAttribute("aria-label", "Downloading"));
    assert.equal(await page.getByRole("progressbar", { name: "Downloading" }).count(), 1);
    assert.equal((await inner("p")).now, "80");
    check("progress: an aria-label change renames it and keeps the live value");

    const parity = await page.evaluate(async () => {
      const w = window as unknown as Win & { mtrl: { createProgress: (c: object) => { element: HTMLElement } } };
      const linear = w.mtrl.createProgress({ value: 80 });
      const circular = w.mtrl.createProgress({ variant: "circular", indeterminate: true });
      document.getElementById("factory")?.append(linear.element, circular.element);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const measure = (root: HTMLElement): Record<string, string | number> => {
        // Not `display`: the circular root is a flex item of the host, so it computes as `flex`.
        const r = root.getBoundingClientRect();
        const c = (root.querySelector("canvas") as HTMLCanvasElement).getBoundingClientRect();
        return { w: r.width, h: r.height, color: getComputedStyle(root).color, canvasW: c.width, canvasH: c.height };
      };
      const shadow = (id: string): HTMLElement =>
        (document.getElementById(id) as HTMLElement).shadowRoot?.firstElementChild as HTMLElement;
      return {
        factory: [measure(linear.element), measure(circular.element)],
        element: [measure(shadow("p")), measure(shadow("pc"))],
      };
    });
    assert.deepEqual(parity.element, parity.factory);
    check("progress: linear and circular render as the factory does with the global stylesheet");

    // The indeterminate circular indicator keeps its track. Its
    // colour is read from a determinate indicator at 0, all track; the
    // indeterminate one, element and factory, must show pixels of it.
    const track = await page.evaluate(async () => {
      const w = window as unknown as Win & { mtrl: { createProgress: (c: object) => { element: HTMLElement } } };
      const empty = w.mtrl.createProgress({ variant: "circular", value: 0 });
      const spinning = w.mtrl.createProgress({ variant: "circular", indeterminate: true });
      document.getElementById("factory")?.append(empty.element, spinning.element);
      await new Promise((r) => setTimeout(r, 300));
      const pixels = (canvas: HTMLCanvasElement): Uint8ClampedArray =>
        (canvas.getContext("2d") as CanvasRenderingContext2D).getImageData(0, 0, canvas.width, canvas.height).data;
      const read = (): { trackColor: string; factory: number; element: number } => {
      // The most frequent opaque colour of the empty ring is its track
      const counts = new Map<string, number>();
      const ring = pixels(empty.element.querySelector("canvas") as HTMLCanvasElement);
      for (let i = 0; i < ring.length; i += 4) {
        if (ring[i + 3]! < 250) continue;
        const key = `${ring[i]},${ring[i + 1]},${ring[i + 2]}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const trackColor = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
      const count = (canvas: HTMLCanvasElement): number => {
        const data = pixels(canvas);
        let n = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3]! >= 250 && `${data[i]},${data[i + 1]},${data[i + 2]}` === trackColor) n++;
        }
        return n;
      };
      const inShadow = (id: string): HTMLCanvasElement =>
        (document.getElementById(id) as HTMLElement).shadowRoot?.querySelector("canvas") as HTMLCanvasElement;
      return { trackColor, factory: count(spinning.element.querySelector("canvas") as HTMLCanvasElement), element: count(inShadow("pc")) };
      };
      // A detached factory keeps its fallback colours until a ResizeObserver reports
      // it, and the canvas is drawn in a frame after that: 300ms was only long
      // enough for both. Read again, for 5s at most, until the track is drawn; the
      // assertion below reports the last reading.
      let result = read();
      for (let i = 0; i < 100 && !(result.trackColor !== "" && result.factory > 20 && result.element > 20); i++) {
        await new Promise((r) => setTimeout(r, 50));
        result = read();
      }
      empty.element.remove();
      spinning.element.remove();
      return result;
    });
    assert.notEqual(track.trackColor, "", "the empty ring has a track colour");
    assert.ok(track.factory > 20 && track.element > 20, `track pixels in the indeterminate indicator: ${JSON.stringify(track)}`);
    check("progress: the indeterminate circular indicator shows its track, factory and element");
  }

  // ---------------------------------------------------------------- loading indicator
  await fresh(
    page,
    `<m-loading-indicator id="li" aria-label="Loading results"></m-loading-indicator>
     <m-loading-indicator id="lc" contained size="64"></m-loading-indicator><section id="factory"></section>`
  );
  {
    assert.equal(await page.getByRole("progressbar", { name: "Loading results" }).count(), 1);
    assert.equal(await page.getByRole("progressbar", { name: "Loading", exact: true }).count(), 1, "the factory's default name");
    check("loading indicator: a progressbar named by aria-label");

    const updated = await page.evaluate(() => {
      const li = document.getElementById("li") as HTMLElement & { component: unknown };
      const before = li.component;
      const root = li.shadowRoot?.firstElementChild as HTMLElement;
      li.setAttribute("size", "96");
      li.setAttribute("value", "0.5");
      const determinate = root.getAttribute("aria-valuenow");
      li.removeAttribute("value");
      li.setAttribute("aria-label", "Loading more");
      return {
        size: root.getBoundingClientRect().width,
        determinate,
        indeterminate: root.getAttribute("aria-valuenow"),
        same: li.component === before,
      };
    });
    assert.deepEqual(updated, { size: 96, determinate: "50", indeterminate: null, same: true });
    assert.equal(await page.getByRole("progressbar", { name: "Loading more" }).count(), 1);
    check("loading indicator: size, value and aria-label changes update it in place");

    const live = await page.evaluate(() => {
      const li = document.getElementById("li") as HTMLElement & {
        value: number | null; stop: () => unknown; component: { isRunning: () => boolean };
      };
      li.value = 0.25;
      const now = li.shadowRoot?.firstElementChild?.getAttribute("aria-valuenow");
      li.stop();
      return { now, running: li.component.isRunning() };
    });
    assert.deepEqual(live, { now: "25", running: false });
    check("loading indicator: the value property and the stop method reach the component");

    const parity = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createLoadingIndicator: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createLoadingIndicator({ contained: true, size: 64 });
      document.getElementById("factory")?.append(factory.element);
      const host = document.getElementById("lc") as HTMLElement;
      const measure = (el: HTMLElement): Record<string, string | number> => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return { w: r.width, h: r.height, bg: s.backgroundColor, color: s.color, radius: s.borderRadius };
      };
      return {
        factory: measure(factory.element),
        element: measure(host.shadowRoot?.firstElementChild as HTMLElement),
        host: host.getBoundingClientRect().height,
      };
    });
    assert.deepEqual(parity.element, parity.factory);
    assert.equal(parity.host, 64, "the host is exactly the indicator's size");
    check("loading indicator: renders as the factory does with the global stylesheet");
  }

  // ---------------------------------------------------------- canvas theme
  // A theme set on a section, with :root light: the canvases draw the
  // section's colours, factory and element, and follow a theme change on it.
  await fresh(
    page,
    `<div id="themed" data-theme="baseline" data-theme-mode="dark">
       <m-progress id="tl" value="50"></m-progress>
       <m-progress id="tli" indeterminate></m-progress>
       <m-progress id="tc" variant="circular" value="50"></m-progress>
       <m-progress id="tci" variant="circular" indeterminate></m-progress>
       <m-loading-indicator id="tload"></m-loading-indicator>
       <section id="factory"></section>
     </div>`
  );
  {
    type Palette = { primary: string; track: string; canvases: Record<string, Record<string, number>> };
    const sample = (): Promise<Palette> =>
      page.evaluate(async () => {
        await new Promise((r) => setTimeout(r, 300));
        const themed = document.getElementById("themed") as HTMLElement;
        const probe = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
        const hex = (name: string): string => {
          probe.fillStyle = "#000";
          probe.fillStyle = getComputedStyle(themed).getPropertyValue(name).trim();
          return probe.fillStyle;
        };
        const histogram = (canvas: HTMLCanvasElement): Record<string, number> => {
          const data = (canvas.getContext("2d") as CanvasRenderingContext2D).getImageData(0, 0, canvas.width, canvas.height).data;
          const counts: Record<string, number> = {};
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3]! < 250) continue;
            const key = `#${[data[i]!, data[i + 1]!, data[i + 2]!].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
            counts[key] = (counts[key] ?? 0) + 1;
          }
          return counts;
        };
        const canvases: Record<string, Record<string, number>> = {};
        for (const id of ["tl", "tli", "tc", "tci", "tload"]) {
          canvases[`element ${id}`] = histogram((document.getElementById(id) as HTMLElement).shadowRoot?.querySelector("canvas") as HTMLCanvasElement);
        }
        for (const [name, el] of Object.entries((window as unknown as { factories: Record<string, HTMLElement> }).factories)) {
          canvases[`factory ${name}`] = histogram(el.querySelector("canvas") as HTMLCanvasElement);
        }
        return { primary: hex("--mtrl-sys-color-primary"), track: hex("--mtrl-sys-color-secondary-container"), canvases };
      });
    await page.evaluate(() => {
      const w = window as unknown as Win & {
        mtrl: { createProgress: (c: object) => { element: HTMLElement }; createLoadingIndicator: (c: object) => { element: HTMLElement } };
      };
      const factories: Record<string, HTMLElement> = {
        tl: w.mtrl.createProgress({ value: 50 }).element,
        tli: w.mtrl.createProgress({ indeterminate: true }).element,
        tc: w.mtrl.createProgress({ variant: "circular", value: 50 }).element,
        tci: w.mtrl.createProgress({ variant: "circular", indeterminate: true }).element,
        tload: w.mtrl.createLoadingIndicator({}).element,
      };
      document.getElementById("factory")?.append(...Object.values(factories));
      (window as unknown as { factories: Record<string, HTMLElement> }).factories = factories;
    });
    const light = await page.evaluate(() => {
      const probe = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
      const hex = (name: string): string => {
        probe.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        return probe.fillStyle;
      };
      return { primary: hex("--mtrl-sys-color-primary"), track: hex("--mtrl-sys-color-secondary-container") };
    });
    const expectPalette = (palette: Palette, not: { primary: string; track: string }, when: string): void => {
      assert.notEqual(palette.primary, not.primary, `${when}: the section's primary differs from the other theme's`);
      for (const [name, counts] of Object.entries(palette.canvases)) {
        const what = `${when}, ${name}: ${JSON.stringify(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 4))}`;
        assert.ok((counts[palette.primary] ?? 0) > 10, `${what} draws the section's primary ${palette.primary}`);
        assert.equal(counts[not.primary] ?? 0, 0, `${what} draws no ${not.primary}`);
        if (name.endsWith("tload")) continue; // a loading indicator has no track
        assert.ok((counts[palette.track] ?? 0) > 10, `${what} draws the section's track ${palette.track}`);
        assert.equal(counts[not.track] ?? 0, 0, `${what} draws no ${not.track}`);
      }
    };
    // The factories were appended just before: their colours arrive from a
    // ResizeObserver and their pixels in a frame after it. Sample again, for 5s at
    // most, until the section's colours are drawn; the last failure is the one reported.
    const dark = await (async (): Promise<Palette> => {
      for (const end = Date.now() + 5000; ;) {
        const palette = await sample();
        try {
          expectPalette(palette, light, "dark section");
          return palette;
        } catch (error) {
          if (Date.now() > end) throw error;
        }
      }
    })();
    check("canvas theme: progress (linear, circular, determinate, indeterminate) and loading indicator draw a dark section's colours with :root light, factory and element");

    await page.evaluate(() => document.getElementById("themed")?.setAttribute("data-theme-mode", "light"));
    expectPalette(await sample(), dark, "section switched to light");
    await page.evaluate(() => document.getElementById("themed")?.setAttribute("data-theme-mode", "dark"));
    expectPalette(await sample(), light, "section switched back to dark");
    check("canvas theme: a theme change on the section redraws them in its new colours");
  }

  // ---------------------------------------------------------------- badge
  await fresh(
    page,
    `<m-badge id="b1" max="99">120</m-badge> <m-badge id="b2" label="New" color="primary"></m-badge>
     <m-badge id="b3" variant="small"></m-badge><section id="factory"></section>`
  );
  {
    const shown = (): Promise<Record<string, string | null>> =>
      page.evaluate(() => {
        const text = (id: string): string | null =>
          (document.getElementById(id) as HTMLElement).shadowRoot?.firstElementChild?.textContent ?? null;
        return { b1: text("b1"), b2: text("b2") };
      });
    assert.equal(await page.getByRole("status").count(), 3);
    assert.deepEqual(await shown(), { b1: "99+", b2: "New" });
    assert.deepEqual(
      await page.evaluate(() => {
        const inner = document.getElementById("b3")?.shadowRoot?.firstElementChild as HTMLElement | null | undefined;
        return inner
          ? { role: inner.getAttribute("role"), label: inner.getAttribute("aria-label"), hidden: inner.getAttribute("aria-hidden"), text: inner.textContent }
          : null;
      }),
      { role: "status", label: "New notification", hidden: null, text: "" }
    );
    check("badge: text or label attribute is the label, max caps it; large and small are statuses, the dot announcing New notification");

    const updated = await page.evaluate(async () => {
      const b1 = document.getElementById("b1") as HTMLElement & { component: unknown };
      const before = b1.component;
      b1.textContent = "5";
      document.getElementById("b2")?.setAttribute("label", "Hot");
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return { same: b1.component === before };
    });
    assert.deepEqual(updated, { same: true });
    assert.deepEqual(await shown(), { b1: "5", b2: "Hot" });
    check("badge: text and label attribute changes update the label in place");

    const live = await page.evaluate(async () => {
      const b2 = document.getElementById("b2") as HTMLElement & { visible: boolean };
      const root = b2.shadowRoot?.firstElementChild as HTMLElement;
      b2.visible = false;
      const hidden = getComputedStyle(root).display;
      // An unrelated change leaves the visibility alone.
      b2.setAttribute("color", "tertiary");
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const kept = b2.visible;
      b2.visible = true;
      return { hidden, kept, visible: b2.visible, display: getComputedStyle(root).display };
    });
    assert.deepEqual(live, { hidden: "none", kept: false, visible: true, display: "flex" });
    check("badge: the visible property hides and shows it; other changes keep it");

    const parity = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createBadge: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createBadge({ label: "Hot", color: "tertiary" });
      document.getElementById("factory")?.append(factory.element);
      const measure = (el: HTMLElement): Record<string, string | number> => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return { w: r.width, h: r.height, bg: s.backgroundColor, color: s.color, radius: s.borderRadius, font: s.font };
      };
      const element = (document.getElementById("b2") as HTMLElement).shadowRoot?.firstElementChild as HTMLElement;
      return { factory: measure(factory.element), element: measure(element) };
    });
    assert.deepEqual(parity.element, parity.factory);
    check("badge: renders as the factory does with the global stylesheet");

    // Baseline declared no status roles, so these had no background.
    // Status roles are harmonised to the theme primary, as M3 custom colours, so high contrast reaches 7:1.
    const status = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createBadge: (c: object) => { element: HTMLElement } } };
      return Object.fromEntries(["success", "warning", "info"].map((color) => {
        const badge = w.mtrl.createBadge({ label: "1", color });
        document.getElementById("factory")?.append(badge.element);
        const s = getComputedStyle(badge.element);
        return [color, { bg: s.backgroundColor, color: s.color }];
      }));
    });
    assert.deepEqual(status, {
      success: { bg: "rgb(0, 107, 94)", color: "rgb(255, 255, 255)" },
      warning: { bg: "rgb(167, 58, 16)", color: "rgb(255, 255, 255)" },
      info: { bg: "rgb(55, 91, 169)", color: "rgb(255, 255, 255)" },
    });
    check("badge: the success, warning and info colours have their background under baseline");
  }

  await checkBadge(page, check);

  // ---------------------------------------------------------------- divider
  await fresh(
    page,
    `<section><m-divider id="d1"></m-divider></section><section><m-divider id="d2" variant="inset"></m-divider></section>
     <section><m-divider id="d3"></m-divider></section><m-divider id="dv" orientation="vertical"></m-divider>
     <section id="factory"></section>`
  );
  {
    assert.equal(await page.getByRole("separator").count(), 4);
    assert.equal(
      await page.evaluate(() => document.getElementById("dv")?.shadowRoot?.firstElementChild?.getAttribute("aria-orientation")),
      "vertical"
    );
    check("divider: a separator, vertical when oriented so");

    const updated = await page.evaluate(() => {
      const d3 = document.getElementById("d3") as HTMLElement & { component: unknown; thickness: number };
      const before = d3.component;
      const root = d3.shadowRoot?.firstElementChild as HTMLElement;
      d3.setAttribute("variant", "middle-inset");
      const margins = [getComputedStyle(root).marginLeft, getComputedStyle(root).marginRight];
      d3.thickness = 2;
      return { margins, height: root.getBoundingClientRect().height, same: d3.component === before };
    });
    assert.deepEqual(updated, { margins: ["16px", "16px"], height: 2, same: true });
    check("divider: variant and thickness changes update it in place");

    const parity = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createDivider: (c: object) => { element: HTMLElement } } };
      const full = w.mtrl.createDivider({});
      const inset = w.mtrl.createDivider({ variant: "inset" });
      document.getElementById("factory")?.append(full.element, inset.element);
      const measure = (el: HTMLElement): Record<string, string | number> => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return { w: r.width, h: r.height, bg: s.backgroundColor, margin: s.margin };
      };
      const shadow = (id: string): HTMLElement =>
        (document.getElementById(id) as HTMLElement).shadowRoot?.firstElementChild as HTMLElement;
      return { factory: [measure(full.element), measure(inset.element)], element: [measure(shadow("d1")), measure(shadow("d2"))] };
    });
    assert.deepEqual(parity.element, parity.factory);
    check("divider: full-width and inset render as the factory does with the global stylesheet");
  }

  // ---------------------------------------------------------------- navigation rail
  await fresh(
    page,
    `<m-navigation-rail id="nr" value="b" aria-label="Main">
       <m-navigation-rail-item value="a" icon='${ICON}'>Inbox</m-navigation-rail-item>
       <m-navigation-rail-item value="b" icon='${ICON}' badge="3" badge-label="3 new">Sent</m-navigation-rail-item>
       <m-navigation-rail-item value="c" icon='${ICON}' href="#starred">Starred</m-navigation-rail-item>
       <m-navigation-rail-item value="d" icon='${ICON}' disabled>Trash</m-navigation-rail-item>
     </m-navigation-rail><section id="factory"></section>`
  );
  {
    type Rail = HTMLElement & { value: string | null; component: unknown; expanded: boolean };
    const nav = page.getByRole("navigation", { name: "Main" });
    assert.equal(await nav.count(), 1);
    assert.equal(await nav.getByRole("button", { name: "Inbox", exact: true }).count(), 1);
    assert.equal(await nav.getByRole("button", { name: "Sent, 3 new", exact: true }).getAttribute("aria-current"), "page");
    assert.equal(await nav.getByRole("link", { name: "Starred", exact: true }).getAttribute("href"), "#starred");
    assert.equal(await nav.getByRole("button", { name: "Trash", exact: true }).isDisabled(), true);
    assert.equal(await nav.locator('[aria-current="page"]').count(), 1);
    check("navigation rail: a navigation landmark named by aria-label; items are buttons or links, value is aria-current");

    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      document.getElementById("nr")?.addEventListener("change", (e) => {
        (w.events as unknown[]).push({ detail: (e as CustomEvent).detail, target: (e.target as Element).id });
      });
    });
    const state = (): Promise<{ events: unknown; value: string | null; attribute: string | null; current: string | undefined }> =>
      page.evaluate(() => {
        const r = document.getElementById("nr") as Rail;
        const current = r.shadowRoot?.querySelector('[aria-current="page"]') as HTMLElement | null;
        return { events: (window as unknown as Win).events, value: r.value, attribute: r.getAttribute("value"), current: current?.dataset.id };
      });
    await nav.getByRole("button", { name: "Inbox", exact: true }).click();
    assert.deepEqual(await state(), { events: [{ detail: { value: "a" }, target: "nr" }], value: "a", attribute: "b", current: "a" });
    check("navigation rail: a click dispatches one change from the host; the live value moves, the attribute stays");

    // WebKit does not focus a button on a click, so reach the item with Tab:
    // the arrow case stays a keyboard case in every engine. The tab stop is
    // the selected item (b), and ArrowDown must leave it for the next item.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press(tabKey);
    assert.deepEqual(await page.evaluate(() => {
      const rail = document.getElementById("nr")!;
      const active = rail.shadowRoot?.activeElement as HTMLElement | null;
      return { inRail: !!active, id: active?.dataset.id };
    }), { inRail: true, id: "b" }, "Tab reaches the selected item");

    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => {
      const rail = document.getElementById("nr")!;
      return (rail.shadowRoot?.activeElement as HTMLElement | null)?.dataset.id;
    }), "c", "ArrowDown moves focus to the next item");
    await page.keyboard.press("Enter");
    assert.deepEqual((await state()).events, [
      { detail: { value: "a" }, target: "nr" },
      { detail: { value: "c" }, target: "nr" },
    ]);
    assert.equal((await state()).current, "c");
    check("navigation rail: arrow keys move focus and Enter selects, dispatching change");

    const silent = await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      const r = document.getElementById("nr") as Rail;
      r.value = "c";
      const after = r.value;
      r.value = "d"; // disabled: not selectable
      return { events: w.events, after, disabled: r.value };
    });
    assert.deepEqual(silent, { events: [], after: "c", disabled: "c" });
    check("navigation rail: setting value fires no event; a disabled item cannot be selected");

    await nav.getByRole("button", { name: "Trash", exact: true }).dispatchEvent("click");
    assert.deepEqual(await state(), { events: [], value: "c", attribute: "b", current: "c" });
    check("navigation rail: a click on a disabled item does nothing");

    await nav.getByRole("button", { name: "Inbox", exact: true }).focus();
    await page.evaluate(() => {
      const r = document.getElementById("nr") as Rail;
      (window as unknown as Record<string, unknown>).__rail = r.component;
      const items = r.querySelectorAll("m-navigation-rail-item");
      items[0].textContent = "Mail";
      items[1].setAttribute("badge", "7");
      items[1].removeAttribute("badge-label");
      items[3].remove();
      const added = document.createElement("m-navigation-rail-item") as HTMLElement & { value: string; icon: string };
      added.value = "e";
      added.icon = items[0].getAttribute("icon") ?? "";
      added.textContent = "Archive";
      r.append(added);
    });
    await settle(page);
    const updated = await page.evaluate(() => {
      const r = document.getElementById("nr") as Rail;
      const items = [...(r.shadowRoot?.querySelectorAll("[data-id]") ?? [])] as HTMLElement[];
      return {
        same: r.component === (window as unknown as Record<string, unknown>).__rail,
        names: items.map((item) => item.getAttribute("aria-label")),
        value: r.value,
        focused: (r.shadowRoot?.activeElement as HTMLElement | null)?.dataset.id,
      };
    });
    assert.deepEqual(updated, { same: true, names: ["Mail", "Sent, 7", "Starred", "Archive"], value: "c", focused: "a" });
    check("navigation rail: children added, removed and relabelled update in place, keeping selection and focus");

    await nav.getByRole("button", { name: "Expand navigation" }).click();
    let expanded = await page.evaluate(() => {
      const r = document.getElementById("nr") as Rail;
      return { attribute: r.hasAttribute("expanded"), property: r.expanded };
    });
    assert.deepEqual(expanded, { attribute: true, property: true });
    await page.evaluate(() => document.getElementById("nr")?.removeAttribute("expanded"));
    expanded = await page.evaluate(() => {
      const r = document.getElementById("nr") as Rail & { component: { isExpanded: () => boolean } };
      return { attribute: r.hasAttribute("expanded"), property: r.component.isExpanded() };
    });
    assert.deepEqual(expanded, { attribute: false, property: false });
    check("navigation rail: the menu button reflects expanded, and the attribute collapses it");

    await page.evaluate(() => {
      const fab = document.createElement("button");
      fab.slot = "header";
      fab.textContent = "Compose";
      document.getElementById("nr")?.prepend(fab);
    });
    await settle(page);
    const header = await page.evaluate(() => {
      const r = document.getElementById("nr") as Rail;
      const slot = r.querySelector("button")?.assignedSlot;
      return { region: slot?.parentElement?.className, value: r.value, items: r.shadowRoot?.querySelectorAll("[data-id]").length };
    });
    assert.match(header.region ?? "", /navigation-rail__header/);
    assert.deepEqual({ value: header.value, items: header.items }, { value: "c", items: 4 });
    check("navigation rail: slot=header content goes in the header, below the menu button");

    const parity = await page.evaluate((icon) => {
      const w = window as unknown as Win & { mtrl: { createNavigationRail: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createNavigationRail({
        items: [{ id: "a", label: "Inbox", icon, active: true }, { id: "b", label: "Sent", icon }],
      });
      document.getElementById("factory")?.append(factory.element);
      const host = document.createElement("m-navigation-rail");
      host.setAttribute("value", "a");
      host.innerHTML = `<m-navigation-rail-item value="a">Inbox</m-navigation-rail-item><m-navigation-rail-item value="b">Sent</m-navigation-rail-item>`;
      host.querySelectorAll("m-navigation-rail-item").forEach((item) => item.setAttribute("icon", icon));
      document.getElementById("factory")?.append(host);
      const measure = (root: HTMLElement): Record<string, string | number> => {
        const item = root.querySelector('[class*="navigation-rail__item"]') as HTMLElement;
        const indicator = root.querySelector('[class*="navigation-rail__indicator"]') as HTMLElement;
        const label = root.querySelector('[class*="navigation-rail__label"]') as HTMLElement;
        const r = root.getBoundingClientRect();
        const i = item.getBoundingClientRect();
        return {
          width: r.width, itemW: i.width, itemH: i.height,
          bg: getComputedStyle(root).backgroundColor,
          indicator: getComputedStyle(indicator).backgroundColor,
          labelColor: getComputedStyle(label).color, labelFont: getComputedStyle(label).font,
        };
      };
      return { factory: measure(factory.element), element: measure(host.shadowRoot?.firstElementChild as HTMLElement) };
    }, ICON);
    assert.deepEqual(parity.element, parity.factory);
    check("navigation rail: renders as the factory does with the global stylesheet");
  }

  // ---------------------------------------------------------------- drawer
  const ACTIVE_ICON = '<svg viewBox="0 0 24 24" width="24" height="24" data-active="true"><path d="M4 4h16v16H4z"/></svg>';
  await fresh(
    page,
    `<m-drawer id="dr" open headline="Mail" value="inbox">
       <m-drawer-item value="inbox" icon='${ICON}' selected-icon='${ACTIVE_ICON}' badge="24">Inbox</m-drawer-item>
       <m-drawer-item value="sent" icon='${ICON}' selected-icon='${ACTIVE_ICON}'>Sent</m-drawer-item>
       <m-drawer-item type="divider"></m-drawer-item>
       <m-drawer-item type="section">Labels</m-drawer-item>
       <m-drawer-item value="family" disabled>Family</m-drawer-item>
     </m-drawer><section id="factory"></section>`
  );
  {
    type Drawer = HTMLElement & { value: string | null; component: unknown };
    const nav = page.getByRole("navigation", { name: "Mail" });
    assert.equal(await nav.count(), 1);
    assert.equal(await nav.getByRole("button", { name: /^Inbox/ }).getAttribute("aria-current"), "page");
    assert.equal(await nav.getByRole("button", { name: "Family" }).isDisabled(), true);
    const structure = await page.evaluate(() => {
      const root = document.getElementById("dr")?.shadowRoot as ShadowRoot;
      return {
        headline: root.querySelector('[class*="drawer__headline"]')?.textContent,
        separators: root.querySelectorAll('hr[role="separator"]').length,
        section: root.querySelector('[class*="drawer__section-label"]')?.textContent,
      };
    });
    assert.deepEqual(structure, { headline: "Mail", separators: 1, section: "Labels" });
    check("drawer: a navigation landmark named by its headline; items, a divider and a section headline; value is aria-current");

    // The active destination shows its selected-icon; the others their icon.
    const activeIcons = (): Promise<{ inbox: boolean; sent: boolean }> =>
      page.evaluate(() => {
        const root = document.getElementById("dr")?.shadowRoot as ShadowRoot;
        const active = (id: string) => !!root.querySelector(`[data-id="${id}"] [class*="drawer__item-icon"] svg[data-active]`);
        return { inbox: active("inbox"), sent: active("sent") };
      });
    assert.deepEqual(await activeIcons(), { inbox: true, sent: false });
    check("drawer: the active destination shows its selected-icon and the others their icon");

    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      document.getElementById("dr")?.addEventListener("change", (e) => {
        (w.events as unknown[]).push({ detail: (e as CustomEvent).detail, target: (e.target as Element).id });
      });
    });
    const state = (): Promise<{ events: unknown; value: string | null; attribute: string | null; current: string | undefined }> =>
      page.evaluate(() => {
        const d = document.getElementById("dr") as Drawer;
        const current = d.shadowRoot?.querySelector('[aria-current="page"]') as HTMLElement | null;
        return { events: (window as unknown as Win).events, value: d.value, attribute: d.getAttribute("value"), current: current?.dataset.id };
      });
    await nav.getByRole("button", { name: "Sent", exact: true }).click();
    assert.deepEqual(await state(), { events: [{ detail: { value: "sent" }, target: "dr" }], value: "sent", attribute: "inbox", current: "sent" });
    assert.deepEqual(await activeIcons(), { inbox: false, sent: true });
    check("drawer: a click dispatches one change from the host; the live value moves, the attribute stays; the selected icons swap");

    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    assert.deepEqual(((await state()).events as unknown[]).at(-1), { detail: { value: "inbox" }, target: "dr" });
    assert.equal(((await state()).events as unknown[]).length, 2);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press(" ");
    assert.deepEqual(await state(), {
      events: [
        { detail: { value: "sent" }, target: "dr" },
        { detail: { value: "inbox" }, target: "dr" },
        { detail: { value: "sent" }, target: "dr" },
      ],
      value: "sent", attribute: "inbox", current: "sent",
    });
    check("drawer: arrow keys move focus and Enter or Space selects, dispatching change once");

    const silent = await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      const d = document.getElementById("dr") as Drawer;
      d.value = "inbox";
      const after = d.value;
      d.value = "family"; // disabled: not selectable
      const disabled = d.value;
      d.value = null;
      return { events: w.events, after, disabled, cleared: d.value };
    });
    assert.deepEqual(silent, { events: [], after: "inbox", disabled: "inbox", cleared: null });
    await nav.getByRole("button", { name: "Family" }).dispatchEvent("click");
    assert.deepEqual((await state()).events, []);
    check("drawer: setting value fires no event and null clears; a disabled item cannot be selected");

    await page.evaluate(() => ((document.getElementById("dr") as Drawer).value = "sent"));
    await nav.getByRole("button", { name: "Sent", exact: true }).focus();
    await page.evaluate(() => {
      const d = document.getElementById("dr") as Drawer;
      (window as unknown as Record<string, unknown>).__drawer = d.component;
      const items = d.querySelectorAll("m-drawer-item");
      items[1].textContent = "Outbox";
      items[0].setAttribute("badge", "25");
      items[4].remove();
      const added = document.createElement("m-drawer-item") as HTMLElement & { value: string };
      added.value = "work";
      added.textContent = "Work";
      d.append(added);
    });
    await settle(page);
    const updated = await page.evaluate(() => {
      const d = document.getElementById("dr") as Drawer;
      const items = [...(d.shadowRoot?.querySelectorAll("[data-id]") ?? [])] as HTMLElement[];
      return {
        same: d.component === (window as unknown as Record<string, unknown>).__drawer,
        labels: items.map((item) => item.textContent),
        value: d.value,
        focused: (d.shadowRoot?.activeElement as HTMLElement | null)?.dataset.id,
      };
    });
    assert.deepEqual(updated, { same: true, labels: ["Inbox25", "Outbox", "Work"], value: "sent", focused: "sent" });
    check("drawer: children added, removed and relabelled update in place, keeping selection and focus");

    const open = await page.evaluate(() => {
      const d = document.getElementById("dr") as Drawer & { component: { isOpen: () => boolean } };
      const root = d.shadowRoot?.firstElementChild as HTMLElement;
      d.removeAttribute("open");
      const closed = { open: d.component.isOpen(), inert: root.hasAttribute("inert") };
      d.setAttribute("open", "");
      d.setAttribute("headline", "Post");
      return { closed, open: d.component.isOpen(), inert: root.hasAttribute("inert"), same: d.component === (window as unknown as Record<string, unknown>).__drawer };
    });
    assert.deepEqual(open, { closed: { open: false, inert: true }, open: true, inert: false, same: true });
    assert.equal(await page.getByRole("navigation", { name: "Post" }).count(), 1);
    check("drawer: open and headline apply in place");

    const parity = await page.evaluate(async (icon) => {
      const w = window as unknown as Win & { mtrl: { createDrawer: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createDrawer({
        open: true, headline: "Mail",
        items: [{ id: "inbox", label: "Inbox", icon, active: true }, { id: "sent", label: "Sent", icon }],
      });
      document.getElementById("factory")?.append(factory.element);
      const host = document.createElement("m-drawer");
      host.setAttribute("open", "");
      host.setAttribute("headline", "Mail");
      host.setAttribute("value", "inbox");
      host.innerHTML = `<m-drawer-item value="inbox">Inbox</m-drawer-item><m-drawer-item value="sent">Sent</m-drawer-item>`;
      host.querySelectorAll("m-drawer-item").forEach((item) => item.setAttribute("icon", icon));
      document.getElementById("factory")?.append(host);
      await new Promise((r) => setTimeout(r, 700)); // the width spring
      const measure = (root: HTMLElement): Record<string, string | number> => {
        const sheet = root.querySelector('[class*="drawer__sheet"]') as HTMLElement;
        const item = root.querySelector('[class*="drawer__item"]') as HTMLElement;
        const indicator = root.querySelector('[class*="drawer__active-indicator"]') as HTMLElement;
        const headline = root.querySelector('[class*="drawer__headline"]') as HTMLElement;
        const r = root.getBoundingClientRect();
        const i = item.getBoundingClientRect();
        return {
          width: r.width, itemW: i.width, itemH: i.height,
          bg: getComputedStyle(sheet).backgroundColor,
          indicator: getComputedStyle(indicator).backgroundColor,
          itemColor: getComputedStyle(item).color,
          headline: getComputedStyle(headline).font,
        };
      };
      return { factory: measure(factory.element), element: measure(host.shadowRoot?.firstElementChild as HTMLElement) };
    }, ICON);
    assert.deepEqual(parity.element, parity.factory);
    check("drawer: renders as the factory does with the global stylesheet");
  }

  // ---------------------------------------------------------------- top app bar
  await fresh(
    page,
    `<div class="stage" id="tstage"><m-top-app-bar id="tb" headline="Fallback" aria-label="Mail bar">
       <m-icon-button slot="leading" aria-label="Menu" icon='${ICON}'></m-icon-button>
       Inbox
       <m-icon-button slot="trailing" aria-label="Search" icon='${ICON}'></m-icon-button>
       <m-icon-button slot="trailing" aria-label="More" icon='${ICON}'></m-icon-button>
     </m-top-app-bar></div>
     <div class="stage" id="scroller"><div class="stage"></div><div class="stage"></div></div>
     <div class="stage" id="fstage"></div>`
  );
  {
    type Bar = HTMLElement & { component: unknown; setScrollState: (scrolled: boolean) => unknown };
    const banner = page.getByRole("banner", { name: "Mail bar" });
    assert.equal(await banner.count(), 1);
    assert.equal(await page.getByRole("heading", { level: 1, name: "Inbox" }).count(), 1);
    const regions = await page.evaluate(() => {
      const bar = document.getElementById("tb") as Bar;
      const region = (label: string): string | undefined =>
        bar.querySelector(`[aria-label="${label}"]`)?.assignedSlot?.parentElement?.className;
      const fallback = bar.shadowRoot?.querySelector("h1 span") as HTMLElement;
      return { menu: region("Menu"), search: region("Search"), more: region("More"), fallbackHidden: fallback.hidden };
    });
    assert.match(regions.menu ?? "", /top-app-bar__leading/);
    assert.match(regions.search ?? "", /top-app-bar__trailing/);
    assert.match(regions.more ?? "", /top-app-bar__trailing/);
    assert.equal(regions.fallbackHidden, true);
    check("top app bar: a banner; leading, headline and trailing content in their regions");

    await page.evaluate(() => {
      const bar = document.getElementById("tb") as Bar;
      for (const node of [...bar.childNodes]) if (node.nodeType === Node.TEXT_NODE) node.remove();
    });
    await settle(page);
    assert.equal(await page.getByRole("heading", { level: 1, name: "Fallback" }).count(), 1);
    await page.evaluate(() => document.getElementById("tb")?.setAttribute("headline", "Updated"));
    assert.equal(await page.getByRole("heading", { level: 1, name: "Updated" }).count(), 1);
    check("top app bar: headline is the text while there is no headline content, and updates in place");

    const type = await page.evaluate(() => {
      const bar = document.getElementById("tb") as Bar;
      const before = bar.component;
      bar.setAttribute("type", "large");
      const root = bar.shadowRoot?.firstElementChild as HTMLElement;
      const rows = root.querySelectorAll('[class*="top-app-bar__row"]').length;
      const menu = bar.querySelector('[aria-label="Menu"]')?.assignedSlot?.parentElement?.className;
      return { same: bar.component === before, large: root.className.includes("top-app-bar--large"), rows, menu, height: root.getBoundingClientRect().height };
    });
    assert.equal(type.same, true);
    assert.equal(type.large, true);
    assert.equal(type.rows, 2);
    assert.match(type.menu ?? "", /top-app-bar__leading/);
    check("top app bar: type changes in place and keeps the slotted content");

    const scrolled = await page.evaluate(async () => {
      const bar = document.getElementById("tb") as Bar;
      bar.setAttribute("type", "small");
      bar.setAttribute("scroll-target", "scroller");
      const root = (): HTMLElement => bar.shadowRoot?.firstElementChild as HTMLElement;
      const is = (): boolean => root().className.includes("top-app-bar--scrolled");
      const before = is();
      const scroller = document.getElementById("scroller") as HTMLElement;
      // The bar follows the `scroll` event, which the browser sends in its next
      // rendering step, not at the assignment: 5s at most for it, then the reading
      // is asserted below.
      const until = async (ready: () => boolean): Promise<void> => {
        for (let i = 0; i < 250 && !ready(); i++) await new Promise((r) => setTimeout(r, 20));
      };
      scroller.scrollTop = 100;
      await until(() => is());
      const down = is();
      scroller.scrollTop = 0;
      await until(() => !is());
      const up = is();
      bar.setScrollState(true);
      return { before, down, up, manual: is() };
    });
    assert.deepEqual(scrolled, { before: false, down: true, up: false, manual: true });
    check("top app bar: scroll-target follows an element's scroll; setScrollState() drives it by script");

    const parity = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createTopAppBar: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createTopAppBar({ title: "Inbox", scrollable: false });
      document.getElementById("fstage")?.append(factory.element);
      const bar = document.getElementById("tb") as Bar;
      bar.remove();
      const host = document.createElement("m-top-app-bar");
      host.setAttribute("no-scroll", "");
      host.textContent = "Inbox";
      document.getElementById("tstage")?.append(host);
      const measure = (root: HTMLElement): Record<string, string | number> => {
        const headline = root.querySelector("h1") as HTMLElement;
        const r = root.getBoundingClientRect();
        const h = headline.getBoundingClientRect();
        return {
          width: r.width, height: r.height, headlineH: h.height,
          bg: getComputedStyle(root).backgroundColor,
          color: getComputedStyle(headline).color, font: getComputedStyle(headline).font,
        };
      };
      return { factory: measure(factory.element), element: measure(host.shadowRoot?.firstElementChild as HTMLElement) };
    });
    assert.deepEqual(parity.element, parity.factory);
    check("top app bar: renders as the factory does with the global stylesheet");
  }

  // ---------------------------------------------------------------- bottom app bar
  await fresh(
    page,
    `<div class="stage"><m-bottom-app-bar id="bb" aria-label="Actions">
       <m-icon-button aria-label="Archive" icon='${ICON}'></m-icon-button>
       <m-icon-button aria-label="Delete" icon='${ICON}'></m-icon-button>
       <m-fab slot="fab" aria-label="Compose" icon='${ICON}'></m-fab>
     </m-bottom-app-bar></div><div class="stage" id="fstage"></div>`
  );
  {
    type Bar = HTMLElement & { component: unknown; hide: () => unknown; show: () => unknown };
    const toolbar = page.getByRole("toolbar", { name: "Actions" });
    assert.equal(await toolbar.count(), 1);
    const regions = await page.evaluate(() => {
      const bar = document.getElementById("bb") as Bar;
      const region = (label: string): string | undefined =>
        bar.querySelector(`[aria-label="${label}"]`)?.assignedSlot?.parentElement?.className;
      const root = bar.shadowRoot?.firstElementChild as HTMLElement;
      return { archive: region("Archive"), del: region("Delete"), fab: region("Compose"), withFab: root.className.includes("--with-fab") };
    });
    assert.match(regions.archive ?? "", /bottom-app-bar__actions/);
    assert.match(regions.del ?? "", /bottom-app-bar__actions/);
    assert.match(regions.fab ?? "", /bottom-app-bar__fab-container/);
    assert.equal(regions.withFab, true);
    check("bottom app bar: a toolbar; actions and the FAB in their regions");

    await page.evaluate(() => document.querySelector("#bb m-fab")?.remove());
    await settle(page);
    const without = await page.evaluate(() => {
      const bar = document.getElementById("bb") as Bar;
      return (bar.shadowRoot?.firstElementChild as HTMLElement).className.includes("--with-fab");
    });
    assert.equal(without, false);
    check("bottom app bar: the bar follows whether a FAB is slotted");

    const methods = await page.evaluate(() => {
      const bar = document.getElementById("bb") as Bar;
      const root = (): HTMLElement => bar.shadowRoot?.firstElementChild as HTMLElement;
      bar.hide();
      const hidden = root().className.includes("--hidden");
      bar.show();
      const shown = !root().className.includes("--hidden");
      const before = bar.component;
      bar.setAttribute("fab-position", "center");
      return { hidden, shown, recreated: bar.component !== before, center: root().className.includes("--fab-center") };
    });
    assert.deepEqual(methods, { hidden: true, shown: true, recreated: true, center: true });
    check("bottom app bar: hide() and show(); fab-position recreates the bar");

    const parity = await page.evaluate((icon) => {
      const w = window as unknown as Win & {
        mtrl: {
          createBottomAppBar: (c: object) => { element: HTMLElement; addAction: (e: HTMLElement) => unknown; addFab: (e: HTMLElement) => unknown };
          createIconButton: (c: object) => { element: HTMLElement };
          createFab: (c: object) => { element: HTMLElement };
        };
      };
      const factory = w.mtrl.createBottomAppBar({});
      factory.addAction(w.mtrl.createIconButton({ icon, ariaLabel: "Archive" }).element);
      factory.addFab(w.mtrl.createFab({ icon, ariaLabel: "Compose" }).element);
      document.getElementById("fstage")?.append(factory.element);
      const bar = document.getElementById("bb") as Bar;
      bar.removeAttribute("fab-position");
      const fab = document.createElement("m-fab");
      fab.slot = "fab";
      fab.setAttribute("icon", icon);
      fab.setAttribute("aria-label", "Compose");
      bar.append(fab);
      return new Promise<{ factory: Record<string, string | number>; element: Record<string, string | number> }>((resolve) =>
        requestAnimationFrame(() => {
          const measure = (root: HTMLElement): Record<string, string | number> => {
            const r = root.getBoundingClientRect();
            const style = getComputedStyle(root);
            return { width: r.width, height: r.height, bg: style.backgroundColor, radius: style.borderTopLeftRadius, shadow: style.boxShadow };
          };
          resolve({ factory: measure(factory.element), element: measure(bar.shadowRoot?.firstElementChild as HTMLElement) });
        })
      );
    }, ICON);
    assert.deepEqual(parity.element, parity.factory);
    check("bottom app bar: renders as the factory does with the global stylesheet");
  }

  // ---------------------------------------------------------------- toolbar
  await fresh(
    page,
    `<div class="stage"><button id="before">Before</button>
     <m-toolbar id="tb" variant="floating" color="vibrant" aria-label="Formatting">
       <m-icon-button aria-label="Bold" icon='${ICON}' toggle selected></m-icon-button>
       <m-icon-button aria-label="Italic" icon='${ICON}'></m-icon-button>
       <m-icon-button aria-label="Strike" icon='${ICON}' disabled></m-icon-button>
       <m-icon-button aria-label="Underline" icon='${ICON}'></m-icon-button>
       <m-fab slot="fab" aria-label="Compose" icon='${ICON}'></m-fab>
       <m-menu slot="overflow"><m-menu-item value="a">Align</m-menu-item></m-menu>
     </m-toolbar><button id="after">After</button></div><div class="stage" id="fstage"></div>`
  );
  {
    type Tb = HTMLElement & { component: { overflowButton: HTMLElement | null } | null; hide: () => unknown; show: () => unknown };
    assert.equal(await page.getByRole("toolbar", { name: "Formatting" }).count(), 1);
    // Where focus is: an item's host, the FAB's, or the overflow button inside the toolbar.
    const focused = (): Promise<string | null> =>
      page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        if (active?.id === "tb") return `overflow:${active.shadowRoot?.activeElement?.getAttribute("aria-label")}`;
        return active?.getAttribute("aria-label") ?? active?.id ?? null;
      });
    await settle(page);

    await page.focus("#before");
    await page.keyboard.press(tabKey);
    assert.equal(await focused(), "Bold");
    await page.keyboard.press("ArrowRight");
    assert.equal(await focused(), "Italic");
    await page.keyboard.press("ArrowRight");
    assert.equal(await focused(), "Underline", "the disabled item is skipped");
    await page.keyboard.press("End");
    assert.equal(await focused(), "overflow:More options");
    await page.keyboard.press("Home");
    assert.equal(await focused(), "Bold");
    await page.keyboard.press("ArrowRight");
    check("toolbar: one tab stop over <m-icon-button> hosts; arrows, Home and End; disabled skipped");

    await page.keyboard.press(tabKey);
    assert.equal(await focused(), "Compose", "Tab leaves the toolbar for the FAB");
    await page.keyboard.press(tabKey);
    assert.equal(await focused(), "after");
    await page.keyboard.press(`Shift+${tabKey}`);
    await page.keyboard.press(`Shift+${tabKey}`);
    assert.equal(await focused(), "Italic", "Shift+Tab comes back to the item focused last");
    await page.focus("#tb m-fab");
    await page.keyboard.press("ArrowLeft");
    assert.equal(await focused(), "Compose", "the FAB is outside the toolbar's arrows");
    check("toolbar: the FAB is its own tab stop; the toolbar keeps the one focused last");

    const overflow = await page.evaluate(async () => {
      const tb = document.getElementById("tb") as Tb;
      const menu = tb.querySelector("m-menu") as HTMLElement & { anchor: unknown };
      const button = tb.component?.overflowButton ?? null;
      const anchored = !!button && menu.anchor === button;
      button?.click();
      await new Promise((r) => setTimeout(r, 100));
      // The menu marks its anchor itself ("true", which ARIA reads as "menu")
      const popup = button?.getAttribute("aria-haspopup");
      return { anchored, popup: popup === "true" || popup === "menu", open: menu.hasAttribute("open") };
    });
    assert.deepEqual(overflow, { anchored: true, popup: true, open: true });
    // The menu handles keys once it has taken focus, about 120ms after it opens,
    // later than the 100ms above. Escape used to be sent regardless, with nothing
    // asserted, and a menu left open reached the checks that follow.
    // (Focus is read in the menu's shadow root: its host does not match :focus-within
    // while the surface is in the top layer.)
    const overflowMenu = (): Promise<{ focused: boolean; open: boolean }> => page.evaluate(() => {
      const menu = (document.getElementById("tb") as HTMLElement).querySelector("m-menu") as HTMLElement;
      return { focused: !!menu.shadowRoot?.activeElement?.closest('[role="menu"]'), open: menu.hasAttribute("open") };
    });
    for (const end = Date.now() + 5000; Date.now() < end && !(await overflowMenu()).focused;) await settle(page);
    assert.equal((await overflowMenu()).focused, true, "toolbar: the open overflow menu takes focus");
    await page.keyboard.press("Escape");
    for (const end = Date.now() + 5000; Date.now() < end && (await overflowMenu()).open;) await settle(page);
    assert.equal((await overflowMenu()).open, false, "toolbar: Escape closes the overflow menu");
    check("toolbar: slot=overflow's <m-menu> is anchored to the overflow button, opens from it and closes on Escape");

    const colours = await page.evaluate(() => {
      const tb = document.getElementById("tb") as Tb;
      const inner = (label: string): HTMLElement =>
        (tb.querySelector(`[aria-label="${label}"]`) as HTMLElement).shadowRoot?.firstElementChild as HTMLElement;
      const bar = tb.shadowRoot?.querySelector(".mtrl-toolbar__bar") as HTMLElement;
      const role = (name: string): string => {
        const probe = document.createElement("div");
        probe.style.color = `var(--mtrl-sys-color-${name})`;
        document.body.append(probe);
        const value = getComputedStyle(probe).color;
        probe.remove();
        return value;
      };
      return {
        container: getComputedStyle(bar).backgroundColor === role("primary-container"),
        standard: getComputedStyle(inner("Italic")).color === role("on-primary-container"),
        selected: getComputedStyle(inner("Bold")).color === role("on-surface"),
        selectedContainer: getComputedStyle(inner("Bold")).backgroundColor === role("surface-container"),
      };
    });
    assert.deepEqual(colours, { container: true, standard: true, selected: true, selectedContainer: true });
    check("toolbar: vibrant colours reach the <m-icon-button> shadow roots");

    const visibility = await page.evaluate(async () => {
      const tb = document.getElementById("tb") as Tb;
      const seen: string[] = [];
      tb.addEventListener("hide", () => seen.push("hide"));
      tb.addEventListener("show", () => seen.push("show"));
      tb.hide();
      const root = tb.shadowRoot?.firstElementChild as HTMLElement;
      const inert = root.hasAttribute("inert");
      tb.show();
      tb.setAttribute("flat", "");
      const flat = !root.className.includes("--elevated");
      tb.removeAttribute("flat");
      return { seen, inert, flat, elevated: root.className.includes("--elevated") };
    });
    assert.deepEqual(visibility, { seen: ["hide", "show"], inert: true, flat: true, elevated: true });
    check("toolbar: hide() and show() dispatch hide and show; flat removes the elevation in place");

    const parity = await page.evaluate((icon) => {
      const w = window as unknown as Win & {
        mtrl: {
          createToolbar: (c: object) => { element: HTMLElement; bar: HTMLElement };
          createFab: (c: object) => { element: HTMLElement };
        };
      };
      const factory = w.mtrl.createToolbar({
        variant: "floating",
        color: "vibrant",
        items: ["Bold", "Italic", "Strike", "Underline"].map((ariaLabel) => ({ icon, ariaLabel })),
        fab: w.mtrl.createFab({ icon, ariaLabel: "Compose" }),
        overflow: () => null,
      });
      document.getElementById("fstage")?.append(factory.element);
      const tb = document.getElementById("tb") as Tb;
      return new Promise<{ factory: Record<string, string | number>; element: Record<string, string | number> }>((resolve) =>
        requestAnimationFrame(() => {
          const measure = (root: HTMLElement): Record<string, string | number> => {
            const bar = root.querySelector(".mtrl-toolbar__bar") as HTMLElement;
            const r = root.getBoundingClientRect();
            const b = bar.getBoundingClientRect();
            const style = getComputedStyle(bar);
            return { width: r.width, height: r.height, barWidth: b.width, bg: style.backgroundColor, radius: style.borderTopLeftRadius, shadow: style.boxShadow, padding: style.padding, gap: style.gap };
          };
          resolve({ factory: measure(factory.element), element: measure(tb.shadowRoot?.firstElementChild as HTMLElement) });
        })
      );
    }, ICON);
    assert.deepEqual(parity.element, parity.factory);
    check("toolbar: renders as the factory does with the global stylesheet");
  }

  await checkToolbarItemShape(page, check);

  await checkToolbarCollapse(page, check);

  await checkBottomAppBarToolbarContrast(page, check);

  await checkTabBadge(page, check);

  await checkDrawerBadge(page, check);

  await checkButtonIconPosition(page, check);

  await checkSheetVariant(page, check);

  await checkButtonToggle(page, check);

  await checkButtonGroupPress(page, check);

  // The rows the roving rule must get right. Read in the same turn as
  // connect, before the browser's own slotchange microtask.
  {
    const roving = await page.evaluate((icon) => {
      const host = document.getElementById("host")!;
      host.replaceChildren();
      const tb = document.createElement("m-toolbar") as HTMLElement & {
        component: { overflowButton: HTMLElement | null } | null;
      };
      tb.id = "roving";
      tb.setAttribute("aria-label", "Roving");
      tb.innerHTML =
        `<m-menu id="overflow" slot="overflow"><m-menu-item value="a">Align</m-menu-item></m-menu>` +
        `<m-icon-button id="disabled" aria-label="First" icon='${icon}' disabled></m-icon-button>` +
        `<div id="wrap"><button id="inner" type="button">Inner</button></div>` +
        `<span id="plain">Note</span>`;
      host.append(tb);
      const attr = (id: string): string | null => document.getElementById(id)?.getAttribute("tabindex") ?? null;
      const seen = [tb, ...Array.from(tb.querySelectorAll("*")), ...Array.from(tb.shadowRoot?.querySelectorAll("*") ?? [])];
      return {
        menu: attr("overflow"),
        disabled: attr("disabled"),
        wrap: attr("wrap"),
        inner: attr("inner"),
        plain: attr("plain"),
        overflowButton: tb.component?.overflowButton?.getAttribute("tabindex") ?? null,
        zeros: seen.filter((node) => node.getAttribute("tabindex") === "0").map((node) => node.id || node.localName),
      };
    }, ICON);
    assert.equal(roving.menu, null, "the overflow menu carries no tabindex the toolbar wrote");
    assert.equal(roving.wrap, null, "the wrapper carries no tabindex the toolbar wrote");
    assert.equal(roving.plain, null, "the span carries no tabindex the toolbar wrote");
    assert.equal(roving.disabled, "-1", "the disabled item is -1");
    assert.equal(roving.inner, "0", "the first enabled control is the tab stop");
    assert.equal(roving.overflowButton, "-1", "the overflow button is a target and not the tab stop");
    assert.deepEqual(roving.zeros, ["inner"], "exactly one tab stop");
    check("toolbar: one tab stop on the first enabled control; overflow, wrapper and text are not targets");
  }

  // ---------------------------------------------------------------- list
  await fresh(
    page,
    `<m-list id="l" aria-label="Fruits" value="b">
       <m-list-item value="a" supporting-text="Red" leading-icon='${ICON}'>Apple</m-list-item>
       <m-list-item value="b" overline="Yellow">Banana</m-list-item>
       <m-list-item value="c" trailing-text="100+" disabled>Cherry</m-list-item>
     </m-list>
     <m-list id="m" selection="multiple" aria-label="Multi">
       <m-list-item value="x" selected>Ex</m-list-item><m-list-item value="y">Why</m-list-item><m-list-item value="z" selected>Zed</m-list-item>
     </m-list>
     <m-list id="n" selection="none" aria-label="Plain">
       <m-list-item>One</m-list-item><m-list-item kind="divider"></m-list-item>
       <m-list-item kind="subheader">Section</m-list-item><m-list-item>Two</m-list-item>
     </m-list>
     <section id="factory"></section>`
  );
  {
    type List = HTMLElement & { value: string | null; values: string[]; component: unknown };
    const fruits = page.getByRole("list", { name: "Fruits" });
    assert.equal(await fruits.count(), 1);
    assert.equal(await fruits.getByRole("listitem").count(), 3);
    assert.equal(await fruits.getByRole("button", { name: "Banana", pressed: true }).count(), 1);
    assert.equal(await fruits.getByRole("button", { name: "Apple", pressed: false }).count(), 1);
    assert.equal(await fruits.getByRole("button", { name: "Cherry" }).isDisabled(), true);
    const anatomy = await page.evaluate(() => {
      const root = (document.getElementById("l") as HTMLElement).shadowRoot as ShadowRoot;
      const text = (selector: string): string | undefined => root.querySelector(selector)?.textContent ?? undefined;
      return {
        supporting: text('[class*="list__supporting"]'),
        overline: text('[class*="list__overline"]'),
        trailing: text('[class*="list__trailing--text"]'),
        icon: !!root.querySelector('[class*="list__leading--icon"] svg'),
      };
    });
    assert.deepEqual(anatomy, { supporting: "Red", overline: "Yellow", trailing: "100+", icon: true });
    check("list: a list named by aria-label; children declare rows with their anatomy, value selects one");

    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      for (const type of ["activate", "change"]) {
        document.getElementById("l")?.addEventListener(type, (e) => {
          (w.events as unknown[]).push({ type, detail: (e as CustomEvent).detail, target: (e.target as Element).id });
        });
      }
    });
    await fruits.getByRole("button", { name: "Apple" }).click();
    let state = await page.evaluate(() => {
      const l = document.getElementById("l") as List;
      return { events: (window as unknown as Win).events, value: l.value, values: l.values, attribute: l.getAttribute("value") };
    });
    assert.deepEqual(state, {
      events: [
        { type: "activate", detail: { value: "a" }, target: "l" },
        { type: "change", detail: { value: "a", values: ["a"] }, target: "l" },
      ],
      value: "a", values: ["a"], attribute: "b",
    });
    check("list: a click dispatches activate, then change with the moved selection; the attribute stays");

    await page.keyboard.press("ArrowDown");
    const focused = await page.evaluate(() => (document.getElementById("l")?.shadowRoot?.activeElement as HTMLElement | null)?.getAttribute("aria-labelledby"));
    assert.ok(focused);
    await page.evaluate(() => ((window as unknown as Win).events = []));
    await page.keyboard.press("Space");
    state = await page.evaluate(() => {
      const l = document.getElementById("l") as List;
      return { events: (window as unknown as Win).events, value: l.value, values: l.values, attribute: l.getAttribute("value") };
    });
    assert.deepEqual((state.events as unknown[]).at(-1), { type: "change", detail: { value: "b", values: ["b"] }, target: "l" });
    assert.equal(await fruits.getByRole("button", { name: "Banana", pressed: true }).count(), 1);
    check("list: an arrow key moves focus to the next row and Space selects it");

    await page.evaluate(() => ((window as unknown as Win).events = []));
    await fruits.getByRole("button", { name: "Cherry" }).click({ force: true });
    assert.deepEqual(await page.evaluate(() => [(window as unknown as Win).events, (document.getElementById("l") as List).value]), [[], "b"]);
    check("list: a disabled row dispatches nothing");

    const silent = await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      const l = document.getElementById("l") as List;
      l.value = "a";
      const single = l.values;
      l.values = ["b", "a"];
      const first = l.value;
      l.value = null;
      return { events: w.events, single, first, cleared: [l.value, l.values] };
    });
    assert.deepEqual(silent, { events: [], single: ["a"], first: "b", cleared: [null, []] });
    check("list: setting value or values fires no event; a single list keeps the first value");

    const disabled = await page.evaluate(async () => {
      const l = document.getElementById("l") as List;
      const before = l.component;
      const read = (): boolean[] => [...(l.shadowRoot?.querySelectorAll("button") ?? [])].map((b) => b.disabled);
      l.setAttribute("disabled", "");
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const on = read();
      l.removeAttribute("disabled");
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return { on, off: read(), same: l.component === before };
    });
    assert.deepEqual(disabled, { on: [true, true, true], off: [false, false, true], same: true });
    check("list: disabled disables every row in place, and its removal keeps the rows' own");

    const multi = page.getByRole("list", { name: "Multi" });
    assert.deepEqual(await page.evaluate(() => (document.getElementById("m") as List).values), ["x", "z"]);
    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      document.getElementById("m")?.addEventListener("change", (e) => (w.events as unknown[]).push((e as CustomEvent).detail));
    });
    await multi.getByRole("button", { name: "Why" }).click();
    await multi.getByRole("button", { name: "Ex" }).click();
    const picked = await page.evaluate(() => ({ events: (window as unknown as Win).events, value: (document.getElementById("m") as List).value }));
    assert.deepEqual(picked, {
      events: [{ value: "x", values: ["x", "y", "z"] }, { value: "y", values: ["y", "z"] }],
      value: "y",
    });
    check("list: selection=multiple toggles rows; items' selected are the default, values come in row order");

    const plain = page.getByRole("list", { name: "Plain" });
    assert.equal(await plain.getByRole("button").count(), 0);
    assert.equal(await plain.getByRole("separator").count(), 1);
    assert.equal(await plain.getByRole("listitem").count(), 2);
    assert.equal(await plain.getByText("Section", { exact: true }).count(), 1);
    check("list: selection=none renders rows that are not interactive, with a divider and a subheader");

    const updated = await page.evaluate(async () => {
      const l = document.getElementById("l") as List;
      l.value = "b";
      const before = l.component;
      const item = document.createElement("m-list-item") as HTMLElement & { value: string; supportingText: string };
      item.value = "d";
      item.supportingText = "Brown";
      item.textContent = "Date";
      l.append(item);
      l.querySelector('[value="a"]')?.remove();
      const banana = l.querySelector('[value="b"]') as HTMLElement;
      banana.textContent = "Blueberry";
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const buttons = [...(l.shadowRoot?.querySelectorAll('[role="listitem"]') ?? [])].map((row) => row.querySelector('[class*="list__headline"]')?.textContent);
      return { same: l.component === before, buttons, value: l.value, supporting: item.getAttribute("supporting-text") };
    });
    assert.deepEqual(updated, { same: true, buttons: ["Blueberry", "Cherry", "Date"], value: "b", supporting: "Brown" });
    assert.equal(await fruits.getByRole("button", { name: "Blueberry", pressed: true }).count(), 1);
    check("list: items added, removed and changed update in place and keep the selection");

    const removed = await page.evaluate(async () => {
      const l = document.getElementById("l") as List;
      l.querySelector('[value="b"]')?.remove();
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return l.value;
    });
    assert.equal(removed, null);
    check("list: removing the selected item clears it from the selection");

    await settle(page);
    const renamed = await page.evaluate(() => {
      const l = document.getElementById("l") as List;
      const before = l.component;
      l.setAttribute("aria-label", "Produce");
      return l.component === before;
    });
    assert.equal(renamed, true);
    assert.equal(await page.getByRole("list", { name: "Produce" }).count(), 1);
    check("list: aria-label updates in place");

    // Same look as the factory in light DOM with the full stylesheet.
    const parity = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createList: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createList({
        ariaLabel: "Factory",
        items: [{ id: "x", headline: "Ex" }, { id: "y", headline: "Why", supportingText: "Two" }, { id: "z", headline: "Zed" }],
        multiSelect: true,
        initialSelection: ["x", "z"],
      });
      document.getElementById("factory")?.append(factory.element);
      const element = (document.getElementById("m") as HTMLElement & { values: string[] });
      element.values = ["x", "z"];
      element.querySelector('[value="y"]')?.setAttribute("supporting-text", "Two");
      return new Promise<{ factory: string[][]; element: string[][] }>((resolve) =>
        requestAnimationFrame(() => {
          const look = (root: ParentNode): string[][] =>
            [...root.querySelectorAll('[role="listitem"]')].map((row) => {
              const style = getComputedStyle(row);
              const headline = getComputedStyle(row.querySelector('[class*="list__headline"]') as HTMLElement);
              return [String(row.getBoundingClientRect().height), style.backgroundColor, style.paddingLeft, headline.color, headline.fontSize, headline.lineHeight];
            });
          resolve({ factory: look(factory.element), element: look(element.shadowRoot as ShadowRoot) });
        })
      );
    });
    assert.equal(parity.element.length, 3);
    assert.deepEqual(parity.element, parity.factory);
    check("list: rows match the factory's size and colours, selected and not");
  }

  // The segmented list's shape (m3.material.io/components/lists/specs, 2026-10-02).
  // An unselected row is 4px where it meets another row and 16px on the outer
  // corners of a run; hover is 12px; focus and press are 16px. A selected row
  // is 16px on every corner, including hover, focus and press. The state layer
  // and the focus ring take that same radius. Factory and element, both directions.
  {
    const items = ["Network", "Connected", "Sound", "Privacy"] as const;
    const rest = {
      Network: "16px 16px 4px 4px",
      Connected: "4px 4px 4px 4px",
      Sound: "16px 16px 16px 16px",
      Privacy: "4px 4px 16px 16px",
    };
    const markup = (dir: string): string =>
      `<div dir="${dir}"><m-list id="shape-${dir}" variant="segmented" aria-label="Element ${dir}" value="c">${
        items.map((label, i) => `<m-list-item value="${"abcd"[i]}">${label}</m-list-item>`).join("")
      }</m-list></div>`;
    type RowShape = {
      headline: string; row: string; action: string; layer: string;
      opacity: string; inset: string; outlineWidth: string; outlineStyle: string;
      focusVisible: boolean; boxDelta: number;
    };
    const read = (listName: string): Promise<RowShape[]> => page.evaluate((listName) => {
      const list = document.querySelector(`[aria-label="${listName}"]`);
      const root = (list?.shadowRoot ?? list) as ParentNode;
      const four = (style: CSSStyleDeclaration): string => [
        style.borderTopLeftRadius, style.borderTopRightRadius,
        style.borderBottomRightRadius, style.borderBottomLeftRadius,
      ].join(" ");
      return [...root.querySelectorAll('[role="listitem"]')].map((row) => {
        const action = row.querySelector("button") as HTMLElement;
        const layer = getComputedStyle(action, "::before");
        const actionStyle = getComputedStyle(action);
        const rowBox = row.getBoundingClientRect();
        const actionBox = action.getBoundingClientRect();
        return {
          headline: row.querySelector('[class*="headline"]')?.textContent ?? "",
          row: four(getComputedStyle(row)),
          action: four(actionStyle),
          layer: four(layer),
          opacity: layer.opacity,
          inset: [layer.top, layer.right, layer.bottom, layer.left].join(" "),
          outlineWidth: actionStyle.outlineWidth,
          outlineStyle: actionStyle.outlineStyle,
          focusVisible: action.matches(":focus-visible"),
          boxDelta: Math.max(
            Math.abs(rowBox.left - actionBox.left), Math.abs(rowBox.top - actionBox.top),
            Math.abs(rowBox.width - actionBox.width), Math.abs(rowBox.height - actionBox.height),
          ),
        };
      });
    }, listName);
    const away = (): Promise<void> => page.mouse.move(880, 680);
    const button = (listName: string, item: string) =>
      page.getByRole("list", { name: listName }).getByRole("button", { name: item, exact: true });
    const focusItem = async (listName: string, item: string): Promise<void> => {
      await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        (active?.shadowRoot?.activeElement as HTMLElement | null)?.blur();
        active?.blur();
      });
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press(tabKey);
        const hit = await page.evaluate(({ listName, item }) => {
          const list = document.querySelector(`[aria-label="${listName}"]`);
          const light = document.activeElement as HTMLElement | null;
          const button = (list?.shadowRoot?.activeElement ?? (list?.contains(light) ? light : null)) as HTMLElement | null;
          const headline = button?.closest('[role="listitem"]')?.querySelector('[class*="headline"]')?.textContent;
          return button?.matches(":focus-visible") === true && headline === item;
        }, { listName, item });
        if (hit) return;
      }
      throw new Error(`no focus-visible on ${listName} / ${item}`);
    };
    const hold = async (listName: string, item: string): Promise<void> => {
      const box = await button(listName, item).boundingBox();
      if (!box) throw new Error(`no box for ${listName} / ${item}`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
    };

    for (const dir of ["ltr", "rtl"] as const) {
      for (const kind of ["element", "factory"] as const) {
        const listName = kind === "element" ? `Element ${dir}` : `Factory ${dir}`;
        await fresh(page, `${markup(dir)}<section id="factory"></section>`);
        if (kind === "factory") {
          await page.evaluate(({ dir, items }) => {
            const w = window as unknown as Win & { mtrl: { createList: (c: object) => { element: HTMLElement } } };
            const list = w.mtrl.createList({
              variant: "segmented",
              ariaLabel: `Factory ${dir}`,
              trackSelection: true,
              items: items.map((headline, i) => ({ id: "abcd"[i], headline })),
              initialSelection: ["c"],
            });
            document.getElementById("factory")?.append(list.element);
            document.getElementById(`shape-${dir}`)?.remove();
          }, { dir, items: [...items] });
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
        }
        const where = `${kind} ${dir}`;
        const failures: string[] = [];
        const expectRows = (rows: RowShape[], want: Record<string, string>, interactive?: string): void => {
          for (const row of rows) {
            const radius = want[row.headline];
            if (!radius) { failures.push(`${where}: unexpected row ${row.headline}`); continue; }
            if (row.row !== radius) failures.push(`${where} ${row.headline} row ${row.row} != ${radius}`);
            if (row.action !== radius) failures.push(`${where} ${row.headline} action ${row.action} != ${radius}`);
            if (row.layer !== radius) failures.push(`${where} ${row.headline} layer ${row.layer} != ${radius}`);
            if (row.inset !== "0px 0px 0px 0px") failures.push(`${where} ${row.headline} layer inset ${row.inset}`);
            if (row.boxDelta > 0.5) failures.push(`${where} ${row.headline} layer box is ${row.boxDelta}px off the row`);
            if (interactive === row.headline) {
              if (!(Number(row.opacity) > 0)) failures.push(`${where} ${row.headline} layer opacity ${row.opacity}`);
            }
          }
        };
        await away();
        expectRows(await read(listName), rest);

        await button(listName, "Connected").hover();
        expectRows(await read(listName), { ...rest, Connected: "12px 12px 12px 12px" }, "Connected");
        await away();
        await button(listName, "Sound").hover();
        expectRows(await read(listName), rest, "Sound");
        await away();

        await focusItem(listName, "Connected");
        const focused = await read(listName);
        expectRows(focused, { ...rest, Connected: "16px 16px 16px 16px" }, "Connected");
        const connected = focused.find((row) => row.headline === "Connected");
        if (!connected?.focusVisible || connected.outlineWidth !== "3px" || connected.outlineStyle !== "solid") {
          failures.push(`${where} Connected focus ring ${connected?.outlineWidth} ${connected?.outlineStyle} visible=${connected?.focusVisible}`);
        }
        await focusItem(listName, "Sound");
        const focusedSelected = await read(listName);
        expectRows(focusedSelected, rest, "Sound");
        const sound = focusedSelected.find((row) => row.headline === "Sound");
        if (!sound?.focusVisible || sound.outlineWidth !== "3px" || sound.outlineStyle !== "solid") {
          failures.push(`${where} Sound focus ring ${sound?.outlineWidth} ${sound?.outlineStyle} visible=${sound?.focusVisible}`);
        }
        await page.evaluate(() => {
          const active = document.activeElement as HTMLElement | null;
          (active?.shadowRoot?.activeElement as HTMLElement | null)?.blur();
          active?.blur();
        });

        await hold(listName, "Sound");
        expectRows(await read(listName), rest, "Sound");
        await page.mouse.up();
        await hold(listName, "Connected");
        const pressed = await read(listName);
        const pressedRow = pressed.find((row) => row.headline === "Connected");
        if (pressedRow?.row !== "16px 16px 16px 16px" || pressedRow.layer !== pressedRow.row || pressedRow.action !== pressedRow.row) {
          failures.push(`${where} Connected pressed row ${pressedRow?.row} action ${pressedRow?.action} layer ${pressedRow?.layer}`);
        }
        if (!(Number(pressedRow?.opacity) > 0)) failures.push(`${where} Connected pressed opacity ${pressedRow?.opacity}`);
        await page.mouse.up();

        assert.deepEqual(failures.slice(), [], `${where}: the state layer must take the row's expressive shape`);
        check(`list: ${where}, the state layer takes the row's expressive shape`);

        // The press above clicked Connected, so it is selected. Clicking it
        // again clears that and leaves the action focused without :focus-visible.
        // Hovering it is then the hover shape, not the focused one.
        await away();
        await button(listName, "Connected").click();
        await button(listName, "Connected").hover();
        const clicked = (await read(listName)).find((row) => row.headline === "Connected");
        if (clicked?.focusVisible) failures.push(`${where} Connected is focus-visible after a mouse click`);
        if (clicked?.row !== "12px 12px 12px 12px" || clicked.layer !== clicked.row || clicked.action !== clicked.row) {
          failures.push(`${where} Connected after a click then hover ${clicked?.row} action ${clicked?.action} layer ${clicked?.layer}`);
        }
        assert.deepEqual(failures, [], `${where}: a mouse click then a hover is 12px`);
        check(`list: ${where}, a mouse click then a hover is 12px`);
      }
    }
  }

  // Runs, a single row, a trailing control, and square rows from the four properties.
  {
    const ZERO = "0px 0px 0px 0px";
    const R12 = "12px 12px 12px 12px";
    const R16 = "16px 16px 16px 16px";
    const runsRest: Record<string, string> = {
      Alpha: "16px 16px 4px 4px",
      Bravo: "4px 4px 16px 16px",
      Charlie: "16px 16px 16px 16px",
      Delta: "16px 16px 4px 4px",
      Echo: "4px 4px 16px 16px",
    };
    const runsMarkup = (dir: string): string => `<div id="park" style="height:24px"></div><div dir="${dir}">
      <m-list variant="segmented" aria-label="Runs element ${dir}">
        <m-list-item value="a">Alpha</m-list-item>
        <m-list-item value="b">Bravo</m-list-item>
        <m-list-item kind="divider"></m-list-item>
        <m-list-item value="c">Charlie</m-list-item>
        <m-list-item kind="subheader">Group</m-list-item>
        <m-list-item value="d">Delta</m-list-item>
        <m-list-item value="e" disabled>Echo</m-list-item>
      </m-list>
      <m-list variant="segmented" aria-label="Solo element ${dir}"><m-list-item value="s">Solo</m-list-item></m-list>
      <m-list variant="segmented" aria-label="Ends element ${dir}">
        <m-list-item value="f">First</m-list-item>
        <m-list-item value="l">Last</m-list-item>
      </m-list>
      <m-list variant="segmented" aria-label="Trail element ${dir}">
        <m-list-item value="a">Alpha</m-list-item>
        <m-list-item value="b">Bravo</m-list-item>
        <m-list-item value="c">Charlie</m-list-item>
      </m-list>
      <m-list variant="segmented" aria-label="Square element ${dir}">
        <m-list-item value="1">One</m-list-item>
        <m-list-item value="2">Two</m-list-item>
        <m-list-item value="3">Three</m-list-item>
      </m-list>
      <m-list variant="segmented" aria-label="Only element ${dir}"><m-list-item value="o">Only</m-list-item></m-list>
    </div><section id="factory"></section>`;
    type ShapeRow = { headline: string; row: string; action: string; layer: string; opacity: string; focusVisible: boolean };
    const readRows = (listName: string): Promise<ShapeRow[]> => page.evaluate((listName) => {
      const list = document.querySelector(`[aria-label="${listName}"]`);
      const root = (list?.shadowRoot ?? list) as ParentNode;
      const four = (style: CSSStyleDeclaration): string => [
        style.borderTopLeftRadius, style.borderTopRightRadius,
        style.borderBottomRightRadius, style.borderBottomLeftRadius,
      ].join(" ");
      return [...root.querySelectorAll('[role="listitem"]')].map((row) => {
        const action = row.querySelector("button") as HTMLElement;
        const layer = getComputedStyle(action, "::before");
        return {
          headline: row.querySelector('[class*="headline"]')?.textContent ?? "",
          row: four(getComputedStyle(row)),
          action: four(getComputedStyle(action)),
          layer: four(layer),
          opacity: layer.opacity,
          focusVisible: action.matches(":focus-visible"),
        };
      });
    }, listName);
    const rowOf = (rows: ShapeRow[], headline: string): ShapeRow | undefined => rows.find((row) => row.headline === headline);
    const matches = (where: string, rows: ShapeRow[], want: Record<string, string>, failures: string[]): void => {
      for (const [headline, radius] of Object.entries(want)) {
        const row = rowOf(rows, headline);
        if (!row) { failures.push(`${where}: missing ${headline}`); continue; }
        if (row.row !== radius) failures.push(`${where} ${headline} row ${row.row} != ${radius}`);
        if (row.action !== row.row) failures.push(`${where} ${headline} action ${row.action} != row ${row.row}`);
        if (row.layer !== row.row) failures.push(`${where} ${headline} layer ${row.layer} != row ${row.row}`);
      }
    };
    // An empty strip above the lists: (880, 680) is over a row once the lists are tall enough.
    const park = (): Promise<void> => page.locator("#park").hover();
    const named = (listName: string, item: string) =>
      page.getByRole("list", { name: listName }).getByRole("button", { name: item, exact: true });
    const focusNamed = async (listName: string, item: string): Promise<void> => {
      await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        (active?.shadowRoot?.activeElement as HTMLElement | null)?.blur();
        active?.blur();
      });
      for (let i = 0; i < 16; i++) {
        await page.keyboard.press(tabKey);
        const hit = await page.evaluate(({ listName, item }) => {
          const list = document.querySelector(`[aria-label="${listName}"]`);
          const light = document.activeElement as HTMLElement | null;
          const button = (list?.shadowRoot?.activeElement ?? (list?.contains(light) ? light : null)) as HTMLElement | null;
          const headline = button?.closest('[role="listitem"]')?.querySelector('[class*="headline"]')?.textContent;
          const name = button?.getAttribute("aria-label") ?? button?.textContent;
          return button?.matches(":focus-visible") === true && (headline === item || name === item);
        }, { listName, item });
        if (hit) return;
      }
      throw new Error(`no focus-visible on ${listName} / ${item}`);
    };
    const zeroList = (listName: string): Promise<void> => page.evaluate((listName) => {
      const list = document.querySelector(`[aria-label="${listName}"]`) as HTMLElement;
      const root = (list.classList.contains("mtrl-list") ? list : list.shadowRoot?.querySelector(".mtrl-list")) as HTMLElement | null;
      if (!root) throw new Error(`no list root for ${listName}`);
      for (const name of ["--mtrl-list-item-shape", "--mtrl-list-item-shape-outer", "--mtrl-list-item-shape-hover", "--mtrl-list-item-shape-active"]) {
        root.style.setProperty(name, "0");
      }
    }, listName);

    for (const dir of ["ltr", "rtl"] as const) {
      for (const kind of ["element", "factory"] as const) {
        const where = `${kind} ${dir}`;
        const runs = `Runs ${kind} ${dir}`;
        const solo = `Solo ${kind} ${dir}`;
        const ends = `Ends ${kind} ${dir}`;
        const trail = `Trail ${kind} ${dir}`;
        const square = `Square ${kind} ${dir}`;
        const only = `Only ${kind} ${dir}`;
        await fresh(page, runsMarkup(dir));
        if (kind === "factory") {
          await page.evaluate((dir) => {
            const w = window as unknown as Win & { mtrl: { createList: (c: object) => { element: HTMLElement } } };
            const host = document.getElementById("factory") as HTMLElement;
            const add = (ariaLabel: string, items: object[]): void => {
              host.append(w.mtrl.createList({ variant: "segmented", ariaLabel, trackSelection: true, items }).element);
            };
            add(`Runs factory ${dir}`, [
              { id: "a", headline: "Alpha" },
              { id: "b", headline: "Bravo" },
              { kind: "divider" },
              { id: "c", headline: "Charlie" },
              { kind: "subheader", headline: "Group" },
              { id: "d", headline: "Delta" },
              { id: "e", headline: "Echo", disabled: true },
            ]);
            add(`Solo factory ${dir}`, [{ id: "s", headline: "Solo" }]);
            add(`Ends factory ${dir}`, [{ id: "f", headline: "First" }, { id: "l", headline: "Last" }]);
            const sw = document.createElement("button");
            sw.type = "button";
            sw.textContent = "Switch";
            add(`Trail factory ${dir}`, [
              { id: "a", headline: "Alpha" },
              { id: "b", headline: "Bravo", trailing: { type: "control", content: sw } },
              { id: "c", headline: "Charlie" },
            ]);
            add(`Square factory ${dir}`, [
              { id: "1", headline: "One" },
              { id: "2", headline: "Two" },
              { id: "3", headline: "Three" },
            ]);
            add(`Only factory ${dir}`, [{ id: "o", headline: "Only" }]);
            document.querySelector(`[aria-label="Runs element ${dir}"]`)?.closest("div")?.remove();
          }, dir);
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
        } else {
          await page.evaluate((dir) => {
            const list = document.querySelector(`[aria-label="Trail element ${dir}"]`);
            const bravo = [...(list?.shadowRoot?.querySelectorAll('[role="listitem"]') ?? [])]
              .find((row) => row.querySelector('[class*="headline"]')?.textContent === "Bravo");
            const sw = document.createElement("button");
            sw.type = "button";
            sw.textContent = "Switch";
            bravo?.append(sw);
          }, dir);
        }
        const failures: string[] = [];
        await park();
        const restRows = await readRows(runs);
        matches(where, restRows, runsRest, failures);
        const echoRestOpacity = rowOf(restRows, "Echo")?.opacity;
        if (echoRestOpacity !== "0.1") failures.push(`${where} Echo disabled rest opacity ${echoRestOpacity} != 0.1`);
        matches(where, await readRows(solo), { Solo: R16 }, failures);
        await named(runs, "Alpha").hover();
        matches(where, await readRows(runs), { ...runsRest, Alpha: R12 }, failures);
        await park();
        // A disabled action is not the hit target (the headline is), so the pointer
        // moves onto the row itself. It keeps its disabled paint and rest shape.
        const echoBox = await page.evaluate((listName) => {
          const list = document.querySelector(`[aria-label="${listName}"]`);
          const root = (list?.shadowRoot ?? list) as ParentNode;
          const row = [...root.querySelectorAll('[role="listitem"]')].find((item) => item.querySelector('[class*="headline"]')?.textContent === "Echo");
          const box = row?.getBoundingClientRect();
          return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
        }, runs);
        if (!echoBox) throw new Error(`no box for ${runs} / Echo`);
        await page.mouse.move(echoBox.x + echoBox.width / 2, echoBox.y + echoBox.height / 2);
        const hoveredRows = await readRows(runs);
        matches(where, hoveredRows, runsRest, failures);
        const echoHoverOpacity = rowOf(hoveredRows, "Echo")?.opacity;
        if (echoHoverOpacity !== echoRestOpacity) {
          failures.push(`${where} Echo disabled hover opacity ${echoHoverOpacity} != rest ${echoRestOpacity}`);
        }
        await park();
        await named(ends, "First").hover();
        matches(where, await readRows(ends), { First: R12, Last: "4px 4px 16px 16px" }, failures);
        await park();
        await named(ends, "Last").hover();
        matches(where, await readRows(ends), { First: "16px 16px 4px 4px", Last: R12 }, failures);
        await park();
        await named(ends, "First").click();
        await named(ends, "First").hover();
        matches(where, await readRows(ends), { First: R16, Last: "4px 4px 16px 16px" }, failures);
        await named(ends, "Last").click();
        await named(ends, "Last").hover();
        matches(where, await readRows(ends), { First: "16px 16px 4px 4px", Last: R16 }, failures);
        await park();
        assert.deepEqual(failures.slice(), [], `${where}: runs, a single row, and the first and last rows`);
        check(`list: ${where}, a divider, a subheader, a single row, a disabled row, and the first and last rows`);

        await park();
        await focusNamed(trail, "Switch");
        const trailed = rowOf(await readRows(trail), "Bravo");
        if (trailed?.row !== "4px 4px 4px 4px" || trailed.layer !== trailed.row) {
          failures.push(`${where} Bravo with the switch focused ${trailed?.row} layer ${trailed?.layer}`);
        }
        assert.deepEqual(failures.slice(), [], `${where}: a trailing control leaves the row at rest`);
        check(`list: ${where}, focus in a trailing control leaves the row at rest`);

        await zeroList(square);
        await zeroList(only);
        await park();
        const squareRest = { One: ZERO, Two: ZERO, Three: ZERO };
        matches(where, await readRows(square), squareRest, failures);
        matches(where, await readRows(only), { Only: ZERO }, failures);
        await named(square, "One").hover();
        matches(where, await readRows(square), squareRest, failures);
        await park();
        await named(square, "Three").hover();
        matches(where, await readRows(square), squareRest, failures);
        await park();
        await named(only, "Only").hover();
        matches(where, await readRows(only), { Only: ZERO }, failures);
        await park();
        await focusNamed(square, "Two");
        matches(where, await readRows(square), squareRest, failures);
        const twoBox = await named(square, "Two").boundingBox();
        if (!twoBox) throw new Error(`no box for ${square} / Two`);
        await page.mouse.move(twoBox.x + twoBox.width / 2, twoBox.y + twoBox.height / 2);
        await page.mouse.down();
        matches(where, await readRows(square), squareRest, failures);
        await page.mouse.up();
        await named(square, "One").click();
        matches(where, await readRows(square), squareRest, failures);
        await named(square, "Three").click();
        matches(where, await readRows(square), squareRest, failures);
        await named(only, "Only").click();
        matches(where, await readRows(only), { Only: ZERO }, failures);
        assert.deepEqual(failures, [], `${where}: the four shape properties at 0`);
        check(`list: ${where}, the four shape properties at 0 square every state`);
      }
    }

    // The four are read, not declared, so they inherit: :root, a wrapper, the
    // <m-list> host and ::part(list). A segmented list with nothing set keeps 4 / 16 / 12 / 16.
    const PROPS = ["--mtrl-list-item-shape", "--mtrl-list-item-shape-outer", "--mtrl-list-item-shape-hover", "--mtrl-list-item-shape-active"];
    const inheritMarkup = (dir: string): string => `<div id="park" style="height:24px"></div><div id="wrap" dir="${dir}">
      <m-list variant="segmented" aria-label="Inherit element ${dir}">
        <m-list-item value="1">One</m-list-item>
        <m-list-item value="2">Two</m-list-item>
        <m-list-item value="3">Three</m-list-item>
      </m-list>
    </div>`;
    const containerOf = (listName: string): Promise<string> => page.evaluate((listName) => {
      const list = document.querySelector(`[aria-label="${listName}"]`) as HTMLElement | null;
      const root = (list?.classList.contains("mtrl-list") ? list : list?.shadowRoot?.querySelector(".mtrl-list")) as HTMLElement | null;
      if (!root) throw new Error(`no list root for ${listName}`);
      const style = getComputedStyle(root);
      return [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].join(" ");
    }, listName);
    const setInherited = (place: "root" | "wrap" | "host" | "part", listName: string): Promise<void> => page.evaluate(({ place, listName, props }) => {
      const list = document.querySelector(`[aria-label="${listName}"]`) as HTMLElement | null;
      const target = place === "root" ? document.documentElement
        : place === "wrap" ? document.getElementById("wrap")
        : place === "host" ? list
        : (list?.classList.contains("mtrl-list") ? list : list?.shadowRoot?.querySelector(".mtrl-list")) as HTMLElement | null;
      if (!target) throw new Error(`no ${place} for ${listName}`);
      for (const name of props) target.style.setProperty(name, "0");
    }, { place, listName, props: PROPS });
    const clearRoot = (): Promise<void> => page.evaluate((props) => {
      for (const name of props) document.documentElement.style.removeProperty(name);
    }, PROPS);
    const expectUnset = async (where: string, listName: string, failures: string[]): Promise<void> => {
      await park();
      matches(where, await readRows(listName), { One: "16px 16px 4px 4px", Two: "4px 4px 4px 4px", Three: "4px 4px 16px 16px" }, failures);
      const block = await containerOf(listName);
      if (block !== ZERO) failures.push(`${where} container ${block} != ${ZERO}`);
      await named(listName, "One").hover();
      matches(where, await readRows(listName), { One: R12 }, failures);
      await park();
      await focusNamed(listName, "Two");
      matches(where, await readRows(listName), { Two: R16 }, failures);
      const box = await named(listName, "Three").boundingBox();
      if (!box) throw new Error(`no box for ${listName} / Three`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      matches(where, await readRows(listName), { Three: R16 }, failures);
      await page.mouse.up();
      await named(listName, "One").click();
      matches(where, await readRows(listName), { One: R16 }, failures);
    };
    const expectSquare = async (where: string, listName: string, failures: string[]): Promise<void> => {
      const square = { One: ZERO, Two: ZERO, Three: ZERO };
      await park();
      matches(where, await readRows(listName), square, failures);
      const block = await containerOf(listName);
      if (block !== ZERO) failures.push(`${where} container ${block} != ${ZERO}`);
      await named(listName, "One").hover();
      matches(where, await readRows(listName), square, failures);
      await park();
      await focusNamed(listName, "Two");
      matches(where, await readRows(listName), square, failures);
      const box = await named(listName, "Two").boundingBox();
      if (!box) throw new Error(`no box for ${listName} / Two`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      matches(where, await readRows(listName), square, failures);
      await page.mouse.up();
      await named(listName, "One").click();
      matches(where, await readRows(listName), square, failures);
      await named(listName, "Three").click();
      matches(where, await readRows(listName), square, failures);
    };

    for (const dir of ["ltr", "rtl"] as const) {
      for (const kind of ["element", "factory"] as const) {
        const where = `${kind} ${dir}`;
        const listName = `Inherit ${kind} ${dir}`;
        const places: Array<"unset" | "root" | "wrap" | "host" | "part"> = kind === "element"
          ? ["unset", "root", "wrap", "host", "part"]
          : ["unset", "root", "wrap"];
        for (const place of places) {
          await fresh(page, inheritMarkup(dir));
          if (kind === "factory") {
            await page.evaluate((dir) => {
              const w = window as unknown as Win & { mtrl: { createList: (c: object) => { element: HTMLElement } } };
              const wrap = document.getElementById("wrap") as HTMLElement;
              wrap.querySelector("m-list")?.remove();
              wrap.append(w.mtrl.createList({
                variant: "segmented",
                ariaLabel: `Inherit factory ${dir}`,
                trackSelection: true,
                items: [
                  { id: "1", headline: "One" },
                  { id: "2", headline: "Two" },
                  { id: "3", headline: "Three" },
                ],
              }).element);
            }, dir);
            await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
          }
          if (place !== "unset") await setInherited(place, listName);
          const failures: string[] = [];
          if (place === "unset") await expectUnset(where, listName, failures);
          else await expectSquare(`${where} ${place}`, listName, failures);
          if (place === "root") await clearRoot();
          const label = place === "unset"
            ? "the four properties stay 4, 16, 12 and 16 when unset"
            : `the four properties set to 0 on ${place} square every state`;
          assert.deepEqual(failures, [], `${where}: ${label}`);
          check(`list: ${where}, ${label}`);
        }
      }
    }
  }

  // The list has no radius and no background of its own: the outer property
  // rounds the first and the last row only. The focus ring stays whole.
  {
    const R16 = "16px 16px 16px 16px";
    const ZERO = "0px 0px 0px 0px";
    const PAGE = [255, 0, 170];
    const near = (pixel: number[], color: number[], tol: number): boolean =>
      pixel.every((channel, index) => Math.abs(channel - color[index]) <= tol);
    const markup = (dir: string): string => {
      const rows = (n: number): string => Array.from({ length: n }, (_, i) =>
        `<m-list-item value="${i}">Row ${i + 1}</m-list-item>`).join("");
      const list = (name: string, body: string): string =>
        `<m-list variant="segmented" aria-label="${name} element ${dir}">${body}</m-list>`;
      return `<div id="stage" dir="${dir}" style="background:#ff00aa;padding:16px">
        <div id="park" style="height:24px"></div>
        <div id="elements">
          ${list("Box", "<m-list-item value=\"a\">Alpha</m-list-item><m-list-item value=\"b\">Bravo</m-list-item><m-list-item value=\"c\">Charlie</m-list-item>")}
          ${list("Outer", "<m-list-item value=\"a\">Alpha</m-list-item><m-list-item value=\"b\">Bravo</m-list-item>")}
          ${list("Lead", "<m-list-item kind=\"divider\"></m-list-item><m-list-item value=\"a\">Alpha</m-list-item><m-list-item value=\"b\">Bravo</m-list-item>")}
          ${list("Tail", "<m-list-item value=\"a\">Alpha</m-list-item><m-list-item value=\"b\">Bravo</m-list-item><m-list-item kind=\"divider\"></m-list-item>")}
          ${list("Head", "<m-list-item kind=\"subheader\">Section</m-list-item><m-list-item value=\"a\">Alpha</m-list-item>")}
          ${list("Off", "<m-list-item value=\"a\" disabled>Alpha</m-list-item><m-list-item value=\"b\">Bravo</m-list-item>")}
          ${list("Pick", "<m-list-item value=\"a\" selected>Alpha</m-list-item><m-list-item value=\"b\">Bravo</m-list-item>")}
          ${list("Solo", "<m-list-item value=\"s\">Solo</m-list-item>")}
          ${list("Inset", "<m-list-item value=\"a\">Alpha</m-list-item><m-list-item kind=\"divider\" inset></m-list-item><m-list-item value=\"b\">Bravo</m-list-item>")}
          ${list("Scroll", rows(10))}
          ${list("Nest", "<m-list-item value=\"a\">Alpha</m-list-item>")}
        </div>
        <section id="factory"></section>
      </div>`;
    };
    const pixels = async (points: number[][]): Promise<number[][]> => {
      const png = (await page.screenshot()).toString("base64");
      return page.evaluate(async ({ png, points }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        if (!image.width) throw new Error("the screenshot did not decode");
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d") as CanvasRenderingContext2D;
        context.drawImage(image, 0, 0);
        return points.map(([x, y]) => {
          const data = context.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
          return [data[0], data[1], data[2]];
        });
      }, { png, points });
    };
    const savedDocument = await page.evaluate(() => ({
      htmlBackground: document.documentElement.style.background,
      htmlOverflow: document.documentElement.style.overflow,
      htmlPosition: document.documentElement.style.position,
      htmlTop: document.documentElement.style.top,
      bodyOverflow: document.body.style.overflow,
      bodyPosition: document.body.style.position,
      bodyTop: document.body.style.top,
    }));
    for (const dir of ["ltr", "rtl"] as const) {
      for (const kind of ["element", "factory"] as const) {
        const where = `${kind} ${dir}`;
        const name = (label: string): string => `${label} ${kind} ${dir}`;
        await fresh(page, markup(dir));
        if (kind === "factory") {
          await page.evaluate((dir) => {
            const w = window as unknown as Win & { mtrl: { createList: (c: object) => { element: HTMLElement } } };
            const host = document.getElementById("factory") as HTMLElement;
            const add = (ariaLabel: string, items: object[]): HTMLElement => {
              const list = w.mtrl.createList({ variant: "segmented", ariaLabel, trackSelection: true, items }).element;
              host.append(list);
              return list;
            };
            add(`Box factory ${dir}`, [
              { id: "a", headline: "Alpha" }, { id: "b", headline: "Bravo" }, { id: "c", headline: "Charlie" },
            ]);
            add(`Outer factory ${dir}`, [{ id: "a", headline: "Alpha" }, { id: "b", headline: "Bravo" }]);
            add(`Lead factory ${dir}`, [{ kind: "divider" }, { id: "a", headline: "Alpha" }, { id: "b", headline: "Bravo" }]);
            add(`Tail factory ${dir}`, [{ id: "a", headline: "Alpha" }, { id: "b", headline: "Bravo" }, { kind: "divider" }]);
            add(`Head factory ${dir}`, [{ kind: "subheader", headline: "Section" }, { id: "a", headline: "Alpha" }]);
            add(`Off factory ${dir}`, [{ id: "a", headline: "Alpha", disabled: true }, { id: "b", headline: "Bravo" }]);
            add(`Pick factory ${dir}`, [{ id: "a", headline: "Alpha", selected: true }, { id: "b", headline: "Bravo" }]);
            add(`Solo factory ${dir}`, [{ id: "s", headline: "Solo" }]);
            add(`Inset factory ${dir}`, [{ id: "a", headline: "Alpha" }, { kind: "divider", inset: true }, { id: "b", headline: "Bravo" }]);
            add(`Scroll factory ${dir}`, Array.from({ length: 10 }, (_, i) => ({ id: String(i), headline: `Row ${i + 1}` })));
            const nest = add(`Nest factory ${dir}`, [{ id: "a", headline: "Alpha" }]);
            const inner = w.mtrl.createList({
              variant: "segmented",
              ariaLabel: `Inner factory ${dir}`, trackSelection: true, items: [{ id: "i", headline: "Inner" }],
            }).element;
            nest.querySelector('[role="listitem"]')?.append(inner);
            document.getElementById("elements")?.remove();
          }, dir);
        } else {
          await page.evaluate((dir) => {
            const nest = document.querySelector(`[aria-label="Nest element ${dir}"]`);
            const row = nest?.shadowRoot?.querySelector('[role="listitem"]');
            const inner = document.createElement("m-list");
            inner.setAttribute("variant", "segmented");
            inner.setAttribute("aria-label", `Inner element ${dir}`);
            const item = document.createElement("m-list-item");
            item.setAttribute("value", "i");
            item.textContent = "Inner";
            inner.append(item);
            row?.append(inner);
          }, dir);
        }
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
        const read = (): Promise<{
          box: string; background: string; overflow: string; hostRadius: string; hostBackground: string;
          outerFirst: string; outerLast: string; lead: string; tail: string; head: string;
          off: string; pick: string; solo: string; inset: string; nest: string; inner: string;
        }> => page.evaluate((names) => {
          const four = (style: CSSStyleDeclaration): string => [
            style.borderTopLeftRadius, style.borderTopRightRadius,
            style.borderBottomRightRadius, style.borderBottomLeftRadius,
          ].join(" ");
          const hostOf = (label: string): HTMLElement => {
            const host = document.querySelector(`[aria-label="${label}"]`);
            if (!(host instanceof HTMLElement)) throw new Error(`no list ${label}`);
            return host;
          };
          const rootOf = (label: string): HTMLElement => {
            const host = hostOf(label);
            const root = host.classList.contains("mtrl-list") ? host : host.shadowRoot?.querySelector(".mtrl-list");
            if (!(root instanceof HTMLElement)) throw new Error(`no root ${label}`);
            return root;
          };
          const rowRadius = (label: string, headline: string): string => {
            const root = rootOf(label);
            const row = [...root.querySelectorAll('[role="listitem"]')].find((item) =>
              item.querySelector('[class*="headline"]')?.textContent === headline);
            if (!(row instanceof HTMLElement)) throw new Error(`no row ${label} ${headline}`);
            return four(getComputedStyle(row));
          };
          const boxHost = hostOf(names.box);
          const boxRoot = rootOf(names.box);
          return {
            box: four(getComputedStyle(boxRoot)),
            background: getComputedStyle(boxRoot).backgroundColor,
            overflow: getComputedStyle(boxRoot).overflow,
            hostRadius: four(getComputedStyle(boxHost)),
            hostBackground: getComputedStyle(boxHost).backgroundColor,
            outerFirst: rowRadius(names.outer, "Alpha"),
            outerLast: rowRadius(names.outer, "Bravo"),
            lead: rowRadius(names.lead, "Alpha"),
            tail: rowRadius(names.tail, "Bravo"),
            head: rowRadius(names.head, "Alpha"),
            off: rowRadius(names.off, "Alpha"),
            pick: rowRadius(names.pick, "Alpha"),
            solo: rowRadius(names.solo, "Solo"),
            inset: rowRadius(names.inset, "Alpha"),
            nest: four(getComputedStyle(rootOf(names.nest))),
            inner: four(getComputedStyle((() => {
              const host = rootOf(names.nest).querySelector(".mtrl-list, m-list");
              if (!(host instanceof HTMLElement)) throw new Error(`no nested list in ${names.nest}`);
              const root = host.classList.contains("mtrl-list") ? host : host.shadowRoot?.querySelector(".mtrl-list");
              if (!(root instanceof HTMLElement)) throw new Error(`no nested root in ${names.nest}`);
              return root;
            })())),
          };
        }, {
          box: name("Box"), outer: name("Outer"), lead: name("Lead"), tail: name("Tail"),
          head: name("Head"), off: name("Off"), pick: name("Pick"), solo: name("Solo"),
          inset: name("Inset"), nest: name("Nest"),
        });
        const failures: string[] = [];
        // Off the rows: the pointer is where the previous pass left it.
        await page.locator("#park").hover();
        const got = await read();
        if (got.box !== ZERO) failures.push(`${where} container ${got.box}`);
        if (got.background !== "rgba(0, 0, 0, 0)") failures.push(`${where} container background ${got.background}`);
        if (got.overflow !== "auto") failures.push(`${where} overflow ${got.overflow}`);
        if (kind === "element") {
          if (got.hostRadius !== "0px 0px 0px 0px") failures.push(`${where} host radius ${got.hostRadius}`);
          if (got.hostBackground !== "rgba(0, 0, 0, 0)") failures.push(`${where} host background ${got.hostBackground}`);
        }
        if (got.outerFirst !== "16px 16px 4px 4px") failures.push(`${where} outer first ${got.outerFirst}`);
        await page.evaluate((label) => {
          const host = document.querySelector(`[aria-label="${label}"]`) as HTMLElement;
          const root = (host.classList.contains("mtrl-list") ? host : host.shadowRoot?.querySelector(".mtrl-list")) as HTMLElement;
          root.style.setProperty("--mtrl-list-item-shape-outer", "0");
        }, name("Outer"));
        const squared = await read();
        if (squared.solo !== R16) failures.push(`${where} zeroing one list squared another: ${squared.solo}`);
        const outerZero = await page.evaluate((label) => {
          const host = document.querySelector(`[aria-label="${label}"]`) as HTMLElement;
          const root = (host.classList.contains("mtrl-list") ? host : host.shadowRoot?.querySelector(".mtrl-list")) as HTMLElement;
          const four = (style: CSSStyleDeclaration): string => [
            style.borderTopLeftRadius, style.borderTopRightRadius,
            style.borderBottomRightRadius, style.borderBottomLeftRadius,
          ].join(" ");
          const rows = [...root.querySelectorAll('[role="listitem"]')].map((row) => four(getComputedStyle(row)));
          return { container: four(getComputedStyle(root)), rows };
        }, name("Outer"));
        if (outerZero.container !== "0px 0px 0px 0px" || outerZero.rows[0] !== "0px 0px 4px 4px" || outerZero.rows[1] !== "4px 4px 0px 0px") {
          failures.push(`${where} outer 0 container ${outerZero.container} rows ${outerZero.rows.join(" | ")}`);
        }
        await page.evaluate((label) => {
          const host = document.querySelector(`[aria-label="${label}"]`) as HTMLElement;
          const root = (host.classList.contains("mtrl-list") ? host : host.shadowRoot?.querySelector(".mtrl-list")) as HTMLElement;
          root.style.setProperty("--mtrl-list-item-shape-outer", "28px");
        }, name("Outer"));
        const outerWide = await page.evaluate((label) => {
          const host = document.querySelector(`[aria-label="${label}"]`) as HTMLElement;
          const root = (host.classList.contains("mtrl-list") ? host : host.shadowRoot?.querySelector(".mtrl-list")) as HTMLElement;
          const four = (style: CSSStyleDeclaration): string => [
            style.borderTopLeftRadius, style.borderTopRightRadius,
            style.borderBottomRightRadius, style.borderBottomLeftRadius,
          ].join(" ");
          const rows = [...root.querySelectorAll('[role="listitem"]')].map((row) => four(getComputedStyle(row)));
          return { container: four(getComputedStyle(root)), rows };
        }, name("Outer"));
        if (outerWide.container !== ZERO || outerWide.rows[0] !== "28px 28px 4px 4px" || outerWide.rows[1] !== "4px 4px 28px 28px") {
          failures.push(`${where} outer 28px container ${outerWide.container} rows ${outerWide.rows.join(" | ")}`);
        }
        assert.deepEqual(failures.slice(), [], `${where}: the container is square and unpainted`);
        check(`list: ${where}, the container has no radius and no background; the outer property rounds the rows`);

        const focusNamed = async (label: string, item: string): Promise<void> => {
          await page.evaluate(() => {
            const active = document.activeElement as HTMLElement | null;
            (active?.shadowRoot?.activeElement as HTMLElement | null)?.blur();
            active?.blur();
          });
          for (let i = 0; i < 24; i++) {
            await page.keyboard.press(tabKey);
            const hit = await page.evaluate(({ label, item }) => {
              const list = document.querySelector(`[aria-label="${label}"]`);
              const light = document.activeElement as HTMLElement | null;
              const button = (list?.shadowRoot?.activeElement ?? (list?.contains(light) ? light : null)) as HTMLElement | null;
              const headline = button?.closest('[role="listitem"]')?.querySelector('[class*="headline"]')?.textContent;
              return button?.matches(":focus-visible") === true && headline === item;
            }, { label, item });
            if (hit) return;
          }
          throw new Error(`no focus-visible on ${label} / ${item}`);
        };
        const ringSample = async (label: string, item: string): Promise<void> => {
          await page.mouse.move(880, 680);
          await focusNamed(label, item);
          const points = await page.evaluate(({ label, item }) => {
            document.documentElement.style.background = "#ff00aa";
            for (const el of [document.documentElement, document.body]) {
              el.style.overflow = "visible";
              el.style.position = "static";
              el.style.top = "auto";
            }
            const host = document.querySelector(`[aria-label="${label}"]`) as HTMLElement;
            const root = (host.classList.contains("mtrl-list") ? host : host.shadowRoot?.querySelector(".mtrl-list")) as HTMLElement;
            const scrolling = document.scrollingElement ?? document.documentElement;
            window.scrollTo({ top: Math.max(0, scrolling.scrollTop + root.getBoundingClientRect().top - 24), left: 0, behavior: "instant" });
            const row = [...root.querySelectorAll('[role="listitem"]')].find((entry) =>
              entry.querySelector('[class*="headline"]')?.textContent === item) as HTMLElement;
            const action = row.querySelector("button") as HTMLElement;
            const box = action.getBoundingClientRect();
            const list = root.getBoundingClientRect();
            if (list.top < 0 || box.top < 0) {
              const body = getComputedStyle(document.body);
              throw new Error(`list is above the viewport at ${list.top}, scroll ${scrolling.scrollTop}, body ${body.position} ${body.top} ${body.overflow} ${body.transform}`);
            }
            const outline = getComputedStyle(action).outlineColor;
            const along = 15 * Math.SQRT1_2;
            const corner = (xSign: number, ySign: number): number[] => {
              const cx = xSign < 0 ? box.left + 16 : box.right - 16;
              const cy = ySign < 0 ? box.top + 16 : box.bottom - 16;
              return [cx + xSign * along, cy + ySign * along];
            };
            return {
              outline,
              page: [Math.max(list.left - 6, 1), list.top + list.height / 2],
              container: [list.left + 1, list.top + 1],
              ring: [corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1)],
            };
          }, { label, item });
          const [pagePixel, containerPixel, ...ringPixels] = await pixels([
            points.page, points.container, ...points.ring,
          ]);
          const outline = points.outline.match(/\d+/g)?.slice(0, 3).map(Number) ?? [];
          if (!near(pagePixel, PAGE, 2)) failures.push(`${where} ${item} page pixel ${pagePixel.join(",")} at ${points.page.join(",")}`);
          if (!near(containerPixel, PAGE, 2)) failures.push(`${where} ${item} container corner ${containerPixel.join(",")} at ${points.container.join(",")} is not the page`);
          ringPixels.forEach((pixel, index) => {
            if (near(pixel, PAGE, 12)) failures.push(`${where} ${item} ring corner ${index} is the page ${pixel.join(",")}`);
            if (!near(pixel, outline, 48)) failures.push(`${where} ${item} ring corner ${index} ${pixel.join(",")} outline ${outline.join(",")}`);
          });
        };
        await ringSample(name("Box"), "Alpha");
        await ringSample(name("Box"), "Charlie");
        assert.deepEqual(failures.slice(), [], `${where}: the focus ring is not clipped`);
        check(`list: ${where}, the first and last focus rings are not clipped`);

        if (got.lead !== "16px 16px 4px 4px") failures.push(`${where} divider first ${got.lead}`);
        if (got.tail !== "4px 4px 16px 16px") failures.push(`${where} divider last ${got.tail}`);
        if (got.head !== R16) failures.push(`${where} subheader ${got.head}`);
        if (got.off !== "16px 16px 4px 4px") failures.push(`${where} disabled first ${got.off}`);
        if (got.pick !== R16) failures.push(`${where} selected first ${got.pick}`);
        if (got.solo !== R16) failures.push(`${where} single ${got.solo}`);
        if (got.inset !== R16) failures.push(`${where} inset divider ${got.inset}`);
        if (got.nest !== ZERO || got.inner !== ZERO) failures.push(`${where} nested outer ${got.nest} inner ${got.inner}`);
        // A list given a max-height scrolls inside a square scrollport: the list
        // has no radius, so rows scrolled to its edge are cut straight.
        const scrolled = await page.evaluate((label) => {
          const host = document.querySelector(`[aria-label="${label}"]`) as HTMLElement;
          const root = (host.classList.contains("mtrl-list") ? host : host.shadowRoot?.querySelector(".mtrl-list")) as HTMLElement;
          root.style.maxHeight = "140px";
          root.scrollTop = root.scrollHeight;
          const style = getComputedStyle(root);
          return { scrolls: root.scrollTop > 0, radius: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].join(" ") };
        }, name("Scroll"));
        if (!scrolled.scrolls || scrolled.radius !== ZERO) failures.push(`${where} scrolled list scrolls=${scrolled.scrolls} radius ${scrolled.radius}`);
        assert.deepEqual(failures.slice(), [], `${where}: the rows beside structure, and the scrollport`);
        check(`list: ${where}, a divider, a header, a disabled row, a selected row, one row, an inset divider, a nested list, and a scrolled list`);
      }
    }
    await page.evaluate((saved) => {
      document.documentElement.style.background = saved.htmlBackground;
      document.documentElement.style.overflow = saved.htmlOverflow;
      document.documentElement.style.position = saved.htmlPosition;
      document.documentElement.style.top = saved.htmlTop;
      document.body.style.overflow = saved.bodyOverflow;
      document.body.style.position = saved.bodyPosition;
      document.body.style.top = saved.bodyTop;
    }, savedDocument);
  }

  // ---------------------------------------------------------------- list variants
  // `variant`: standard (the default) and segmented. Per variant, direction and
  // layer (factory, <m-list>): every corner of the row and of its state layer
  // at rest, hovered, keyboard-focused, pressed and selected, on the first, a
  // middle, the last and a single row; the gap between the rows' boxes; the
  // row's colour; and a list that paints no background. Standard stays square,
  // except a selected row, which is 16px on every corner.
  {
    const ZERO = "0px 0px 0px 0px";
    const R12 = "12px 12px 12px 12px";
    const R16 = "16px 16px 16px 16px";
    const TOP = "16px 16px 4px 4px";
    const BOTTOM = "4px 4px 16px 16px";
    type Variant = "standard" | "segmented";
    type Row = { headline: string; row: string; action: string; layer: string; background: string };
    type Look = { rows: Row[]; gaps: number[]; container: string; containerBackground: string; classes: string };
    const body = {
      Trio: [["a", "First"], ["b", "Middle"], ["c", "Last"]],
      Single: [["s", "Single"]],
      Split: [["a", "Alpha"], ["b", "Bravo"], ["", "divider"], ["c", "Charlie"], ["d", "Delta"], ["", "subheader"], ["e", "Echo"], ["f", "Foxtrot"]],
    } as const;
    const markup = (dir: string, variant: Variant | null): string => `<div id="park" style="height:24px"></div><div dir="${dir}" style="padding:16px">
      <div id="elements">${Object.entries(body).map(([name, rows]) =>
        `<m-list ${variant ? `variant="${variant}" ` : ""}aria-label="${name}">${rows.map(([value, label]) =>
          label === "divider" || label === "subheader"
            ? `<m-list-item kind="${label}">${label === "subheader" ? "Group" : ""}</m-list-item>`
            : `<m-list-item value="${value}">${label}</m-list-item>`).join("")}</m-list>`).join("")}</div>
      <section id="factory"></section>
    </div>`;
    const look = (listName: string): Promise<Look> => page.evaluate((listName) => {
      const list = document.querySelector(`[aria-label="${listName}"]`) as HTMLElement | null;
      const root = (list?.classList.contains("mtrl-list") ? list : list?.shadowRoot?.querySelector(".mtrl-list")) as HTMLElement | null;
      if (!root) throw new Error(`no list root for ${listName}`);
      const four = (style: CSSStyleDeclaration): string => [
        style.borderTopLeftRadius, style.borderTopRightRadius,
        style.borderBottomRightRadius, style.borderBottomLeftRadius,
      ].join(" ");
      const content = root.querySelector('[class*="list__content"]') as HTMLElement;
      const boxes = [...content.children].map((child) => child.getBoundingClientRect());
      return {
        rows: [...root.querySelectorAll('[role="listitem"]')].map((row) => {
          const action = row.querySelector("button") as HTMLElement;
          return {
            headline: row.querySelector('[class*="headline"]')?.textContent ?? "",
            row: four(getComputedStyle(row)),
            action: four(getComputedStyle(action)),
            layer: four(getComputedStyle(action, "::before")),
            background: getComputedStyle(row).backgroundColor,
          };
        }),
        gaps: boxes.slice(1).map((box, index) => Math.round((box.top - boxes[index].bottom) * 100) / 100),
        container: four(getComputedStyle(root)),
        containerBackground: getComputedStyle(root).backgroundColor,
        classes: [...root.classList].filter((name) => name.startsWith("mtrl-list--")).join(" "),
      };
    }, listName);
    const role = (name: string): Promise<string> => page.evaluate((name) => {
      const probe = document.createElement("div");
      probe.style.backgroundColor = `var(--mtrl-sys-color-${name})`;
      document.body.append(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    }, name);
    // An empty strip above the lists: (880, 680) is over a row once the lists are tall enough.
    const park = (): Promise<void> => page.locator("#park").hover();
    const button = (listName: string, item: string) =>
      page.getByRole("list", { name: listName, exact: true }).getByRole("button", { name: item, exact: true });
    const blur = (): Promise<void> => page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      (active?.shadowRoot?.activeElement as HTMLElement | null)?.blur();
      active?.blur();
    });
    const focusItem = async (listName: string, item: string): Promise<void> => {
      await blur();
      for (let i = 0; i < 24; i++) {
        await page.keyboard.press(tabKey);
        const hit = await page.evaluate(({ listName, item }) => {
          const list = document.querySelector(`[aria-label="${listName}"]`);
          const light = document.activeElement as HTMLElement | null;
          const control = (list?.shadowRoot?.activeElement ?? (list?.contains(light) ? light : null)) as HTMLElement | null;
          const headline = control?.closest('[role="listitem"]')?.querySelector('[class*="headline"]')?.textContent;
          return control?.matches(":focus-visible") === true && headline === item;
        }, { listName, item });
        if (hit) return;
      }
      throw new Error(`no focus-visible on ${listName} / ${item}`);
    };

    for (const variant of ["standard", "segmented", "default"] as const) {
      const segmented = variant === "segmented";
      for (const dir of ["ltr", "rtl"] as const) {
        for (const kind of ["element", "factory"] as const) {
          const where = `${variant} ${kind} ${dir}`;
          await fresh(page, markup(dir, variant === "default" ? null : variant));
          if (kind === "factory") {
            await page.evaluate(({ body, variant }) => {
              const w = window as unknown as Win & { mtrl: { createList: (c: object) => { element: HTMLElement } } };
              const host = document.getElementById("factory") as HTMLElement;
              for (const [ariaLabel, rows] of Object.entries(body)) {
                host.append(w.mtrl.createList({
                  ...(variant === "default" ? {} : { variant }),
                  ariaLabel,
                  trackSelection: true,
                  items: rows.map(([id, headline]) => headline === "divider" ? { kind: "divider" }
                    : headline === "subheader" ? { kind: "subheader", headline: "Group" } : { id, headline }),
                }).element);
              }
              document.getElementById("elements")?.remove();
            }, { body, variant });
          }
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
          const failures: string[] = [];
          const surface = await role("surface");
          const selectedColor = await role("secondary-container");
          const expectLook = (state: string, got: Look, want: Record<string, string>, selected?: string): void => {
            for (const row of got.rows) {
              const radius = want[row.headline];
              if (!radius) { failures.push(`${where} ${state}: unexpected row ${row.headline}`); continue; }
              if (row.row !== radius) failures.push(`${where} ${state} ${row.headline} row ${row.row} != ${radius}`);
              if (row.action !== radius) failures.push(`${where} ${state} ${row.headline} action ${row.action} != ${radius}`);
              if (row.layer !== radius) failures.push(`${where} ${state} ${row.headline} layer ${row.layer} != ${radius}`);
              // Both tones' default is surface; the surface-container opt-in has
              // its own block below.
              const color = row.headline === selected ? selectedColor : surface;
              if (row.background !== color) failures.push(`${where} ${state} ${row.headline} background ${row.background} != ${color}`);
            }
            const gap = segmented ? 2 : 0;
            if (got.gaps.some((value) => value !== gap)) failures.push(`${where} ${state} gaps ${got.gaps.join(",")} != ${gap}`);
            if (got.container !== ZERO) failures.push(`${where} ${state} list radius ${got.container}`);
            if (got.containerBackground !== "rgba(0, 0, 0, 0)") failures.push(`${where} ${state} list background ${got.containerBackground}`);
            const modifier = `mtrl-list--${segmented ? "segmented" : "standard"}`;
            if (got.classes !== modifier) failures.push(`${where} ${state} classes "${got.classes}" != ${modifier}`);
          };
          const shape = (value: string): string => (segmented ? value : ZERO);
          const rest: Record<string, Record<string, string>> = {
            Trio: { First: shape(TOP), Middle: shape("4px 4px 4px 4px"), Last: shape(BOTTOM) },
            Single: { Single: shape(R16) },
            // A divider or a subheader ends a group: the rows beside it take their outer corners.
            Split: { Alpha: shape(TOP), Bravo: shape(BOTTOM), Charlie: shape(TOP), Delta: shape(BOTTOM), Echo: shape(TOP), Foxtrot: shape(BOTTOM) },
          };
          await park();
          for (const listName of ["Trio", "Single", "Split"]) expectLook("rest", await look(listName), rest[listName]);
          for (const [listName, item] of [["Trio", "First"], ["Trio", "Middle"], ["Trio", "Last"], ["Single", "Single"]] as const) {
            await button(listName, item).hover();
            expectLook(`${item} hovered`, await look(listName), { ...rest[listName], [item]: shape(R12) });
            await park();
            await focusItem(listName, item);
            expectLook(`${item} focused`, await look(listName), { ...rest[listName], [item]: shape(R16) });
            await blur();
            const box = await button(listName, item).boundingBox();
            if (!box) throw new Error(`no box for ${listName} / ${item}`);
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.mouse.down();
            expectLook(`${item} pressed`, await look(listName), { ...rest[listName], [item]: shape(R16) });
            await page.mouse.up();
            // The press selected the row. Selected is 16px on every corner in
            // both variants, whatever the row's index, hovered or not. Standard
            // hover, focus and press stay square.
            expectLook(`${item} selected and hovered`, await look(listName), { ...rest[listName], [item]: R16 }, item);
            await park();
            await blur();
            expectLook(`${item} selected`, await look(listName), { ...rest[listName], [item]: R16 }, item);
            // A second press deselects it: back to the rest shape of its index.
            await button(listName, item).click();
            await park();
            await blur();
            expectLook(`${item} deselected`, await look(listName), rest[listName]);
          }
          assert.deepEqual(failures, [], `${where}: the rows' and state layers' corners, the gap and the colours`);
          check(segmented
            ? `list: ${where}, rows 4 / 16 outer / 12 hovered / 16 focused, pressed and selected, 2px apart, on surface; a divider and a subheader end a group; the list paints nothing`
            : `list: ${where}, square rows, a selected row 16px on every corner, no gap, and the list paints nothing`);
        }
      }
    }

    // The row's colour is --mtrl-list-item-container-color in both variants, and
    // inherits: `transparent` on a wrapper leaves the unselected rows unpainted.
    for (const variant of ["standard", "segmented"] as const) {
      for (const kind of ["element", "factory"] as const) {
        await fresh(page, `<div id="tint" style="--mtrl-list-item-container-color:transparent">${markup("ltr", variant)}</div>`);
        if (kind === "factory") {
          await page.evaluate((variant) => {
            const w = window as unknown as Win & { mtrl: { createList: (c: object) => { element: HTMLElement } } };
            document.getElementById("factory")?.append(w.mtrl.createList({
              variant, ariaLabel: "Trio", trackSelection: true,
              items: [{ id: "a", headline: "First" }, { id: "b", headline: "Middle" }, { id: "c", headline: "Last" }],
            }).element);
            document.getElementById("elements")?.remove();
          }, variant);
        }
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
        await park();
        const clear = (await look("Trio")).rows.map((row) => row.background);
        assert.deepEqual(clear, ["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)"], `${variant} ${kind}: transparent rows`);
        await button("Trio", "Middle").click();
        await park();
        await blur();
        const picked = (await look("Trio")).rows.map((row) => row.background);
        assert.deepEqual(picked, ["rgba(0, 0, 0, 0)", await role("secondary-container"), "rgba(0, 0, 0, 0)"], `${variant} ${kind}: the selected row keeps its colour`);
        await page.evaluate(() => document.getElementById("tint")?.style.setProperty("--mtrl-list-item-container-color", "rgb(1, 2, 3)"));
        const tinted = (await look("Trio")).rows.map((row) => row.background);
        assert.deepEqual(tinted, ["rgb(1, 2, 3)", await role("secondary-container"), "rgb(1, 2, 3)"], `${variant} ${kind}: a colour on a wrapper`);
        check(`list: ${variant} ${kind}, --mtrl-list-item-container-color set to transparent on a wrapper paints no row background; the selected row keeps secondary-container`);
      }
    }

    // A segmented row is surface; `tone: 'surface-container'` keeps the 3.16 tone.
    // A standard list's rows are surface either way.
    for (const kind of ["element", "factory"] as const) {
      const tones = kind === "element"
        ? [
            ["surface", '<m-list variant="segmented" aria-label="Trio"><m-list-item value="a">First</m-list-item><m-list-item value="b">Middle</m-list-item><m-list-item value="c">Last</m-list-item></m-list>'],
            ["surface-container", '<m-list variant="segmented" tone="surface-container" aria-label="Trio"><m-list-item value="a">First</m-list-item><m-list-item value="b">Middle</m-list-item><m-list-item value="c">Last</m-list-item></m-list>'],
          ] as const
        : [
            ["surface", null],
            ["surface-container", "surface-container"],
          ] as const;
      for (const [tone, markupOrTone] of tones) {
        await fresh(page, `<div id="park" style="height:120px"></div>${kind === "element" ? markupOrTone as string : `<div id="factory"></div>`}`);
        if (kind === "factory") {
          await page.evaluate((tone) => {
            const w = window as unknown as Win & { mtrl: { createList: (c: object) => { element: HTMLElement } } };
            document.getElementById("factory")?.append(w.mtrl.createList({
              variant: "segmented", ...(tone ? { tone } : {}), ariaLabel: "Trio", trackSelection: true,
              items: [{ id: "a", headline: "First" }, { id: "b", headline: "Middle" }, { id: "c", headline: "Last" }],
            }).element);
          }, markupOrTone);
        }
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
        await park();
        const want = tone === "surface" ? await role("surface") : await role("surface-container");
        const rows = (await look("Trio")).rows.map((row) => row.background);
        assert.deepEqual(rows, [want, want, want], `${kind} ${tone}: the unselected rows`);
        check(`list: segmented ${kind}, tone ${tone}, the unselected rows paint ${tone}`);
      }
    }

    // The attribute and the property reflect each other; a change recreates the
    // list with the variant's class; an unknown value is the default.
    await fresh(page, `<m-list id="v" aria-label="Reflect"><m-list-item value="a">Alpha</m-list-item><m-list-item value="b">Bravo</m-list-item></m-list>`);
    const reflected = await page.evaluate(async () => {
      const list = document.getElementById("v") as HTMLElement & { variant: string | null; value: string | null };
      const settle = (): Promise<unknown> => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
      const state = (): string => [
        String(list.variant), String(list.getAttribute("variant")),
        [...(list.shadowRoot?.querySelector(".mtrl-list")?.classList ?? [])].filter((name) => name.startsWith("mtrl-list--")).join(" "),
      ].join(" | ");
      const seen: string[] = [state()];
      list.value = "b";
      list.variant = "segmented";
      await settle();
      seen.push(state(), `kept ${list.value}`);
      list.setAttribute("variant", "standard");
      await settle();
      seen.push(state());
      list.variant = "expressive";
      await settle();
      seen.push(state());
      list.setAttribute("variant", "segmented");
      await settle();
      seen.push(state());
      list.variant = null;
      await settle();
      seen.push(state());
      return seen;
    });
    assert.deepEqual(reflected, [
      "null | null | mtrl-list--standard",
      "segmented | segmented | mtrl-list--segmented",
      "kept b",
      "standard | standard | mtrl-list--standard",
      "expressive | expressive | mtrl-list--standard",
      "segmented | segmented | mtrl-list--segmented",
      "null | null | mtrl-list--standard",
    ]);
    check("list: variant is an attribute and a property that reflect each other; a change keeps the selection; an unknown value is standard");
  }

  // ---------------------------------------------------------------- list defaults
  {
    type List = HTMLElement & { value: string | null; values: string[]; component: unknown };
    const markup = `<m-list id="x" aria-label="Dirty"><m-list-item value="a">Alpha</m-list-item>
      <m-list-item value="b">Beta</m-list-item><m-list-item value="c">Gamma</m-list-item></m-list>`;
    const live = (): Promise<string | null> => page.evaluate(() => (document.getElementById("x") as List).value);
    const attribute = (value: string): Promise<string | null> =>
      page.evaluate((v) => {
        const x = document.getElementById("x") as List;
        x.setAttribute("value", v);
        return x.value;
      }, value);
    const selectItem = async (value: string): Promise<string | null> => {
      await page.evaluate((v) => {
        const x = document.getElementById("x") as HTMLElement;
        for (const item of x.querySelectorAll("m-list-item")) item.toggleAttribute("selected", item.getAttribute("value") === v);
      }, value);
      await settle(page);
      return live();
    };

    await fresh(page, markup);
    assert.equal(await attribute("b"), "b");
    assert.equal(await selectItem("c"), "b", "the value attribute wins over an item's selected in a single list");
    await page.evaluate(() => document.getElementById("x")?.removeAttribute("value"));
    await settle(page);
    assert.equal(await selectItem("a"), "a", "a clean list follows its items' selected");
    check("list: before any interaction, the value attribute and the items' selected move the selection");

    await page.getByRole("list", { name: "Dirty" }).getByRole("button", { name: "Gamma" }).click();
    assert.equal(await live(), "c");
    assert.equal(await attribute("b"), "c");
    assert.equal(await selectItem("b"), "c");
    check("list: after a user interaction, neither the value attribute nor an item's selected moves it");

    await fresh(page, markup);
    await page.evaluate(() => ((document.getElementById("x") as List).values = ["b"]));
    assert.equal(await attribute("c"), "b");
    assert.equal(await selectItem("a"), "b");
    check("list: after a values set, the defaults do not move it");

    const recreated = await page.evaluate(async () => {
      const x = document.getElementById("x") as List;
      const before = x.component;
      x.setAttribute("selection", "multiple");
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return { rebuilt: x.component !== before, values: x.values };
    });
    assert.deepEqual(recreated, { rebuilt: true, values: ["b"] });
    check("list: selection recreates the list and keeps a dirty selection");
  }

  // ---------------------------------------------------------------- shape audit corners
  await checkShapeCorners(page, check);

  // ---------------------------------------------------------------- card
  await checkCardActions(page, check);
  await fresh(
    page,
    `<section id="a"><m-card id="c" variant="outlined" headline="Fallback">
       <span slot="headline">Trip to Lisbon</span><span slot="subhead">Three days</span>
       <p>Walks and trams.</p><button slot="actions">Book</button>
     </m-card>
     <m-card id="k" clickable headline="Open me">Body</m-card></section>
     <section id="factory"></section>`
  );
  {
    type Card = HTMLElement & { component: unknown };
    const regions = (id: string): Promise<Record<string, string | number>> =>
      page.evaluate((cardId) => {
        const root = (document.getElementById(cardId) as HTMLElement).shadowRoot as ShadowRoot;
        const card = root.firstElementChild as HTMLElement;
        const assigned = (name: string): number =>
          (root.querySelector(name ? `slot[name="${name}"]` : "slot:not([name])") as HTMLSlotElement | null)?.assignedElements().length ?? -1;
        return {
          regions: [...card.children].map((child) => [...child.classList].find((name) => /^mtrl-card__[\w-]+$/.test(name) && !name.includes("--"))?.replace("mtrl-card__", "")).join(" "),
          headline: assigned("headline"), subhead: assigned("subhead"), content: assigned(""), actions: assigned("actions"),
          outlined: card.className.includes("card--outlined") ? 1 : 0,
        };
      }, id);
    assert.deepEqual(await regions("c"), { regions: "header content actions", headline: 1, subhead: 1, content: 1, actions: 1, outlined: 1 });
    assert.equal(await page.getByRole("article", { name: "Trip to Lisbon" }).count(), 1);
    assert.equal(await page.locator("#c").getByRole("group").count(), 1, "the actions row is a group");
    assert.equal(await page.getByRole("button", { name: "Book" }).count(), 1);
    check("card: children fill the header, content and actions slots; the headline names the card");

    const clickable = page.getByRole("button", { name: "Open me" });
    assert.equal(await clickable.count(), 1);
    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      document.getElementById("k")?.addEventListener("click", (e) => (w.events as unknown[]).push((e.target as Element).id));
    });
    await clickable.click();
    await clickable.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    assert.deepEqual(await page.evaluate(() => (window as unknown as Win).events), ["k", "k", "k"]);
    check("card: clickable is a button named by its headline; a click, Enter and Space each click the host once");

    const disabled = await page.evaluate(() => {
      const k = document.getElementById("k") as Card;
      k.setAttribute("disabled", "");
      const card = k.shadowRoot?.firstElementChild as HTMLElement;
      return { aria: card.getAttribute("aria-disabled"), tabindex: card.getAttribute("tabindex"), opacity: getComputedStyle(card).opacity };
    });
    assert.deepEqual(disabled, { aria: "true", tabindex: null, opacity: "0.38" });
    await page.evaluate(() => ((window as unknown as Win).events = []));
    await page.locator("#k").click({ force: true });
    assert.deepEqual(await page.evaluate(() => (window as unknown as Win).events), []);
    await page.evaluate(() => document.getElementById("k")?.removeAttribute("disabled"));
    assert.equal(await page.evaluate(() => document.getElementById("k")?.shadowRoot?.firstElementChild?.getAttribute("tabindex")), "0");
    check("card: disabled dims the card, takes it out of the tab order and stops clicks");

    const changed = await page.evaluate(async () => {
      const c = document.getElementById("c") as Card;
      const before = c.component;
      (c.querySelector('[slot="headline"]') as HTMLElement).textContent = "Trip to Porto";
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return c.component === before;
    });
    assert.equal(changed, true);
    assert.equal(await page.getByRole("article", { name: "Trip to Porto" }).count(), 1);
    check("card: a change inside a region is the slot's, with no recreation");

    const regrown = await page.evaluate(async () => {
      const c = document.getElementById("c") as Card;
      const before = c.component;
      c.querySelector('[slot="actions"]')?.remove();
      const media = document.createElement("div");
      media.slot = "media";
      media.textContent = "Photo";
      c.prepend(media);
      const avatar = document.createElement("span");
      avatar.slot = "avatar";
      avatar.textContent = "AL";
      c.append(avatar);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return c.component !== before;
    });
    assert.equal(regrown, true);
    assert.deepEqual(await regions("c"), { regions: "media header content", headline: 1, subhead: 1, content: 1, actions: -1, outlined: 1 });
    assert.equal(await page.evaluate(() => !!document.getElementById("c")?.shadowRoot?.querySelector('[class*="card__header-avatar"] slot[name="avatar"]')), true);
    check("card: a region added or emptied recreates the card with the regions it now has");

    await page.evaluate(() => document.getElementById("c")?.setAttribute("aria-label", "Holiday"));
    assert.equal(await page.getByRole("article", { name: "Holiday" }).count(), 1);
    await page.evaluate(() => document.getElementById("c")?.removeAttribute("aria-label"));
    assert.equal(await page.getByRole("article", { name: "Trip to Porto" }).count(), 1);
    check("card: aria-label replaces the headline's name in place, and its removal gives it back");

    await page.evaluate(() => document.getElementById("k")?.setAttribute("headline", "Open this"));
    await settle(page);
    assert.equal(await page.getByRole("button", { name: "Open this" }).count(), 1);
    check("card: the headline attribute is the slot's fallback text");

    // Same look as the factory in light DOM with the full stylesheet.
    const parity = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createCard: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createCard({ variant: "outlined", header: { title: "Trip to Porto", subtitle: "Three days" }, content: { text: "Walks and trams." } });
      document.getElementById("factory")?.append(factory.element);
      const element = document.getElementById("c") as HTMLElement;
      element.querySelector('[slot="media"]')?.remove();
      element.querySelector('[slot="avatar"]')?.remove();
      return new Promise<{ factory: string[]; element: string[] }>((resolve) =>
        requestAnimationFrame(() => {
          const look = (card: HTMLElement): string[] => {
            const style = getComputedStyle(card);
            const title = getComputedStyle(card.querySelector('[class*="card__header-title"]') as HTMLElement);
            const content = getComputedStyle(card.querySelector('[class*="card__content"]') as HTMLElement);
            return [
              String(card.getBoundingClientRect().width), style.backgroundColor, style.borderTopColor, style.borderRadius,
              title.color, title.fontSize, content.paddingLeft, content.paddingTop,
            ];
          };
          resolve({ factory: look(factory.element), element: look(element.shadowRoot?.firstElementChild as HTMLElement) });
        })
      );
    });
    assert.deepEqual(parity.element, parity.factory);
    check("card: matches the factory's size, colours, shape and padding");
  }

  // ---------------------------------------------------------------- carousel
  // The carousel fills its container's height, as the factory's does: the page sizes it.
  await page.addStyleTag({ content: ".tall{height:240px}.tall>m-carousel{height:100%}" });
  const slide = (value: string, label: string): string =>
    `<m-carousel-item value="${value}" src="/photo-${value}" alt="Photo ${label}" description="About ${label}">${label}</m-carousel-item>`;
  await fresh(
    page,
    `<section id="a" class="tall"><m-carousel id="r" aria-label="Photos" index="1" item-width="200">
       ${[["a", "Alpha"], ["b", "Beta"], ["c", "Gamma"], ["d", "Delta"], ["e", "Epsilon"]].map(([v, l]) => slide(v, l)).join("")}
     </m-carousel></section><section id="factory" class="tall"></section>`
  );
  {
    type Carousel = HTMLElement & { index: number; component: unknown };
    await settle(page);
    const photos = page.getByRole("region", { name: "Photos" });
    assert.equal(await photos.count(), 1);
    assert.equal(await photos.getAttribute("aria-roledescription"), "carousel");
    assert.equal(await photos.getByRole("group").count(), 5);
    assert.equal(await photos.getByRole("group", { name: "Beta" }).getByText("Beta", { exact: true }).count(), 1);
    assert.equal(await photos.getByRole("img", { name: "Photo Beta" }).count(), 1);
    assert.equal(await page.evaluate(() => (document.getElementById("r") as Carousel).index), 1);
    check("carousel: a region named by aria-label; children declare the items, index sets the current one");

    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      document.getElementById("r")?.addEventListener("change", (e) => {
        (w.events as unknown[]).push({ detail: (e as CustomEvent).detail, target: (e.target as Element).id });
      });
    });
    await photos.getByRole("group", { name: "Beta" }).focus();
    await page.keyboard.press("ArrowRight");
    let state = await page.evaluate(() => ({ events: (window as unknown as Win).events, index: (document.getElementById("r") as Carousel).index }));
    // Value is the model (the index). 3.0.0 dropped the doubled detail.index.
    assert.deepEqual(state, { events: [{ detail: { value: 2 }, target: "r" }], index: 2 });
    check("carousel: an arrow key moves to the next item and dispatches change");

    await page.evaluate(() => ((window as unknown as Win).events = []));
    await photos.getByRole("group", { name: "Delta" }).click();
    state = await page.evaluate(() => ({ events: (window as unknown as Win).events, index: (document.getElementById("r") as Carousel).index }));
    assert.deepEqual(state, { events: [{ detail: { value: 3 }, target: "r" }], index: 3 });
    check("carousel: a click on an item makes it current and dispatches change");

    state = await page.evaluate(() => {
      const w = window as unknown as Win;
      w.events = [];
      const r = document.getElementById("r") as Carousel;
      r.index = 1;
      return { events: w.events, index: r.index };
    });
    assert.deepEqual(state, { events: [], index: 1 });
    check("carousel: setting index fires no event");

    const updated = await page.evaluate(async () => {
      const r = document.getElementById("r") as Carousel;
      const before = r.component;
      const item = document.createElement("m-carousel-item") as HTMLElement & { value: string; description: string };
      item.value = "f";
      item.description = "About Zeta";
      item.textContent = "Zeta";
      r.append(item);
      r.querySelector('[value="b"]')?.remove();
      (r.querySelector('[value="c"]') as HTMLElement).setAttribute("label", "Gamma ray");
      r.prepend(r.querySelector('[value="e"]') as HTMLElement);
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      const items = [...(r.shadowRoot?.querySelectorAll('[role="group"]') ?? [])] as HTMLElement[];
      return {
        same: r.component === before,
        index: r.index,
        titles: items.map((el) => el.querySelector('[class*="carousel__title"]')?.textContent),
        labels: items.map((el) => el.getAttribute("aria-label")),
      };
    });
    assert.deepEqual(updated, {
      same: true,
      // Beta was current: Gamma takes its place, and stays current as Epsilon goes before it.
      index: 2,
      titles: ["Epsilon", "Alpha", "Gamma ray", "Delta", "Zeta"],
      // A slide's name says its place and the total too.
      labels: ["Epsilon, 1 of 5", "Alpha, 2 of 5", "Gamma ray, 3 of 5", "Delta, 4 of 5", "Zeta, 5 of 5"],
    });
    check("carousel: items added, removed, moved and changed update in place");

    const images = await page.evaluate(async () => {
      const host = document.createElement("m-carousel") as HTMLElement & { component: unknown };
      host.setAttribute("aria-label", "Sized");
      host.setAttribute("item-width", "200");
      host.style.height = "240px";
      const item = (attrs: Record<string, string>, text: string): HTMLElement => {
        const el = document.createElement("m-carousel-item");
        for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
        el.textContent = text;
        return el;
      };
      const first = item({ value: "a", src: "/photo-a", alt: "A", width: "640", height: "360", decoding: "async" }, "A");
      const second = item({ value: "b", src: "/photo-b", alt: "B" }, "B");
      const third = item({ value: "c", src: "/photo-c", alt: "C", loading: "eager" }, "C");
      host.append(first, second, third);
      document.body.append(host);
      // The carousel places its slides once it has a size, a frame later.
      const placed = (): boolean => (host.shadowRoot?.querySelectorAll("img").length ?? 0) === 3;
      for (let frame = 0; frame < 30 && !placed(); frame++) {
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      }
      const read = (): Array<{ width: string | null; height: string | null; loading: string | null; decoding: string | null }> =>
        [...(host.shadowRoot?.querySelectorAll("img") ?? [])].map((img) => ({
          width: img.getAttribute("width"),
          height: img.getAttribute("height"),
          loading: img.getAttribute("loading"),
          decoding: img.getAttribute("decoding"),
        }));
      const initial = read();
      const before = host.component;
      first.setAttribute("width", "320");
      first.setAttribute("height", "180");
      first.setAttribute("loading", "lazy");
      first.setAttribute("decoding", "sync");
      second.setAttribute("width", "10");
      third.removeAttribute("loading");
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      const updatedImages = read();
      const typed = first as HTMLElement & { width: number; height: number; loading: string; decoding: string };
      typed.width = 800;
      typed.decoding = "auto";
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      const properties = read();
      const same = host.component === before;
      host.remove();
      return { same, initial, updatedImages, properties };
    });
    assert.equal(images.same, true);
    assert.deepEqual(images.initial, [
      { width: "640", height: "360", loading: "eager", decoding: "async" },
      { width: null, height: null, loading: "lazy", decoding: null },
      { width: null, height: null, loading: "eager", decoding: null },
    ]);
    assert.deepEqual(images.updatedImages, [
      { width: "320", height: "180", loading: "lazy", decoding: "sync" },
      { width: "10", height: null, loading: "lazy", decoding: null },
      { width: null, height: null, loading: "lazy", decoding: null },
    ]);
    assert.deepEqual(images.properties, [
      { width: "800", height: "180", loading: "lazy", decoding: "auto" },
      { width: "10", height: null, loading: "lazy", decoding: null },
      { width: null, height: null, loading: "lazy", decoding: null },
    ]);
    check("carousel: item width, height, loading and decoding reach the image, then update in place");

    const renamed = await page.evaluate(() => {
      const r = document.getElementById("r") as Carousel;
      const before = r.component;
      r.setAttribute("aria-label", "Pictures");
      return r.component === before;
    });
    assert.equal(renamed, true);
    assert.equal(await page.getByRole("region", { name: "Pictures" }).count(), 1);
    check("carousel: aria-label updates in place");

    const relaid = await page.evaluate(async () => {
      const r = document.getElementById("r") as Carousel;
      const before = r.component;
      const kept = r.index;
      r.setAttribute("variant", "hero");
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      return { rebuilt: r.component !== before, hero: r.shadowRoot?.firstElementChild?.className.includes("carousel--hero"), kept: r.index === kept, index: r.index };
    });
    assert.deepEqual(relaid, { rebuilt: true, hero: true, kept: true, index: 2 });
    check("carousel: variant recreates the carousel and keeps a dirty index");

    // Same layout as the factory in light DOM with the full stylesheet.
    await fresh(
      page,
      `<section id="a" class="tall"><m-carousel id="r" aria-label="Photos" item-width="200">
         ${[["a", "Alpha"], ["b", "Beta"], ["c", "Gamma"], ["d", "Delta"], ["e", "Epsilon"]].map(([v, l]) => slide(v, l)).join("")}
       </m-carousel></section><section id="factory" class="tall"></section>`
    );
    await settle(page);
    const parity = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createCarousel: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createCarousel({
        ariaLabel: "Factory",
        itemWidth: 200,
        slides: ["Alpha", "Beta", "Gamma", "Delta", "Epsilon"].map((title, i) => ({
          image: `/photo-${"abcde"[i]}`, alt: `Photo ${title}`, title, description: `About ${title}`,
        })),
      });
      document.getElementById("factory")?.append(factory.element);
      return new Promise<{ factory: string[][]; element: string[][] }>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const look = (root: ParentNode): string[][] =>
              [...root.querySelectorAll('[role="group"]')].map((item) => {
                const style = getComputedStyle(item);
                const title = getComputedStyle(item.querySelector('[class*="carousel__title"]') as HTMLElement);
                return [style.width, style.clipPath, style.transform, title.color, title.fontSize];
              });
            resolve({ factory: look(factory.element), element: look(document.getElementById("r")?.shadowRoot as ShadowRoot) });
          })
        )
      );
    });
    assert.equal(parity.element.length, 5);
    assert.deepEqual(parity.element, parity.factory);
    check("carousel: items match the factory's sizes, masks, positions and colours");
  }

  // Declarative opt-in and toggling without recreating the factory.
  await fresh(page, `<m-carousel id="wheel-carousel" wheel item-width="200" style="width:600px;height:240px">
    ${Array.from({ length: 8 }, (_, i) => slide(String(i), `Slide ${i}`)).join("")}
  </m-carousel>`);
  {
    const host = page.locator("#wheel-carousel");
    const scroller = host.locator('[part="scroller"]');
    // The carousel moves its slides itself: once they are in the page, it can.
    await page.waitForFunction(() => !!document.querySelector("#wheel-carousel")?.shadowRoot?.querySelector('[part="item"]'));
    const wheel = () => scroller.evaluate(element => {
      const event = new WheelEvent("wheel", { deltaY: 160, cancelable: true, bubbles: true });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    });
    assert.equal(await wheel(), true, "wheel attribute enables scrolling at creation");
    // The wheel moves the strip on the carousel's own frames, which Web
    // Animations cannot see: wait for the slide it goes to.
    const current = () => host.evaluate(el => (el as HTMLElement & { index: number }).index);
    const scrolled = await settle(page, { until: async () => (await current()) > 0, read: current });
    assert((scrolled ?? 0) > 0);
    assert.equal(await host.evaluate(el => {
      const host = el as HTMLElement & { component: unknown };
      const before = host.component;
      host.removeAttribute("wheel");
      return host.component === before;
    }), true, "removing wheel keeps the component");
    await settle(page);
    const position = await current();
    assert.equal(await wheel(), false, "removing wheel disables interception");
    assert.equal(await current(), position);
    assert.equal(await host.evaluate(el => {
      const host = el as HTMLElement & { component: unknown };
      const before = host.component;
      host.setAttribute("wheel", "");
      return host.component === before;
    }), true, "adding wheel keeps the component");
    assert.equal(await wheel(), true, "adding wheel enables interception again");
    const scrolledAgain = await settle(page, { until: async () => (await current()) > position, read: current });
    assert((scrolledAgain ?? 0) > position);
    check("carousel: wheel attribute scrolls horizontally and toggles in place");
  }

  // ---------------------------------------------------------------- carousel defaults
  {
    type Carousel = HTMLElement & { index: number };
    const markup = `<section class="tall"><m-carousel id="x" aria-label="Dirty" item-width="200">
      ${[["a", "Alpha"], ["b", "Beta"], ["c", "Gamma"], ["d", "Delta"]].map(([v, l]) => slide(v, l)).join("")}</m-carousel></section>`;
    const live = (): Promise<number> => page.evaluate(() => (document.getElementById("x") as Carousel).index);
    const attribute = (value: number): Promise<number> =>
      page.evaluate((v) => {
        const x = document.getElementById("x") as Carousel;
        x.setAttribute("index", String(v));
        return x.index;
      }, value);

    await fresh(page, markup);
    assert.equal(await live(), 0);
    assert.equal(await attribute(2), 2);
    check("carousel: before any interaction, the index attribute moves the current item");

    await page.getByRole("group", { name: "Gamma" }).focus();
    await page.keyboard.press("ArrowLeft");
    assert.equal(await live(), 1);
    assert.equal(await attribute(3), 1);
    check("carousel: after a user interaction, the index attribute does not move it");

    await fresh(page, markup);
    await page.evaluate(() => ((document.getElementById("x") as Carousel).index = 1));
    assert.equal(await attribute(3), 1);
    check("carousel: after a property set, the index attribute does not move it");
  }

  // ---------------------------------------------------------------- model attributes are defaults
  // The native rule (dirty checkedness and value flags): the model's attribute
  // moves the live state until the user or script changes it; form.reset()
  // returns to the attribute and makes the element clean again.
  {
    type Live = string | number | boolean | null;
    interface DefaultCase {
      name: string;
      markup: string;
      attribute: string;
      property: string;
      /** Attribute values as live values, each different from the live state before it. */
      a: Live;
      b: Live;
      c: Live;
      /** A property value, then an attribute value, on a fresh element. */
      set: Live;
      after: Live;
      /** A user interaction that moves the live state away from `b`. */
      user: () => Promise<void>;
      /** Not form-associated: no reset. */
      noForm?: true;
    }
    const cases: DefaultCase[] = [
      ...(["switch", "checkbox"] as const).map((name) => ({
        name,
        markup: `<m-${name} id="x" name="x">Dirty</m-${name}>`,
        attribute: "checked",
        property: "checked",
        a: true, b: true, c: false, set: true, after: false,
        user: () => page.getByRole(name, { name: "Dirty" }).click(),
      })),
      {
        name: "icon button",
        markup: `<m-icon-button id="x" toggle aria-label="Dirty" icon="${ICON}"></m-icon-button>`,
        attribute: "selected",
        property: "selected",
        a: true, b: true, c: false, set: true, after: false,
        user: () => page.getByRole("button", { name: "Dirty" }).click(),
      },
      {
        name: "radios",
        markup: `<m-radios id="x" name="x" aria-label="Dirty"><m-radio value="a">Alpha</m-radio>
          <m-radio value="b">Beta</m-radio><m-radio value="c">Gamma</m-radio></m-radios>`,
        attribute: "value",
        property: "value",
        a: "b", b: "c", c: "a", set: "b", after: "c",
        user: () => page.getByRole("radiogroup", { name: "Dirty" }).getByText("Alpha", { exact: true }).click(),
      },
      {
        name: "tabs",
        markup: `<m-tabs id="x"><m-tab value="t1">One</m-tab><m-tab value="t2">Two</m-tab>
          <m-tab value="t3">Three</m-tab></m-tabs>`,
        attribute: "value",
        property: "value",
        a: "t2", b: "t3", c: "t1", set: "t2", after: "t3",
        user: () => page.getByRole("tab", { name: "One" }).click(),
        noForm: true,
      },
      {
        name: "navigation rail",
        markup: `<m-navigation-rail id="x" aria-label="Dirty"><m-navigation-rail-item value="r1" icon='${ICON}'>One</m-navigation-rail-item>
          <m-navigation-rail-item value="r2" icon='${ICON}'>Two</m-navigation-rail-item>
          <m-navigation-rail-item value="r3" icon='${ICON}'>Three</m-navigation-rail-item></m-navigation-rail>`,
        attribute: "value",
        property: "value",
        a: "r2", b: "r3", c: "r1", set: "r2", after: "r3",
        user: () => page.getByRole("navigation", { name: "Dirty" }).getByRole("button", { name: "One" }).click(),
        noForm: true,
      },
      {
        name: "drawer",
        markup: `<m-drawer id="x" open aria-label="Dirty"><m-drawer-item value="d1">One</m-drawer-item>
          <m-drawer-item value="d2">Two</m-drawer-item><m-drawer-item value="d3">Three</m-drawer-item></m-drawer>`,
        attribute: "value",
        property: "value",
        a: "d2", b: "d3", c: "d1", set: "d2", after: "d3",
        user: () => page.getByRole("navigation", { name: "Dirty" }).getByRole("button", { name: "One" }).click(),
        noForm: true,
      },
      {
        name: "slider value",
        markup: `<m-slider id="x" name="x" aria-label="Dirty"></m-slider>`,
        attribute: "value",
        property: "value",
        a: 30, b: 50, c: 60, set: 70, after: 20,
        user: async () => {
          await page.getByRole("slider", { name: "Dirty" }).focus();
          await page.keyboard.press("ArrowRight");
        },
      },
      {
        name: "slider second-value",
        markup: `<m-slider id="x" name="x" range value="20" second-value="80" aria-label="Dirty"></m-slider>`,
        attribute: "second-value",
        property: "secondValue",
        a: 70, b: 90, c: 85, set: 75, after: 60,
        user: async () => {
          await page.getByRole("slider", { name: "Dirty maximum" }).focus();
          await page.keyboard.press("ArrowLeft");
        },
      },
      {
        name: "text-field",
        markup: `<m-text-field id="x" name="x" label="Dirty"></m-text-field>`,
        attribute: "value",
        property: "value",
        a: "a", b: "b", c: "c", set: "p", after: "d",
        user: async () => {
          await page.getByRole("textbox", { name: "Dirty" }).press("End");
          await page.keyboard.type("z");
        },
      },
    ];

    /**
     * Sets the attribute for a live value (a boolean is present or absent) and
     * reads the live state. An attribute already there goes through another
     * value first, so the element always sees a change.
     */
    const attribute = (spec: DefaultCase, value: Live): Promise<Live> =>
      page.evaluate(
        ({ name, property, value }) => {
          const x = document.getElementById("x") as HTMLElement & Record<string, Live>;
          const target = value === false || value === null ? null : value === true ? "" : String(value);
          const apply = (v: string | null): void => (v === null ? x.removeAttribute(name) : x.setAttribute(name, v));
          if (x.getAttribute(name) === target) apply(target === null ? "" : null);
          apply(target);
          return x[property];
        },
        { name: spec.attribute, property: spec.property, value }
      );
    const live = (spec: DefaultCase): Promise<Live> =>
      page.evaluate((property) => (document.getElementById("x") as HTMLElement & Record<string, Live>)[property], spec.property);
    // The slider binds its handles a task after creation; the helper's frame
    // is a later task, so it covers the bind.

    for (const spec of cases) {
      await fresh(page, `<form id="df">${spec.markup}</form>`);
      await settle(page);
      assert.notEqual(await live(spec), spec.a);
      assert.equal(await attribute(spec, spec.a), spec.a, `${spec.name}: a clean element follows its attribute`);
      check(`${spec.name}: before any interaction, the ${spec.attribute} attribute moves the live state`);

      await spec.user();
      const moved = await live(spec);
      assert.notEqual(moved, spec.a, `${spec.name}: the interaction changes the state`);
      assert.notEqual(moved, spec.b);
      assert.equal(await attribute(spec, spec.b), moved, `${spec.name}: the user's state stays`);
      check(`${spec.name}: after a user interaction, the ${spec.attribute} attribute does not move it`);

      if (!spec.noForm) {
        await page.evaluate(() => (document.getElementById("df") as HTMLFormElement).reset());
        await settle(page);
        assert.equal(await live(spec), spec.b, `${spec.name}: reset returns to the current attribute`);
        assert.equal(await attribute(spec, spec.c), spec.c, `${spec.name}: reset makes it clean again`);
        check(`${spec.name}: form.reset() returns to the ${spec.attribute} attribute and clears the dirty flag`);
      }

      await fresh(page, `<form id="df">${spec.markup}</form>`);
      await settle(page);
      await page.evaluate(
        ({ property, value }) => {
          (document.getElementById("x") as HTMLElement & Record<string, Live>)[property] = value;
        },
        { property: spec.property, value: spec.set }
      );
      assert.equal(await live(spec), spec.set);
      assert.equal(await attribute(spec, spec.after), spec.set, `${spec.name}: the script's state stays`);
      check(`${spec.name}: after a property set, the ${spec.attribute} attribute does not move it`);
    }

    // A recreation (label has no setter) keeps both the live value and the flag.
    const field = cases.find((spec) => spec.name === "text-field") as DefaultCase;
    await fresh(page, `<form id="df"><m-text-field id="x" name="x" label="Dirty" value="a"></m-text-field></form>`);
    const relabel = (label: string): Promise<void> =>
      page.evaluate((text) => document.getElementById("x")?.setAttribute("label", text), label);
    await relabel("Clean");
    assert.equal(await attribute(field, "b"), "b", "still clean after a recreation");
    await page.getByRole("textbox", { name: "Clean" }).press("End");
    await page.keyboard.type("z");
    await relabel("Dirty");
    assert.equal(await live(field), "bz");
    assert.equal(await attribute(field, "c"), "bz", "still dirty after a recreation");
    check("text field: a recreation keeps the live value and whether it is dirty");
  }

  // ---------------------------------------------------------------- lifecycle
  await fresh(page, `<section id="a"><m-switch id="s" checked>Moved</m-switch></section><section id="b"></section>`);
  {
    const moved = await page.evaluate(async () => {
      const s = document.getElementById("s") as HTMLElement & { component: unknown; checked: boolean };
      const before = s.component;
      s.checked = false;
      document.getElementById("b")?.append(s);
      await Promise.resolve();
      await Promise.resolve();
      return { same: s.component === before, checked: s.checked };
    });
    assert.deepEqual(moved, { same: true, checked: false });
    check("lifecycle: a moved element keeps its component and state");

    const removed = await page.evaluate(async () => {
      const s = document.getElementById("s") as HTMLElement & { component: unknown };
      s.remove();
      await Promise.resolve();
      await Promise.resolve();
      const destroyed = s.component === null && s.shadowRoot?.childElementCount === 0;
      document.body.append(s);
      const back = s.component !== null;
      s.remove();
      return { destroyed, back };
    });
    assert.deepEqual(removed, { destroyed: true, back: true });
    check("lifecycle: removal destroys the component, and reconnection rebuilds it");

    const upgraded = await page.evaluate(() => {
      const el = document.createElement("m-late") as HTMLElement & { checked?: boolean };
      el.checked = true;
      document.getElementById("host")?.append(el);
      const w = window as unknown as Win & { mtrl: { switchElement: { element: CustomElementConstructor } } };
      customElements.define("m-late", class extends w.mtrl.switchElement.element {});
      return (el as HTMLElement & { checked: boolean }).checked;
    });
    assert.equal(upgraded, true);
    check("lifecycle: a property set before upgrade is kept");
  }

  // ---------------------------------------------------------------- form restore
  {
    const restorePage = await browser.newPage();
    await restorePage.goto(`http://127.0.0.1:${server.port}/restore`);
    await restorePage.waitForFunction(() => (window as unknown as Win).ready === true);
    await restorePage.getByRole("switch", { name: "Restored", exact: true }).click();
    await restorePage.getByRole("checkbox", { name: "Restored checkbox", exact: true }).click();
    await restorePage.getByRole("textbox", { name: "Restored text", exact: true }).fill("kept");
    await restorePage.click("#go");
    await restorePage.waitForURL(/\/away$/);
    await restorePage.goBack();
    await restorePage.waitForFunction(() => (window as unknown as Win).ready === true);
    const checked = (): Record<string, boolean> =>
      Object.fromEntries(["r", "rc"].map((id) => [id, (document.getElementById(id) as HTMLElement & { checked: boolean }).checked]));
    await restorePage.waitForFunction(() => ["r", "rc"].every((id) => (document.getElementById(id) as HTMLElement & { checked: boolean }).checked), undefined, { timeout: 5_000 })
      .catch(() => undefined);
    const restored = await restorePage.evaluate(checked);
    const restoredText = await restorePage.evaluate(() => (document.getElementById("rt") as HTMLElement & { value: string }).value);
    await restorePage.close();
    assert.equal(restored.r, true, "going back restores the switch the user turned on");
    check("forms: going back restores a switch's state");
    assert.equal(restored.rc, true, "going back restores the checkbox the user checked");
    check("forms: going back restores a checkbox's state");
    assert.equal(restoredText, "kept", "going back restores the text the user typed");
    check("forms: going back restores a text field's value");
  }

  {
    const restorePage = await browser.newPage();
    await restorePage.goto(`http://127.0.0.1:${server.port}/restore-radios`);
    await restorePage.waitForFunction(() => (window as unknown as Win).ready === true);
    await restorePage.getByRole("radiogroup", { name: "Restored radios" }).getByText("Beta", { exact: true }).click();
    await restorePage.click("#go");
    await restorePage.waitForURL(/\/away$/);
    await restorePage.goBack();
    await restorePage.waitForFunction(() => (window as unknown as Win).ready === true);
    const value = (): string | null => (document.getElementById("rr") as HTMLElement & { value: string | null }).value;
    await restorePage.waitForFunction(() => (document.getElementById("rr") as HTMLElement & { value: string | null }).value === "b", undefined, { timeout: 5_000 })
      .catch(() => undefined);
    const restored = await restorePage.evaluate(value);
    await restorePage.close();
    assert.equal(restored, "b", "going back restores the radio the user selected over the value attribute");
    check("forms: going back restores a radio group's selection");
  }

  // ---------------------------------------------------------------- focus in a shadow root (#244)
  // The factories found the focused item with document.activeElement, which
  // is the shadow host when focus is inside a shadow root. The rail and the
  // drawer carried their own key handlers for it; these run on the factories'.
  {
    const focusedIn = (id: string): Promise<string | null | undefined> =>
      page.evaluate((id) => {
        const active = document.getElementById(id)?.shadowRoot?.activeElement as HTMLElement | null | undefined;
        return active?.dataset.id ?? active?.textContent?.trim();
      }, id);
    const changes = (id: string): Promise<unknown[]> =>
      page.evaluate((id) => {
        const w = window as unknown as Win;
        w.events = [];
        document.getElementById(id)?.addEventListener("change", (e) => (w.events as unknown[]).push((e as CustomEvent).detail));
        return [];
      }, id);
    const events = (): Promise<unknown> => page.evaluate(() => (window as unknown as Win).events);

    await fresh(
      page,
      `<m-navigation-rail id="kr" aria-label="Keys">
         <m-navigation-rail-item value="a" icon='${ICON}'>Inbox</m-navigation-rail-item>
         <m-navigation-rail-item value="b" icon='${ICON}'>Sent</m-navigation-rail-item>
         <m-navigation-rail-item value="c" icon='${ICON}' disabled>Trash</m-navigation-rail-item>
         <m-navigation-rail-item value="d" icon='${ICON}'>Spam</m-navigation-rail-item>
       </m-navigation-rail>`
    );
    await changes("kr");
    await page.getByRole("navigation", { name: "Keys" }).getByRole("button", { name: "Inbox", exact: true }).focus();
    const rail: unknown[] = [];
    for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "End", "Home", "ArrowUp"]) {
      await page.keyboard.press(key);
      rail.push(await focusedIn("kr"));
    }
    assert.deepEqual(rail, ["b", "d", "a", "d", "d", "a", "d"], "arrows skip the disabled item and wrap; Home and End");
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    assert.deepEqual(await events(), [{ value: "d" }, { value: "b" }]);
    check("focus in a shadow root: the rail's own arrows, Home and End move focus; Space and Enter select");

    await fresh(
      page,
      `<m-drawer id="kd" open aria-label="Keys">
         <m-drawer-item value="inbox">Inbox</m-drawer-item>
         <m-drawer-item value="sent">Sent</m-drawer-item>
         <m-drawer-item value="spam" disabled>Spam</m-drawer-item>
         <m-drawer-item value="trash">Trash</m-drawer-item>
       </m-drawer>`
    );
    await changes("kd");
    await page.getByRole("navigation", { name: "Keys" }).getByRole("button", { name: "Inbox", exact: true }).focus();
    const drawer: unknown[] = [];
    for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "End", "Home"]) {
      await page.keyboard.press(key);
      drawer.push(await focusedIn("kd"));
    }
    assert.deepEqual(drawer, ["sent", "trash", "inbox", "trash", "trash", "inbox"], "arrows skip the disabled item and wrap; Home and End");
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.deepEqual(await events(), [{ value: "inbox" }, { value: "sent" }]);
    check("focus in a shadow root: the drawer's own arrows, Home and End move focus; Space and Enter select once");

    await fresh(
      page,
      `<m-chips id="kc" aria-label="People">
         <m-chip variant="input" value="a">Ann</m-chip><m-chip variant="input" value="b">Ben</m-chip><m-chip variant="input" value="c">Cy</m-chip>
       </m-chips>
       <m-chips id="kf" aria-label="Kinds"><m-chip value="x">Ex</m-chip><m-chip value="y">Why</m-chip></m-chips>`
    );
    await changes("kf");
    const people = page.getByRole("grid", { name: "People" });
    await people.getByRole("gridcell", { name: "Ben" }).locator("button").first().focus();
    const beforeDelete = await focusedIn("kc");
    await page.keyboard.press("Delete");
    await settle(page);
    assert.deepEqual({ beforeDelete, afterDelete: await focusedIn("kc") }, { beforeDelete: "Ben", afterDelete: "Cy" });
    await page.getByRole("grid", { name: "Kinds" }).getByRole("gridcell", { name: "Ex" }).focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    assert.deepEqual(await events(), [{ value: ["y"] }, { value: ["x", "y"] }]);
    check("focus in a shadow root: chips' arrows move focus, Space and Enter toggle, a removed chip hands focus on");

    await fresh(
      page,
      `<m-list id="kl" aria-label="Keys"><m-list-item value="a">Alpha</m-list-item>
         <m-list-item value="b">Beta</m-list-item><m-list-item value="c">Gamma</m-list-item></m-list>`
    );
    await changes("kl");
    const rowName = (): Promise<string | undefined> =>
      page.evaluate(() => {
        const root = document.getElementById("kl")?.shadowRoot;
        const active = root?.activeElement;
        return active ? root?.getElementById(active.getAttribute("aria-labelledby") ?? "")?.textContent?.trim() : undefined;
      });
    await page.getByRole("list", { name: "Keys" }).getByRole("button", { name: "Alpha" }).focus();
    const list: unknown[] = [];
    for (const key of ["ArrowDown", "End", "Home"]) {
      await page.keyboard.press(key);
      list.push(await rowName());
    }
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.deepEqual(list, ["Beta", "Gamma", "Alpha"]);
    assert.deepEqual(((await events()) as { value: string }[]).map((e) => e.value), ["b", "c"]);
    await page.evaluate(() => document.querySelector('#kl [value="a"]')?.setAttribute("supporting-text", "First"));
    await settle(page);
    assert.equal(await rowName(), "Gamma", "the list renders again and keeps the focused row");
    check("focus in a shadow root: the list's arrows, Home and End move focus, Space and Enter select; a render keeps focus");
  }

  // ---------------------------------------------------------------- factories in a shadow root (#244)
  // The factories with no element yet, mounted in a plain shadow root: an
  // open one with the stylesheet, a text before and an opener after it, so
  // focus handed to the host (not focusable) or to its first control shows.
  {
    const stage = async (): Promise<void> => {
      await fresh(page, `<div id="shadow"></div>`);
      await page.evaluate(() => {
        const root = (document.getElementById("shadow") as HTMLElement).attachShadow({ mode: "open" });
        root.innerHTML = `<link rel="stylesheet" href="/styles.css"><input id="first" aria-label="First">
          <button id="opener" type="button">Open</button><div id="mount"></div>`;
      });
      await page.waitForFunction(() => !!document.getElementById("shadow")?.shadowRoot?.querySelector("link")?.sheet);
    };
    type Factories = Record<string, (config: object) => Record<string, (...args: unknown[]) => unknown> & { element: HTMLElement }>;
    const inShadow = (): Promise<string | null | undefined> =>
      page.evaluate(() => {
        const active = document.getElementById("shadow")?.shadowRoot?.activeElement as HTMLElement | null | undefined;
        return active ? active.id || active.textContent?.trim() : null;
      });
    const wait = (ms: number): Promise<unknown> => page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), ms);

    // Menus, dialogs, the search and the drawer move focus, or close, on timers and
    // frames of their own. The fixed waits of this section were only long enough for
    // them; `until` then waits, 5s at most, for the state the next step reads or
    // sends keys to. It does not fail by itself: the assertion that follows names
    // the step and reports what was found.
    const until = async (ready: () => Promise<boolean>): Promise<void> => {
      for (const end = Date.now() + 5000; Date.now() < end && !(await ready());) await wait(20);
    };
    await stage();
    await page.evaluate(() => {
      const root = document.getElementById("shadow")?.shadowRoot as ShadowRoot;
      const mtrl = (window as unknown as { mtrl: Factories }).mtrl;
      const menu = mtrl.createMenu({
        opener: root.getElementById("opener") as HTMLElement,
        container: root.getElementById("mount") as HTMLElement,
        items: [{ id: "cut", text: "Cut" }, { id: "copy", text: "Copy" }, { id: "paste", text: "Paste" }],
      });
      (window as unknown as Win).__menu = menu;
    });
    await page.evaluate(() => (document.getElementById("shadow")?.shadowRoot?.getElementById("opener") as HTMLElement).focus());
    await page.keyboard.press("ArrowDown");
    await wait(350);
    await until(async () => (await inShadow()) === "Cut");
    const menu: unknown[] = [await inShadow()];
    for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp"]) {
      await page.keyboard.press(key);
      menu.push(await inShadow());
    }
    assert.deepEqual(menu, ["Cut", "Copy", "Paste", "Cut", "Paste"], "opens on the first item; the arrows move and wrap");
    check("factories in a shadow root: menu arrows move focus between items");

    await stage();
    await page.evaluate(() => {
      const root = document.getElementById("shadow")?.shadowRoot as ShadowRoot;
      const mtrl = (window as unknown as { mtrl: Factories }).mtrl;
      const select = mtrl.createSelect({
        label: "Fruit",
        options: [{ id: "a", text: "Apple" }, { id: "b", text: "Banana" }],
      });
      (root.getElementById("mount") as HTMLElement).append(select.element);
      (window as unknown as Win).__select = select;
    });
    const field = page.locator("#shadow").getByRole("combobox", { name: "Fruit" }).or(page.locator("#shadow").getByRole("textbox", { name: "Fruit" }));
    await field.first().focus();
    await page.keyboard.press("ArrowDown");
    await wait(350);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await wait(350);
    // The menu's "close" comes with Enter (it came 50ms after), and the select
    // looks at its focused styling again 10ms after that: read once the menu has closed
    // and that turn has passed, or the class read is the one left from the open menu.
    await until(() => page.evaluate(() =>
      ((window as unknown as Win).__select as { element: HTMLElement }).element.querySelector("[aria-expanded]")?.getAttribute("aria-expanded") === "false"));
    await wait(50);
    const select = await page.evaluate(() => {
      const s = (window as unknown as Win).__select as { element: HTMLElement; getValue: () => unknown };
      const root = document.getElementById("shadow")?.shadowRoot as ShadowRoot;
      return {
        value: s.getValue(),
        focused: s.element.contains(root.activeElement),
        styled: [...s.element.querySelectorAll("*"), s.element].some((el) => [...el.classList].some((c) => c.endsWith("text-field--focused"))),
      };
    });
    assert.deepEqual(select, { value: "b", focused: true, styled: true });
    check("factories in a shadow root: select keeps its focused styling when the menu closes onto it");

    const returnsFocus = async (name: string, create: string): Promise<void> => {
      await stage();
      await page.evaluate((create) => {
        const mtrl = (window as unknown as { mtrl: Factories }).mtrl;
        const factory = mtrl[create];
        const component = create === "createDialog"
          ? factory({ title: "Shadow", content: "Inside", closeOnEscape: true })
          : factory({ title: "Shadow", content: "Inside", variant: "modal" });
        (window as unknown as Win).__overlay = component;
        const opener = document.getElementById("shadow")?.shadowRoot?.getElementById("opener") as HTMLElement;
        opener.addEventListener("click", () => void component.open());
      }, create);
      await page.locator("#shadow").getByRole("button", { name: "Open", exact: true }).click();
      await wait(400);
      await until(async () => (await inShadow()) === null);
      const moved = await inShadow();
      await page.evaluate(() => void ((window as unknown as Win).__overlay as { close: () => unknown }).close());
      await wait(400);
      await until(async () => (await inShadow()) === "opener");
      assert.deepEqual({ moved, back: await inShadow() }, { moved: null, back: "opener" }, `${name}: focus returns to the opener`);
    };
    await returnsFocus("dialog", "createDialog");
    check("factories in a shadow root: a dialog returns focus to its opener inside the shadow root");

    // The event that opened an overlay never dismisses it. A dialog
    // opened from an Escape keydown gets its Escape listener (or, in the top
    // layer, becomes the browser's topmost modal) while that key press is
    // still being handled. Both layers are read before the assertion, so a
    // failure shows whether they agree; each with the page never touched (the
    // button focused by script) and after a real click on it, which gives the
    // page a user activation.
    const opensOnEscape = async (layer: "top" | undefined, clicked: boolean): Promise<{ afterTheKeyThatOpenedIt: boolean; afterTheNextEscape: boolean }> => {
      await fresh(page, `<button id="opener" type="button">Discard</button>`);
      await page.evaluate((layer) => {
        const mtrl = (window as unknown as { mtrl: Factories }).mtrl;
        const dialog = mtrl.createDialog({ title: "Discard draft?", content: "Your changes will be lost.", closeOnEscape: true, ...(layer ? { layer } : {}) });
        (window as unknown as Win).__overlay = dialog;
        (document.getElementById("opener") as HTMLElement).addEventListener("keydown", (event) => {
          if (event.key === "Escape") dialog.open();
        });
      }, layer);
      const isOpen = (): Promise<boolean> =>
        page.evaluate(() => ((window as unknown as Win).__overlay as { isOpen: () => boolean }).isOpen());
      if (clicked) await page.click("#opener");
      await page.focus("#opener");
      await page.keyboard.press("Escape");
      await wait(400);
      const afterTheKeyThatOpenedIt = await isOpen();
      await page.keyboard.press("Escape");
      await until(async () => !(await isOpen()));
      const afterTheNextEscape = await isOpen();
      await page.evaluate(() => void ((window as unknown as Win).__overlay as { destroy: () => unknown }).destroy());
      return { afterTheKeyThatOpenedIt, afterTheNextEscape };
    };
    const held = { afterTheKeyThatOpenedIt: true, afterTheNextEscape: false };
    assert.deepEqual(
      {
        default: await opensOnEscape(undefined, false),
        top: await opensOnEscape("top", false),
        defaultAfterAClick: await opensOnEscape(undefined, true),
        topAfterAClick: await opensOnEscape("top", true),
      },
      { default: held, top: held, defaultAfterAClick: held, topAfterAClick: held },
      "a dialog opened from an Escape keydown: open after that key press, closed by the next one, in both layers",
    );
    check("dialog: the Escape key press that opened it does not close it, and the next one does, in both layers");

    // Escape is handled as a key press, in both layers: prevented, so the browser
    // sends a top-layer dialog no `cancel`
    // and never forces one closed. With focus on a child and on the body; a
    // dialog that refuses, by option and by beforeclose, for five presses (the
    // browser forced the third); a menu open inside it, which takes the key;
    // and, in the top layer, a close the browser makes without asking, after
    // which the page must be as a normal close leaves it. Both layers are read
    // before the assertion.
    const dialogEscapes = async (layer?: "top"): Promise<Record<string, unknown>> => {
      await fresh(page, `<button id="opener" type="button">Open</button>`);
      const build = (config: { closeOnEscape?: boolean }, refuses: boolean): Promise<void> =>
        page.evaluate(({ config, refuses, layer }) => {
          const w = window as unknown as Win & { mtrl: Factories };
          (w.__overlay as { destroy?: () => void } | undefined)?.destroy?.();
          const dialog = w.mtrl.createDialog({
            title: "Discard draft?",
            content: `<button id="inside" type="button">Inside</button>`,
            ...config,
            ...(layer ? { layer } : {}),
          });
          const counts = { beforeclose: 0, close: 0 };
          dialog.on("beforeclose", (event: { preventDefault: () => void }) => {
            counts.beforeclose++;
            if (refuses) event.preventDefault();
          });
          dialog.on("close", () => { counts.close++; });
          w.__overlay = dialog;
          w.__counts = counts;
        }, { config, refuses, layer });
      const open = async (): Promise<void> => {
        await page.focus("#opener");
        await page.evaluate(() => void ((window as unknown as Win).__overlay as { open: () => unknown }).open());
        await wait(500);
      };
      const read = (): Promise<{ open: boolean; visible: boolean; beforeclose: number; close: number }> =>
        page.evaluate(() => {
          const w = window as unknown as Win;
          const dialog = w.__overlay as { isOpen: () => boolean; element: HTMLElement };
          const counts = w.__counts as { beforeclose: number; close: number };
          return { open: dialog.isOpen(), visible: dialog.element.classList.contains("mtrl-dialog--visible"), ...counts };
        });
      const escape = async (times = 1): Promise<void> => {
        for (let i = 0; i < times; i++) {
          await page.keyboard.press("Escape");
          await wait(80);
        }
        await wait(400);
      };
      const result: Record<string, unknown> = {};

      await build({}, false);
      await open();
      await page.focus("#inside");
      await escape();
      result.fromAChild = await read();
      await open();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      result.focusOnBody = await page.evaluate(() => document.activeElement === document.body);
      await escape();
      result.fromTheBody = await read();

      await build({ closeOnEscape: false }, false);
      await open();
      await escape(5);
      result.refusedByOption = await read();

      await build({}, true);
      await open();
      await escape(5);
      result.refusedByBeforeclose = await read();

      // Closed by the browser without asking: the native close(), as a forced
      // close request ends. Only a <dialog> can be.
      if (layer) {
        await page.evaluate(() => ((window as unknown as Win).__overlay as { element: HTMLDialogElement }).element.close());
        await wait(500);
        result.forced = {
          ...(await read()),
          ...(await page.evaluate(() => ({
            overflow: document.body.style.overflow,
            // The forced close must leave no BACKGROUND inert, and the closed
            // dialog itself carries the closed state's `inert`: two numbers,
            // so a leftover background cannot hide behind the dialog's own.
            inert: {
              background: [...document.querySelectorAll("[inert]")]
                .filter((element) => !element.classList.contains("mtrl-dialog"))
                .map((element) => element.id || element.localName),
              dialog: document.querySelectorAll(".mtrl-dialog[inert]").length,
            },
            focus: (document.activeElement as HTMLElement | null)?.id ?? null,
          }))),
        };
        result.opensAgain = await page.evaluate(async () => {
          const dialog = (window as unknown as Win).__overlay as { open: () => unknown; isOpen: () => boolean; element: HTMLDialogElement };
          dialog.open();
          await new Promise((r) => setTimeout(r, 500));
          return { open: dialog.isOpen(), native: dialog.element.open, modal: dialog.element.matches(":modal") };
        });
      }

      await build({}, false);
      await open();
      await page.evaluate(() => {
        const w = window as unknown as Win & { mtrl: Factories };
        w.__menu = w.mtrl.createMenu({ opener: document.getElementById("inside") as HTMLElement, items: [{ id: "copy", text: "Copy" }] });
      });
      await wait(100);
      await page.click("#inside");
      await wait(500);
      const withMenu = (): Promise<{ dialog: boolean; menu: boolean }> =>
        page.evaluate(() => {
          const w = window as unknown as Win;
          return { dialog: (w.__overlay as { isOpen: () => boolean }).isOpen(), menu: (w.__menu as { isOpen: () => boolean }).isOpen() };
        });
      result.menuOpened = await withMenu();
      await escape();
      result.afterOneEscape = await withMenu();
      await escape();
      result.afterTwoEscapes = await withMenu();
      await page.evaluate(() => {
        const w = window as unknown as Win;
        (w.__menu as { destroy: () => void }).destroy();
        (w.__overlay as { destroy: () => void }).destroy();
      });
      return result;
    };
    const escapesExpected = {
      fromAChild: { open: false, visible: false, beforeclose: 1, close: 1 },
      focusOnBody: true,
      fromTheBody: { open: false, visible: false, beforeclose: 2, close: 2 },
      refusedByOption: { open: true, visible: true, beforeclose: 0, close: 0 },
      refusedByBeforeclose: { open: true, visible: true, beforeclose: 5, close: 0 },
      menuOpened: { dialog: true, menu: true },
      afterOneEscape: { dialog: true, menu: false },
      afterTwoEscapes: { dialog: false, menu: false },
    };
    assert.deepEqual(
      { default: await dialogEscapes(), top: await dialogEscapes("top") },
      {
        default: escapesExpected,
        top: {
          ...escapesExpected,
          forced: { open: false, visible: false, beforeclose: 5, close: 1, overflow: "", inert: { background: [], dialog: 1 }, focus: "opener" },
          opensAgain: { open: true, native: true, modal: true },
        },
      },
      "a dialog's Escape as a key press: from a child and from the body, refused for five presses, a menu inside it first, a forced close, in both layers",
    );
    check("dialog: Escape closes it from a child and from the body, a refusal holds for five presses, a menu inside takes the key first, and a forced close leaves the page clean");

    // Which event is "the one that opened it": the one whose dispatch
    // had begun when open() ran, told by a capture listener on the window that
    // numbers events, not by time or by the task. Each form opens a dialog from
    // an Escape keydown and then sends a second one in the same task: the first
    // must leave it open, the second must close it. From a child, from the
    // body, from the page's own window listener in both phases, from inside a
    // shadow root; after a promise (nothing is in flight: the first key closes);
    // and a second and a third dialog opened while another is open. The keys
    // are dispatched by script, which follows the same dispatch as a real one;
    // real key presses are the case above and the adapters' checks.
    const openingEvent = (layer?: "top"): Promise<Record<string, unknown>> =>
      page.evaluate(async (layer) => {
        const w = window as unknown as Win & { mtrl: Factories };
        type Dialog = { open: () => unknown; isOpen: () => boolean; destroy: () => void; element: HTMLElement };
        const key = (): KeyboardEvent => new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true, cancelable: true });
        const make = (): Dialog =>
          w.mtrl.createDialog({ title: "Discard draft?", content: `<button type="button">Inside</button>`, ...(layer ? { layer } : {}) }) as unknown as Dialog;
        const opener = document.getElementById("opener") as HTMLElement;
        const result: Record<string, unknown> = {};
        const from = (name: string, arrange: (open: () => void) => EventTarget): void => {
          const dialog = make();
          arrange(() => void dialog.open()).dispatchEvent(key());
          const afterTheKeyThatOpenedIt = dialog.isOpen();
          document.body.dispatchEvent(key());
          result[name] = { afterTheKeyThatOpenedIt, afterAKeyInTheSameTask: dialog.isOpen() };
          dialog.destroy();
        };
        from("aChild", (open) => { opener.addEventListener("keydown", open, { once: true }); return opener; });
        from("theBody", (open) => { document.body.addEventListener("keydown", open, { once: true }); return document.body; });
        from("theWindowInCapture", (open) => { window.addEventListener("keydown", open, { once: true, capture: true }); return opener; });
        from("theWindowInBubble", (open) => { window.addEventListener("keydown", open, { once: true }); return opener; });
        const host = document.body.appendChild(document.createElement("div"));
        const inner = host.attachShadow({ mode: "open" }).appendChild(document.createElement("button"));
        from("aShadowRoot", (open) => { inner.addEventListener("keydown", open, { once: true }); return inner; });
        host.remove();

        // Opened late: the key press is over when the dialog opens
        const late = make();
        opener.addEventListener("keydown", () => void Promise.resolve().then(() => new Promise((r) => setTimeout(r, 0))).then(() => late.open()), { once: true });
        opener.dispatchEvent(key());
        await new Promise((r) => setTimeout(r, 50));
        const lateOpened = late.isOpen();
        document.body.dispatchEvent(key());
        result.afterAPromise = { opened: lateOpened, afterTheFirstKey: late.isOpen() };
        late.destroy();

        // A second and a third, each opened by a key while the others are open
        const stack = [make(), make(), make()];
        const states = (): boolean[] => stack.map((dialog) => dialog.isOpen());
        stack[0].open();
        const steps: boolean[][] = [];
        for (const next of [stack[1], stack[2]]) {
          opener.addEventListener("keydown", () => void next.open(), { once: true });
          opener.dispatchEvent(key());
          steps.push(states());
        }
        for (let i = 0; i < 3; i++) {
          document.body.dispatchEvent(key());
          steps.push(states());
        }
        result.stacked = steps;
        stack.forEach((dialog) => dialog.destroy());
        return result;
      }, layer);
    const opened = { afterTheKeyThatOpenedIt: true, afterAKeyInTheSameTask: false };
    const openingExpected = {
      aChild: opened, theBody: opened, theWindowInCapture: opened, theWindowInBubble: opened, aShadowRoot: opened,
      afterAPromise: { opened: true, afterTheFirstKey: false },
      stacked: [[true, true, false], [true, true, true], [true, true, false], [true, false, false], [false, false, false]],
    };
    await fresh(page, `<button id="opener" type="button">Open</button>`);
    assert.deepEqual(
      { default: await openingEvent(), top: await openingEvent("top") },
      { default: openingExpected, top: openingExpected },
      "the event that opened a dialog is the only one it ignores, in both layers",
    );
    check("dialog: only the event in flight when open() ran is ignored: from a child, the body, the window's listeners, a shadow root, after a promise, and with other dialogs open");

    // The same for the modal sheets and the modal drawer (family 6 B):
    // Escape as a key press, from wherever focus is; a refusal held for five
    // presses; the key press that opened it; and, in the top layer, a close
    // the browser makes without asking, after which it opens again. Every
    // kind and layer is read before the assertion.
    const modalEscapes = async (kind: "createBottomSheet" | "createSideSheet" | "createDrawer", layer?: "top"): Promise<Record<string, unknown>> => {
      await fresh(page, `<button id="opener" type="button">Open</button>`);
      const build = (refuses: boolean): Promise<void> =>
        page.evaluate(({ kind, layer, refuses }) => {
          const w = window as unknown as Win & { mtrl: Factories };
          (w.__overlay as { destroy?: () => void } | undefined)?.destroy?.();
          const refusal = kind === "createDrawer" ? { dismissible: false } : { closeOnEscape: false };
          const modal = w.mtrl[kind]({
            ...(kind === "createDrawer" ? { variant: "modal", items: [{ id: "a", label: "Inbox" }] } : { title: "Share" }),
            ...(layer ? { layer } : {}),
            ...(refuses ? refusal : {}),
          });
          if (!modal.element.isConnected) document.body.append(modal.element);
          w.__overlay = modal;
        }, { kind, layer, refuses });
      const isOpen = (): Promise<boolean> =>
        page.evaluate(() => ((window as unknown as Win).__overlay as { isOpen: () => boolean }).isOpen());
      const open = async (): Promise<void> => {
        await page.focus("#opener");
        await page.evaluate(() => void ((window as unknown as Win).__overlay as { open: () => unknown }).open());
        await wait(500);
      };
      const escape = async (times = 1): Promise<void> => {
        for (let i = 0; i < times; i++) {
          await page.keyboard.press("Escape");
          await wait(80);
        }
        await wait(400);
      };
      const result: Record<string, unknown> = {};

      await build(false);
      await open();
      await escape();
      result.whereFocusLanded = await isOpen();
      await open();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await escape();
      result.fromTheBody = await isOpen();

      await build(true);
      await open();
      await escape(5);
      result.refusedFiveTimes = await isOpen();

      if (layer) {
        await page.evaluate(() => ((window as unknown as Win).__overlay as { element: HTMLDialogElement }).element.close());
        await wait(500);
        result.forced = { open: await isOpen(), overflow: await page.evaluate(() => document.body.style.overflow) };
        await open();
        result.opensAgain = await isOpen();
      }

      await build(false);
      await page.evaluate(() => {
        const modal = (window as unknown as Win).__overlay as { open: () => unknown };
        (document.getElementById("opener") as HTMLElement).addEventListener("keydown", (event) => {
          if (event.key === "Escape") modal.open();
        }, { once: true });
      });
      await page.focus("#opener");
      await escape();
      result.afterTheKeyThatOpenedIt = await isOpen();
      await escape();
      result.afterTheNextEscape = await isOpen();
      await page.evaluate(() => void ((window as unknown as Win).__overlay as { destroy: () => unknown }).destroy());
      return result;
    };
    const modalExpected = { whereFocusLanded: false, fromTheBody: false, refusedFiveTimes: true, afterTheKeyThatOpenedIt: true, afterTheNextEscape: false };
    const modalTopExpected = { ...modalExpected, forced: { open: false, overflow: "" }, opensAgain: true };
    const modalResults: Record<string, unknown> = {};
    const modalWanted: Record<string, unknown> = {};
    for (const kind of ["createBottomSheet", "createSideSheet", "createDrawer"] as const) {
      modalResults[kind] = await modalEscapes(kind);
      modalResults[`${kind}, top`] = await modalEscapes(kind, "top");
      modalWanted[kind] = modalExpected;
      modalWanted[`${kind}, top`] = modalTopExpected;
    }
    assert.deepEqual(modalResults, modalWanted, "Escape as a key press for the modal sheets and the modal drawer, in both layers");
    check("sheets and drawer: Escape closes a modal one from wherever focus is, a refusal holds for five presses, the key press that opened it does not close it, and a forced close is followed");

    // And for the time picker, the modal date picker and the full-screen search
    // (family 6 C): Escape with focus on the body; the key press that
    // opened it, then the next; and one opened above a dialog, which takes the
    // key first. All read before the assertion.
    const pickerEscapes = async (kind: "time picker" | "date picker" | "search"): Promise<Record<string, unknown>> => {
      await fresh(page, `<button id="opener" type="button">Open</button><div id="place"></div>`);
      const build = (): Promise<void> =>
        page.evaluate((kind) => {
          const w = window as unknown as Win & { mtrl: Factories };
          (w.__overlay as { destroy?: () => void } | undefined)?.destroy?.();
          const made = kind === "time picker" ? w.mtrl.createTimePicker({ value: "09:30" })
            : kind === "date picker" ? w.mtrl.createDatePicker({ label: "Date", variant: "modal" })
            : w.mtrl.createSearch({ viewMode: "fullscreen" });
          (document.getElementById("place") as HTMLElement).append(made.element);
          const search = kind === "search";
          w.__overlay = {
            open: () => (search ? made.expand() : made.open()),
            isOpen: () => (search ? made.isExpanded() : made.isOpen()),
            destroy: () => made.destroy(),
          };
        }, kind);
      const isOpen = (): Promise<boolean> =>
        page.evaluate(() => ((window as unknown as Win).__overlay as { isOpen: () => boolean }).isOpen());
      const escape = async (): Promise<void> => {
        await page.keyboard.press("Escape");
        await wait(500);
      };
      const result: Record<string, unknown> = {};

      await build();
      await page.evaluate(() => void ((window as unknown as Win).__overlay as { open: () => unknown }).open());
      await wait(500);
      result.opened = await isOpen();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await escape();
      result.fromTheBody = await isOpen();

      await build();
      await page.evaluate(() => {
        const overlay = (window as unknown as Win).__overlay as { open: () => unknown };
        (document.getElementById("opener") as HTMLElement).addEventListener("keydown", (event) => {
          if (event.key === "Escape") overlay.open();
        }, { once: true });
      });
      await page.focus("#opener");
      await escape();
      result.afterTheKeyThatOpenedIt = await isOpen();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await escape();
      result.afterTheNextEscape = await isOpen();

      // Above a top-layer dialog
      await build();
      await page.evaluate(() => {
        const w = window as unknown as Win & { mtrl: Factories };
        const dialog = w.mtrl.createDialog({ title: "Schedule", layer: "top" });
        w.__dialog = dialog;
        dialog.open();
        (w.__overlay as { open: () => unknown }).open();
      });
      await wait(500);
      const both = (): Promise<{ dialog: boolean; above: boolean }> =>
        page.evaluate(() => {
          const w = window as unknown as Win;
          return { dialog: (w.__dialog as { isOpen: () => boolean }).isOpen(), above: (w.__overlay as { isOpen: () => boolean }).isOpen() };
        });
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await escape();
      result.aboveADialog = await both();
      await escape();
      result.thenTheDialog = await both();
      await page.evaluate(() => {
        const w = window as unknown as Win;
        (w.__dialog as { destroy: () => void }).destroy();
        (w.__overlay as { destroy: () => void }).destroy();
      });
      return result;
    };
    const pickerExpected = {
      opened: true, fromTheBody: false, afterTheKeyThatOpenedIt: true, afterTheNextEscape: false,
      aboveADialog: { dialog: true, above: false }, thenTheDialog: { dialog: false, above: false },
    };
    assert.deepEqual(
      { "time picker": await pickerEscapes("time picker"), "date picker": await pickerEscapes("date picker"), search: await pickerEscapes("search") },
      { "time picker": pickerExpected, "date picker": pickerExpected, search: pickerExpected },
      "Escape as a key press for the time picker, the modal date picker and the full-screen search",
    );
    check("pickers and search: Escape closes a modal one with focus on the body, the key press that opened it does not, and one above a dialog takes the key first");

    // The time picker's open option: open when the factory returns, shown a task
    // later where the caller put it
    const openOption = await page.evaluate(async () => {
      const w = window as unknown as Win & { mtrl: Factories };
      const picker = w.mtrl.createTimePicker({ value: "09:30", open: true });
      const atCreation = (picker.isOpen as () => boolean)();
      const place = document.getElementById("place") as HTMLElement;
      place.append(picker.element);
      await new Promise((r) => setTimeout(r, 400));
      const dialog = picker.element.querySelector("dialog") as HTMLDialogElement;
      const shown = { open: (picker.isOpen as () => boolean)(), modal: dialog.matches(":modal"), where: picker.element.parentElement === place };
      (picker.destroy as () => void)();
      return { atCreation, shown };
    });
    assert.deepEqual(openOption, { atCreation: true, shown: { open: true, modal: true, where: true } });
    check("time picker: open: true is open when the factory returns, and its modal is shown where the picker was put");

    // The docked date picker (the default variant), with real clicks: open() from
    // a click on a button outside it. That click must leave it open, the next
    // click outside must close it, once. Then open() by script and a real click
    // outside at once. The test engineer's case from the three-engine probe of #492.
    await fresh(page, `<button id="opener" type="button">Open</button><button id="other" type="button">Other</button><div id="place"></div>`);
    await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: Factories };
      const picker = w.mtrl.createDatePicker({ label: "Date" });
      (document.getElementById("place") as HTMLElement).append(picker.element);
      w.__picker = picker;
      w.__closes = 0;
      (picker.on as (name: string, handler: () => void) => void)("close", () => { (w.__closes as number)++; });
      (document.getElementById("opener") as HTMLElement).addEventListener("click", () => void (picker.open as () => unknown)());
    });
    const docked = (): Promise<{ open: boolean; closes: number }> =>
      page.evaluate(() => {
        const w = window as unknown as Win;
        return { open: (w.__picker as { isOpen: () => boolean }).isOpen(), closes: w.__closes as number };
      });
    const dockedSteps: Record<string, unknown> = {};
    await page.click("#opener");
    dockedSteps.afterTheClickThatOpenedIt = await docked();
    await wait(400);
    dockedSteps.stillOpenLater = await docked();
    await page.click("#other");
    await wait(400);
    dockedSteps.afterTheNextClickOutside = await docked();
    await page.evaluate(() => void ((window as unknown as Win).__picker as { open: () => unknown }).open());
    await page.click("#other");
    await wait(400);
    dockedSteps.openedByScriptThenAClickOutsideAtOnce = await docked();
    await page.evaluate(() => ((window as unknown as Win).__picker as { destroy: () => void }).destroy());
    assert.deepEqual(dockedSteps, {
      afterTheClickThatOpenedIt: { open: true, closes: 0 },
      stillOpenLater: { open: true, closes: 0 },
      afterTheNextClickOutside: { open: false, closes: 1 },
      openedByScriptThenAClickOutsideAtOnce: { open: false, closes: 2 },
    });
    check("date picker, docked: the click that opened it leaves it open, and the next click outside closes it once");

    // The same sentence for the menu: its click-outside and Escape
    // listeners are added inside open(). A button that is not the menu's
    // opener opens it by code, from a click and from an Escape keydown: that
    // event is still on its way up to the document. Every form is read before
    // the assertion, so a failure shows which ones disagree.
    const menuOpenedBy = async (how: "click" | "Escape", layer?: "top"): Promise<{ afterTheEventThatOpenedIt: boolean; afterTheNextOne: boolean }> => {
      await fresh(page, `<button id="opener" type="button">More</button><button id="other" type="button">Other</button>`);
      await page.evaluate(({ how, layer }) => {
        const mtrl = (window as unknown as { mtrl: Factories }).mtrl;
        const menu = mtrl.createMenu({
          opener: document.getElementById("opener") as HTMLElement,
          items: [{ id: "copy", text: "Copy" }, { id: "paste", text: "Paste" }],
          ...(layer ? { layer } : {}),
        });
        (window as unknown as Win).__overlay = menu;
        const other = document.getElementById("other") as HTMLElement;
        if (how === "click") other.addEventListener("click", () => void menu.open());
        else other.addEventListener("keydown", (event) => { if (event.key === "Escape") menu.open(event); });
      }, { how, layer });
      const isOpen = (): Promise<boolean> =>
        page.evaluate(() => ((window as unknown as Win).__overlay as { isOpen: () => boolean }).isOpen());
      if (how === "click") await page.click("#other");
      else {
        await page.focus("#other");
        await page.keyboard.press("Escape");
      }
      await wait(400);
      const afterTheEventThatOpenedIt = await isOpen();
      // The next one: a click on the page beside the menu, or Escape again
      if (how === "click") await page.mouse.click(700, 600);
      else await page.keyboard.press("Escape");
      await until(async () => !(await isOpen()));
      const afterTheNextOne = await isOpen();
      await page.evaluate(() => void ((window as unknown as Win).__overlay as { destroy: () => unknown }).destroy());
      return { afterTheEventThatOpenedIt, afterTheNextOne };
    };
    const stayed = { afterTheEventThatOpenedIt: true, afterTheNextOne: false };
    assert.deepEqual(
      {
        click: await menuOpenedBy("click"),
        clickTop: await menuOpenedBy("click", "top"),
        escape: await menuOpenedBy("Escape"),
        escapeTop: await menuOpenedBy("Escape", "top"),
      },
      { click: stayed, clickTop: stayed, escape: stayed, escapeTop: stayed },
      "a menu opened by code from a click or an Escape keydown: open after that event, closed by the next one, in both layers",
    );
    check("menu: the click or the key press that opened it does not dismiss it, and the next one does, in both layers");
    await returnsFocus("bottom sheet", "createBottomSheet");
    check("factories in a shadow root: a modal bottom sheet returns focus to its opener inside the shadow root");
    await returnsFocus("side sheet", "createSideSheet");
    check("factories in a shadow root: a modal side sheet returns focus to its opener inside the shadow root");

    await stage();
    await page.evaluate(() => {
      const root = document.getElementById("shadow")?.shadowRoot as ShadowRoot;
      const mtrl = (window as unknown as { mtrl: Factories }).mtrl;
      const search = mtrl.createSearch({ placeholder: "Search", collapseOnBlur: true });
      (root.getElementById("mount") as HTMLElement).append(search.element);
      (window as unknown as Win).__search = search;
    });
    const input = page.locator("#shadow input:not(#first)").first();
    const isExpanded = (): Promise<boolean> => page.evaluate(() => ((window as unknown as Win).__search as { isExpanded: () => boolean }).isExpanded());
    await input.focus();
    await wait(50);
    // Expanding puts focus back on the input in the next frame: let that frame run
    // before focus is moved away on purpose.
    await until(isExpanded);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    // Focus leaves and comes back within the collapse delay: still expanded.
    await page.locator("#shadow #first").focus();
    await input.focus();
    await wait(300);
    const expanded = await page.evaluate(() => ((window as unknown as Win).__search as { isExpanded: () => boolean }).isExpanded());
    await page.locator("#shadow #first").focus();
    await wait(300);
    await until(async () => !(await isExpanded()));
    const collapsed = await page.evaluate(() => !((window as unknown as Win).__search as { isExpanded: () => boolean }).isExpanded());
    assert.deepEqual({ expanded, collapsed }, { expanded: true, collapsed: true });
    check("factories in a shadow root: search stays expanded when focus comes back in time, and collapses when it leaves");

    // Focus by item id, then id, then text: where Tab lands inside the shadow root.
    const landed = (): Promise<string | null | undefined> =>
      page.evaluate(() => {
        const active = document.getElementById("shadow")?.shadowRoot?.activeElement as HTMLElement | null | undefined;
        return active ? active.dataset.id || active.id || active.getAttribute("aria-label") || active.textContent?.trim() : null;
      });
    const tabs = async (keys: string[]): Promise<unknown[]> => {
      const seen: unknown[] = [];
      for (const key of keys) {
        await page.keyboard.press(key);
        seen.push(await landed());
      }
      return seen;
    };

    await stage();
    await page.evaluate(() => {
      const root = document.getElementById("shadow")?.shadowRoot as ShadowRoot;
      const mtrl = (window as unknown as { mtrl: Factories }).mtrl;
      const drawer = mtrl.createDrawer({
        variant: "modal",
        items: [{ id: "a", label: "Inbox" }, { id: "b", label: "Sent" }, { id: "c", label: "Trash" }],
      });
      (root.getElementById("mount") as HTMLElement).append(drawer.element);
      (window as unknown as Win).__overlay = drawer;
      (root.getElementById("opener") as HTMLElement).addEventListener("click", () => void drawer.open());
    });
    await page.locator("#shadow").getByRole("button", { name: "Open", exact: true }).click();
    await wait(100);
    await until(async () => (await landed()) === "a");
    const drawerTabs = [await landed(), ...(await tabs(["Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab"]))];
    await page.evaluate(() => void ((window as unknown as Win).__overlay as { close: () => unknown }).close());
    await wait(100);
    await until(async () => (await landed()) === "opener");
    assert.deepEqual({ drawerTabs, back: await landed() }, { drawerTabs: ["a", "b", "c", "a", "c", "b"], back: "opener" });
    check("factories in a shadow root: a modal drawer keeps Tab inside and returns focus to its opener");

    await stage();
    await page.evaluate((icon) => {
      const root = document.getElementById("shadow")?.shadowRoot as ShadowRoot;
      const mtrl = (window as unknown as { mtrl: Factories }).mtrl;
      const rail = mtrl.createNavigationRail({
        layout: "modal",
        items: [{ id: "a", label: "Inbox", icon }, { id: "b", label: "Sent", icon }],
      });
      (root.getElementById("mount") as HTMLElement).append(rail.element);
      (window as unknown as Win).__overlay = rail;
      rail.expand();
    }, ICON);
    await wait(100);
    const railStops = await page.evaluate(() => {
      const rail = (window as unknown as Win).__overlay as { element: HTMLElement };
      return [...rail.element.querySelectorAll<HTMLElement>("button, a[href]")].filter((el) => el.tabIndex >= 0).length;
    });
    await page.evaluate(() => {
      const rail = (window as unknown as Win).__overlay as { element: HTMLElement };
      (rail.element.querySelector("[data-id='a']") as HTMLElement).focus();
    });
    // Tab past the last stop and back: it wraps to the first, and Shift+Tab to the last.
    const railTabs = await tabs(Array.from({ length: railStops }, () => "Tab"));
    const railBack = await tabs(["Shift+Tab"]);
    assert.equal(railTabs.at(-1), "a", `Tab wraps to the first stop: ${JSON.stringify(railTabs)}`);
    assert.deepEqual(railBack, [railTabs.at(-2)], "Shift+Tab goes back to the last stop");
    check("factories in a shadow root: a modal rail keeps Tab inside");

    await stage();
    await page.evaluate(() => {
      const mtrl = (window as unknown as { mtrl: Factories }).mtrl;
      const snackbar = mtrl.createSnackbar({ message: "Archived", action: "Undo", duration: 10_000 });
      (window as unknown as Win).__overlay = snackbar;
      const opener = document.getElementById("shadow")?.shadowRoot?.getElementById("opener") as HTMLElement;
      opener.addEventListener("click", () => void snackbar.show());
    });
    await page.locator("#shadow").getByRole("button", { name: "Open", exact: true }).click();
    await wait(100);
    const undo = page.getByRole("button", { name: "Undo", exact: true });
    await undo.focus();
    const reached = await page.evaluate(() => document.activeElement?.textContent?.trim());
    await page.keyboard.press("Enter");
    await wait(100);
    assert.deepEqual({ reached, back: await landed() }, { reached: "Undo", back: "opener" });
    check("factories in a shadow root: a snackbar's action takes focus and hands it back to the opener");
  }

  // A [dir=rtl] ancestor outside a shadow root does not reach the
  // menu sheet. The arrow sits at the item's inline end, as the factory
  // already does: 12px from the right left-to-right and 12px from the
  // left right-to-left -- the 12dp left/right padding the baseline menu
  // measurements give (m3.material.io/components/menus/specs). The item is clicked before the submenu's side is read.
  // That side is the placement script's physical right at the first level,
  // in both directions, including the factory under dir="rtl"; the element
  // matches the factory. The inline end would be a new side. A top-layer
  // select under a field narrower than 112px keeps the edge the 200px
  // field's menu keeps in that direction.
  {
    type ArrowRow = { name: string; dir: "ltr" | "rtl"; side: string; inset: number; submenuSide: string; paddingLeft: string; paddingRight: string };
    type FieldRow = { name: string; dir: "ltr" | "rtl"; width: number; leftDelta: number; rightDelta: number; menuWidth: number; fieldWidth: number };
    const menuRtl = await page.evaluate(async () => {
      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const round = (n: number) => Math.round(n * 100) / 100;
      const host = document.getElementById("host") as HTMLElement;
      const w = window as unknown as {
        mtrl: {
          createMenu: (config: Record<string, unknown>) => { element: HTMLElement; open: () => void; destroy: () => void };
          createSelect: (config: Record<string, unknown>) => {
            element: HTMLElement; open: () => void; close: () => void; destroy: () => void;
            textField: { field: HTMLElement };
          };
        };
      };
      const items = [
        { id: "share", text: "Share", hasSubmenu: true, submenu: [{ id: "link", text: "Copy link" }] },
        { id: "copy", text: "Copy" },
      ];
      const arrowOf = (item: HTMLElement) => {
        const box = item.getBoundingClientRect();
        const after = getComputedStyle(item, "::after");
        const width = parseFloat(after.width);
        let fromLeft = NaN;
        let fromRight = NaN;
        if (after.left !== "auto") {
          fromLeft = parseFloat(after.left);
          fromRight = box.width - fromLeft - width;
        } else {
          fromRight = parseFloat(after.right);
          fromLeft = box.width - fromRight - width;
        }
        const style = getComputedStyle(item);
        return {
          side: fromRight < fromLeft - 0.5 ? "right" : "left",
          inset: round(Math.min(fromLeft, fromRight)),
          paddingLeft: style.paddingLeft,
          paddingRight: style.paddingRight,
        };
      };
      const submenuSideOf = (item: HTMLElement) => {
        const submenu = (item.getRootNode() as ParentNode).querySelector(".mtrl-menu--submenu");
        const itemBox = item.getBoundingClientRect();
        const sub = submenu?.getBoundingClientRect();
        return !sub ? "missing" : sub.left >= itemBox.right - 2 ? "right" : sub.right <= itemBox.left + 2 ? "left" : "overlap";
      };
      const arrows: ArrowRow[] = [];
      const clear = () => { host.replaceChildren(); };
      for (const spec of [
        { name: "factory ltr", path: "factory", dir: "ltr", where: "page" },
        { name: "factory rtl", path: "factory", dir: "rtl", where: "ancestor" },
        { name: "element ltr", path: "element", dir: "ltr", where: "page" },
        { name: "element rtl", path: "element", dir: "rtl", where: "ancestor" },
        { name: "element host rtl", path: "element", dir: "rtl", where: "host" },
      ] as const) {
        clear();
        const cell = document.createElement("div");
        if (spec.where !== "host") cell.dir = spec.dir;
        cell.style.cssText = "position:absolute;left:280px;top:80px";
        host.append(cell);
        const opener = document.createElement("button");
        opener.id = spec.name.replace(/ /g, "-");
        opener.textContent = "Open";
        cell.append(opener);
        let item: HTMLElement;
        let destroy = () => {};
        if (spec.path === "factory") {
          const menu = w.mtrl.createMenu({ opener, items, layer: "top" });
          destroy = () => menu.destroy();
          menu.open();
          await sleep(400);
          item = menu.element.querySelector(".mtrl-menu__item--submenu") as HTMLElement;
        } else {
          const element = document.createElement("m-menu");
          element.setAttribute("anchor", opener.id);
          if (spec.where === "host") element.setAttribute("dir", "rtl");
          const parent = document.createElement("m-menu-item");
          parent.setAttribute("value", "share");
          parent.setAttribute("label", "Share");
          const child = document.createElement("m-menu-item");
          child.setAttribute("value", "link");
          child.setAttribute("label", "Copy link");
          parent.append(child);
          element.append(parent);
          cell.append(element);
          await sleep(50);
          const menu = (element as unknown as { component: { element: HTMLElement; show: () => void; destroy?: () => void } }).component;
          destroy = () => menu.destroy?.();
          menu.show();
          await sleep(400);
          item = menu.element.querySelector(".mtrl-menu__item--submenu") as HTMLElement;
        }
        const arrow = arrowOf(item);
        item.click();
        for (let i = 0; i < 20 && submenuSideOf(item) === "missing"; i++) await sleep(50);
        arrows.push({ name: spec.name, dir: spec.dir, ...arrow, submenuSide: submenuSideOf(item) });
        destroy();
      }
      const fields: FieldRow[] = [];
      const edges = (scope: ParentNode, fieldEl: Element, menuSelector: string) => {
        const field = fieldEl.getBoundingClientRect();
        const menu = (scope.querySelector(menuSelector) as HTMLElement).getBoundingClientRect();
        return {
          leftDelta: round(menu.left - field.left),
          rightDelta: round(field.right - menu.right),
          menuWidth: round(menu.width),
          fieldWidth: round(field.width),
        };
      };
      for (const dir of ["ltr", "rtl"] as const) for (const width of [80, 200]) {
        clear();
        const cell = document.createElement("div");
        cell.dir = dir;
        cell.style.cssText = "position:absolute;left:280px;top:80px";
        host.append(cell);
        const select = w.mtrl.createSelect({
          label: "Pet", value: "a", layer: "top",
          options: [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }],
        });
        select.element.style.width = `${width}px`;
        cell.append(select.element);
        select.open();
        await sleep(400);
        fields.push({ name: `select factory ${width} ${dir}`, dir, width, ...edges(cell, select.textField.field, ".mtrl-select__menu") });
        select.close();
        select.destroy();
        clear();
        const element = document.createElement("m-select");
        element.setAttribute("label", "Pet");
        element.setAttribute("value", "a");
        element.style.width = `${width}px`;
        for (const [id, text] of [["a", "Alpha"], ["b", "Beta"]] as const) {
          const option = document.createElement("m-select-option");
          option.setAttribute("value", id);
          option.setAttribute("label", text);
          element.append(option);
        }
        cell.replaceChildren();
        host.append(cell);
        cell.append(element);
        await sleep(80);
        const component = (element as unknown as { component: { open: () => void; close: () => void; destroy?: () => void } }).component;
        component.open();
        await sleep(400);
        const scope = element.shadowRoot as ShadowRoot;
        fields.push({
          name: `select element ${width} ${dir}`, dir, width,
          ...edges(scope, scope.querySelector(".mtrl-text-field__field") as HTMLElement, ".mtrl-select__menu"),
        });
        component.close();
        component.destroy?.();
      }
      clear();
      return { arrows, fields };
    }) as { arrows: ArrowRow[]; fields: FieldRow[] };
    const menuFailures: string[] = [];
    const factorySide = Object.fromEntries(menuRtl.arrows.filter((row) => row.name.startsWith("factory")).map((row) => [row.dir, row.submenuSide]));
    for (const row of menuRtl.arrows) {
      console.log(`  rtl menu ${row.name}: arrow ${row.inset}px from the ${row.side} (padding ${row.paddingLeft}/${row.paddingRight}), submenu ${row.submenuSide}`);
      const end = row.dir === "rtl" ? "left" : "right";
      const inset = 12;
      if (row.side !== end || Math.abs(row.inset - inset) > 1)
        menuFailures.push(`${row.name}: arrow ${row.inset}px from the ${row.side}, expected ${inset}px from the ${end}`);
      if (row.submenuSide === "missing")
        menuFailures.push(`${row.name}: submenu did not open`);
      else if (row.submenuSide !== factorySide[row.dir])
        menuFailures.push(`${row.name}: submenu opens on the ${row.submenuSide}, the factory opens on the ${factorySide[row.dir]}`);
    }
    const wide = (name: string, dir: "ltr" | "rtl") => menuRtl.fields.find((row) => row.name === `select ${name} 200 ${dir}`)!;
    for (const row of menuRtl.fields) {
      console.log(`  rtl menu ${row.name}: field ${row.fieldWidth} menu ${row.menuWidth} left ${row.leftDelta} right ${row.rightDelta}`);
      if (row.width !== 80) continue;
      const control = wide(row.name.includes("element") ? "element" : "factory", row.dir);
      // The 200px menu meets both edges. The 80px menu is wider than its field,
      // so it keeps the inline-start edge that control meets: the left, or the
      // right when the direction is right to left.
      const edge = row.dir === "rtl" ? "right" : "left";
      const delta = edge === "right" ? row.rightDelta : row.leftDelta;
      if (Math.abs(control.leftDelta) > 0.5 || Math.abs(control.rightDelta) > 0.5)
        menuFailures.push(`${row.name}: the 200px control does not meet both edges (left ${control.leftDelta}, right ${control.rightDelta})`);
      if (Math.abs(delta) > 0.5)
        menuFailures.push(`${row.name}: menu meets the ${edge === "right" ? "left" : "right"} (left ${row.leftDelta}, right ${row.rightDelta}), expected the ${edge}, as the 200px control does`);
    }
    assert.deepEqual(menuFailures, [], menuFailures.join("\n"));
    check("menu: the submenu arrow is at the inline end across the shadow boundary, and a narrow top-layer menu keeps the wide field's edge ");
  }
  }

  // Part b starts here: from the menu in the top layer to the end.
  if (selected("b")) {
  // ---------------------------------------------------------------- menu in the top layer
  // `layer: "top"` renders the menu next to its opener and shows it as a
  // popover: inside the opener's shadow root, with that root's adopted menu
  // CSS, above a z-index 9999 sibling, out of a clipping parent, and at the
  // place a menu without a layer opens. Checked in a shadow root and in light DOM.
  {
    type TopMenu = {
      element: HTMLElement;
      open: (event?: Event) => unknown;
      close: () => unknown;
      isOpen: () => boolean;
      destroy: () => void;
      on: (name: string, handler: (event: unknown) => void) => unknown;
    };
    type TopWin = Win & {
      mtrl: {
        createMenu: (config: object) => TopMenu;
        registerStyles: (css: Record<string, string>) => void;
        applyStyles: (root: ShadowRoot, names: string[]) => void;
      };
      __tl: { menu: TopMenu; closes: number; root: Document | ShadowRoot };
    };
    const menuCss = await (await fetch(`http://127.0.0.1:${server.port}/menu.css`)).text();
    const wait = (ms: number): Promise<unknown> => page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), ms);

    const stage = async (shadow: boolean): Promise<void> => {
      await fresh(page, `<div style="height: 500px"></div><div id="tl"></div><div style="height: 2000px"></div>`);
      await page.evaluate(({ shadow, css }) => {
        const w = window as unknown as TopWin;
        const host = document.getElementById("tl") as HTMLElement;
        let root: ShadowRoot | HTMLElement = host;
        if (shadow) {
          root = host.attachShadow({ mode: "open" });
          w.mtrl.registerStyles({ menu: css });
          w.mtrl.applyStyles(root, ["menu"]);
        }
        // The opener in a clipping parent, and after it a sibling on z-index 9999
        // where the menu opens
        root.innerHTML = `<div style="position: relative; overflow: hidden; height: 48px; z-index: 1">
            <button id="tl-opener" type="button" style="margin-left: 40px">Open</button></div>
          <div id="tl-cover" style="position: relative; z-index: 9999; height: 400px; background: rgb(255, 0, 0)"></div>
          <button id="tl-outside" type="button">Outside</button>`;
        // Both geometry reads use the same viewport offset.
        window.scrollTo({ top: 300, behavior: "instant" });
      }, { shadow, css: menuCss });
    };

    const ITEMS = [
      { id: "share", text: "Share", hasSubmenu: true, submenu: [{ id: "link", text: "Copy link" }, { id: "mail", text: "Email" }] },
      { id: "copy", text: "Copy" },
      { id: "paste", text: "Paste" },
    ];

    /** Mounts a menu on the stage's opener; the top layer when asked. */
    const mount = (layer: "top" | undefined, items = ITEMS): Promise<void> =>
      page.evaluate(({ layer, items }) => {
        const w = window as unknown as TopWin;
        const host = document.getElementById("tl") as HTMLElement;
        const root = host.shadowRoot ?? document;
        const opener = (host.shadowRoot ?? host).querySelector("#tl-opener") as HTMLElement;
        w.__tl?.menu.destroy();
        const menu = w.mtrl.createMenu({ opener, items, ...(layer ? { layer } : {}) });
        w.__tl = { menu, closes: 0, root };
        menu.on("close", () => void w.__tl.closes++);
      }, { layer, items });

    // The menu finishes what it starts on timers and frames of its own: it takes focus
    // 120ms after it opens, gives it back to the opener in the frame after "close",
    // leaves the document 350ms after closing, and a submenu takes focus a frame and
    // 300ms after it opens. The fixed waits in this block were only long enough for
    // those; on a runner that paused, the read or the next key came first. Each fixed
    // wait stays (it also lets a second, unwanted close show), and `eventually` then
    // waits for the state the next step depends on, for 5s at most. When that state
    // never comes, the failure says where, what was awaited and what was there
    // instead, as the assertion's own diff would have.
    let place = "";
    const eventually = async (what: string, ready: () => Promise<boolean>): Promise<void> => {
      for (const end = Date.now() + 5000; !(await ready());) {
        if (Date.now() > end) {
          const found = { ...(await state()), item: await focusedItem(), submenus: await submenus() };
          // What the state above cannot tell (open and connected, with no focus):
          // whether the surface is shown and focusable, and whether the page reported errors.
          const surface = await page.evaluate(() => {
            const element = (window as unknown as TopWin).__tl.menu.element;
            const style = getComputedStyle(element);
            let inert: string | null = null;
            for (let node: Element | null = element; node && !inert; node = node.parentElement ?? (node.getRootNode() as Partial<ShadowRoot>).host ?? null) {
              if (node.hasAttribute("inert")) inert = node.id || node.localName;
            }
            return {
              popoverOpen: element.matches(":popover-open"), visibleClass: element.classList.contains("mtrl-menu--visible"),
              ariaHidden: element.getAttribute("aria-hidden"), inline: element.style.cssText, tabindex: element.getAttribute("tabindex"),
              display: style.display, visibility: style.visibility, opacity: style.opacity, inert,
              documentHasFocus: document.hasFocus(), active: document.activeElement?.localName ?? null,
            };
          });
          throw new Error(`menu top layer ${place}: still waiting after 5s for ${what}; found ${JSON.stringify(found)}; surface ${JSON.stringify(surface)}; page errors ${JSON.stringify(errors)}`);
        }
        await wait(20);
      }
    };
    const openMenu = async (): Promise<void> => {
      await page.evaluate(() => void (window as unknown as TopWin).__tl.menu.open());
      // Positioned on a timer, then the 300ms open transition
      await wait(450);
      await eventually("the open menu to take focus", () => page.evaluate(() => {
        const { element } = (window as unknown as TopWin).__tl.menu;
        let active = document.activeElement;
        while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
        return !!active && element.contains(active);
      }));
    };
    const state = (): Promise<{ open: boolean; closes: number; connected: boolean; focus: string | null }> =>
      page.evaluate(() => {
        const { menu, closes } = (window as unknown as TopWin).__tl;
        let active = document.activeElement;
        while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
        return { open: menu.isOpen(), closes, connected: menu.element.isConnected, focus: active?.id || null };
      });
    const focusedItem = (): Promise<string | null> =>
      page.evaluate(() => {
        let active = document.activeElement;
        while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
        return active?.getAttribute("data-id") ?? null;
      });
    const submenus = (): Promise<number> =>
      page.evaluate(() => (window as unknown as TopWin).__tl.root.querySelectorAll('[class*="menu--submenu"]').length);
    /** The closed state a step expects, once the menu's own timers and frame have run. */
    const settled = (wanted: Partial<Awaited<ReturnType<typeof state>>>): Promise<void> =>
      eventually(`the menu to settle as ${JSON.stringify(wanted)}`, async () => {
        const now = await state();
        return (Object.keys(wanted) as (keyof typeof wanted)[]).every(key => now[key] === wanted[key]);
      });
    const center = (selector: string): Promise<{ x: number; y: number }> =>
      page.evaluate((selector) => {
        const { root, menu } = (window as unknown as TopWin).__tl;
        const el = (selector === "menu" ? menu.element : root.querySelector(selector)) as HTMLElement;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, selector);

    for (const shadow of [true, false]) {
      const where = shadow ? "in a shadow root" : "in light DOM";
      place = where;

      // Where a menu without a layer opens, the global stylesheet on the body
      await stage(shadow);
      await mount(undefined);
      await openMenu();
      const expected = await page.evaluate(() => {
        const { element } = (window as unknown as TopWin).__tl.menu;
        const { top, left, width, height } = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return { top, left, width, height, background: style.backgroundColor, shadow: style.boxShadow, scrolled: window.scrollY };
      });
      assert.equal(expected.scrolled, 300, `${where}: the page is scrolled for the unlayered reading`);
      await page.evaluate(() => void (window as unknown as TopWin).__tl.menu.close());
      await wait(450);

      await mount("top");
      await openMenu();
      const shown = await page.evaluate(() => {
        const { menu, root } = (window as unknown as TopWin).__tl;
        const element = menu.element;
        const r = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const hit = root.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const opener = root.querySelector("#tl-opener") as HTMLElement;
        return {
          inRoot: element.getRootNode() === root,
          besideOpener: opener.nextElementSibling === element,
          popoverOpen: element.matches(":popover-open"),
          rect: { top: r.top, left: r.left, width: r.width, height: r.height },
          background: style.backgroundColor,
          shadow: style.boxShadow,
          border: style.borderTopWidth,
          margin: style.marginTop,
          aboveCover: !!hit && element.contains(hit),
          scrolled: window.scrollY,
        };
      });
      assert.equal(shown.inRoot, true, `${where}: the surface is in the opener's root`);
      assert.equal(shown.besideOpener, true, `${where}: the surface is next to its opener`);
      assert.equal(shown.popoverOpen, true, `${where}: the surface is :popover-open`);
      assert.equal(shown.scrolled, 300, `${where}: the page is scrolled for the top-layer reading`);
      for (const key of ["top", "left", "width", "height"] as const) {
        assert.ok(Math.abs(shown.rect[key] - expected[key]) <= 1, `${where}: ${key} ${shown.rect[key]} is the unlayered menu's ${expected[key]}`);
      }
      assert.deepEqual(
        { background: shown.background, shadow: shown.shadow, border: shown.border, margin: shown.margin },
        { background: expected.background, shadow: expected.shadow, border: "0px", margin: "0px" },
        `${where}: the menu's own colour and elevation, not the popover defaults`
      );
      assert.notEqual(shown.shadow, "none", "the elevation is drawn");
      assert.equal(shown.aboveCover, true, `${where}: the menu is above the z-index 9999 sibling`);
      check(`menu top layer ${where}: in its opener's root, styled, at the unlayered position with the page scrolled, above z-index 9999`);

      // A click outside: on the cover, beside the menu
      const cover = await page.evaluate(() => {
        const { root, menu } = (window as unknown as TopWin).__tl;
        const r = (root.querySelector("#tl-cover") as HTMLElement).getBoundingClientRect();
        return { x: menu.element.getBoundingClientRect().right + 100, y: r.top + 150 };
      });
      await page.mouse.click(cover.x, cover.y);
      await wait(450);
      await settled({ closes: 1, connected: false });
      assert.deepEqual(await state(), { open: false, closes: 1, connected: false, focus: null }, `${where}: a click outside`);

      // Escape, focus back on the opener
      await openMenu();
      await page.keyboard.press("Escape");
      await wait(450);
      await settled({ connected: false, focus: "tl-opener" });
      assert.deepEqual(await state(), { open: false, closes: 2, connected: false, focus: "tl-opener" }, `${where}: Escape`);

      // An item
      await openMenu();
      const copy = await center('[data-id="copy"]');
      await page.mouse.click(copy.x, copy.y);
      await wait(450);
      await settled({ connected: false, focus: "tl-opener" });
      assert.deepEqual(await state(), { open: false, closes: 3, connected: false, focus: "tl-opener" }, `${where}: an item`);

      // Two dismissals at once: the opener has focus when the pointer goes
      // down outside, so its blur and the click both close the menu
      await openMenu();
      await page.evaluate(() => {
        const { root } = (window as unknown as TopWin).__tl;
        (root.querySelector("#tl-opener") as HTMLElement).focus();
      });
      const outside = await center("#tl-outside");
      await page.mouse.click(outside.x, outside.y, { delay: 70 });
      await wait(450);
      await settled({ closes: 4, connected: false });
      const { open, closes, connected } = await state();
      const focusLeft = await page.evaluate(() => {
        const { menu, root } = (window as unknown as TopWin).__tl;
        const active = root.activeElement;
        return active !== root.querySelector("#tl-opener") && !menu.element.contains(active);
      });
      assert.deepEqual({ open, closes, connected, focusLeft }, { open: false, closes: 4, connected: false, focusLeft: true }, `${where}: blur and click`);

      // Taken out of the top layer by something else
      await openMenu();
      await page.evaluate(() => (window as unknown as TopWin).__tl.menu.element.hidePopover());
      await wait(450);
      await settled({ closes: 5, open: false });
      assert.deepEqual((await state()).closes, 5, `${where}: hidePopover from outside`);
      assert.equal((await state()).open, false);
      check(`menu top layer ${where}: a click outside, Escape, an item, blur with a click and hidePopover each close it once`);

      // A submenu: above the menu and the cover, the menu still open; Escape
      // closes the submenu, then the menu
      await openMenu();
      const share = await center('[data-id="share"]');
      await page.mouse.click(share.x, share.y);
      await wait(450);
      // Escape below goes to whatever has focus: the submenu's first item, once it has it.
      await eventually("the submenu to take focus", async () => (await focusedItem()) === "link");
      const nested = await page.evaluate(() => {
        const { menu, root } = (window as unknown as TopWin).__tl;
        const submenu = root.querySelector('[class*="menu--submenu"]') as HTMLElement | null;
        if (!submenu) return null;
        const r = submenu.getBoundingClientRect();
        const hit = root.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const style = getComputedStyle(submenu);
        return {
          inRoot: submenu.getRootNode() === root,
          open: [menu.element.matches(":popover-open"), submenu.matches(":popover-open")],
          above: !!hit && submenu.contains(hit),
          styled: style.backgroundColor === getComputedStyle(menu.element).backgroundColor && style.boxShadow !== "none",
          beside: Math.round(r.left) >= Math.round(menu.element.getBoundingClientRect().right),
        };
      });
      assert.deepEqual(nested, { inRoot: true, open: [true, true], above: true, styled: true, beside: true }, `${where}: the submenu`);
      await page.keyboard.press("Escape");
      await wait(300);
      await eventually("the submenu to close", async () => (await submenus()) === 0);
      const afterOne = await page.evaluate(() => {
        const { menu, root } = (window as unknown as TopWin).__tl;
        return { menu: menu.isOpen(), submenus: root.querySelectorAll('[class*="menu--submenu"]').length };
      });
      assert.deepEqual(afterOne, { menu: true, submenus: 0 }, `${where}: Escape closes the submenu only`);
      await page.keyboard.press("Escape");
      await wait(450);
      await settled({ connected: false, focus: "tl-opener" });
      assert.deepEqual(await state(), { open: false, closes: 6, connected: false, focus: "tl-opener" }, `${where}: then the menu`);

      // An item of the submenu closes both, once
      await openMenu();
      await page.mouse.click(share.x, share.y);
      await wait(450);
      const link = await center('[data-id="link"]');
      await page.mouse.click(link.x, link.y);
      await wait(450);
      await settled({ connected: false, focus: "tl-opener" });
      const both = await page.evaluate(() => (window as unknown as TopWin).__tl.root.querySelectorAll('[class*="mtrl-menu"]').length);
      assert.deepEqual({ ...(await state()), both }, { open: false, closes: 7, connected: false, focus: "tl-opener", both: 0 }, `${where}: a submenu item`);
      check(`menu top layer ${where}: a submenu opens above it, Escape closes it then the menu, and its item closes both once`);

      // By key and by hover. The submenu is a feature the menu loads on
      // demand; each way in must reach it. Opened by key, Share
      // has focus: ArrowRight opens its submenu on the first item, ArrowLeft
      // closes it and goes back to Share. Resting the pointer on Share opens it.
      await page.evaluate(() => void (window as unknown as TopWin).__tl.menu.open(new KeyboardEvent("keydown")));
      await wait(450);
      await eventually("focus on Share, the first item", async () => (await focusedItem()) === "share");
      assert.equal(await focusedItem(), "share", `${where}: opened by key, Share has focus`);
      await page.keyboard.press("ArrowRight");
      await wait(450);
      await eventually("focus on the submenu's first item", async () => (await focusedItem()) === "link");
      assert.deepEqual({ submenus: await submenus(), focus: await focusedItem() }, { submenus: 1, focus: "link" }, `${where}: ArrowRight`);
      await page.keyboard.press("ArrowLeft");
      await wait(300);
      await eventually("the submenu to close and focus to return to Share", async () => (await submenus()) === 0 && (await focusedItem()) === "share");
      assert.deepEqual({ submenus: await submenus(), focus: await focusedItem() }, { submenus: 0, focus: "share" }, `${where}: ArrowLeft`);
      await page.keyboard.press("Escape");
      await wait(450);
      await settled({ open: false, connected: false });
      assert.equal((await state()).open, false, `${where}: Escape closes the menu`);
      await openMenu();
      const hovered = await center('[data-id="share"]');
      await page.mouse.move(hovered.x, hovered.y);
      // The hover intent, then the transition
      await wait(550);
      await eventually("the hovered item's submenu", async () => (await submenus()) === 1);
      assert.equal(await submenus(), 1, `${where}: a hover on Share opens its submenu`);
      await page.mouse.move(0, 0);
      check(`menu top layer ${where}: ArrowRight opens the submenu on its first item, ArrowLeft returns to Share, a hover opens it`);

      // An item id is data, including characters with meaning in CSS selectors.
      const quoted = 'share"quoted';
      await mount("top", [{ ...ITEMS[0], id: quoted }, ...ITEMS.slice(1)]);
      await page.evaluate(() => void (window as unknown as TopWin).__tl.menu.open(new KeyboardEvent("keydown")));
      await wait(450);
      await eventually("focus on the quoted id, the first item", async () => (await focusedItem()) === quoted);
      assert.equal(await focusedItem(), quoted, `${where}: quoted parent id has focus`);
      await page.keyboard.press("ArrowRight");
      await wait(450);
      await eventually("focus on the submenu's first item", async () => (await focusedItem()) === "link");
      assert.deepEqual({ submenus: await submenus(), focus: await focusedItem() }, { submenus: 1, focus: "link" }, `${where}: quoted id opens its submenu`);
      await page.keyboard.press("ArrowLeft");
      await wait(300);
      await eventually("the submenu to close and focus to return to the quoted id", async () => (await submenus()) === 0 && (await focusedItem()) === quoted);
      assert.deepEqual({ submenus: await submenus(), focus: await focusedItem() }, { submenus: 0, focus: quoted }, `${where}: ArrowLeft returns to the quoted id`);
      check(`menu top layer ${where}: quoted item id survives ArrowRight and ArrowLeft`);

      // ArrowUp on the opener opens the menu on its last item, for the
      // factory, in a shadow root and in light DOM. The opener puts focus there
      // 100ms after the key; the menu's own initial focus, 20ms later, used to move
      // it to the first item. The fixed wait is the assertion: focus is still on the
      // last item once every opening timer has run.
      await mount("top");
      await page.evaluate(() => ((window as unknown as TopWin).__tl.root.querySelector("#tl-opener") as HTMLElement).focus());
      await page.keyboard.press("ArrowUp");
      await wait(450);
      assert.deepEqual({ open: (await state()).open, focus: await focusedItem() }, { open: true, focus: "paste" }, `${where}: ArrowUp on the opener opens on the last item, and focus stays there`);
      await page.keyboard.press("Escape");
      await wait(450);
      assert.equal((await state()).open, false, `${where}: Escape closes the menu opened with ArrowUp`);
      check(`menu top layer ${where}: ArrowUp on the opener opens it on the last item`);

      await page.evaluate(() => (window as unknown as TopWin).__tl.menu.destroy());
    }
  }

  // ---------------------------------------------------------------- FAB menu
  await page.setViewportSize(defaultViewport);
  await fresh(
    page,
    `<div class="stage" style="padding-top:260px"><button id="fm-before">Before</button>
     <m-fab-menu id="fm" presentation="list" icon='${ICON}' aria-label="Compose">
       <m-fab-menu-item value="reply" icon='${ICON}'>Reply</m-fab-menu-item>
       <m-fab-menu-item value="forward">Forward</m-fab-menu-item>
       <m-fab-menu-item value="archive">Archive</m-fab-menu-item>
     </m-fab-menu>
     <m-fab-menu id="fm2" presentation="menu" icon='${ICON}' aria-label="New">
       <m-fab-menu-item value="doc">Document</m-fab-menu-item>
       <m-fab-menu-item value="sheet">Sheet</m-fab-menu-item>
     </m-fab-menu></div><div class="stage" id="fmstage"></div>`
  );
  // The previous menu cases scroll the document to exercise top-layer positioning.
  await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: "instant" }));
  {
    type Fm = HTMLElement & { show: () => void; hide: () => void };
    const wait = (ms: number): Promise<unknown> => page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), ms);
    /** The focused element inside a FAB menu: the FAB, an item's text, or the host's id when outside. */
    const focused = (): Promise<string | null> =>
      page.evaluate(() => {
        let active = document.activeElement;
        while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
        if (active?.classList.contains("mtrl-fab-menu__fab")) return `fab:${active.getAttribute("aria-label")}`;
        return active ? active.id || (active.textContent ?? "").trim() : null;
      });

    const button = page.getByRole("button", { name: "Compose" });
    assert.equal(await button.getAttribute("aria-haspopup"), "menu");
    assert.equal(await button.getAttribute("aria-expanded"), "false");
    await button.click();
    await wait(500);
    const opened = await page.evaluate(() => {
      const fm = document.getElementById("fm") as Fm;
      const list = fm.shadowRoot?.querySelector("[role=menu]") as HTMLElement;
      const item = list.querySelector("[role=menuitem]") as HTMLElement;
      const probe = document.createElement("div");
      probe.style.backgroundColor = "var(--mtrl-sys-color-primary-container)";
      document.body.append(probe);
      const container = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {
        open: fm.hasAttribute("open"),
        visible: getComputedStyle(list).visibility,
        items: list.querySelectorAll("[role=menuitem]").length,
        colour: getComputedStyle(item).backgroundColor === container,
      };
    });
    assert.deepEqual(opened, { open: true, visible: "visible", items: 3, colour: true });
    assert.equal(await page.getByRole("menuitem", { name: "Reply" }).count(), 1);
    check("FAB menu: a click on the FAB opens a menu of menuitems and reflects open");

    // A pointer click does not focus a button in WebKit. Start the keyboard
    // sequence on the FAB, then check where focus goes as each key is handled.
    await button.focus();
    await page.keyboard.press("ArrowDown");
    assert.equal(await focused(), "Reply");
    await page.keyboard.press("ArrowUp");
    assert.equal(await focused(), "Archive", "the arrows wrap");
    await page.keyboard.press("Escape");
    assert.equal(await focused(), "fab:Compose");
    assert.equal(await page.evaluate(() => document.getElementById("fm")!.hasAttribute("open")), false);
    await page.keyboard.press("Enter");
    await wait(100);
    assert.equal(await focused(), "fab:Compose", "opening with Enter keeps focus on the close button");
    await page.keyboard.press(tabKey);
    assert.equal(await focused(), "Reply", "Tab goes into the open list");
    await page.keyboard.press(tabKey);
    assert.equal(await focused(), "fab:Compose", "Tab out closes it on the FAB");
    check("FAB menu: arrows and Tab into the list, wrapping; Escape and Tab out close it on the FAB");

    const hiddenFocus = await page.evaluate(async () => {
      const fm = document.getElementById("fm") as Fm;
      fm.show();
      await new Promise(resolve => requestAnimationFrame(resolve));
      const root = fm.shadowRoot!;
      const list = root.querySelector<HTMLElement>('[role="menu"]')!;
      const item = list.querySelector<HTMLElement>('[role="menuitem"]')!;
      const fab = root.querySelector<HTMLElement>('[aria-haspopup="menu"]')!;
      item.focus();
      const focusedBefore = root.activeElement === item;
      fm.hide();
      return { focusedBefore, inert: list.hasAttribute("inert"), fabFocused: root.activeElement === fab,
        focusInList: list.contains(root.activeElement) };
    });
    assert.deepEqual(hiddenFocus, { focusedBefore: true, inert: true, fabFocused: true, focusInList: false },
      "programmatic hide restores focus from the shadow-root item when the list becomes inert");
    check("FAB menu: programmatic hide moves focus from the shadow list to its FAB");

    const chosen = await page.evaluate(async () => {
      const fm = document.getElementById("fm") as Fm;
      const seen: unknown[] = [];
      fm.addEventListener("select", (e) => seen.push((e as CustomEvent<{ value: string }>).detail.value));
      fm.show();
      await new Promise((r) => setTimeout(r, 100));
      (fm.shadowRoot?.querySelectorAll("[role=menuitem]")[1] as HTMLElement).click();
      return { seen, open: fm.hasAttribute("open") };
    });
    assert.deepEqual(chosen, { seen: ["forward"], open: false });
    check("FAB menu: choosing an item dispatches select with its value and closes");

    await page.getByRole("button", { name: "New" }).click();
    await wait(400);
    const menu = await page.evaluate(() => {
      const fm = document.getElementById("fm2") as Fm;
      const surface = fm.shadowRoot?.querySelector(".mtrl-menu") as HTMLElement | null;
      const fab = fm.shadowRoot?.querySelector(".mtrl-fab-menu__fab") as HTMLElement;
      if (!surface) return null;
      const s = surface.getBoundingClientRect();
      const f = fab.getBoundingClientRect();
      const above = s.bottom <= f.top;
      return {
        open: fm.hasAttribute("open"),
        visible: getComputedStyle(surface).visibility,
        styled: getComputedStyle(surface).backgroundColor !== "rgba(0, 0, 0, 0)",
        gap: Math.round(above ? f.top - s.bottom : s.top - f.bottom),
        spaceToEdge: above ? s.top : window.innerHeight - s.bottom,
        side: above ? "above" : "below",
        expanded: fab.getAttribute("aria-expanded"),
      };
    });
    assert(menu, "menu presentation creates a surface in the FAB's shadow root");
    const { spaceToEdge, side, ...appearance } = menu;
    assert.deepEqual(appearance, { open: true, visible: "visible", styled: true, gap: 4, expanded: "true" });
    assert(spaceToEdge >= 0, `the menu fits ${side} the FAB with ${spaceToEdge}px to the viewport edge`);
    const picked = await page.evaluate(async () => {
      const fm = document.getElementById("fm2") as Fm;
      const seen: unknown[] = [];
      fm.addEventListener("select", (e) => seen.push((e as CustomEvent<{ value: string }>).detail.value));
      (fm.shadowRoot?.querySelectorAll(".mtrl-menu__item")[1] as HTMLElement).click();
      await new Promise((r) => setTimeout(r, 400));
      // The menu's "close" comes with the click since then (it came on a 50ms timer),
      // so this loop should find the attribute gone at once; it stays as the guard it
      // was. The assertion below reports an `open` that stayed.
      for (const end = Date.now() + 5000; fm.hasAttribute("open") && Date.now() < end;) await new Promise((r) => setTimeout(r, 20));
      return { seen, open: fm.hasAttribute("open") };
    });
    assert.deepEqual(picked, { seen: ["sheet"], open: false });
    check("FAB menu: presentation=menu loads the baseline menu into its shadow root, fits the viewport, and keeps a 4px gap");

    // `open` by attribute or property is applied in the attribute
    // callback and dispatches nothing; show() and hide() dispatch one event
    // each, and the state and the attribute are there when they return. In the
    // menu presentation too, where the surface comes from a module of its own.
    const openState = await page.evaluate(async () => {
      type Opens = HTMLElement & { open: boolean; show: () => void; hide: () => void; component: { isOpen: () => boolean } };
      const pause = (): Promise<unknown> => new Promise((r) => setTimeout(r, 400));
      const result: Record<string, unknown> = {};
      for (const id of ["fm", "fm2"]) {
        const fm = document.getElementById(id) as Opens;
        const events: string[] = [];
        const note = (e: Event): void => void events.push(e.type);
        fm.addEventListener("open", note);
        fm.addEventListener("close", note);
        fm.setAttribute("open", "");
        const set = fm.component.isOpen();
        fm.removeAttribute("open");
        const removed = fm.component.isOpen();
        fm.open = true;
        const property = fm.component.isOpen();
        fm.open = false;
        await pause();
        const quiet = [...events];
        fm.show();
        const shown = { open: fm.component.isOpen(), attribute: fm.hasAttribute("open") };
        await pause();
        fm.hide();
        const hidden = { open: fm.component.isOpen(), attribute: fm.hasAttribute("open") };
        await pause();
        fm.removeEventListener("open", note);
        fm.removeEventListener("close", note);
        result[id] = { set, removed, property, quiet, shown, hidden, events };
      }
      return result;
    });
    const openExpected = {
      set: true, removed: false, property: true, quiet: [],
      shown: { open: true, attribute: true }, hidden: { open: false, attribute: false }, events: ["open", "close"],
    };
    assert.deepEqual(openState, { fm: openExpected, fm2: openExpected });
    check("FAB menu: the open attribute and property open and close it at once, with no event; show() and hide() with one each, in both presentations");

    const parity = await page.evaluate((icon) => {
      const w = window as unknown as Win & { mtrl: { createFabMenu: (c: object) => { element: HTMLElement; fab: HTMLElement } } };
      const factory = w.mtrl.createFabMenu({ icon, ariaLabel: "Compose", presentation: "list", items: [{ id: "a", text: "A" }, { id: "b", text: "B" }] });
      document.getElementById("fmstage")?.append(factory.element);
      const fm = document.getElementById("fm") as Fm;
      const measure = (fab: HTMLElement): Record<string, string | number> => {
        const r = fab.getBoundingClientRect();
        const style = getComputedStyle(fab);
        return { width: r.width, height: r.height, bg: style.backgroundColor, radius: style.borderTopLeftRadius, shadow: style.boxShadow };
      };
      return { factory: measure(factory.fab), element: measure(fm.shadowRoot?.querySelector(".mtrl-fab-menu__fab") as HTMLElement) };
    }, ICON);
    assert.deepEqual(parity.element, parity.factory);
    check("FAB menu: renders as the factory does with the global stylesheet");

    // The motion, frame by frame. The transitions are paused and seeked,
    // so every frame is read exactly, whatever the machine's speed.
    const motion = await page.evaluate(async () => {
      const fm = document.getElementById("fm") as Fm;
      const root = fm.shadowRoot?.querySelector(".mtrl-fab-menu") as HTMLElement;
      const fab = root.querySelector(".mtrl-fab-menu__fab") as HTMLElement;
      const items = [...root.querySelectorAll<HTMLElement>(".mtrl-fab-menu__item")];
      const rgb = (value: string) => (value.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
      const frame = async (): Promise<unknown[]> => {
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        const animations = root.getAnimations({ subtree: true });
        const out: unknown[] = [];
        for (let t = 0; t <= 700; t += 20) {
          for (const a of animations) { a.pause(); a.currentTime = t; }
          const style = getComputedStyle(fab);
          out.push({
            radius: parseFloat(style.borderTopLeftRadius),
            bg: rgb(style.backgroundColor),
            items: items.map((item) => {
              const box = item.getBoundingClientRect();
              const content = (item.firstElementChild as HTMLElement).getBoundingClientRect();
              return { width: box.width, height: box.height, radius: parseFloat(getComputedStyle(item).borderTopLeftRadius), endGap: Math.round(box.right - content.right) };
            }),
          });
        }
        for (const a of animations) a.finish();
        return out;
      };
      const closedBg = rgb(getComputedStyle(fab).backgroundColor);
      fm.show();
      const opening = await frame();
      const openBg = rgb(getComputedStyle(fab).backgroundColor);
      fm.hide();
      const closing = await frame();
      return { opening, closing, closedBg, openBg };
    });
    type Frame = { radius: number; bg: number[]; items: { width: number; height: number; radius: number; endGap: number }[] };
    const frames = [...(motion.opening as Frame[]), ...(motion.closing as Frame[])];
    const radii = frames.map((f) => f.radius);
    // 16 → 28dp and back, with the spring's overshoot: never round-by-9999, never square
    assert.ok(Math.min(...radii) >= 14 && Math.max(...radii) <= 30, `close button radius ${Math.min(...radii)}..${Math.max(...radii)}`);
    // Colours stay between their endpoints (the clamped spring)
    for (const channel of [0, 1, 2]) {
      const low = Math.min(motion.closedBg[channel]!, motion.openBg[channel]!) - 1;
      const high = Math.max(motion.closedBg[channel]!, motion.openBg[channel]!) + 1;
      for (const f of frames) assert.ok(f.bg[channel]! >= low && f.bg[channel]! <= high, `colour channel ${channel}: ${f.bg[channel]} outside ${low}..${high}`);
    }
    // Mid-reveal, an item is a pill (radius at least half its height) with its content anchored to the end
    const midway = (motion.opening as Frame[]).flatMap((f) => f.items).filter((item) => item.width > 20 && item.width < 100);
    assert.ok(midway.length > 0, "no item caught mid-reveal");
    for (const item of midway) {
      assert.ok(item.radius >= item.height / 2, `item radius ${item.radius} at width ${item.width}`);
      assert.equal(item.endGap, 0);
    }
    // The width overshoots past the content, as Compose's FastSpatial spring does
    const finals = (motion.opening as Frame[]).at(-1)!.items.map((item) => item.width);
    const peaks = finals.map((_, index) => Math.max(...(motion.opening as Frame[]).map((f) => f.items[index]!.width)));
    assert.ok(peaks.every((peak, index) => peak > finals[index]! * 1.05), `width peaks ${peaks} against ${finals}`);
    check("FAB menu: the close corner lerps to 28px, colours stay in range, items reveal as end-anchored pills with overshoot");
  }

  // A placed FAB menu opens into the page. The list, the items and the FAB were
  // anchored to the inline end, so at bottom-start they crossed the start edge,
  // left to right and right to left. bottom-end already opens inward.
  {
    const placements = ["bottom-end", "bottom-start"] as const;
    const failures: string[] = [];
    const rows: string[] = [];
    const note = (name: string, problems: string[]): void => {
      const line = problems.length ? `FAIL ${name}: ${problems.join("; ")}` : `ok ${name}`;
      rows.push(line);
      console.log(`  ${line}`);
      if (problems.length) failures.push(line);
    };
    const three = `<m-fab-menu-item value="reply" icon='${ICON}'>Reply</m-fab-menu-item><m-fab-menu-item value="forward">Forward</m-fab-menu-item><m-fab-menu-item value="archive">Archive</m-fab-menu-item>`;
    const placed = async (dir: "ltr" | "rtl", form: "element" | "factory", placement: "bottom-end" | "bottom-start", size: "default" | "large"): Promise<{
      view: { width: number; height: number };
      fab: { left: number; right: number; top: number; bottom: number; width: number };
      boxes: { text: string; left: number; right: number; top: number; bottom: number; width: number; height: number }[];
      motion?: { closed: { left: number; right: number; width: number }; opening: { left: number; right: number; width: number }[]; closing: { left: number; right: number; width: number }[] };
    }> => {
      const markup = form === "element"
        ? `<div dir="${dir}"><m-fab-menu id="placed" placement="${placement}" presentation="list" size="${size}" icon='${ICON}' aria-label="Compose">${three}</m-fab-menu></div>`
        : `<div dir="${dir}" id="placed-slot"></div>`;
      await fresh(page, markup);
      return page.evaluate(async ({ form, placement, size, icon, motion }) => {
        type Made = { element: HTMLElement; open: () => void; close: () => void };
        type Host = HTMLElement & { show: () => void; hide: () => void };
        const w = window as unknown as Win & { mtrl: { createFabMenu: (config: object) => Made } };
        const items = [
          { id: "reply", text: "Reply", icon },
          { id: "forward", text: "Forward" },
          { id: "archive", text: "Archive" },
        ];
        let root: HTMLElement;
        let open: () => void;
        let close: () => void;
        if (form === "factory") {
          const made = w.mtrl.createFabMenu({ placement, presentation: "list", size, icon, ariaLabel: "Compose", items });
          made.element.id = "placed";
          document.getElementById("placed-slot")?.append(made.element);
          root = made.element;
          open = () => made.open();
          close = () => made.close();
        } else {
          const host = document.getElementById("placed") as Host;
          root = host.shadowRoot?.querySelector(".mtrl-fab-menu") as HTMLElement;
          open = () => host.show();
          close = () => host.hide();
        }
        const buttons = () => [...root.querySelectorAll<HTMLElement>(".mtrl-fab-menu__item")];
        const fabOf = () => root.querySelector(".mtrl-fab-menu__fab") as HTMLElement;
        const boxOf = (el: HTMLElement) => {
          const box = el.getBoundingClientRect();
          return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height };
        };
        const settle = async (): Promise<void> => {
          for (const end = Date.now() + 2000; Date.now() < end;) {
            for (const animation of root.getAnimations({ subtree: true })) animation.finish();
            if (buttons().length === 3 && buttons().every((item) => item.getBoundingClientRect().width > 40)) return;
            await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
          }
        };
        const seek = async (): Promise<{ left: number; right: number; width: number }[]> => {
          await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
          const animations = root.getAnimations({ subtree: true });
          const frames: { left: number; right: number; width: number }[] = [];
          for (let t = 0; t <= 700; t += 50) {
            for (const animation of animations) { animation.pause(); animation.currentTime = t; }
            const box = fabOf().getBoundingClientRect();
            frames.push({ left: box.left, right: box.right, width: box.width });
          }
          for (const animation of animations) animation.finish();
          return frames;
        };
        if (!motion) {
          open();
          await settle();
          const fab = boxOf(fabOf());
          return {
            view: { width: innerWidth, height: innerHeight },
            fab: { left: fab.left, right: fab.right, top: fab.top, bottom: fab.bottom, width: fab.width },
            boxes: buttons().map((item) => ({ text: (item.textContent ?? "").trim(), ...boxOf(item) })),
          };
        }
        const closed = boxOf(fabOf());
        open();
        const opening = await seek();
        close();
        const closing = await seek();
        return {
          view: { width: innerWidth, height: innerHeight },
          fab: { left: closed.left, right: closed.right, top: closed.top, bottom: closed.bottom, width: closed.width },
          boxes: [],
          motion: { closed: { left: closed.left, right: closed.right, width: closed.width }, opening, closing },
        };
      }, { form, placement, size, icon: ICON, motion: size === "large" });
    };
    for (const dir of ["ltr", "rtl"] as const) {
      for (const form of ["element", "factory"] as const) {
        for (const placement of placements) {
          const measured = await placed(dir, form, placement, "default");
          const problems: string[] = [];
          const outerIsLeft = (dir === "ltr" && placement === "bottom-start") || (dir === "rtl" && placement === "bottom-end");
          if (measured.boxes.length !== 3) problems.push(`expected 3 items, got ${measured.boxes.length}`);
          for (const box of measured.boxes) {
            const outside = box.left < -0.5 || box.right > measured.view.width + 0.5 || box.top < -0.5 || box.bottom > measured.view.height + 0.5;
            if (outside) problems.push(`${box.text} ${box.left.toFixed(1)},${box.top.toFixed(1)} ${box.width.toFixed(1)}×${box.height.toFixed(1)} is outside ${measured.view.width}×${measured.view.height}`);
            if (outerIsLeft && box.left < measured.fab.left - 0.5) problems.push(`${box.text} left ${box.left.toFixed(1)} is left of the FAB ${measured.fab.left.toFixed(1)}`);
            if (!outerIsLeft && box.right > measured.fab.right + 0.5) problems.push(`${box.text} right ${box.right.toFixed(1)} is right of the FAB ${measured.fab.right.toFixed(1)}`);
          }
          note(`FAB menu ${placement} (${form}, ${dir})`, problems);
        }
      }
    }
    for (const dir of ["ltr", "rtl"] as const) {
      for (const form of ["element", "factory"] as const) {
        const measured = await placed(dir, form, "bottom-start", "large");
        const problems: string[] = [];
        const motion = measured.motion;
        if (!motion) problems.push("no motion sample");
        else {
          const edge = dir === "ltr" ? "left" : "right";
          const drift = (frames: { left: number; right: number }[]) => Math.max(...frames.map((frame) => Math.abs(frame[edge] - motion.closed[edge])));
          const widths = [...motion.opening, ...motion.closing].map((frame) => frame.width);
          const openingDrift = drift(motion.opening);
          const closingDrift = drift(motion.closing);
          if (openingDrift > 0.5) problems.push(`opening, the ${edge} edge moves ${openingDrift.toFixed(1)}px from ${motion.closed[edge].toFixed(1)}`);
          if (closingDrift > 0.5) problems.push(`closing, the ${edge} edge moves ${closingDrift.toFixed(1)}px from ${motion.closed[edge].toFixed(1)}`);
          if (Math.max(...widths) - Math.min(...widths) < 20) problems.push(`the FAB did not shrink: width ${Math.min(...widths).toFixed(1)}..${Math.max(...widths).toFixed(1)}`);
          console.log(`  motion bottom-start (${form}, ${dir}): closed ${edge} ${motion.closed[edge].toFixed(1)} width ${motion.closed.width.toFixed(1)}; opening drift ${openingDrift.toFixed(2)}px; closing drift ${closingDrift.toFixed(2)}px; width ${Math.min(...widths).toFixed(1)}..${Math.max(...widths).toFixed(1)}`);
        }
        note(`FAB menu bottom-start motion (${form}, ${dir})`, problems);
      }
    }
    assert.equal(failures.length, 0, rows.join("\n"));
    check("FAB menu: bottom-end and bottom-start open into the page, in both directions, factory and element");
  }

  // The menu root's own direction marker (mtrl-rtl on the root, dir="rtl" on
  // it, an ancestor's marker, a nested ltr island) is measured by the
  // direction switch's own pass, scripts/check-rtl-direction.ts, which
  // replaced the per-component right-to-left checks.

  // ---------------------------------------------------------------- chips right to left (follow-up)
  // <m-chips> renders its chips in a shadow root: a `dir="rtl"` above the host
  // reverses Left and Right there too, which closest("[dir]") did not see.
  await fresh(
    page,
    `<div class="stage" dir="rtl"><m-chips id="rtl-chips" aria-label="Filters">
       <m-chip value="a">Alpha</m-chip><m-chip value="b">Beta</m-chip><m-chip value="c">Gamma</m-chip>
     </m-chips></div>`
  );
  {
    const deep = (): Promise<string> =>
      page.evaluate(() => {
        let active: Element | null = document.activeElement;
        while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
        return (active?.textContent ?? "").trim();
      });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    await page.keyboard.press(tabKey);
    await page.evaluate(() => {
      const host = document.getElementById("rtl-chips") as HTMLElement;
      (host.shadowRoot?.querySelector('[tabindex="0"]') as HTMLElement | null)?.focus();
    });
    assert.match(await deep(), /Alpha/);
    await page.keyboard.press("ArrowLeft");
    assert.match(await deep(), /Beta/, "right to left, ArrowLeft moves to the next chip");
    await page.keyboard.press("ArrowRight");
    assert.match(await deep(), /Alpha/);
    check("chips: in a right-to-left page, the arrows follow the reading direction inside <m-chips>");
  }

  // ---------------------------------------------------------------- closed menu out of the tab order
  // <m-menu> keeps its closed menu in its shadow root; its first item was a
  // tab stop there, so Tab stopped inside a menu nobody could see.
  await fresh(
    page,
    `<div class="stage"><button id="m-before">Before</button><m-menu><m-menu-item value="a">Align</m-menu-item></m-menu><button id="m-after">After</button></div>`
  );
  {
    await page.evaluate(() => new Promise((r) => setTimeout(r, 100)));
    await page.focus("#m-before");
    await page.keyboard.press(tabKey);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "m-after");
    const hidden = await page.evaluate(() => {
      const surface = document.querySelector("m-menu")?.shadowRoot?.querySelector(".mtrl-menu") as HTMLElement;
      return getComputedStyle(surface).visibility;
    });
    assert.equal(hidden, "hidden");
    check("menu: a closed <m-menu> is not a tab stop, and is hidden from assistive technology");
  }

  // ---------------------------------------------------------------- menus: menu, select, split button
  // The menu family's elements open their surface in the top layer, inside
  // their own shadow root: styled by the adopted CSS, above a z-index 9999
  // sibling, dismissed once, with focus back on the opener. Declarations
  // update in place, and the closed triggers render as the factories do.
  {
    type Host = HTMLElement & Record<string, unknown> & { component: Record<string, unknown> | null };
    type MenuWin = Win & { __log: Array<{ type: string; detail: unknown }> };
    const wait = (ms: number): Promise<unknown> => page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), ms);
    /** Records the events of an element, and the closes of its factory menu. */
    const listen = (id: string, types: string[]): Promise<void> =>
      page.evaluate(({ id, types }) => {
        const w = window as unknown as MenuWin;
        w.__log = [];
        const el = document.getElementById(id) as Host;
        for (const type of types) {
          el.addEventListener(type, (e) => w.__log.push({ type, detail: e instanceof CustomEvent ? e.detail : null }));
        }
      }, { id, types });
    const log = (): Promise<Array<{ type: string; detail: unknown }>> =>
      page.evaluate(() => (window as unknown as MenuWin).__log.splice(0));
    /** The deepest focused element: a combobox, or its id, name or text. */
    const focused = (): Promise<string | null> =>
      page.evaluate(() => {
        let active = document.activeElement;
        while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
        if (active?.getAttribute("role") === "combobox") return "combobox";
        return active ? active.id || active.getAttribute("aria-label") || (active.textContent ?? "").trim() : null;
      });
    /** The open surface of an element: where it is and how it looks. */
    const surface = (id: string, selector: string): Promise<Record<string, unknown> | null> =>
      page.evaluate(({ id, selector }) => {
        const el = document.getElementById(id) as HTMLElement;
        const root = el.shadowRoot as ShadowRoot;
        const menu = root.querySelector(selector) as HTMLElement | null;
        if (!menu) return null;
        const r = menu.getBoundingClientRect();
        const style = getComputedStyle(menu);
        const hit = root.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const cover = document.getElementById("cover") as HTMLElement;
        const c = cover.getBoundingClientRect();
        return {
          inRoot: menu.getRootNode() === root,
          popoverOpen: menu.matches(":popover-open"),
          styled: style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "rgb(255, 0, 0)" && style.boxShadow !== "none",
          overCover: r.bottom > c.top && r.top < c.bottom,
          above: !!hit && menu.contains(hit),
        };
      }, { id, selector });
    const OPEN = { inRoot: true, popoverOpen: true, styled: true, overCover: true, above: true };
    const center = (id: string, selector: string): Promise<{ x: number; y: number }> =>
      page.evaluate(({ id, selector }) => {
        const root = (document.getElementById(id) as HTMLElement).shadowRoot as ShadowRoot;
        const r = (root.querySelector(selector) as HTMLElement).getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, { id, selector });
    const clickIn = async (id: string, selector: string): Promise<void> => {
      const { x, y } = await center(id, selector);
      await page.mouse.click(x, y);
    };
    const outside = async (): Promise<void> => {
      await page.getByRole("button", { name: "Outside", exact: true }).click();
    };
    // The surface opens on a timer, then its 300ms transition
    const settle = (): Promise<unknown> => wait(450);
    // `settle()` is the menu's open or close transition. What the next step needs
    // comes on the menu's own timers and frames (focus 120ms after opening, the
    // "close" event with a dismissal since, focus back on the anchor a frame later, a
    // submenu's focus a frame and 300ms after it opens), and on a runner that paused
    // the fixed wait ended first. `eventually` waits for that state, after the fixed
    // wait, for 5s at most. When it never comes, the failure says at which step,
    // what was awaited and what was found instead: the focused element, and whatever
    // `found` adds. The helpers are called at many steps; `step` is what tells them
    // apart in a CI log.
    const eventually = async (step: string, what: string, ready: () => Promise<boolean>, found: () => Promise<object> = async () => ({})): Promise<void> => {
      for (const end = Date.now() + 5000; !(await ready());) {
        if (Date.now() > end) {
          const onBody = await page.evaluate(() => document.activeElement === document.body);
          throw new Error(`${step}: still waiting after 5s for ${what}; found ${JSON.stringify({ focus: onBody ? "(body)" : await focused(), ...(await found()) })}`);
        }
        await wait(20);
      }
    };
    const focusIs = (step: string, label: string): Promise<void> => eventually(step, `focus on "${label}"`, async () => (await focused()) === label);
    /** An open menu takes focus (itself, or its first item when a key opened it), and only then handles keys. */
    const menuFocused = (step: string): Promise<void> => eventually(step, "the open menu to take focus", () => page.evaluate(() => {
      let active = document.activeElement;
      while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
      return !!active?.closest('[role="menu"]');
    }));
    const COVER = `<div id="cover" style="position: relative; z-index: 9999; height: 300px; background: rgb(255, 0, 0)"></div>
      <button id="out" type="button">Outside</button>`;

    // ------------------------------------------------------------ <m-menu>
    await fresh(
      page,
      `<div style="position: relative; overflow: hidden; height: 48px; z-index: 1"><button id="mb" type="button">Actions</button></div>
       ${COVER}
       <m-menu id="mm" anchor="mb" aria-label="Actions">
         <m-menu-item value="copy" icon='${ICON}'>Copy</m-menu-item>
         <m-menu-item value="cut" disabled>Cut</m-menu-item>
         <m-menu-item divider></m-menu-item>
         <m-menu-item value="share">Share<m-menu-item value="link">Copy link</m-menu-item><m-menu-item value="mail">Email</m-menu-item></m-menu-item>
         <m-menu-item value="paste" shortcut="Ctrl+V">Paste</m-menu-item>
       </m-menu>`
    );
    await listen("mm", ["open", "close", "select"]);
    // A close takes effect in the call: asserted on the line after the action, before
    // the fixed wait, not waited for. A poll here would pass a close that had become late.
    const closed = async (step: string): Promise<void> =>
      assert.deepEqual(await menuState(), { open: false, attribute: false }, `${step}: <m-menu> is closed when the action returns`);
    const menuState = (): Promise<{ open: boolean; attribute: boolean }> =>
      page.evaluate(() => {
        const el = document.getElementById("mm") as Host;
        return { open: (el.component?.isOpen as () => boolean)(), attribute: el.hasAttribute("open") };
      });

    await page.click("#mb");
    await settle();
    await menuFocused("menu, opened with the pointer");
    assert.deepEqual(await surface("mm", '[role="menu"]'), OPEN, "menu: the surface");
    assert.deepEqual(await menuState(), { open: true, attribute: true });
    assert.deepEqual(await log(), [{ type: "open", detail: {} }]);
    check("menu: the anchor opens it in its shadow root, :popover-open, styled, above z-index 9999; open reflects");

    // Opened by pointer, focus is on the menu: arrows step over the divider
    // (a disabled item takes focus, as the factory has it), a letter jumps,
    // Enter chooses
    const moves: Array<string | null> = [];
    for (const key of ["ArrowDown", "ArrowDown", "p"]) {
      await page.keyboard.press(key);
      moves.push(await focused());
    }
    assert.deepEqual(moves, ["Copy", "Cut", "PasteCtrl+V"]);
    await page.keyboard.press("Enter");
    await closed("menu, Enter on an item");
    await settle();
    await focusIs("menu, Enter on an item", "mb");
    assert.deepEqual(await log(), [{ type: "select", detail: { value: "paste" } }, { type: "close", detail: {} }]);
    assert.deepEqual(await menuState(), { open: false, attribute: false });
    assert.equal(await focused(), "mb", "focus is back on the anchor");
    check("menu: arrows, typeahead and Enter select once, close once, and return focus to the anchor");

    // A menu opened with a key puts focus on its first item on a timer, about 120ms
    // after the key. A fixed wait is not that moment: on a runner whose main thread
    // paused for a third of a second, the keys below got there first, were handled
    // with no item focused, and focus ended one item short. A single wait measured
    // from the key is not that moment either: a renderer paused past its deadline
    // leaves the menu still opening when the page resumes, and a wait that gives up
    // silently hands the assertion the frame before the menu's own timer moves
    // focus. A key-opened step waits for the menu to be open with the item
    // focusable, then for focus to move; each wait has its own deadline and a
    // failure that says what was found.
    // An item the menu focuses is programmatically focusable: the menu gives
    // every item a tabindex, -1 included. A tabindex of 0 is not the signal --
    // the initial-focus pass sets every item back to -1 while focus stays on the
    // last one, so requiring it would wait on a race the menu itself resolves.
    const focusableItem = (label: string): Promise<boolean> =>
      page.evaluate((label) => {
        const root = (document.getElementById("mm") as HTMLElement).shadowRoot as ShadowRoot;
        const item = [...root.querySelectorAll<HTMLElement>("[data-id]")].find((el) => (el.textContent ?? "").trim() === label);
        return !!item && item.hasAttribute("tabindex") && item.checkVisibility?.() !== false;
      }, label);
    const focusedByKey = async (step: string, label: string): Promise<void> => {
      await eventually(step, `the open menu's "${label}" to be focusable`,
        async () => (await menuState()).open && await focusableItem(label),
        async () => ({ menu: await menuState(), focusable: await focusableItem(label) }));
      await focusIs(step, label);
    };
    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      await page.emulateMedia({ reducedMotion });
      await checkStalledMenuFocus(page, "#mm", page.locator("#mb"), "copy", `menu (${reducedMotion})`);
      assert.equal(await focused(), "Copy", "opened with a key, the first item has focus");
      await page.keyboard.press("Escape");
      await closed("menu, Escape, opened with Enter");
      await settle();
      await focusIs("menu, Escape, opened with Enter", "mb");
      assert.deepEqual(await log(), [{ type: "open", detail: {} }, { type: "close", detail: {} }]);
      assert.equal(await focused(), "mb");
      check(`menu: Enter focuses the first item after a stall and Escape returns focus (${reducedMotion})`);
    }
    await page.emulateMedia({ reducedMotion: null });

    // ArrowUp on the anchor opens the menu on its last item. The anchor puts
    // focus there 100ms after the key, and the menu's own initial focus, which runs
    // 20ms later, used to move it to the first item. The fixed wait is the assertion:
    // focus is still on the last item once every opening timer has run.
    await page.focus("#mb");
    await page.keyboard.press("ArrowUp");
    await focusedByKey("menu, opened with ArrowUp", "PasteCtrl+V");
    await settle();
    assert.equal(await focused(), "PasteCtrl+V", "opened with ArrowUp, the last item has focus, and keeps it");
    await page.keyboard.press("Escape");
    await closed("menu, Escape, opened with ArrowUp");
    await settle();
    await focusIs("menu, Escape, opened with ArrowUp", "mb");
    assert.deepEqual(await log(), [{ type: "open", detail: {} }, { type: "close", detail: {} }]);
    assert.equal(await focused(), "mb");
    check("menu: ArrowUp on the anchor opens it on the last item");

    await page.click("#mb");
    await settle();
    await clickIn("mm", '[data-id="cut"]');
    await wait(150);
    assert.equal((await menuState()).open, true, "a click inside the surface, on a disabled item, keeps it open");
    await outside();
    await closed("menu, a click outside");
    await settle();
    assert.deepEqual(await log(), [{ type: "open", detail: {} }, { type: "close", detail: {} }]);
    assert.deepEqual(await menuState(), { open: false, attribute: false });
    check("menu: a click in the surface keeps it open, a click outside closes it once");

    await page.click("#mb");
    await settle();
    await clickIn("mm", '[data-id="share"]');
    await settle();
    const submenu = await page.evaluate(() => {
      const root = (document.getElementById("mm") as HTMLElement).shadowRoot as ShadowRoot;
      const sub = root.querySelector('[class*="menu--submenu"]');
      return sub ? { open: sub.matches(":popover-open"), items: [...sub.querySelectorAll("[data-id]")].map((i) => i.getAttribute("data-id")) } : null;
    });
    assert.deepEqual(submenu, { open: true, items: ["link", "mail"] }, "nested items are the submenu, in the shadow root");
    await clickIn("mm", '[data-id="link"]');
    await closed("menu, a click on a submenu item");
    await settle();
    assert.deepEqual(await log(), [
      { type: "open", detail: {} }, { type: "select", detail: { value: "link" } }, { type: "close", detail: {} },
    ]);
    check("menu: nested items open a submenu in the top layer; its item selects and closes once");

    // By key and by hover, as the factory: the submenu is loaded on demand,
    // and each way in must reach it
    const openSubmenus = (): Promise<number> =>
      page.evaluate(() =>
        ((document.getElementById("mm") as HTMLElement).shadowRoot as ShadowRoot).querySelectorAll('[class*="menu--submenu"]').length);
    await page.focus("#mb");
    await page.keyboard.press("Enter");
    await focusedByKey("menu, opened with Enter after the submenu", "Copy");
    assert.equal(await focused(), "Copy", "opened with a key, the first item has focus");
    for (const key of ["ArrowDown", "ArrowDown"]) await page.keyboard.press(key);
    assert.equal(await focused(), "Share", "Copy, Cut (disabled, focusable), then Share");
    await page.keyboard.press("ArrowRight");
    await settle();
    await focusIs("menu, ArrowRight on Share", "Copy link");
    assert.deepEqual({ submenus: await openSubmenus(), focus: await focused() }, { submenus: 1, focus: "Copy link" }, "ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await wait(300);
    await eventually("menu, ArrowLeft in the submenu", "<m-menu>'s submenu to close and focus to return to Share", async () => (await openSubmenus()) === 0 && (await focused()) === "Share", async () => ({ submenus: await openSubmenus() }));
    assert.deepEqual({ submenus: await openSubmenus(), focus: await focused() }, { submenus: 0, focus: "Share" }, "ArrowLeft");
    await page.keyboard.press("Escape");
    await closed("menu, Escape after the submenu");
    await settle();
    await page.click("#mb");
    await settle();
    const share = await center("mm", '[data-id="share"]');
    await page.mouse.move(share.x, share.y);
    // The hover intent, then the transition
    await wait(550);
    await eventually("menu, a hover on Share", "<m-menu>'s submenu under the hovered item", async () => (await openSubmenus()) === 1, async () => ({ submenus: await openSubmenus() }));
    assert.equal(await openSubmenus(), 1, "a hover on Share opens its submenu");
    await page.keyboard.press("Escape");
    await closed("menu, Escape after the hover");
    await settle();
    await page.mouse.move(0, 0);
    assert.deepEqual((await log()).map((e) => e.type), ["open", "close", "open", "close"]);
    assert.deepEqual(await menuState(), { open: false, attribute: false });
    check("menu: ArrowRight opens the submenu on its first item, ArrowLeft returns to Share, a hover opens it");

    // Hold initial focus so both arrows arrive during opening. Once it runs,
    // replay must reach the same item as two arrows after a settled Enter.
    await (async () => {
      await page.evaluate(() => {
        const timeout = window.setTimeout, clear = window.clearTimeout;
        const held = new Map<number, () => void>();
        let next = -1;
        // The menu schedules initial focus 100ms after placement. Keep held
        // timers cancellable and let the placement timer run normally.
        window.setTimeout = ((callback: () => void, delay?: number, ...rest: unknown[]) => {
          if (delay !== 100) return timeout(callback, delay, ...rest);
          held.set(next, callback);
          return next--;
        }) as typeof window.setTimeout;
        window.clearTimeout = ((id?: number) => { if (id === undefined || !held.delete(id)) clear(id); }) as typeof window.clearTimeout;
        Object.assign(window, { releaseTimers: () => {
          window.setTimeout = timeout;
          window.clearTimeout = clear;
          delete (window as unknown as { releaseTimers?: unknown }).releaseTimers;
          for (const callback of [...held.values()]) callback();
          held.clear();
        } });
      });
      try {
        await page.focus("#mb");
        await page.keyboard.press("Enter");
        await page.locator("#mm .mtrl-menu--visible").waitFor({ state: "visible", timeout: 5000 });
        assert.equal((await menuState()).open, true, "the menu opened with Enter");
        for (const key of ["ArrowDown", "ArrowDown"]) {
          await page.keyboard.press(key);
          assert.equal(await focused(), "mb", "navigation waits on the opener for initial focus");
        }
        assert.deepEqual(await log(), [{ type: "open", detail: {} }], "queued arrows do not select an item");
      } finally {
        await page.evaluate(() => (window as unknown as { releaseTimers: () => void }).releaseTimers());
      }
      assert.equal(await focused(), "Share", "initial focus on Copy, then Cut (disabled but focusable), then Share");
      await settle();
      assert.equal(await focused(), "Share", "opening must not move focus back to Copy after replay");
      await page.keyboard.press("Escape");
      await settle();
      assert.deepEqual(await log(), [{ type: "close", detail: {} }], "replay navigates without selecting");
    })();

    await page.evaluate(() => (document.getElementById("mm") as Host & { show: () => void }).show());
    await settle();
    assert.deepEqual(await menuState(), { open: true, attribute: true });
    await page.evaluate(() => (document.getElementById("mm") as Host & { hide: () => void }).hide());
    await closed("menu, hide()");
    await settle();
    // The attribute, and the property that reflects it, are applied in the
    // attribute callback: the menu is open, or closed, on the next
    // line, and nothing is dispatched. It was applied a microtask later, and
    // dispatched `open` and `close`.
    const byAttribute = await page.evaluate(() => {
      const el = document.getElementById("mm") as Host & { open: boolean };
      const isOpen = (): boolean => (el.component?.isOpen as () => boolean)();
      el.setAttribute("open", "");
      const set = isOpen();
      el.removeAttribute("open");
      const removed = isOpen();
      el.open = true;
      return { set, removed, property: isOpen(), attribute: el.hasAttribute("open") };
    });
    assert.deepEqual(byAttribute, { set: true, removed: false, property: true, attribute: true });
    await settle();
    assert.deepEqual(await menuState(), { open: true, attribute: true });
    await page.evaluate(() => document.getElementById("mm")?.removeAttribute("open"));
    await closed("menu, the open attribute removed");
    await settle();
    assert.deepEqual(await menuState(), { open: false, attribute: false });
    await page.evaluate(() => (document.getElementById("mm") as Host & { toggle: () => void }).toggle());
    await settle();
    await page.evaluate(() => (document.getElementById("mm") as Host & { toggle: () => void }).toggle());
    await closed("menu, toggle(), the second");
    await settle();
    // show() and hide(), then toggle() twice: one event each. The attribute and the
    // property in between dispatched none.
    assert.deepEqual((await log()).map((e) => e.type), ["open", "close", "open", "close"]);
    check("menu: show(), hide() and toggle() open and close it, each with its event; the open attribute and property do it at once, with none");

    const declared = await page.evaluate(async () => {
      const el = document.getElementById("mm") as Host;
      const before = el.component;
      const frame = (): Promise<unknown> => new Promise((r) => requestAnimationFrame(() => r(null)));
      const texts = (): string[] =>
        [...(el.shadowRoot as ShadowRoot).querySelectorAll('[role="menuitem"]')].map((i) => (i.textContent ?? "").trim());
      const added = document.createElement("m-menu-item");
      added.setAttribute("value", "delete");
      added.textContent = "Delete";
      el.append(added);
      await frame();
      const afterAdd = texts();
      el.querySelector('[value="cut"]')?.remove();
      await frame();
      const afterRemove = texts();
      (el.querySelector('[value="copy"]') as HTMLElement).setAttribute("label", "Duplicate");
      await frame();
      return { same: el.component === before, afterAdd, afterRemove, afterRelabel: texts() };
    });
    assert.deepEqual(declared, {
      same: true,
      afterAdd: ["Copy", "Cut", "Share", "PasteCtrl+V", "Delete"],
      afterRemove: ["Copy", "Share", "PasteCtrl+V", "Delete"],
      afterRelabel: ["Duplicate", "Share", "PasteCtrl+V", "Delete"],
    });
    check("menu: items added, removed and relabelled in place");

    // The anchor as a property, and an id in the menu's own shadow root
    await page.evaluate(() => {
      const other = document.createElement("button");
      other.id = "mb2";
      other.type = "button";
      other.textContent = "Other";
      document.getElementById("mm")?.before(other);
      (document.getElementById("mm") as Host).anchor = other;
    });
    await page.click("#mb2");
    await settle();
    await menuFocused("menu, opened from an anchor set as a property");
    const byProperty = await menuState();
    await page.keyboard.press("Escape");
    await closed("menu, Escape, anchor as a property");
    await settle();
    await focusIs("menu, Escape, anchor as a property", "mb2");
    assert.equal(await focused(), "mb2");
    await page.evaluate(() => {
      const shadow = document.createElement("div");
      shadow.id = "mshadow";
      document.getElementById("host")?.append(shadow);
      shadow.attachShadow({ mode: "open" }).innerHTML =
        `<button id="mb" type="button">Inner</button><m-menu id="inner" anchor="mb"><m-menu-item value="x">Ex</m-menu-item></m-menu>`;
    });
    await page.getByRole("button", { name: "Inner", exact: true }).click();
    await settle();
    const inRoot = await page.evaluate(() => {
      const inner = (document.getElementById("mshadow") as HTMLElement).shadowRoot?.getElementById("inner") as Host;
      return { open: (inner.component?.isOpen as () => boolean)(), outer: (document.getElementById("mm") as Host).hasAttribute("open") };
    });
    assert.deepEqual({ byProperty, inRoot }, { byProperty: { open: true, attribute: true }, inRoot: { open: true, outer: false } });
    await page.keyboard.press("Escape");
    await settle();
    check("menu: the anchor property takes an element; an anchor id resolves in the menu's own root first");

    // ------------------------------------------------------------ <m-select>
    await fresh(
      page,
      `<form id="sf"><label for="ms" id="sl">Pick</label>
         <div><m-select id="ms" name="fruit" label="Fruit" value="b" required style="width: 280px">
           <m-select-option value="a">Apple</m-select-option>
           <m-select-option value="b">Banana</m-select-option>
           <m-select-option value="c" disabled>Cherry</m-select-option>
           <m-select-option value="d">Date</m-select-option>
         </m-select></div></form>
       ${COVER}
       <div id="sfactory" style="width: 280px"></div>`
    );
    await listen("ms", ["change"]);
    await page.evaluate(() => {
      const el = document.getElementById("ms") as Host;
      const w = window as unknown as MenuWin & { __closes: number };
      w.__closes = 0;
      (el.component?.on as (n: string, h: () => void) => void)("close", () => void w.__closes++);
    });
    const selectState = (): Promise<Record<string, unknown>> =>
      page.evaluate(() => {
        const el = document.getElementById("ms") as Host & { value: string | null };
        const form = document.getElementById("sf") as HTMLFormElement;
        return {
          value: el.value,
          form: new FormData(form).get("fruit"),
          text: (el.shadowRoot?.querySelector("input") as HTMLInputElement).value,
          open: (el.component?.isOpen as () => boolean)(),
          closes: (window as unknown as { __closes: number }).__closes,
        };
      });
    assert.deepEqual(await selectState(), { value: "b", form: "b", text: "Banana", open: false, closes: 0 });
    check("select: the value attribute is the default and the form value");

    // The input lets the pointer through to the field
    const combobox = page.getByRole("combobox", { name: "Fruit" });
    const field = page.locator("#ms");
    // A listbox never takes focus; it is shown once it has its visible class, 20ms after opening.
    const listboxShown = (step: string): Promise<void> => eventually(`select, ${step}`, "<m-select>'s listbox to be shown", () => page.evaluate(() => {
      const list = (document.getElementById("ms") as HTMLElement).shadowRoot?.querySelector(".mtrl-menu");
      return !!list && list.matches(":popover-open") && /menu--visible/.test(list.className);
    }), selectState);
    // Closed, with its one "close", when the action returns: asserted, not waited for. The
    // fixed wait after it is what shows a second close.
    const selectClosed = async (step: string, closes: number): Promise<void> => {
      const now = await selectState();
      assert.deepEqual({ open: now.open, closes: now.closes }, { open: false, closes }, `select, ${step}: closed when the action returns`);
    };
    await field.click();
    await settle();
    await listboxShown("opened with a click");
    assert.deepEqual(await surface("ms", ".mtrl-menu"), OPEN, "select: the listbox");
    check("select: the listbox opens in its shadow root, :popover-open, styled, above z-index 9999");

    await clickIn("ms", '[data-id="c"]');
    await wait(150);
    assert.equal((await selectState()).open, true, "a click on a disabled option keeps it open");
    await outside();
    await selectClosed("a click outside", 1);
    await settle();
    assert.deepEqual(await selectState(), { value: "b", form: "b", text: "Banana", open: false, closes: 1 });
    check("select: a click inside the listbox keeps it open, a click outside closes it once");

    await combobox.focus();
    await page.keyboard.press("ArrowDown");
    await settle();
    const active = (): Promise<string | null> =>
      page.evaluate(() => {
        const root = (document.getElementById("ms") as HTMLElement).shadowRoot as ShadowRoot;
        const id = root.querySelector("input")?.getAttribute("aria-activedescendant");
        return id ? (root.getElementById(id)?.getAttribute("data-id") ?? null) : null;
      });
    const path = [await active()];
    await page.keyboard.press("ArrowDown");
    path.push(await active());
    await page.keyboard.press("a");
    path.push(await active());
    await page.keyboard.press("End");
    path.push(await active());
    assert.deepEqual(path, ["b", "d", "a", "d"], "the selected option, then Cherry skipped, typeahead, End");
    await page.keyboard.press("Enter");
    await selectClosed("Enter on an option", 2);
    await settle();
    assert.deepEqual(await log(), [{ type: "change", detail: { value: "d" } }]);
    assert.deepEqual(await selectState(), { value: "d", form: "d", text: "Date", open: false, closes: 2 });
    assert.equal(await focused(), "combobox", "focus stays on the combobox");
    await page.keyboard.press("ArrowDown");
    await settle();
    await page.keyboard.press("Escape");
    await selectClosed("Escape", 3);
    await settle();
    assert.deepEqual(await selectState(), { value: "d", form: "d", text: "Date", open: false, closes: 3 });
    assert.deepEqual(await log(), []);
    check("select: arrows, typeahead and Enter change it once and close once; Escape closes; focus stays on the combobox");

    await field.click();
    await settle();
    await listboxShown("opened again with a click");
    await clickIn("ms", '[data-id="a"]');
    await selectClosed("a click on an option", 4);
    await settle();
    assert.deepEqual(await log(), [{ type: "change", detail: { value: "a" } }]);
    assert.deepEqual(await selectState(), { value: "a", form: "a", text: "Apple", open: false, closes: 4 });
    assert.equal(await focused(), "combobox");
    check("select: a click on an option changes it once and closes once");

    const validity = await page.evaluate(() => {
      const el = document.getElementById("ms") as Host & { value: string | null; internals: ElementInternals };
      const form = document.getElementById("sf") as HTMLFormElement;
      form.reset();
      const reset = el.value;
      el.value = null;
      const empty = { missing: el.internals.validity.valueMissing, valid: form.checkValidity(), invalid: el.matches(":invalid"), form: new FormData(form).get("fruit") };
      el.value = "d";
      return { reset, empty, filled: form.checkValidity() };
    });
    assert.deepEqual(validity, { reset: "b", empty: { missing: true, valid: false, invalid: true, form: null }, filled: true });
    check("select: a reset returns to the value attribute; required reports valueMissing while empty");

    await page.click("#sl");
    assert.equal(await focused(), "combobox", "a <label for> focuses the combobox");
    check("select: <label for> focuses the combobox");

    // The attribute reaches the select's menu, which has no public
    // member for it; the menu is under mtrl's symbol, found by its description.
    const placed = await page.evaluate(() => {
      const el = document.getElementById("ms") as Host;
      const menu = (): { getPosition: () => string } =>
        (el.component as unknown as Record<symbol, { getPosition: () => string }>)[Object.getOwnPropertySymbols(el.component).find((key) => key.description === "mtrl.menu")!];
      el.setAttribute("placement", "top-start");
      const set = { position: menu().getPosition(), member: "menu" in (el.component as object) };
      el.removeAttribute("placement");
      return { set, removed: menu().getPosition() };
    });
    assert.deepEqual(placed, { set: { position: "top-start", member: false }, removed: "bottom-start" });
    check("select: placement set after creation reaches its menu, which is not a member");

    const options = await page.evaluate(async () => {
      const el = document.getElementById("ms") as Host & { value: string | null };
      const before = el.component;
      const frame = (): Promise<unknown> => new Promise((r) => requestAnimationFrame(() => r(null)));
      const text = (): string => (el.shadowRoot?.querySelector("input") as HTMLInputElement).value;
      const options = (): string[] => ((el.component?.getOptions as () => Array<{ text: string }>)()).map((o) => o.text);
      const added = document.createElement("m-select-option");
      added.setAttribute("value", "e");
      added.textContent = "Elderberry";
      el.append(added);
      await frame();
      const afterAdd = options();
      (el.querySelector('[value="d"]') as HTMLElement).textContent = "Dates";
      await frame();
      const relabelled = { text: text(), value: el.value };
      el.querySelector('[value="d"]')?.remove();
      await frame();
      return { same: el.component === before, afterAdd, relabelled, removed: { options: options(), value: el.value, text: text() } };
    });
    assert.deepEqual(options, {
      same: true,
      afterAdd: ["Apple", "Banana", "Cherry", "Date", "Elderberry"],
      relabelled: { text: "Dates", value: "d" },
      removed: { options: ["Apple", "Banana", "Cherry", "Elderberry"], value: null, text: "" },
    });
    check("select: options added, removed and relabelled in place; the selected option's new text shows");

    // The closed field against the factory's, in light DOM
    const selectParity = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createSelect: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createSelect({ label: "Fruit", value: "a", options: [{ id: "a", text: "Apple" }] });
      (document.getElementById("sfactory") as HTMLElement).append(factory.element);
      const el = document.getElementById("ms") as Host & { value: string | null };
      el.value = "a";
      const read = (field: HTMLElement): Record<string, unknown> => {
        const r = field.getBoundingClientRect();
        const input = field.querySelector("input") as HTMLInputElement;
        const label = field.querySelector('[class*="text-field__label"]') as HTMLElement;
        const icon = field.querySelector('[class*="trailing-icon"]') as HTMLElement;
        return {
          width: Math.round(r.width), height: Math.round(r.height),
          background: getComputedStyle(field).backgroundColor,
          font: getComputedStyle(input).font, color: getComputedStyle(input).color,
          label: getComputedStyle(label).font, icon: Math.round(icon.getBoundingClientRect().left - r.left),
        };
      };
      return { element: read(el.shadowRoot?.firstElementChild as HTMLElement), factory: read(factory.element) };
    });
    assert.deepEqual(selectParity.element, selectParity.factory);
    check("select: the closed field renders as the factory's in light DOM");

    // A long list stays in the viewport, scrolling, on the side of
    // the field with room: near the bottom it opens above, near the top
    // below; the factory's in-field menu and the element's top-layer one.
    const long = await page.evaluate(async () => {
      type Opener = { open: () => unknown; close: () => unknown };
      const w = window as unknown as Win & { mtrl: { createSelect: (c: object) => Opener & { element: HTMLElement } } };
      const options = Array.from({ length: 250 }, (_, i) => ({ id: `o${i}`, text: `Option ${i}` }));
      const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
      const measure = (menu: HTMLElement, field: HTMLElement): Record<string, unknown> => {
        const m = menu.getBoundingClientRect();
        const f = field.getBoundingClientRect();
        const scrolls = [menu, ...menu.querySelectorAll<HTMLElement>("*")].some((n) => n.scrollHeight > n.clientHeight + 1 && getComputedStyle(n).overflowY !== "visible");
        return {
          inViewport: m.top >= 0 && m.bottom <= innerHeight && m.height > 0,
          scrolls,
          side: m.bottom <= f.top + 1 ? "above" : m.top >= f.bottom - 1 ? "below" : "overlap",
        };
      };
      const run = async (kind: "factory" | "element", where: "top" | "bottom"): Promise<Record<string, unknown>> => {
        const box = document.createElement("div");
        box.style.cssText = `position: fixed; left: 20px; ${where}: 8px; width: 280px; z-index: 1`;
        document.body.append(box);
        let opener: Opener, field: HTMLElement, menu: () => HTMLElement;
        if (kind === "factory") {
          const select = w.mtrl.createSelect({ label: "Country", options });
          box.append(select.element);
          opener = select;
          field = select.element;
          menu = () => select.element.querySelector('[class~="mtrl-menu"]') as HTMLElement;
        } else {
          const el = document.createElement("m-select") as HTMLElement & { component: Opener };
          el.setAttribute("label", "Country");
          el.innerHTML = options.map((o) => `<m-select-option value="${o.id}">${o.text}</m-select-option>`).join("");
          box.append(el);
          await wait(50);
          opener = el.component;
          field = el;
          menu = () => el.shadowRoot?.querySelector('[class~="mtrl-menu"]') as HTMLElement;
        }
        opener.open();
        await wait(400);
        // Placed 20ms after opening, then a 250ms transition: measured once both are over.
        for (let i = 0; !(/menu--visible/.test(menu().className) && ["none", "matrix(1, 0, 0, 1, 0, 0)"].includes(getComputedStyle(menu()).transform)); i++) {
          if (i === 250) throw new Error(`select: still waiting after 5s for the open list to be placed; found class "${menu().className}", transform ${getComputedStyle(menu()).transform}`);
          await wait(20);
        }
        const result = measure(menu(), field);
        opener.close();
        await wait(300);
        box.remove();
        return result;
      };
      return {
        factoryBottom: await run("factory", "bottom"),
        factoryTop: await run("factory", "top"),
        elementBottom: await run("element", "bottom"),
        elementTop: await run("element", "top"),
      };
    });
    assert.deepEqual(long, {
      factoryBottom: { inViewport: true, scrolls: true, side: "above" },
      factoryTop: { inViewport: true, scrolls: true, side: "below" },
      elementBottom: { inViewport: true, scrolls: true, side: "above" },
      elementTop: { inViewport: true, scrolls: true, side: "below" },
    });
    check("select: a long list stays in the viewport and scrolls, above the field near the bottom and below it near the top");

    // An open menu follows its field when a panel around it
    // scrolls, not only the window; the menu's own list scrolling does not move it.
    const follows = await page.evaluate(async () => {
      type Opener = { open: () => unknown; close: () => unknown; element: HTMLElement };
      const w = window as unknown as Win & { mtrl: { createSelect: (c: object) => Opener } };
      const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
      const panel = document.createElement("div");
      panel.style.cssText = "position: fixed; left: 20px; top: 60px; width: 320px; height: 300px; overflow: auto; z-index: 1";
      panel.innerHTML = '<div style="height: 40px"></div>';
      const select = w.mtrl.createSelect({
        label: "Country",
        menu: { container: document.body },
        options: Array.from({ length: 40 }, (_, i) => ({ id: `o${i}`, text: `Option ${i}` })),
      });
      panel.append(select.element);
      const spacer = document.createElement("div");
      spacer.style.height = "800px";
      panel.append(spacer);
      document.body.append(panel);
      select.open();
      await wait(400);
      const menu = document.body.querySelector(':scope > [class~="mtrl-menu"]') as HTMLElement;
      // Placed 20ms after opening, then a 250ms transition: measured once both are over.
      for (let i = 0; !(/menu--visible/.test(menu.className) && ["none", "matrix(1, 0, 0, 1, 0, 0)"].includes(getComputedStyle(menu).transform)); i++) {
        if (i === 250) throw new Error(`select: still waiting after 5s for the open list to be placed; found class "${menu.className}", transform ${getComputedStyle(menu).transform}`);
        await wait(20);
      }
      const gap = (): number => Math.round(menu.getBoundingClientRect().top - select.element.getBoundingClientRect().bottom);
      const before = gap();
      const fieldBefore = select.element.getBoundingClientRect().top;
      panel.scrollTop = 30;
      await wait(100);
      // The list follows its field in a frame after the scroll event; 5s for that
      // frame, then the assertion below reports a gap that did not come back.
      for (let i = 0; i < 250 && gap() !== before; i++) await wait(20);
      const afterPanel = gap();
      const fieldMoved = Math.round(fieldBefore - select.element.getBoundingClientRect().top);
      const list = [menu, ...menu.querySelectorAll<HTMLElement>("*")].find((n) => n.scrollHeight > n.clientHeight + 1) ?? menu;
      const top = menu.getBoundingClientRect().top;
      list.scrollTop = 60;
      await wait(100);
      const afterList = Math.round(menu.getBoundingClientRect().top - top);
      select.close();
      await wait(300);
      panel.remove();
      return { fieldMoved, followed: afterPanel === before, listScrollMoved: afterList };
    });
    assert.deepEqual(follows, { fieldMoved: 30, followed: true, listScrollMoved: 0 });
    check("select: an open menu follows its field as a panel around it scrolls, and not its own list");

    // Going back restores the chosen option over the value attribute
    {
      const restorePage = await browser.newPage();
      await restorePage.goto(`http://127.0.0.1:${server.port}/restore-select`);
      await restorePage.waitForFunction(() => (window as unknown as Win).ready === true);
      await restorePage.locator("#rs").click();
      // The option click waits for the menu to be actionable; no timer does.
      await restorePage.getByRole("option", { name: "Beta", exact: true }).click();
      await restorePage.click("#go");
      await restorePage.waitForURL(/\/away$/);
      await restorePage.goBack();
      await restorePage.waitForFunction(() => (window as unknown as Win).ready === true);
      const value = (): string | null => (document.getElementById("rs") as HTMLElement & { value: string | null }).value;
      await restorePage.waitForFunction(() => (document.getElementById("rs") as HTMLElement & { value: string | null }).value === "b", undefined, { timeout: 5_000 })
        .catch(() => undefined);
      const restored = await restorePage.evaluate(value);
      await restorePage.close();
      assert.equal(restored, "b", "going back restores the option the user chose over the value attribute");
      check("select: going back restores the chosen option");
    }

    // ------------------------------------------------------------ <m-split-button>
    await fresh(
      page,
      `<m-split-button id="sb">Save<m-menu-item value="draft">Save draft</m-menu-item><m-menu-item value="pdf">Export PDF</m-menu-item></m-split-button>
       ${COVER}
       <div id="bfactory"></div>`
    );
    await listen("sb", ["click", "select", "open", "close"]);
    await page.evaluate(() => {
      const el = document.getElementById("sb") as Host;
      const w = window as unknown as { __closes: number };
      w.__closes = 0;
      // The inner menu is not a member: it is under mtrl's symbol, found by its description
      const menu = (el.component as unknown as Record<symbol, { on: (n: string, h: () => void) => void }>)[Object.getOwnPropertySymbols(el.component).find((key) => key.description === "mtrl.menu")!];
      menu.on("close", () => void w.__closes++);
    });
    const splitState = (): Promise<{ open: boolean; closes: number }> =>
      page.evaluate(() => {
        const el = document.getElementById("sb") as Host;
        return {
          open: (el.component as unknown as Record<symbol, { isOpen: () => boolean }>)[Object.getOwnPropertySymbols(el.component).find((key) => key.description === "mtrl.menu")!].isOpen(),
          closes: (window as unknown as { __closes: number }).__closes,
        };
      });
    const splitClosed = async (step: string, closes: number): Promise<void> =>
      assert.deepEqual(await splitState(), { open: false, closes }, `split button, ${step}: closed when the action returns`);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: "More options", exact: true }).click();
    await settle();
    await menuFocused("split button, the trailing button clicked");
    assert.deepEqual(await log(), [{ type: "click", detail: null }, { type: "open", detail: {} }], "the leading button's click, then one open");
    assert.deepEqual(await surface("sb", '[role="menu"]'), OPEN, "split button: the menu");
    check("split button: click is the leading action's; the trailing button opens the menu in its shadow root, above z-index 9999");

    await page.keyboard.press("ArrowDown");
    assert.equal(await focused(), "Save draft");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await splitClosed("Enter on an item", 1);
    await settle();
    await focusIs("split button, Enter on an item", "More options");
    assert.deepEqual(await log(), [
      { type: "select", detail: { value: "pdf" } },
      { type: "close", detail: {} },
    ]);
    assert.deepEqual(await splitState(), { open: false, closes: 1 });
    assert.equal(await focused(), "More options", "focus is back on the trailing button");
    await page.keyboard.press("Enter");
    await settle();
    await menuFocused("split button, Enter on the trailing button");
    assert.deepEqual(await log(), [{ type: "open", detail: {} }]);
    await page.keyboard.press("Escape");
    await splitClosed("Escape", 2);
    await settle();
    await focusIs("split button, Escape", "More options");
    assert.deepEqual(await log(), [{ type: "close", detail: {} }]);
    assert.deepEqual(await splitState(), { open: false, closes: 2 });
    assert.equal(await focused(), "More options");
    check("split button: arrows and Enter select once, close once and return focus; Escape closes");

    await page.getByRole("button", { name: "More options", exact: true }).click();
    await settle();
    await menuFocused("split button, the trailing button clicked, before the click outside");
    assert.deepEqual(await log(), [{ type: "open", detail: {} }]);
    await outside();
    await splitClosed("a click outside", 3);
    await settle();
    assert.deepEqual(await log(), [{ type: "close", detail: {} }]);
    await page.getByRole("button", { name: "More options", exact: true }).click();
    await settle();
    await menuFocused("split button, the trailing button clicked, before the item click");
    assert.deepEqual(await log(), [{ type: "open", detail: {} }]);
    await page.evaluate(() => {
      const w = window as unknown as Win & { __splitValues: unknown[] };
      w.__splitValues = [];
      const component = (document.getElementById("sb") as Host).component as { on: (n: string, h: (p: { value: unknown }) => void) => void };
      component.on("select", (payload) => void w.__splitValues.push(payload.value));
    });
    await clickIn("sb", '[data-id="draft"]');
    await splitClosed("a click on an item", 4);
    await settle();
    assert.deepEqual(await log(), [
      { type: "select", detail: { value: "draft" } },
      { type: "close", detail: {} },
    ], "no click event from the menu");
    assert.deepEqual(await page.evaluate(() => (window as unknown as Win).__splitValues), ["draft"], "a factory select handler reads the same value");
    assert.deepEqual(await splitState(), { open: false, closes: 4 });
    check("split button: a click outside closes it once; a click on an item selects once");

    const splitDeclared = await page.evaluate(async () => {
      const el = document.getElementById("sb") as Host;
      const before = el.component;
      const frame = (): Promise<unknown> => new Promise((r) => requestAnimationFrame(() => r(null)));
      const menu = (): { getItems: () => Array<{ text?: string }> } => el.component as { getItems: () => Array<{ text?: string }> };
      const added = document.createElement("m-menu-item");
      added.setAttribute("value", "png");
      added.textContent = "Export PNG";
      el.append(added);
      await frame();
      const afterAdd = menu().getItems().map((i) => i.text);
      el.querySelector('[value="draft"]')?.remove();
      (el.querySelector('[value="pdf"]') as HTMLElement).setAttribute("label", "PDF");
      el.firstChild!.textContent = "Keep";
      await frame();
      return {
        same: el.component === before,
        afterAdd,
        after: menu().getItems().map((i) => i.text),
        label: (el.component as { getText: () => string }).getText(),
      };
    });
    assert.deepEqual(splitDeclared, {
      same: true,
      afterAdd: ["Save draft", "Export PDF", "Export PNG"],
      after: ["PDF", "Export PNG"],
      label: "Keep",
    });
    check("split button: items added, removed and relabelled, and the label changed, in place");

    // After the trailing button's shape has settled from the last close
    await wait(600);
    const splitParity = await page.evaluate(() => {
      const w = window as unknown as Win & { mtrl: { createSplitButton: (c: object) => { element: HTMLElement } } };
      const factory = w.mtrl.createSplitButton({ text: "Keep", items: [{ id: "x", text: "X" }] });
      (document.getElementById("bfactory") as HTMLElement).append(factory.element);
      const el = document.getElementById("sb") as Host;
      const read = (group: HTMLElement): Record<string, unknown> => {
        const [leading, trailing] = [...group.querySelectorAll("button")];
        const box = (b: HTMLElement): unknown => {
          const r = b.getBoundingClientRect();
          const s = getComputedStyle(b);
          return { width: Math.round(r.width), height: Math.round(r.height), background: s.backgroundColor, color: s.color, radius: s.borderRadius, font: s.font };
        };
        return { leading: box(leading), trailing: box(trailing), gap: Math.round(trailing.getBoundingClientRect().left - leading.getBoundingClientRect().right) };
      };
      return { element: read(el.shadowRoot?.firstElementChild as HTMLElement), factory: read(factory.element) };
    });
    assert.deepEqual(splitParity.element, splitParity.factory);
    check("split button: the closed button renders as the factory's in light DOM");
  }

  // ---------------------------------------------------------------- tooltip placement during the entrance transition
  {
    type Direction = "top" | "bottom" | "left" | "right";
    type Case = { name: string; position: Direction; x: number; y: number; text: string; layer?: "top"; edge?: boolean; wrapped?: boolean };
    const cases: Case[] = [
      { name: "top", position: "top", x: 430, y: 330, text: "A tooltip with enough content to measure" },
      { name: "bottom", position: "bottom", x: 430, y: 330, text: "A tooltip with enough content to measure" },
      { name: "left", position: "left", x: 430, y: 330, text: "A tooltip with enough content to measure" },
      { name: "right", position: "right", x: 430, y: 330, text: "A tooltip with enough content to measure" },
      { name: "left edge", position: "bottom", x: 2, y: 330, text: "A tooltip with enough content to measure", edge: true },
      { name: "right edge", position: "bottom", x: 858, y: 330, text: "A tooltip with enough content to measure", edge: true },
      { name: "wrapped", position: "bottom", x: 430, y: 330, text: "This tooltip has enough words to wrap across three lines near its target", wrapped: true },
      { name: "top layer", position: "bottom", x: 430, y: 330, text: "A tooltip with enough content to measure", layer: "top" },
    ];
    type Measurement = {
      targetCenter: { x: number; y: number }; tooltipCenter: { x: number; y: number };
      target: { top: number; bottom: number; left: number; right: number };
      tooltip: { top: number; bottom: number; left: number; right: number };
      hasCaret: boolean; widthShown: number; widthReadWhenPlaced: number;
      layoutWidth: number; naturalWidth: number; lineCount: number; margin: number; reducedMotion: boolean; transitionDuration: string;
      popoverOpen: boolean;
    };
    const failures: string[] = [];
    // This block explicitly enables motion; the rest of the check retains its
    // normal media setting. A layout read before show() starts the real scale
    // transition, even when the fixture was created in the same task.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    for (const scenario of cases) {
      await fresh(page, `<button id="tooltip-geometry-target" type="button" style="position:fixed;left:${scenario.x}px;top:${scenario.y}px;width:40px;height:40px">Target</button>`);
      const setup = await page.evaluate(({ text, position, layer }) => {
        type Tip = { element: HTMLElement; show: (immediate?: boolean) => void; destroy: () => void };
        const w = window as unknown as Win & { mtrl: { createTooltip: (config: object) => Tip }; __geometryTip: Tip; __geometryWidthRead: number };
        const target = document.getElementById("tooltip-geometry-target") as HTMLElement;
        const tip = w.mtrl.createTooltip({ target, text, position, layer });
        w.__geometryTip = tip;
        let naturalWidth = tip.element.offsetWidth;
        const rect = tip.element.getBoundingClientRect.bind(tip.element);
        const offsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth")?.get;
        if (!offsetWidth) throw new Error("HTMLElement.offsetWidth is unavailable");
        Object.defineProperty(tip.element, "offsetWidth", {
          configurable: true,
          get() {
            const measured = offsetWidth.call(tip.element) as number;
            w.__geometryWidthRead = measured;
            return measured;
          },
        });
        tip.element.getBoundingClientRect = () => {
          const measured = rect();
          w.__geometryWidthRead = measured.width;
          return measured;
        };
        tip.show(true);
        const widthReadWhenPlaced = w.__geometryWidthRead;
        Reflect.deleteProperty(tip.element, "offsetWidth");
        // A closed top-layer popover has no layout box until show() opens it.
        if (!naturalWidth) naturalWidth = tip.element.offsetWidth;
        tip.element.getBoundingClientRect = rect;
        return { widthReadWhenPlaced, naturalWidth, reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches };
      }, scenario);
      await page.evaluate(() => {
        delete (window as unknown as { __geometryPrevRect?: { width: number; height: number } }).__geometryPrevRect;
      });
      await page.waitForFunction(() => {
        const w = window as unknown as {
          __geometryTip: { element: HTMLElement };
          __geometryPrevRect?: { width: number; height: number };
        };
        const surface = w.__geometryTip.element;
        const style = getComputedStyle(surface);
        const rect = surface.getBoundingClientRect();
        const prev = w.__geometryPrevRect;
        w.__geometryPrevRect = { width: rect.width, height: rect.height };
        const settled = prev !== undefined &&
          rect.width > 0 &&
          Math.abs(rect.width - prev.width) < 0.01 &&
          Math.abs(rect.height - prev.height) < 0.01;
        return surface.classList.contains("mtrl-tooltip--visible") &&
          surface.getAnimations().every((animation) => animation.playState === "finished") &&
          settled &&
          style.opacity === "1";
      });
      const measured: Measurement = await page.evaluate(({ widthReadWhenPlaced, naturalWidth, reducedMotion, position }) => {
        const w = window as unknown as { __geometryTip: { element: HTMLElement; destroy: () => void } };
        const surface = w.__geometryTip.element;
        const target = document.getElementById("tooltip-geometry-target") as HTMLElement;
        const t = target.getBoundingClientRect();
        const r = surface.getBoundingClientRect();
        const style = getComputedStyle(surface);
        const lineCount = (surface.offsetHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) / parseFloat(style.lineHeight);
        const marginName = ({ top: "marginBottom", bottom: "marginTop", left: "marginRight", right: "marginLeft" } as const)[position];
        const result = {
          targetCenter: { x: t.left + t.width / 2, y: t.top + t.height / 2 },
          tooltipCenter: { x: r.left + r.width / 2, y: r.top + r.height / 2 },
          target: { top: t.top, bottom: t.bottom, left: t.left, right: t.right },
          tooltip: { top: r.top, bottom: r.bottom, left: r.left, right: r.right },
          hasCaret: !!surface.querySelector(".mtrl-tooltip__arrow"),
          widthShown: r.width, widthReadWhenPlaced, layoutWidth: surface.offsetWidth, naturalWidth,
          lineCount, margin: parseFloat(style[marginName]),
          reducedMotion, transitionDuration: style.transitionDuration, popoverOpen: surface.matches(":popover-open"),
        };
        w.__geometryTip.destroy();
        return result;
      }, { ...setup, position: scenario.position });
      console.log(`  tooltip geometry ${scenario.name}: ${JSON.stringify(measured)}`);
      if (measured.hasCaret) failures.push(`${scenario.name}: a default tooltip rendered a caret`);
      const cross = scenario.position === "top" || scenario.position === "bottom" ? "x" : "y";
      if (!scenario.edge) {
        const delta = measured.tooltipCenter[cross] - measured.targetCenter[cross];
        if (Math.abs(delta) > 1) failures.push(`${scenario.name}: cross-axis centre delta ${delta.toFixed(2)} px`);
        const gap = ({
          top: measured.target.top - measured.tooltip.bottom,
          bottom: measured.tooltip.top - measured.target.bottom,
          left: measured.target.left - measured.tooltip.right,
          right: measured.tooltip.left - measured.target.right,
        } as const)[scenario.position];
        const expectedGap = DEFAULT_OFFSET + ((scenario.position === "bottom" || scenario.position === "right") ? measured.margin : 0);
        if (Math.abs(gap - expectedGap) > 1) failures.push(`${scenario.name}: main-axis gap ${gap.toFixed(2)} px, expected ${expectedGap} px`);
      }
      if (scenario.edge && (measured.tooltip.left < -1 || measured.tooltip.right > 901 || Math.abs(measured.widthShown - measured.naturalWidth) > 1 || Math.abs(measured.widthShown - measured.layoutWidth) > 1)) {
        failures.push(`${scenario.name}: viewport bounds ${measured.tooltip.left.toFixed(2)}..${measured.tooltip.right.toFixed(2)}, shown/initial layout/current layout width ${measured.widthShown.toFixed(2)}/${measured.naturalWidth}/${measured.layoutWidth} px`);
      }
      if (scenario.wrapped && (measured.lineCount < 2 || Math.abs(measured.lineCount - Math.round(measured.lineCount)) > 0.1)) failures.push(`${scenario.name}: ${measured.lineCount} lines, expected >= 2 wrapped lines`);
      if (scenario.layer && !measured.popoverOpen) failures.push(`${scenario.name}: popover is closed`);
      if (measured.reducedMotion || !measured.transitionDuration.includes("0.15s")) failures.push(`${scenario.name}: entrance motion is disabled`);
      if (Math.abs(measured.widthReadWhenPlaced - measured.naturalWidth) > 1) failures.push(`${scenario.name}: placement width ${measured.widthReadWhenPlaced.toFixed(2)} differs from layout width ${measured.naturalWidth}`);
    }
    await page.emulateMedia({ reducedMotion: null });
    assert.equal(failures.length, 0, `tooltip placement:\n${failures.join("\n")}`);
    check("tooltip: motion-on placement, wrapped text, viewport clamps and top layer");
  }

  // ---------------------------------------------------------------- reduced motion inside a shadow root
  // The document's reduced-motion reset does not reach a shadow tree. The
  // button's corner morph and the group's width springs are not fades, so
  // under the preference they must not be in the computed transition list.
  {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await fresh(
      page,
      `<m-button id="rm">Save</m-button>
       <m-button-group id="rmg" selection="single" value="a" aria-label="Alignment">
         <m-button-group-item value="a">Left</m-button-group-item>
         <m-button-group-item value="b">Right</m-button-group-item>
       </m-button-group>`
    );
    const read = await page.evaluate(() =>
      ["rm", "rmg"].map((id) => {
        const button = (document.getElementById(id) as HTMLElement).shadowRoot?.querySelector("button");
        return button ? getComputedStyle(button).transitionProperty : "no button";
      })
    );
    await page.emulateMedia({ reducedMotion: null });
    const fades = "opacity, color, background-color, border-color, box-shadow, visibility";
    assert.deepEqual(read, [fades, fades], "under reduced motion a shadow root's transitions are limited to the fades");
    check("reduced motion: inside <m-button> and <m-button-group>, transitions are limited to the fades");
  }

  // ---------------------------------------------------------------- tooltip and snackbar in the top layer
  // <m-tooltip> and <m-snackbar> render their surface in their own shadow
  // root, with its adopted CSS, and show it as a popover (`layer: "top"`):
  // above a z-index 9999 sibling and a modal dialog, where the factory
  // without a layer puts it, and styled as the factory in light DOM is.
  {
    type Tip = { element: HTMLElement; target: HTMLElement | null; show: (now?: boolean) => unknown; destroy: () => void };
    type Snack = { element: HTMLElement; show: () => unknown; hide: () => unknown; destroy: () => void };
    type Host = HTMLElement & { component: { element: HTMLElement } | null; show: (now?: boolean) => unknown; target: HTMLElement | null };
    type PopWin = Win & {
      mtrl: { createTooltip: (config: object) => Tip; createSnackbar: (config: object) => Snack };
      __pop: { root: ShadowRoot; events: string[] };
    };
    const wait = (ms: number): Promise<unknown> => page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), ms);
    const client = webkitBrowser ? null : await page.context().newCDPSession(page);

    /** Verify the description with Playwright in both engines and with Chromium's native tree. */
    const checkDescription = async (selector: string, name: string, text: string): Promise<void> => {
      if (client) {
        const { nodes } = (await client.send("Accessibility.getFullAXTree")) as {
          nodes: Array<{ role?: { value: string }; name?: { value: string }; description?: { value: string } }>;
        };
        const button = nodes.find((n) => n.role?.value === "button" && n.name?.value === name);
        assert.equal(button?.description?.value, text, "the tooltip description in Chromium's accessibility tree");
      }
      // What `expect(locator).toHaveAccessibleDescription()` runs; `playwright`
      // has the matcher without the test runner's expect
      const matcher = page.locator(selector) as unknown as {
        _expect: (name: string, options: object) => Promise<{ matches: boolean }>;
      };
      const { matches } = await matcher._expect("to.have.accessible.description", {
        expectedText: [{ string: text, normalizeWhiteSpace: true }],
        isNot: false,
        timeout: 1000,
      });
      assert(matches, `the tooltip description matches "${text}" in Playwright`);
    };

    // ------------------------------------------------ tooltip
    await fresh(page, `<div style="height: 500px"></div><div id="pt"></div><div style="height: 2000px"></div>`);
    await page.evaluate(() => {
      const host = document.getElementById("pt") as HTMLElement;
      const root = host.attachShadow({ mode: "open" });
      // The target in a clipping parent, and below it a sibling on z-index
      // 9999 where the tooltip opens
      root.innerHTML = `<div style="position: relative; overflow: hidden; height: 48px; z-index: 1">
          <button id="pt-save" type="button" style="margin-left: 40px">Save</button>
          <button id="pt-share" type="button">Share</button>
          <m-tooltip id="pt-tip" for="pt-save">Save the file</m-tooltip></div>
        <div id="pt-cover" style="position: relative; z-index: 9999; height: 300px; background: rgb(255, 0, 0)"></div>
        <button id="pt-outside" type="button">Outside</button>`;
      (window as unknown as PopWin).__pop = { root, events: [] };
      // At once: the document may scroll smoothly
      window.scrollTo({ top: 300, behavior: "instant" });
    });

    // Measure the light-DOM factory on the same anchor before showing the
    // shadow tooltip. Both use viewport coordinates on the scrolled page.
    await page.evaluate(() => {
      const w = window as unknown as PopWin & { __unlayered: Tip };
      w.__unlayered = w.mtrl.createTooltip({
        target: w.__pop.root.getElementById("pt-save"), text: "Save the file", showOnHover: false, showOnFocus: false,
      });
      w.__unlayered.show(true);
    });
    await settle(page, { target: "body > .mtrl-tooltip" });
    const unlayered = (): Promise<{ rect: Record<"top" | "left" | "width" | "height", number>; style: Record<string, string>; classes: string }> =>
      page.evaluate(() => {
        const tip = (window as unknown as { __unlayered: Tip }).__unlayered;
        const { top, left, width, height } = tip.element.getBoundingClientRect();
        const style = getComputedStyle(tip.element);
        const result = {
          rect: { top, left, width, height },
          style: { background: style.backgroundColor, color: style.color, shadow: style.boxShadow, margin: style.marginTop, font: style.font, padding: style.padding },
          classes: [...tip.element.classList].sort().join(" "),
        };
        tip.destroy();
        return result;
      });

    const tipState = (): Promise<{ open: boolean; visible: boolean }> =>
      page.evaluate(() => {
        const tip = (window as unknown as PopWin).__pop.root.getElementById("pt-tip") as Host;
        const surface = tip.component?.element as HTMLElement;
        return { open: surface.matches(":popover-open"), visible: surface.className.includes("tooltip--visible") };
      });
    const centerOf = (id: string): Promise<{ x: number; y: number }> =>
      page.evaluate((id) => {
        const r = ((window as unknown as PopWin).__pop.root.getElementById(id) as HTMLElement).getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, id);

    // Hover shows it after the delay
    const expected = await unlayered();
    const save = await centerOf("pt-save");
    await page.mouse.move(save.x, save.y);
    await page.waitForFunction(() => {
      const tip = (window as unknown as PopWin).__pop.root.getElementById("pt-tip") as Host;
      const surface = tip.component?.element;
      return !!surface && surface.matches(":popover-open") && getComputedStyle(surface).opacity === "1";
    });
    const shown = await page.evaluate(() => {
      const { root } = (window as unknown as PopWin).__pop;
      const tip = root.getElementById("pt-tip") as Host;
      const surface = tip.component?.element as HTMLElement;
      const r = surface.getBoundingClientRect();
      const style = getComputedStyle(surface);
      const hit = (surface.getRootNode() as ShadowRoot).elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        inRoot: surface.getRootNode() === tip.shadowRoot,
        popoverOpen: surface.matches(":popover-open"),
        rect: { top: r.top, left: r.left, width: r.width, height: r.height },
        style: { background: style.backgroundColor, color: style.color, shadow: style.boxShadow, margin: style.marginTop, font: style.font, padding: style.padding },
        border: style.borderTopWidth,
        classes: [...surface.classList].sort().join(" "),
        aboveCover: !!hit && surface.contains(hit),
        scrolled: window.scrollY,
      };
    });
    assert.equal(shown.inRoot, true, "the tooltip's surface is in the element's shadow root");
    assert.equal(shown.popoverOpen, true, "the tooltip's surface is :popover-open");
    assert.equal(shown.scrolled, 300, "the page is scrolled");
    for (const key of ["top", "left", "width", "height"] as const) {
      assert.ok(Math.abs(shown.rect[key] - expected.rect[key]) <= 1, `tooltip ${key} ${shown.rect[key]} is the unlayered tooltip's ${expected.rect[key]}`);
    }
    assert.deepEqual(shown.style, expected.style, "the tooltip's own colours, font, padding and margin, as the factory's in light DOM");
    assert.equal(shown.border, "0px", "no popover border");
    assert.equal(shown.classes, expected.classes, "the factory's classes");
    assert.equal(shown.aboveCover, true, "the tooltip is above the z-index 9999 sibling");
    check("tooltip top layer in a shadow root: shown on hover in its element's root, styled, at the unlayered position with the page scrolled, above z-index 9999");

    // Leaving hides it after the 1.5 s delay, then the exit transition and the
    // top-layer removal. 1,800 ms is past 1,500 + 150.
    const outside = await centerOf("pt-outside");
    await page.mouse.move(outside.x, outside.y);
    await wait(1800);
    const left = await tipState();
    // Focus shows it, blur hides it
    await page.evaluate(() => ((window as unknown as PopWin).__pop.root.getElementById("pt-save") as HTMLElement).focus());
    await wait(450);
    const focused = await tipState();
    await page.evaluate(() => ((window as unknown as PopWin).__pop.root.getElementById("pt-outside") as HTMLElement).focus());
    await wait(400);
    const blurred = await tipState();
    // Escape hides it at once, focus staying on the target
    await page.evaluate(() => ((window as unknown as PopWin).__pop.root.getElementById("pt-save") as HTMLElement).focus());
    await wait(450);
    await page.keyboard.press("Escape");
    await wait(250);
    const escaped = await tipState();
    const stayed = await page.evaluate(() => (window as unknown as PopWin).__pop.root.activeElement?.id);
    const off = { open: false, visible: false };
    assert.deepEqual(
      { left, focused, blurred, escaped, stayed },
      { left: off, focused: { open: true, visible: true }, blurred: off, escaped: off, stayed: "pt-save" }
    );
    check("tooltip top layer in a shadow root: shown on focus, hidden on leave, blur and Escape, out of the top layer after");

    await checkDescription("#pt-save", "Save", "Save the file");
    check("tooltip: the target's accessible description is the tooltip text");

    // Attributes: text in place, for in place, variant recreates
    const tipChanges = await page.evaluate(async () => {
      const { root } = (window as unknown as PopWin).__pop;
      const tip = root.getElementById("pt-tip") as Host;
      const before = tip.component;
      tip.setAttribute("text", "Save to disk");
      const text = { same: tip.component === before, text: tip.component?.element.textContent };
      tip.setAttribute("for", "pt-share");
      const moved = {
        same: tip.component === before,
        share: root.getElementById("pt-share")?.getAttribute("aria-describedby"),
        save: root.getElementById("pt-save")?.getAttribute("aria-describedby"),
      };
      tip.setAttribute("variant", "plain");
      const variant = {
        recreated: tip.component !== before,
        plain: !!tip.component?.element.className.includes("tooltip--plain"),
        target: tip.target?.id,
      };
      const share = root.getElementById("pt-save") as HTMLElement;
      tip.target = share;
      return { text, moved, variant, property: tip.target?.id, save: share.getAttribute("aria-describedby") };
    });
    assert.deepEqual(tipChanges, {
      text: { same: true, text: "Save to disk" },
      moved: { same: true, share: "pt-tip", save: null },
      variant: { recreated: true, plain: true, target: "pt-share" },
      property: "pt-save",
      save: "pt-tip",
    });
    await checkDescription("#pt-save", "Save", "Save to disk");
    check("tooltip: text and for change in place, variant recreates, the target property wins, the description follows");

    // ------------------------------------------------ snackbar
    // The factory without a layer in light DOM, for its place and style
    await fresh(page, `<div id="ps"></div><dialog id="ps-modal" style="width: 100vw; height: 100vh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0">
      <button id="ps-save" type="button">Save</button>
      <div style="position: fixed; left: 0; right: 0; bottom: 0; height: 160px; z-index: 2147483647; background: rgb(255, 0, 0)"></div></dialog>`);
    const snackExpected = await page.evaluate(async () => {
      const w = window as unknown as PopWin;
      const snack = w.mtrl.createSnackbar({ message: "Archived", action: "Undo", duration: 0 });
      snack.show();
      await new Promise((r) => setTimeout(r, 500));
      const { top, left, width, height } = snack.element.getBoundingClientRect();
      const style = getComputedStyle(snack.element);
      const result = {
        rect: { top, left, width, height },
        style: { background: style.backgroundColor, color: style.color, shadow: style.boxShadow, radius: style.borderRadius, padding: style.padding, font: style.font },
        classes: [...snack.element.classList].sort().join(" "),
      };
      snack.destroy();
      return result;
    });
    await wait(300);

    await page.evaluate(() => {
      const host = document.getElementById("ps") as HTMLElement;
      const root = host.attachShadow({ mode: "open" });
      root.innerHTML = `<m-snackbar id="ps-bar" action="Undo" duration="0">Archived</m-snackbar>`;
      const w = window as unknown as PopWin;
      w.__pop = { root, events: [] };
      const bar = root.getElementById("ps-bar") as HTMLElement;
      for (const type of ["open", "action", "close"]) {
        bar.addEventListener(type, (event) => {
          const reason = (event as CustomEvent<{ reason?: string } | null>).detail?.reason;
          w.__pop.events.push(reason ? `${type}:${reason}` : type);
        });
      }
      // Save, inside the modal dialog, shows the snackbar
      (document.getElementById("ps-save") as HTMLElement).addEventListener("click", () => void (bar as Host).show());
    });
    const snackState = (): Promise<{ open: boolean; home: boolean; events: string[] }> =>
      page.evaluate(() => {
        const { root, events } = (window as unknown as PopWin).__pop;
        const bar = root.getElementById("ps-bar") as Host;
        const surface = bar.component?.element as HTMLElement;
        return { open: surface.matches(":popover-open"), home: surface.getRootNode() === bar.shadowRoot, events: [...events] };
      });

    // Shown on its own: in its root, where the factory puts it, styled
    await page.evaluate(() => void ((window as unknown as PopWin).__pop.root.getElementById("ps-bar") as Host).show());
    await wait(500);
    const alone = await page.evaluate(() => {
      const bar = (window as unknown as PopWin).__pop.root.getElementById("ps-bar") as Host;
      const surface = bar.component?.element as HTMLElement;
      const { top, left, width, height } = surface.getBoundingClientRect();
      const style = getComputedStyle(surface);
      return {
        inRoot: surface.getRootNode() === bar.shadowRoot,
        popoverOpen: surface.matches(":popover-open"),
        rect: { top, left, width, height },
        style: { background: style.backgroundColor, color: style.color, shadow: style.boxShadow, radius: style.borderRadius, padding: style.padding, font: style.font },
        classes: [...surface.classList].sort().join(" "),
      };
    });
    assert.deepEqual({ inRoot: alone.inRoot, popoverOpen: alone.popoverOpen }, { inRoot: true, popoverOpen: true });
    for (const key of ["top", "left", "width", "height"] as const) {
      assert.ok(Math.abs(alone.rect[key] - snackExpected.rect[key]) <= 1, `snackbar ${key} ${alone.rect[key]} is the unlayered snackbar's ${snackExpected.rect[key]}`);
    }
    assert.deepEqual(alone.style, snackExpected.style, "the snackbar's own colours, elevation, shape and font, as the factory's in light DOM");
    assert.equal(alone.classes, snackExpected.classes, "the factory's classes");
    await page.evaluate(() => void ((window as unknown as PopWin).__pop.root.getElementById("ps-bar") as Host & { hide: () => unknown }).hide());
    await wait(500);
    assert.deepEqual(await snackState(), { open: false, home: true, events: ["open", "close:api"] });
    check("snackbar top layer in a shadow root: shown in its element's root at the unlayered place, styled as the factory in light DOM");

    // Activate Save by keyboard so it is the focus restoration target when
    // the snackbar opens inside the modal and takes the action.
    await page.evaluate(() => {
      (window as unknown as PopWin).__pop.events.length = 0;
      (document.getElementById("ps-modal") as HTMLDialogElement).showModal();
    });
    await page.locator("#ps-save").press("Enter");
    await wait(500);
    const overModal = await page.evaluate(() => {
      const bar = (window as unknown as PopWin).__pop.root.getElementById("ps-bar") as Host;
      const surface = bar.component?.element as HTMLElement;
      const action = surface.querySelector("button") as HTMLElement;
      const r = action.getBoundingClientRect();
      const hit = (surface.getRootNode() as ShadowRoot).elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const style = getComputedStyle(surface);
      return {
        popoverOpen: surface.matches(":popover-open"),
        above: !!hit && action.contains(hit),
        inModal: (document.getElementById("ps-modal") as HTMLElement).contains((surface.getRootNode() as ShadowRoot).host),
        styled: style.backgroundColor,
      };
    });
    assert.deepEqual(overModal, { popoverOpen: true, above: true, inModal: true, styled: snackExpected.style.background });
    check("snackbar top layer: above an open modal dialog and a z-index sibling in it, inside it and styled");

    // The action by keyboard: `action` once, `close` once, focus back on Save
    await page.getByRole("button", { name: "Undo", exact: true }).focus();
    await page.keyboard.press("Enter");
    await wait(600);
    const acted = await snackState();
    const focus = await page.evaluate(() => document.activeElement?.id);
    assert.deepEqual({ ...acted, focus }, { open: false, home: true, events: ["open", "action", "close:action"], focus: "ps-save" });
    await page.evaluate(() => (document.getElementById("ps-modal") as HTMLDialogElement).close());
    check("snackbar: its action dispatches action once and closes once, focus returns, and it goes back to its root");

    // F8 moves focus to an actionable snackbar's action inside the shadow
    // root, and dispatches the focus event; focus-shortcut="false" turns the
    // shortcut off, and the element reopens without it.
    await page.evaluate(() => {
      const { root, events } = (window as unknown as PopWin).__pop;
      events.length = 0;
      (document.getElementById("ps-save") as HTMLElement).focus();
      const bar = root.getElementById("ps-bar") as Host & { __focus: number };
      bar.__focus = 0;
      // The element's re-dispatch is a CustomEvent; the host also receives
      // the browser's own retargeted focus event, which this count ignores.
      bar.addEventListener("focus", (event) => {
        if (event instanceof CustomEvent) bar.__focus++;
      });
      bar.show();
    });
    await wait(500);
    await page.keyboard.press("F8");
    await wait(100);
    const shortcut = await page.evaluate(() => {
      const { root, events } = (window as unknown as PopWin).__pop;
      const bar = root.getElementById("ps-bar") as Host & { __focus: number };
      const action = bar.component?.element.querySelector('[class*="snackbar__action"]') as HTMLElement;
      let deep = document.activeElement as Element | null;
      while (deep?.shadowRoot?.activeElement) deep = deep.shadowRoot.activeElement;
      return { stamped: action.getAttribute("aria-keyshortcuts"), focused: deep === action, focusEvent: bar.__focus, events: [...events] };
    });
    assert.deepEqual(shortcut, { stamped: "F8", focused: true, focusEvent: 1, events: ["open"] });

    await page.evaluate(() => {
      const bar = (window as unknown as PopWin).__pop.root.getElementById("ps-bar") as Host;
      bar.setAttribute("focus-shortcut", "false");
    });
    await wait(100);
    await page.evaluate(() => (document.getElementById("ps-save") as HTMLElement).focus());
    await page.keyboard.press("F8");
    await wait(100);
    const noShortcut = await page.evaluate(() => {
      const bar = (window as unknown as PopWin).__pop.root.getElementById("ps-bar") as Host;
      const action = bar.component?.element.querySelector('[class*="snackbar__action"]') as HTMLElement;
      let deep = document.activeElement as Element | null;
      while (deep?.shadowRoot?.activeElement) deep = deep.shadowRoot.activeElement;
      return { stamped: action.getAttribute("aria-keyshortcuts"), focused: deep === action, open: bar.component?.element.matches(":popover-open") };
    });
    assert.deepEqual(noShortcut, { stamped: null, focused: false, open: true });
    await page.evaluate(() => {
      const bar = (window as unknown as PopWin).__pop.root.getElementById("ps-bar") as Host & { hide: () => void };
      bar.removeAttribute("focus-shortcut");
      bar.hide();
    });
    await wait(500);
    check("snackbar: F8 moves focus to the action in the shadow root and dispatches focus; focus-shortcut=false turns it off");

    // duration in place: it hides on its own after it
    await page.evaluate(() => {
      const { root, events } = (window as unknown as PopWin).__pop;
      events.length = 0;
      const bar = root.getElementById("ps-bar") as Host;
      bar.setAttribute("duration", "600");
      bar.show();
    });
    await wait(400);
    const during = (await snackState()).open;
    await wait(800);
    assert.deepEqual({ during, after: await snackState() }, { during: true, after: { open: false, home: true, events: ["open", "close:timeout"] } });
    check("snackbar: it hides after its duration, closing once");

    // message in place, action recreates
    const snackChanges = await page.evaluate(() => {
      const bar = (window as unknown as PopWin).__pop.root.getElementById("ps-bar") as Host;
      const before = bar.component;
      bar.textContent = "Moved";
      return new Promise((resolve) =>
        queueMicrotask(() => {
          const text = { same: bar.component === before, text: bar.component?.element.querySelector('[class*="snackbar__text"]')?.textContent };
          bar.setAttribute("message", "Deleted");
          const message = { same: bar.component === before, text: bar.component?.element.querySelector('[class*="snackbar__text"]')?.textContent };
          bar.setAttribute("action", "Restore");
          const action = { recreated: bar.component !== before, label: bar.component?.element.querySelector("button")?.textContent?.trim() };
          resolve({ text, message, action });
        })
      );
    });
    assert.deepEqual(snackChanges, {
      text: { same: true, text: "Moved" },
      message: { same: true, text: "Deleted" },
      action: { recreated: true, label: "Restore" },
    });
    check("snackbar: its text and message change in place, action recreates");

    // A snackbar shown behind another is queued, not open. Its state
    // turns visible and `open` is dispatched together, at its turn.
    const queued = await page.evaluate(async () => {
      type Bar = HTMLElement & { open: boolean; show: () => void; hide: () => void; component: { state: string } };
      const make = (text: string): Bar => {
        const bar = document.createElement("m-snackbar") as Bar;
        bar.setAttribute("duration", "0");
        bar.textContent = text;
        document.body.append(bar);
        return bar;
      };
      const first = make("First");
      const second = make("Second");
      const seen: string[] = [];
      second.addEventListener("open", () => seen.push(`open ${second.component.state} ${second.open}`));
      first.show();
      second.show();
      const waiting = { first: first.open, state: second.component.state, open: second.open, events: seen.length };
      first.hide();
      await new Promise((resolve) => setTimeout(resolve, 900));
      const turn = { state: second.component.state, open: second.open, seen: [...seen] };
      second.hide();
      first.remove();
      second.remove();
      return { waiting, turn };
    });
    assert.deepEqual(queued, {
      waiting: { first: true, state: "queued", open: false, events: 0 },
      turn: { state: "visible", open: true, seen: ["open visible true"] },
    });
    check("snackbar: one shown behind another is queued; visible and open come together at its turn");

    // The modals move while the snackbar shows. They are plain dialogs in
    // another element's open shadow root, as <m-dialog> renders one: the
    // snackbar is not their descendant, so it finds them by focus.
    await fresh(page, `<div id="ps"></div><div id="ps-other"></div><button id="ps-page" type="button">Page</button>`);
    await page.evaluate(() => {
      const w = window as unknown as PopWin & { __modals: Record<string, HTMLDialogElement> };
      const root = (document.getElementById("ps") as HTMLElement).attachShadow({ mode: "open" });
      root.innerHTML = `<m-snackbar id="ps-bar" action="Undo" duration="0">Archived</m-snackbar>`;
      const other = (document.getElementById("ps-other") as HTMLElement).attachShadow({ mode: "open" });
      const full = "width: 100vw; height: 100vh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0";
      other.innerHTML = `<dialog id="outer" style="${full}"><button type="button">Outer</button>
          <dialog id="inner" style="${full}"><button type="button">Inner</button></dialog></dialog>`;
      w.__modals = { outer: other.getElementById("outer") as HTMLDialogElement, inner: other.getElementById("inner") as HTMLDialogElement };
      w.__pop = { root, events: [] };
      const bar = root.getElementById("ps-bar") as HTMLElement;
      for (const type of ["open", "action", "close"]) {
        bar.addEventListener(type, (event) => {
          const reason = (event as CustomEvent<{ reason?: string } | null>).detail?.reason;
          w.__pop.events.push(reason ? `${type}:${reason}` : type);
        });
      }
    });
    const modals = (fn: "outer" | "inner" | "closeOuter" | "closeInner"): Promise<void> =>
      page.evaluate((fn) => {
        const { outer, inner } = (window as unknown as { __modals: Record<string, HTMLDialogElement> }).__modals;
        ({
          outer: () => outer.showModal(),
          inner: () => inner.showModal(),
          closeOuter: () => outer.close(),
          closeInner: () => inner.close(),
        })[fn]();
      }, fn);
    /** Where the surface is, whether it is on top at its action, and whether its live region is exposed */
    const where = async (): Promise<{ open: boolean; place: string; above: boolean; live: boolean; events: string[] }> => {
      const state = await page.evaluate(() => {
        const { root, events } = (window as unknown as PopWin).__pop;
        const bar = root.getElementById("ps-bar") as Host;
        const surface = bar.component?.element as HTMLElement;
        const action = surface.querySelector("button") as HTMLElement;
        const r = action.getBoundingClientRect();
        const hit = (surface.getRootNode() as ShadowRoot).elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        let place = "home";
        for (let node: Node | null = surface; node; node = node.parentNode ?? (node as ShadowRoot).host ?? null) {
          if (node instanceof HTMLDialogElement) {
            place = node.id;
            break;
          }
        }
        return { open: surface.matches(":popover-open"), place, above: !!hit && action.contains(hit), events: [...events] };
      });
      // A closed one's node may linger in the tree.
      if (!state.open) return { ...state, live: false };
      if (!client) return { ...state, live: await page.getByRole("status").count() > 0 };
      const { nodes } = (await client.send("Accessibility.getFullAXTree")) as {
        nodes: Array<{ role?: { value: string }; ignored?: boolean }>;
      };
      return { ...state, live: nodes.some((n) => n.role?.value === "status" && !n.ignored) };
    };

    // 1. The modal it opened in closes: it goes home, still open and on top,
    // and its duration runs on from the start, closing once
    await modals("outer");
    await page.evaluate(() => {
      const bar = (window as unknown as PopWin).__pop.root.getElementById("ps-bar") as Host;
      bar.setAttribute("duration", "1500");
      bar.show();
    });
    await wait(400);
    const inModal = await where();
    await modals("closeOuter");
    await wait(200);
    const backHome = await where();
    await wait(600);
    const stillOpen = (await where()).open;
    await wait(800);
    assert.deepEqual(
      { inModal, backHome, stillOpen, after: await where() },
      {
        inModal: { open: true, place: "outer", above: true, live: true, events: ["open"] },
        backHome: { open: true, place: "home", above: true, live: true, events: ["open"] },
        stillOpen: true,
        after: { open: false, place: "home", above: false, live: false, events: ["open", "close:timeout"] },
      }
    );
    check("snackbar: the modal it is in closing sends it home, still on top, its timer running on, closing once");

    // 2. A modal opens while it shows: it moves in, clickable, its live region
    // still exposed (not announced again: its text has not changed)
    await page.evaluate(() => {
      const { root, events } = (window as unknown as PopWin).__pop;
      events.length = 0;
      const bar = root.getElementById("ps-bar") as Host;
      bar.setAttribute("duration", "0");
      bar.show();
    });
    await wait(400);
    const before = await where();
    await modals("outer");
    await wait(100);
    const opened = await where();
    assert.deepEqual(
      { before, opened },
      {
        before: { open: true, place: "home", above: true, live: true, events: ["open"] },
        opened: { open: true, place: "outer", above: true, live: true, events: ["open"] },
      }
    );
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await wait(600);
    const undone = await where();
    await modals("closeOuter");
    assert.deepEqual(undone, { open: false, place: "home", above: false, live: false, events: ["open", "action", "close:action"] });
    check("snackbar: a modal opening while it shows takes it in, clickable, its live region exposed, the action once");

    // 3. Nested modals: the topmost wins, and closing it hands the snackbar
    // to the one below
    await page.evaluate(() => void ((window as unknown as PopWin).__pop.events.length = 0));
    await modals("outer");
    await modals("inner");
    await page.evaluate(() => void ((window as unknown as PopWin).__pop.root.getElementById("ps-bar") as Host).show());
    await wait(400);
    const top = await where();
    await modals("closeInner");
    await wait(100);
    const below = await where();
    await modals("closeOuter");
    await wait(100);
    const out = await where();
    await page.evaluate(() => void ((window as unknown as PopWin).__pop.root.getElementById("ps-bar") as Host & { hide: () => unknown }).hide());
    await wait(600);
    assert.deepEqual(
      { top, below, out, events: (await where()).events },
      {
        top: { open: true, place: "inner", above: true, live: true, events: ["open"] },
        below: { open: true, place: "outer", above: true, live: true, events: ["open"] },
        out: { open: true, place: "home", above: true, live: true, events: ["open"] },
        events: ["open", "close:api"],
      }
    );
    check("snackbar: of nested modals the topmost takes it, then the one below, then home");
  }

  // ---------------------------------------------------------------- modal surfaces in the top layer
  // <m-dialog>, the modal sheets, the modal drawer and the modal rail are a
  // native <dialog> in their shadow root, shown with showModal() (the
  // factories' layer: "top"). Each is checked inside another shadow root that
  // holds its opener, with a button on the page outside it: :modal and
  // styled, the page inert (#249: a drawer in a shadow root made only its own
  // root inert), Tab kept inside, Escape and a backdrop click closing once,
  // focus back on the opener, slotted content in its region, and the same
  // surface and scrim as the factory's without a layer.
  {
    type Host = HTMLElement & { component: { on: (event: string, handler: () => void) => unknown } | null };
    type ModalWin = Win & {
      __modal: { closes: number; outside: number };
      mtrl: Record<string, (config: object) => { element: HTMLElement; open?: () => unknown; expand?: () => unknown; destroy: () => void }>;
    };
    interface ModalCase {
      name: string;
      markup: string;
      /** How the opener opens it: a method, or the attribute it reflects. */
      opens: "show" | "open" | "expanded";
      /** The painted surface, in the element's shadow root and in the factory's element. */
      surface: string;
      /** Slot name ("" for the default) to the region class it must sit in. */
      regions: Record<string, string>;
      factory: string;
      config: object;
      /** The factory's scrim without a layer, which the ::backdrop must match. */
      scrim: string;
      /** A backdrop point: beside the surface, off the outside button. */
      beside: { x: number; y: number };
    }
    const ITEMS = [{ id: "a", label: "Inbox", icon: ICON }, { id: "b", label: "Sent", icon: ICON }];
    const cases: ModalCase[] = [
      {
        name: "dialog",
        markup: `<m-dialog id="m"><span slot="headline">Discard draft?</span>Your changes will be lost.
          <m-button slot="actions" variant="text">Keep</m-button><m-button slot="actions" variant="text">Discard</m-button></m-dialog>`,
        opens: "show",
        surface: '[class~="mtrl-dialog"]',
        regions: { headline: "dialog__header-title", "": "dialog__content", actions: "dialog__footer" },
        factory: "createDialog",
        config: { title: "Discard draft?", content: "Your changes will be lost.", buttons: [{ text: "Keep" }, { text: "Discard" }] },
        scrim: '[class~="mtrl-dialog__overlay"]',
        beside: { x: 30, y: 650 },
      },
      {
        name: "bottom sheet",
        markup: `<m-bottom-sheet id="m" modal><span slot="headline">Share</span><button type="button">Copy link</button><button type="button">Email</button></m-bottom-sheet>`,
        opens: "show",
        surface: '[class~="mtrl-bottom-sheet__container"]',
        regions: { headline: "bottom-sheet__title", "": "bottom-sheet__content" },
        factory: "createBottomSheet",
        config: { title: "Share", content: '<button type="button">Copy link</button><button type="button">Email</button>' },
        scrim: '[class~="mtrl-bottom-sheet__scrim"]',
        beside: { x: 30, y: 100 },
      },
      {
        name: "side sheet",
        markup: `<m-side-sheet id="m" modal><span slot="headline">Filters</span><button type="button">Recent</button><button type="button">Starred</button></m-side-sheet>`,
        opens: "show",
        surface: '[class~="mtrl-side-sheet__container"]',
        regions: { headline: "side-sheet__title", "": "side-sheet__content" },
        factory: "createSideSheet",
        config: { title: "Filters", content: '<button type="button">Recent</button><button type="button">Starred</button>' },
        scrim: '[class~="mtrl-side-sheet__scrim"]',
        beside: { x: 30, y: 650 },
      },
      {
        name: "drawer",
        markup: `<m-drawer id="m" modal aria-label="Mail"><m-drawer-item value="a">Inbox</m-drawer-item>
          <m-drawer-item value="b">Sent</m-drawer-item></m-drawer>`,
        opens: "open",
        surface: '[class~="mtrl-drawer__sheet"]',
        regions: {},
        factory: "createDrawer",
        config: { variant: "modal", ariaLabel: "Mail", items: [{ id: "a", label: "Inbox" }, { id: "b", label: "Sent" }] },
        scrim: '[class~="mtrl-drawer__scrim"]',
        beside: { x: 870, y: 650 },
      },
      {
        name: "navigation rail",
        markup: `<m-navigation-rail id="m" layout="modal" aria-label="Main">
          <m-navigation-rail-item value="a" icon='${ICON}'>Inbox</m-navigation-rail-item>
          <m-navigation-rail-item value="b" icon='${ICON}'>Sent</m-navigation-rail-item></m-navigation-rail>`,
        opens: "expanded",
        surface: '[class~="mtrl-navigation-rail"]',
        regions: {},
        factory: "createNavigationRail",
        config: { layout: "modal", ariaLabel: "Main", items: ITEMS },
        // The factory's modal rail is a <dialog> already: its own ::backdrop
        scrim: "::backdrop",
        beside: { x: 870, y: 650 },
      },
    ];
    const wait = (ms: number): Promise<unknown> => page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), ms);

    const stage = async (item: ModalCase): Promise<void> => {
      await fresh(page, `<button id="outside" type="button" style="position:fixed;top:8px;left:400px">Outside</button>
        <div id="wrap"></div><section id="factory"></section>`);
      await page.evaluate(({ markup, opens }) => {
        const w = window as unknown as ModalWin;
        w.__modal = { closes: 0, outside: 0 };
        document.getElementById("outside")?.addEventListener("click", () => void w.__modal.outside++);
        const root = (document.getElementById("wrap") as HTMLElement).attachShadow({ mode: "open" });
        root.innerHTML = `<button id="opener" type="button">Open</button>${markup}`;
        const host = root.getElementById("m") as Host & Record<string, () => unknown>;
        (root.getElementById("opener") as HTMLElement).addEventListener("click", () => {
          if (opens === "show") host.show();
          else host.setAttribute(opens, "");
        });
        if (host.localName === "m-navigation-rail") host.component?.on("collapse", () => void w.__modal.closes++);
        else host.addEventListener("close", () => void w.__modal.closes++);
      }, { markup: item.markup, opens: item.opens });
      await page.waitForFunction(() => {
        const host = document.getElementById("wrap")?.shadowRoot?.getElementById("m") as Host | null;
        return !!host?.component;
      });
    };
    const openIt = async (): Promise<void> => {
      await page.locator("#wrap").getByRole("button", { name: "Open", exact: true }).press("Enter");
      await wait(700);
    };
    /** The inner <dialog>, whether it is open and modal, and the host's reflected state. */
    const state = (opens: string): Promise<{ modal: boolean; open: boolean; reflected: boolean; closes: number; outside: number }> =>
      page.evaluate((opens) => {
        const host = document.getElementById("wrap")?.shadowRoot?.getElementById("m") as Host;
        const dialog = host.shadowRoot?.querySelector("dialog") as HTMLDialogElement;
        const { closes, outside } = (window as unknown as ModalWin).__modal;
        return {
          modal: dialog.matches(":modal"),
          open: dialog.open,
          reflected: host.hasAttribute(opens === "expanded" ? "expanded" : "open"),
          closes,
          outside,
        };
      }, opens);
    /** Where focus is, and whether it is inside the element (its light DOM or its shadow root). */
    const focus = (): Promise<{ inside: boolean; opener: boolean; label: string }> =>
      page.evaluate(() => {
        const host = document.getElementById("wrap")?.shadowRoot?.getElementById("m") as HTMLElement;
        let active = document.activeElement;
        while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
        let node: Node | null = active;
        while (node && node !== host) node = node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentNode;
        return {
          inside: node === host,
          opener: active?.id === "opener",
          // A button in a shadow root takes its text from its host's slot
          label: (active?.textContent?.trim() || ((active?.getRootNode() as ShadowRoot).host?.textContent ?? "")).trim(),
        };
      });

    for (const item of cases) {
      await stage(item);
      await openIt();
      // The page outside is inert: it takes no focus, and a click on it lands
      // on the backdrop (checked with the backdrop click below).
      // Checked first: without showModal() this is what fails
      // Focus is not taken at all, not taken and pulled back: the modal
      // drawer's own focus handler would pull it back without the platform.
      const outsideFocus = await page.evaluate(() => {
        const outside = document.getElementById("outside") as HTMLElement;
        let focused = 0;
        outside.addEventListener("focus", () => void focused++);
        outside.focus();
        return { focused, active: document.activeElement === outside };
      });
      assert.deepEqual(outsideFocus, { focused: 0, active: false }, `${item.name}: a button on the page outside cannot be focused`);
      const opened = await state(item.opens);
      const styled = await page.evaluate((selector) => {
        const host = document.getElementById("wrap")?.shadowRoot?.getElementById("m") as HTMLElement;
        const root = host.shadowRoot as ShadowRoot;
        const dialog = root.querySelector("dialog") as HTMLDialogElement;
        const surface = (dialog.matches(selector) ? dialog : dialog.querySelector(selector)) as HTMLElement;
        const box = surface.getBoundingClientRect();
        return {
          painted: getComputedStyle(surface).backgroundColor !== "rgba(0, 0, 0, 0)" && box.width > 0 && box.height > 0,
          inShadow: dialog.getRootNode() === root,
        };
      }, item.surface);
      assert.deepEqual(
        { ...opened, ...styled },
        { modal: true, open: true, reflected: true, closes: 0, outside: 0, painted: true, inShadow: true },
        `${item.name}: open`
      );
      check(`${item.name} in the top layer: a :modal <dialog> in its shadow root, painted, its state reflected`);

      const stops: Array<{ inside: boolean; label: string }> = [];
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press(i % 3 === 2 ? `Shift+${tabKey}` : tabKey);
        stops.push(await focus());
      }
      assert.ok(
        stops.every((stop) => stop.inside) && new Set(stops.map((stop) => stop.label)).size >= 2,
        `${item.name}: Tab moves between its stops and stays inside ${JSON.stringify(stops)}`
      );
      check(`${item.name} in the top layer: the page outside takes no focus, and Tab stays inside`);

      await page.keyboard.press("Escape");
      await wait(400);
      const escaped = await state(item.opens);
      const back = await focus();
      assert.deepEqual(
        { ...escaped, opener: back.opener },
        { modal: false, open: false, reflected: false, closes: 1, outside: 0, opener: true },
        `${item.name}: Escape`
      );
      check(`${item.name} in the top layer: Escape closes it once and focus returns to the opener in the shadow root`);

      await openIt();
      const outside = await page.evaluate(() => {
        const box = (document.getElementById("outside") as HTMLElement).getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      });
      await page.mouse.click(outside.x, outside.y);
      await wait(400);
      const clicked = await state(item.opens);
      assert.deepEqual(
        { outside: clicked.outside, closes: clicked.closes, open: clicked.open, opener: (await focus()).opener },
        { outside: 0, closes: 2, open: false, opener: true },
        `${item.name}: a click on the outside button`
      );
      await openIt();
      await page.mouse.click(item.beside.x, item.beside.y);
      await wait(400);
      const beside = await state(item.opens);
      assert.deepEqual({ closes: beside.closes, open: beside.open }, { closes: 3, open: false }, `${item.name}: backdrop click`);
      check(`${item.name} in the top layer: a click on the page's button reaches the backdrop, not the button, and closes it once, as the factory's scrim does`);

      if (Object.keys(item.regions).length) {
        const regions = await page.evaluate((regions) => {
          const host = document.getElementById("wrap")?.shadowRoot?.getElementById("m") as HTMLElement;
          const root = host.shadowRoot as ShadowRoot;
          const result: Record<string, boolean> = {};
          for (const [name, region] of Object.entries(regions)) {
            const slot = root.querySelector(name ? `slot[name="${name}"]` : "slot:not([name])") as HTMLSlotElement;
            result[name] = !!slot.closest(`[class~="mtrl-${region}"]`) && slot.assignedNodes().some((n) => (n.textContent ?? "").trim() !== "");
          }
          return result;
        }, item.regions);
        assert.deepEqual(regions, Object.fromEntries(Object.keys(item.regions).map((name) => [name, true])), `${item.name}: regions`);
        check(`${item.name} in the top layer: slotted content renders in its regions`);
      }

      // Factory parity: the same surface and scrim as the factory's own
      // without a layer, in light DOM with the global stylesheet.
      await openIt();
      const measure = (): Promise<Record<string, string | number>> =>
        page.evaluate((selector) => {
          const host = document.getElementById("wrap")?.shadowRoot?.getElementById("m") as HTMLElement;
          const dialog = host.shadowRoot?.querySelector("dialog") as HTMLDialogElement;
          const surface = (dialog.matches(selector) ? dialog : dialog.querySelector(selector)) as HTMLElement;
          const box = surface.getBoundingClientRect();
          const style = getComputedStyle(surface);
          const backdrop = getComputedStyle(dialog, "::backdrop");
          return {
            width: Math.round(box.width),
            height: Math.round(box.height),
            left: Math.round(box.left),
            top: Math.round(box.top),
            radius: style.borderRadius,
            background: style.backgroundColor,
            scrim: backdrop.backgroundColor,
            scrimOpacity: backdrop.opacity,
          };
        }, item.surface);
      const layered = await measure();
      const factory = await page.evaluate(({ name, config, surface, scrim }) => {
        const w = window as unknown as ModalWin;
        const component = w.mtrl[name](config);
        if (!component.element.isConnected) (document.getElementById("factory") as HTMLElement).append(component.element);
        (component.open ?? component.expand)?.call(component);
        return new Promise<Record<string, string | number>>((resolve) =>
          setTimeout(() => {
            const root = component.element;
            const surfaceElement = (root.matches(surface) ? root : root.querySelector(surface)) as HTMLElement;
            const box = surfaceElement.getBoundingClientRect();
            const style = getComputedStyle(surfaceElement);
            const scrimStyle = scrim === "::backdrop"
              ? getComputedStyle(root, "::backdrop")
              : getComputedStyle((root.closest(scrim) ?? root.querySelector(scrim)) as HTMLElement);
            const result = {
              width: Math.round(box.width),
              height: Math.round(box.height),
              left: Math.round(box.left),
              top: Math.round(box.top),
              radius: style.borderRadius,
              background: style.backgroundColor,
              scrim: scrimStyle.backgroundColor,
              scrimOpacity: scrimStyle.opacity,
            };
            component.destroy();
            resolve(result);
          }, 700)
        );
      }, { name: item.factory, config: item.config, surface: item.surface, scrim: item.scrim });
      // Within a pixel: slotted text lays out its line box a rounding apart
      const near = (a: Record<string, string | number>): Record<string, string | number> =>
        Object.fromEntries(Object.entries(a).map(([k, v]) => [k, typeof v === "number" && Math.abs(v - (factory[k] as number)) <= 1 ? factory[k] : v]));
      assert.deepEqual(near(layered), factory, `${item.name}: the same surface and scrim as the factory's`);
      check(`${item.name} in the top layer: the factory's size, place, corners and colours, and its scrim colour on ::backdrop`);
      await page.keyboard.press("Escape");
    }

    // <m-dialog>: the headline attribute names it without a slotted headline,
    // aria-label in place of one, and a refused cancel keeps it open.
    await fresh(page, `<m-dialog id="named" headline="Delete file?">It goes for good.</m-dialog>`);
    await page.evaluate(() => {
      const host = document.getElementById("named") as HTMLElement & { show: () => unknown };
      host.addEventListener("cancel", (event) => event.preventDefault(), { once: true });
      host.show();
    });
    await wait(600);
    const named = await page.getByRole("alertdialog", { name: "Delete file?" }).count();
    await page.keyboard.press("Escape");
    await wait(100);
    const refused = await page.evaluate(() => document.getElementById("named")?.hasAttribute("open"));
    await page.keyboard.press("Escape");
    await wait(100);
    const closed = await page.evaluate(() => !document.getElementById("named")?.hasAttribute("open"));
    await page.evaluate(() => {
      const host = document.getElementById("named") as HTMLElement;
      host.setAttribute("aria-label", "Confirm");
      host.setAttribute("open", "");
    });
    await wait(600);
    const labelled = await page.getByRole("alertdialog", { name: "Confirm" }).count();
    await page.evaluate(() => document.getElementById("named")?.removeAttribute("open"));
    await wait(100);
    assert.deepEqual({ named, refused, closed, labelled }, { named: 1, refused: true, closed: true, labelled: 1 });
    check("dialog element: the headline attribute or aria-label names it; a refused cancel keeps it open");

    // <m-dialog>'s action buttons (here from the global defaults) and
    // its dividers are mtrl buttons and dividers drawn in its shadow root. Their
    // sheets used to be missing there, so the buttons rendered unstyled: 70
    // computed properties apart from the same button in the page.
    const nested = await page.evaluate(async () => {
      const w = window as unknown as { mtrl: Record<string, (...args: unknown[]) => { element: HTMLElement; destroy?: () => void }> & {
        setComponentDefaults: (name: string, config: object) => void; clearGlobalDefaults: () => void;
      } };
      w.mtrl.setComponentDefaults("dialog", { buttons: [{ text: "Save", variant: "text" }] });
      const host = document.getElementById("host") as HTMLElement;
      host.innerHTML = '<m-dialog id="nested" open divider headline="Title">Content<button slot="actions">Continue</button></m-dialog>';
      await new Promise((r) => setTimeout(r, 400));
      const root = (document.getElementById("nested") as HTMLElement).shadowRoot as ShadowRoot;
      const props = ["border-radius", "height", "padding-left", "padding-right", "font-size", "font-weight", "color", "background-color", "cursor", "display"];
      const read = (el: Element) => Object.fromEntries(props.map((p) => [p, getComputedStyle(el).getPropertyValue(p)]));
      const inDialog = root.querySelector(".mtrl-button") as HTMLElement;
      const divider = root.querySelector(".mtrl-divider") as HTMLElement;
      // The same parts in the page, under the global stylesheet
      const button = w.mtrl.createButton({ text: "Save", variant: "text" });
      const line = w.mtrl.createDivider();
      const page = document.createElement("div");
      const outlineProbe = document.createElement("span");
      outlineProbe.style.color = "var(--mtrl-sys-color-outline)";
      const outlineVariantProbe = document.createElement("span");
      outlineVariantProbe.style.color = "var(--mtrl-sys-color-outline-variant)";
      page.append(button.element, line.element, outlineProbe, outlineVariantProbe);
      document.body.append(page);
      const dividerProps = ["height", "background-color", "border-top-width", "border-top-style"];
      const readLine = (el: Element) => Object.fromEntries(dividerProps.map((p) => [p, getComputedStyle(el).getPropertyValue(p)]));
      const result = {
        button: { inDialog: read(inDialog), inPage: read(button.element) },
        divider: {
          inDialog: readLine(divider),
          inPage: readLine(line.element),
          outline: getComputedStyle(outlineProbe).color,
          outlineVariant: getComputedStyle(outlineVariantProbe).color,
        },
      };
      const dialog = root.querySelector<HTMLElement>(".mtrl-dialog")!;
      dialog.style.zoom = "0.7";
      const header = root.querySelector(".mtrl-dialog__header-divider")!;
      const zoomedHeight = [header, divider].map(line => line.getBoundingClientRect().height);
      page.remove();
      w.mtrl.clearGlobalDefaults();
      host.innerHTML = "";
      return { ...result, zoomedHeight };
    });
    assert.deepEqual(nested.button.inDialog, nested.button.inPage, "the dialog's button is styled as a button in the page");
    assert.deepEqual(
      nested.divider.inDialog,
      {
        "height": nested.divider.inPage.height,
        "background-color": nested.divider.outline,
        "border-top-width": "1px",
        "border-top-style": "solid",
      },
      "the basic dialog's divider keeps the page divider geometry and paints outline",
    );
    assert.equal(nested.divider.inPage["background-color"], nested.divider.outlineVariant, "the page divider paints outline-variant");
    const [headerHeight, footerHeight] = nested.zoomedHeight;
    assert(headerHeight! > 0, "the dialog's header divider is visible");
    assert(
      Math.abs(footerHeight! - headerHeight!) <= 0.01,
      `the slotted footer divider shares the header divider's fractional height (${footerHeight} vs ${headerHeight})`,
    );
    check("dialog element: its buttons and dividers carry their own sheets in its shadow root");

    // A snackbar shown while a modal is open goes into the topmost <dialog>, in a
    // display:contents wrapper: its action is a Tab stop, its fixed box is placed
    // against the viewport, the slots keep their regions, and closes still come once.
    for (const tag of ["m-dialog", "m-bottom-sheet", "m-side-sheet"]) {
      await fresh(page, `<${tag} id="guest" modal headline="Host"><button type="button">Own</button></${tag}>`);
      await page.evaluate(() => {
        const w = window as unknown as ModalWin;
        w.__modal = { closes: 0, outside: 0 };
        const host = document.getElementById("guest") as HTMLElement & { show: () => unknown };
        host.addEventListener("close", () => void w.__modal.closes++);
        host.show();
      });
      await wait(600);
      const guest = await page.evaluate(() => {
        const dialog = document.getElementById("guest")?.shadowRoot?.querySelector("dialog") as HTMLDialogElement;
        const wrapper = document.createElement("div");
        wrapper.style.display = "contents";
        wrapper.innerHTML = '<div id="bar" style="position:fixed;left:0;bottom:0;width:100px;height:20px"><button type="button" id="undo">Undo</button></div>';
        dialog.append(wrapper);
        const bar = (wrapper.firstElementChild as HTMLElement).getBoundingClientRect();
        return { left: Math.round(bar.left), bottom: Math.round(bar.bottom), viewport: window.innerHeight };
      });
      const reached: string[] = [];
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press(tabKey);
        reached.push(await page.evaluate(() => {
          let active = document.activeElement;
          while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
          return active?.id || active?.textContent?.trim() || "";
        }));
      }
      const regions = await page.evaluate(() => {
        const root = document.getElementById("guest")?.shadowRoot as ShadowRoot;
        const slot = root.querySelector("slot:not([name])") as HTMLSlotElement;
        return slot.assignedElements().map((el) => el.textContent);
      });
      await page.keyboard.press("Escape");
      await wait(300);
      const closes = await page.evaluate(() => (window as unknown as ModalWin).__modal.closes);
      assert.deepEqual(
        { left: guest.left, bottom: guest.bottom, undo: reached.includes("undo"), own: reached.includes("Own"), regions, closes },
        { left: 0, bottom: guest.viewport, undo: true, own: true, regions: ["Own"], closes: 1 },
        `${tag}: a snackbar in its <dialog> ${JSON.stringify(reached)}`
      );
    }
    check("modal elements: a snackbar appended to the open <dialog> is reachable by Tab, placed on the viewport, and changes no region or close");
  }

  // ---------------------------------------------------------------- API gaps (#257, #247)
  // State events (`expand`, `collapse`, `open`, `close`) leave the model
  // clean; the attributes md3.io's generated code needs; a rail's default
  // value kept when its items are completed after upgrade.
  {
    type GapHost = HTMLElement & Record<string, unknown> & { component: Record<string, unknown> | null };
    type GapWin = Win & { __gaps: Array<{ type: string; attribute?: boolean }> };
    const wait = (ms: number): Promise<unknown> => page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), ms);
    /** Records the host's events, with whether `attribute` was set as each was dispatched. */
    const record = (id: string, events: string[], attribute?: string): Promise<void> =>
      page.evaluate(({ id, events, attribute }) => {
        const w = window as unknown as GapWin;
        w.__gaps = [];
        const host = document.getElementById(id) as HTMLElement;
        for (const type of events) {
          host.addEventListener(type, () =>
            w.__gaps.push(attribute ? { type, attribute: host.hasAttribute(attribute) } : { type })
          );
        }
      }, { id, events, attribute });
    const recorded = (): Promise<Array<{ type: string; attribute?: boolean }>> =>
      page.evaluate(() => (window as unknown as GapWin).__gaps.splice(0));

    // ------------------------------------------------ navigation rail: expand and collapse
    await fresh(
      page,
      `<m-navigation-rail id="gr" value="a" aria-label="Gaps">
         <m-navigation-rail-item value="a" icon='${ICON}'>Inbox</m-navigation-rail-item>
         <m-navigation-rail-item value="b" icon='${ICON}'>Sent</m-navigation-rail-item>
         <m-navigation-rail-item value="c" icon='${ICON}'>Starred</m-navigation-rail-item>
       </m-navigation-rail>`
    );
    await record("gr", ["expand", "collapse", "change"], "expanded");
    const railValue = (): Promise<unknown> => page.evaluate(() => (document.getElementById("gr") as GapHost).value);
    await page.getByRole("navigation", { name: "Gaps" }).getByRole("button", { name: "Expand navigation" }).click();
    await wait(50);
    const byUser = await recorded();
    await page.evaluate(() => (document.getElementById("gr") as GapHost & { collapse: () => unknown }).collapse());
    const byMethod = await recorded();
    await page.evaluate(() => (document.getElementById("gr") as GapHost & { expand: () => unknown }).expand());
    await recorded();
    await page.evaluate(() => document.getElementById("gr")?.removeAttribute("expanded"));
    await page.evaluate(() => document.getElementById("gr")?.setAttribute("expanded", ""));
    const byAttribute = await recorded();
    await page.evaluate(() => document.getElementById("gr")?.setAttribute("value", "b"));
    const moved = await railValue();
    assert.deepEqual(
      { byUser, byMethod, byAttribute, moved },
      {
        byUser: [{ type: "expand", attribute: true }],
        byMethod: [{ type: "collapse", attribute: false }],
        byAttribute: [],
        moved: "b",
      },
      "rail: expand and collapse are state events"
    );
    check("navigation rail: expand and collapse are dispatched by the user and by a method, after expanded reflects, not by the attribute");
    check("navigation rail: after expand, a value attribute change still moves the clean rail");

    // #247: items completed after upgrade, as frameworks set the icons after
    // creating the child
    await fresh(page, "");
    await page.evaluate(() => {
      const host = document.getElementById("host") as HTMLElement;
      host.innerHTML = `<m-navigation-rail id="late" value="b" aria-label="Late">
        <m-navigation-rail-item value="a">Inbox</m-navigation-rail-item>
        <m-navigation-rail-item value="b">Sent</m-navigation-rail-item></m-navigation-rail>`;
    });
    await wait(50);
    const before = await page.evaluate(() => document.getElementById("late")?.shadowRoot?.querySelectorAll("[data-id]").length);
    await page.evaluate((icon) => {
      document.querySelectorAll("#late m-navigation-rail-item").forEach((item) => item.setAttribute("icon", icon));
    }, ICON);
    await wait(50);
    const late = await page.evaluate(() => (document.getElementById("late") as GapHost).value);
    const current = await page.getByRole("navigation", { name: "Late" }).getByRole("button", { name: "Sent" }).getAttribute("aria-current");
    // A dirty rail keeps its own value when items change
    await page.getByRole("navigation", { name: "Late" }).getByRole("button", { name: "Inbox" }).click();
    await page.evaluate((icon) => {
      const item = document.createElement("m-navigation-rail-item");
      item.setAttribute("value", "c");
      item.setAttribute("icon", icon);
      item.textContent = "Starred";
      document.getElementById("late")?.append(item);
    }, ICON);
    await wait(50);
    const dirty = await page.evaluate(() => (document.getElementById("late") as GapHost).value);
    assert.deepEqual({ before, late, current, dirty }, { before: 0, late: "b", current: "page", dirty: "a" }, "rail #247");
    check("navigation rail: items without icons, completed after upgrade, take the default value (#247); a dirty rail keeps its own");

    // ------------------------------------------------ drawer: open and close leave it clean; closing refused
    await fresh(
      page,
      `<m-drawer id="gd" modal open value="a" aria-label="Gaps drawer">
         <m-drawer-item value="a">Inbox</m-drawer-item><m-drawer-item value="b">Sent</m-drawer-item>
       </m-drawer>`
    );
    await wait(400);
    await record("gd", ["open", "close"]);
    await page.keyboard.press("Escape");
    await wait(300);
    const drawerClosed = await recorded();
    await page.evaluate(() => document.getElementById("gd")?.setAttribute("value", "b"));
    const drawerValue = await page.evaluate(() => (document.getElementById("gd") as GapHost).value);
    assert.deepEqual({ drawerClosed, drawerValue }, { drawerClosed: [{ type: "close" }], drawerValue: "b" }, "drawer clean");
    check("drawer: closing dispatches close and leaves the drawer clean: the value attribute still moves it");

    /** Keeps the current component, to tell an in-place change from a recreation. */
    const keep = (id: string): Promise<void> =>
      page.evaluate((id) => void ((window as unknown as Win).__kept = (document.getElementById(id) as GapHost).component), id);
    const isKept = (id: string): Promise<boolean> =>
      page.evaluate((id) => (document.getElementById(id) as GapHost).component === (window as unknown as Win).__kept, id);

    // Each attribute refuses its own way of closing and leaves the other; set
    // on the open drawer, in place. Refused, Escape does not reach the
    // factory's cancel listener, as with <m-dialog>'s refused cancel.
    const drawerOpen = (): Promise<boolean> =>
      page.evaluate(() => !!(document.getElementById("gd")?.shadowRoot?.querySelector("dialog") as HTMLDialogElement).open);
    const reopen = async (): Promise<void> => {
      await page.evaluate(() => document.getElementById("gd")?.setAttribute("open", ""));
      await wait(400);
    };
    const dismissals: Record<string, { escape: boolean; scrim: boolean; same: boolean }> = {};
    for (const refused of [["no-close-on-scrim-click"], ["no-close-on-escape"], ["no-close-on-scrim-click", "no-close-on-escape"]]) {
      await fresh(
        page,
        `<m-drawer id="gd" modal open aria-label="Gaps drawer"><m-drawer-item value="a">Inbox</m-drawer-item></m-drawer>`
      );
      await wait(400);
      await keep("gd");
      await page.evaluate((refused) => {
        const host = document.getElementById("gd") as HTMLElement;
        for (const name of refused) host.setAttribute(name, "");
      }, refused);
      await page.keyboard.press("Escape");
      await wait(300);
      const escape = !(await drawerOpen());
      await reopen();
      await page.mouse.click(870, 650);
      await wait(300);
      const scrim = !(await drawerOpen());
      dismissals[refused.join(" ")] = { escape, scrim, same: await isKept("gd") };
    }
    assert.deepEqual(
      dismissals,
      {
        "no-close-on-scrim-click": { escape: true, scrim: false, same: true },
        "no-close-on-escape": { escape: false, scrim: true, same: true },
        "no-close-on-scrim-click no-close-on-escape": { escape: false, scrim: false, same: true },
      },
      "drawer no-close-on-*"
    );
    check("drawer: no-close-on-scrim-click alone, no-close-on-escape alone and both refuse only their own closing, in place");

    // ------------------------------------------------ drawer: default value when items complete late
    // A drawer item needs a label, not an icon: icons set late change
    // nothing, a label set late (a framework setting the prop after creating
    // the child) is the #247 case.
    const lateDrawer = async (items: string, complete: (icon: string) => void): Promise<{ before: number; value: unknown; current: string | null }> => {
      await fresh(page, "");
      await page.evaluate((items) => {
        (document.getElementById("host") as HTMLElement).innerHTML =
          `<m-drawer id="ld" open value="b" aria-label="Late drawer">${items}</m-drawer>`;
      }, items);
      await wait(50);
      const before = await page.evaluate(() => document.getElementById("ld")?.shadowRoot?.querySelectorAll("[data-id]").length ?? 0);
      await page.evaluate(complete, ICON);
      await wait(50);
      return {
        before,
        value: await page.evaluate(() => (document.getElementById("ld") as GapHost).value),
        current: await page.getByRole("navigation", { name: "Late drawer" }).getByRole("button", { name: "Sent" }).getAttribute("aria-current"),
      };
    };
    const iconsLate = await lateDrawer(
      '<m-drawer-item value="a">Inbox</m-drawer-item><m-drawer-item value="b">Sent</m-drawer-item>',
      (icon) => document.querySelectorAll("#ld m-drawer-item").forEach((item) => item.setAttribute("icon", icon))
    );
    const labelsLate = await lateDrawer(
      '<m-drawer-item value="a"></m-drawer-item><m-drawer-item value="b"></m-drawer-item>',
      () => document.querySelectorAll("#ld m-drawer-item").forEach((item, i) => item.setAttribute("label", ["Inbox", "Sent"][i]))
    );
    // A dirty drawer keeps its own value when items change
    await page.getByRole("navigation", { name: "Late drawer" }).getByRole("button", { name: "Inbox" }).click();
    await page.evaluate(() => {
      const item = document.createElement("m-drawer-item");
      item.setAttribute("value", "c");
      item.textContent = "Starred";
      document.getElementById("ld")?.append(item);
    });
    await wait(50);
    const dirtyDrawer = await page.evaluate(() => (document.getElementById("ld") as GapHost).value);
    assert.deepEqual(
      { iconsLate, labelsLate, dirtyDrawer },
      {
        iconsLate: { before: 2, value: "b", current: "page" },
        labelsLate: { before: 0, value: "b", current: "page" },
        dirtyDrawer: "a",
      },
      "drawer default value"
    );
    check("drawer: items completed after upgrade (icons, or labels) take the default value; a dirty drawer keeps its own");

    // ------------------------------------------------ dialog
    await fresh(
      page,
      `<m-dialog id="gdl" headline="Title" subtitle="More" size="small" divider footer-alignment="center">Body
         <m-button slot="actions" variant="text">OK</m-button></m-dialog>`
    );
    const dialogParts = (): Promise<Record<string, unknown>> =>
      page.evaluate(() => {
        const host = document.getElementById("gdl") as GapHost;
        const root = host.shadowRoot as ShadowRoot;
        const dialog = root.querySelector("dialog") as HTMLElement;
        const footer = root.querySelector('[class~="mtrl-dialog__footer"]') as HTMLElement;
        return {
          size: [...dialog.classList].filter((c) => /dialog--(small|large|fullwidth|fullscreen)$/.test(c)),
          subtitle: root.querySelector('[class~="mtrl-dialog__header-subtitle"]')?.textContent ?? null,
          dividers: [...root.querySelectorAll('[class~="mtrl-dialog__divider"]')].map((d) =>
            d.classList.contains("mtrl-dialog__header-divider") ? "header" : "footer"
          ),
          alignment: getComputedStyle(footer).justifyContent,
          close: !!root.querySelector('[class~="mtrl-dialog__header-close"]'),
        };
      });
    const first = await dialogParts();
    await keep("gdl");
    await page.evaluate(() => {
      const host = document.getElementById("gdl") as HTMLElement;
      host.setAttribute("subtitle", "Less");
      host.setAttribute("footer-alignment", "space-between");
    });
    const inPlace = await dialogParts();
    const kept = await isKept("gdl");
    await page.evaluate(() => {
      const host = document.getElementById("gdl") as HTMLElement;
      host.removeAttribute("subtitle");
      host.setAttribute("size", "large");
      host.setAttribute("close-button", "");
      host.removeAttribute("divider");
    });
    const recreated = await dialogParts();
    assert.deepEqual(
      [first, inPlace, recreated],
      [
        { size: ["mtrl-dialog--small"], subtitle: "More", dividers: ["header", "footer"], alignment: "center", close: false },
        { size: ["mtrl-dialog--small"], subtitle: "Less", dividers: ["header", "footer"], alignment: "space-between", close: false },
        { size: ["mtrl-dialog--large"], subtitle: null, dividers: [], alignment: "space-between", close: true },
      ],
      "dialog attributes"
    );
    assert.equal(kept, true, "subtitle and footer-alignment are applied in place");
    assert.equal(await isKept("gdl"), false, "size, close-button and divider recreate it");
    check("dialog: size, close-button and divider recreate it; subtitle and footer-alignment apply in place");

    await fresh(page, `<m-dialog id="gdk" headline="Stay" no-close-on-escape no-close-on-scrim-click>Body</m-dialog>`);
    await record("gdk", ["cancel", "close"]);
    await page.evaluate(() => (document.getElementById("gdk") as GapHost & { show: () => unknown }).show());
    await wait(600);
    await page.keyboard.press("Escape");
    await wait(200);
    await page.mouse.click(20, 680);
    await wait(300);
    const stayed = await page.evaluate(() => document.getElementById("gdk")?.hasAttribute("open"));
    const dialogEvents = await recorded();
    await page.evaluate(() => {
      const host = document.getElementById("gdk") as HTMLElement;
      host.removeAttribute("no-close-on-escape");
      host.setAttribute("open", "");
    });
    await wait(600);
    await page.keyboard.press("Escape");
    await wait(300);
    const escaped = await page.evaluate(() => !document.getElementById("gdk")?.hasAttribute("open"));
    assert.deepEqual({ stayed, dialogEvents, escaped }, { stayed: true, dialogEvents: [{ type: "cancel" }], escaped: true }, "dialog no-close-on-*");
    check("dialog: no-close-on-escape and no-close-on-scrim-click keep it open; cancel is still dispatched");

    // ------------------------------------------------ bottom sheet: expanded
    await fresh(page, `<m-bottom-sheet id="gbs" headline="Share"><p style="height:900px">Tall</p></m-bottom-sheet>`);
    await record("gbs", ["open", "close", "expand", "collapse"], "expanded");
    type Sheet = GapHost & { show: () => unknown; close: () => unknown; expand: () => unknown; collapse: () => unknown };
    const sheetState = (): Promise<{ state: string; expanded: boolean; open: boolean }> =>
      page.evaluate(() => {
        const host = document.getElementById("gbs") as GapHost;
        return {
          state: (host.component?.getState as () => string)(),
          expanded: host.hasAttribute("expanded"),
          open: host.hasAttribute("open"),
        };
      });
    const call = (method: string): Promise<void> =>
      page.evaluate((method) => void ((document.getElementById("gbs") as Sheet)[method] as () => unknown)(), method);
    await call("show");
    await wait(400);
    const shown = { state: await sheetState(), events: await recorded() };
    await call("expand");
    const expanded = { state: await sheetState(), events: await recorded() };
    await call("collapse");
    const collapsed = { state: await sheetState(), events: await recorded() };
    // The user drags the handle up
    await wait(400);
    const handle = await page.evaluate(() => {
      const el = document.getElementById("gbs")?.shadowRoot?.querySelector('[class~="mtrl-bottom-sheet__handle"]') as HTMLElement;
      const box = el.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    });
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x, handle.y - 200, { steps: 4 });
    await page.mouse.up();
    const dragged = { state: await sheetState(), events: await recorded() };
    await call("close");
    const closed = { state: await sheetState(), events: await recorded() };
    // By attribute: expanded then open opens it expanded; silently
    await page.evaluate(() => {
      const host = document.getElementById("gbs") as HTMLElement;
      host.setAttribute("expanded", "");
      host.setAttribute("open", "");
    });
    const byAttributes = { state: await sheetState(), events: await recorded() };
    await page.evaluate(() => document.getElementById("gbs")?.removeAttribute("expanded"));
    const unexpanded = { state: await sheetState(), events: await recorded() };
    assert.deepEqual(
      { shown, expanded, collapsed, dragged, closed, byAttributes, unexpanded },
      {
        shown: { state: { state: "partial", expanded: false, open: true }, events: [{ type: "open", attribute: false }] },
        expanded: { state: { state: "expanded", expanded: true, open: true }, events: [{ type: "expand", attribute: true }] },
        collapsed: { state: { state: "partial", expanded: false, open: true }, events: [{ type: "collapse", attribute: false }] },
        dragged: { state: { state: "expanded", expanded: true, open: true }, events: [{ type: "expand", attribute: true }] },
        closed: {
          state: { state: "hidden", expanded: false, open: false },
          events: [{ type: "collapse", attribute: false }, { type: "close", attribute: false }],
        },
        byAttributes: { state: { state: "expanded", expanded: true, open: true }, events: [] },
        unexpanded: { state: { state: "partial", expanded: false, open: true }, events: [] },
      },
      "bottom sheet expanded"
    );
    check("bottom sheet: expanded reflects the full height; expand and collapse come from the user and methods, not the attributes");

    // peek-height is the partial height; without it, half the screen
    const partialHeight = async (markup: string): Promise<number> => {
      await fresh(page, markup);
      await page.evaluate(() => (document.getElementById("gph") as GapHost & { show: () => unknown }).show());
      await wait(500);
      return page.evaluate(() => {
        const container = document.getElementById("gph")?.shadowRoot?.querySelector('[class~="mtrl-bottom-sheet__container"]') as HTMLElement;
        return Math.round(container.getBoundingClientRect().height);
      });
    };
    const peeked = await partialHeight(`<m-bottom-sheet id="gph" peek-height="120"><p style="height:900px">Tall</p></m-bottom-sheet>`);
    const half = await partialHeight(`<m-bottom-sheet id="gph"><p style="height:900px">Tall</p></m-bottom-sheet>`);
    const viewport = await page.evaluate(() => window.innerHeight);
    assert.deepEqual({ peeked, half }, { peeked: 120, half: Math.round(viewport / 2) }, "bottom sheet peek-height");
    check("bottom sheet: peek-height sets the partial height, which is half the screen without it");

    // ------------------------------------------------ sheets: closing refused; side sheet width
    for (const tag of ["m-bottom-sheet", "m-side-sheet"]) {
      await fresh(page, `<${tag} id="gsk" modal headline="Stay" no-close-on-escape no-close-on-scrim-click><button type="button">In</button></${tag}>`);
      await page.evaluate(() => (document.getElementById("gsk") as GapHost & { show: () => unknown }).show());
      await wait(500);
      await page.keyboard.press("Escape");
      await wait(200);
      await page.mouse.click(20, 20);
      await wait(300);
      const stays = await page.evaluate(() => document.getElementById("gsk")?.hasAttribute("open"));
      await page.evaluate(() => {
        const host = document.getElementById("gsk") as HTMLElement;
        host.removeAttribute("no-close-on-scrim-click");
      });
      await wait(500);
      await page.mouse.click(20, 20);
      await wait(300);
      const scrim = await page.evaluate(() => !document.getElementById("gsk")?.hasAttribute("open"));
      assert.deepEqual({ stays, scrim }, { stays: true, scrim: true }, `${tag} no-close-on-*`);
    }
    check("sheets: no-close-on-escape and no-close-on-scrim-click keep a modal sheet open");

    await fresh(page, `<m-side-sheet id="gss" width="320" headline="Wide" open>Body</m-side-sheet>`);
    await wait(400);
    const sheetWidth = (): Promise<number> =>
      page.evaluate(() => {
        const container = document.getElementById("gss")?.shadowRoot?.querySelector('[class~="mtrl-side-sheet__container"]') as HTMLElement;
        return Math.round(container.getBoundingClientRect().width);
      });
    const wide = await sheetWidth();
    await page.evaluate(() => document.getElementById("gss")?.setAttribute("width", "280"));
    await wait(400);
    assert.deepEqual({ wide, narrow: await sheetWidth() }, { wide: 320, narrow: 280 });
    check("side sheet: width sets the container's width, and a change recreates it");

    // ------------------------------------------------ menu: color, gap items, no-close-on-select
    await fresh(
      page,
      `<button id="gmb" type="button">More</button>
       <m-menu id="gm" anchor="gmb" variant="vertical" color="vibrant" no-close-on-select aria-label="More">
         <m-menu-item value="a">Alpha</m-menu-item><m-menu-item gap></m-menu-item><m-menu-item value="b">Beta</m-menu-item>
       </m-menu>`
    );
    await record("gm", ["select", "close"]);
    await page.click("#gmb");
    await wait(400);
    const menu = await page.evaluate(() => {
      const root = document.getElementById("gm")?.shadowRoot as ShadowRoot;
      const surface = root.querySelector('[role="menu"]') as HTMLElement;
      return {
        vibrant: surface.classList.contains("mtrl-menu--vibrant"),
        groups: [...root.querySelectorAll('[class~="mtrl-menu__group"]')].map((g) => [...g.querySelectorAll("[data-id]")].map((i) => i.getAttribute("data-id"))),
      };
    });
    await page.evaluate(() => {
      const item = document.getElementById("gm")?.shadowRoot?.querySelector('[data-id="b"]') as HTMLElement;
      item.click();
    });
    await wait(200);
    const keptOpen = await page.evaluate(() => document.getElementById("gm")?.hasAttribute("open"));
    assert.deepEqual(
      { ...menu, keptOpen, events: await recorded() },
      { vibrant: true, groups: [["a"], ["b"]], keptOpen: true, events: [{ type: "select" }] },
      "menu attributes"
    );
    check("menu: color is the factory's, a gap item splits the groups, no-close-on-select keeps it open after a choice");

    // ------------------------------------------------ tooltip: triggers
    for (const [attribute, hover, focus] of [["no-show-on-hover", false, true], ["no-show-on-focus", true, false]] as const) {
      await fresh(page, `<button id="gtb" type="button">Save</button><m-tooltip id="gt" for="gtb" ${attribute} show-delay="0">Save it</m-tooltip>`);
      const visible = (): Promise<boolean> =>
        page.evaluate(() => (((document.getElementById("gt") as GapHost).component?.element as HTMLElement).className.includes("tooltip--visible")));
      await page.hover("#gtb");
      await wait(300);
      const hovered = await visible();
      await page.mouse.move(600, 600);
      // The pointer leaving starts the 1.5 s hide. A 400 ms wait still saw the
      // tooltip, so the focus read blamed no-show-on-focus. Wait until it is
      // hidden, capped above that delay plus the 150 ms exit. The delay stays.
      await settle(page, {
        target: "#gt",
        until: async () => !(await visible()),
        untilCapMs: 2_200,
      });
      await page.focus("#gtb");
      await wait(300);
      const focused = await visible();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      assert.deepEqual({ hovered, focused }, { hovered: hover, focused: focus }, `tooltip ${attribute}`);
    }
    check("tooltip: no-show-on-hover and no-show-on-focus turn off each trigger");

    // ------------------------------------------------ options (#263)
    // The dialog's animation is where it comes from: the transform its
    // opening transition starts at
    await fresh(page, `<m-dialog id="gan" headline="Motion" animation="fade">Body</m-dialog>`);
    const motion = (): Promise<{ classes: string[]; from: string; open: boolean }> =>
      page.evaluate(async () => {
        const host = document.getElementById("gan") as GapHost & { show: () => unknown; close: () => unknown };
        const dialog = host.shadowRoot?.querySelector("dialog") as HTMLDialogElement;
        host.show();
        const transition = dialog
          .getAnimations()
          .find((a): a is CSSTransition => a instanceof CSSTransition && a.transitionProperty === "transform");
        const from = transition ? String((transition.effect as KeyframeEffect).getKeyframes()[0].transform) : "none";
        await Promise.all(dialog.getAnimations().map((a) => a.finished));
        // Opened, it is in place whatever it came from
        const settled = getComputedStyle(dialog).transform;
        const open = dialog.open && (settled === "none" || settled === "matrix(1, 0, 0, 1, 0, 0)");
        host.close();
        await new Promise((r) => setTimeout(r, 300));
        return { classes: [...dialog.classList].filter((c) => /dialog--(scale|slide-up|slide-down|fade)$/.test(c)), from, open };
      });
    const fade = await motion();
    await keep("gan");
    await page.evaluate(() => document.getElementById("gan")?.setAttribute("animation", "slide-up"));
    const slideUp = { ...(await motion()), recreated: !(await isKept("gan")) };
    await page.evaluate(() => document.getElementById("gan")?.removeAttribute("animation"));
    const grown = await motion();
    assert.deepEqual(
      { fade, slideUp, grown },
      {
        fade: { classes: ["mtrl-dialog--fade"], from: "none", open: true },
        slideUp: { classes: ["mtrl-dialog--slide-up"], from: "translateY(24px) scaleY(0.35)", open: true, recreated: true },
        grown: { classes: [], from: "translateY(-50px) scaleY(0.35)", open: true },
      },
      "dialog animation"
    );
    check("dialog: animation is the factory's, fade or slide-up from their own closed state; a change recreates it");

    // The bottom sheet's max-width; 640 without it
    await fresh(page, `<m-bottom-sheet id="gmw" max-width="400" open headline="Narrow">Body</m-bottom-sheet>`);
    await wait(400);
    const sheetBox = (): Promise<{ width: number; centred: boolean; open: boolean }> =>
      page.evaluate(() => {
        const container = document.getElementById("gmw")?.shadowRoot?.querySelector('[class~="mtrl-bottom-sheet__container"]') as HTMLElement;
        const box = container.getBoundingClientRect();
        return {
          width: Math.round(box.width),
          centred: Math.abs(box.left - (window.innerWidth - box.right)) <= 1,
          open: !!document.getElementById("gmw")?.hasAttribute("open"),
        };
      });
    const narrow = await sheetBox();
    await keep("gmw");
    await page.evaluate(() => document.getElementById("gmw")?.removeAttribute("max-width"));
    await wait(400);
    const standard = { ...(await sheetBox()), recreated: !(await isKept("gmw")) };
    assert.deepEqual(
      { narrow, standard },
      { narrow: { width: 400, centred: true, open: true }, standard: { width: 640, centred: true, open: true, recreated: true } },
      "bottom sheet max-width"
    );
    check("bottom sheet: max-width is the widest it grows, centred, 640 without it; a change recreates it");

    // The rail's ripple, on a press of an item
    await fresh(
      page,
      `<m-navigation-rail id="grr" value="a" aria-label="Ripple" no-ripple>
         <m-navigation-rail-item value="a" icon='${ICON}'>Inbox</m-navigation-rail-item>
         <m-navigation-rail-item value="b" icon='${ICON}'>Sent</m-navigation-rail-item>
       </m-navigation-rail>`
    );
    const ripples = (): Promise<number> =>
      page.evaluate(() => {
        const root = document.getElementById("grr")?.shadowRoot as ShadowRoot;
        const item = root.querySelector('[class~="mtrl-navigation-rail__item"]') as HTMLElement;
        const box = item.getBoundingClientRect();
        item.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true, button: 0, clientX: box.left + 4, clientY: box.top + 4 }));
        return root.querySelectorAll('[class~="mtrl-navigation-rail__ripple"]').length;
      });
    const withoutRipple = await ripples();
    await keep("grr");
    await page.evaluate(() => document.getElementById("grr")?.removeAttribute("no-ripple"));
    await wait(50);
    const withRipple = { count: await ripples(), recreated: !(await isKept("grr")) };
    assert.deepEqual({ withoutRipple, withRipple }, { withoutRipple: 0, withRipple: { count: 1, recreated: true } }, "rail no-ripple");
    check("navigation rail: no-ripple drops the items' ripple; a change recreates the rail");
  }

  // ---------------------------------------------------------------- events beside the model
  // `activate` and `action` report a press, not a change of the selection,
  // which `change` carries: they leave the element clean. A removed input
  // chip is different: it changes the selected values and no `change` comes
  // with it, so `remove` still marks the set dirty.
  {
    type Model = HTMLElement & { value: unknown };
    interface ModelCase {
      name: string;
      markup: string;
      /** The user doing it, then the events expected. */
      event: () => Promise<unknown>;
      eventTypes: string[];
      /** A value attribute set after the event, and the live value then: moved while clean, kept once dirty. */
      after: { attribute: string; value: unknown };
      /** A real change of the model by the user. */
      change: () => Promise<unknown>;
      /** A value attribute set after the change, which must not move it. */
      ignored: string;
    }
    const cases: ModelCase[] = [
      {
        name: "list activate",
        markup: `<m-list id="x" value="a" aria-label="Events"><m-list-item value="a">Apple</m-list-item>
          <m-list-item value="b">Banana</m-list-item><m-list-item value="c">Cherry</m-list-item></m-list>`,
        // Every activation of a row toggles it, so the factory never
        // activates without a change: the element's own dispatch stands in
        event: () =>
          page.evaluate(() => {
            document.getElementById("x")?.dispatchEvent(new CustomEvent("activate", { detail: { value: "a" }, bubbles: true, composed: true }));
          }),
        eventTypes: ["activate"],
        after: { attribute: "b", value: "b" },
        change: () => page.getByRole("list", { name: "Events" }).getByRole("button", { name: "Cherry" }).click(),
        ignored: "a",
      },
      {
        name: "button group action",
        markup: `<m-button-group id="x" selection="single" required value="a" aria-label="Events">
          <m-button-group-item value="a">Left</m-button-group-item><m-button-group-item value="b">Center</m-button-group-item>
          <m-button-group-item value="c">Right</m-button-group-item></m-button-group>`,
        // The selected button again, which `required` keeps selected
        event: () => page.getByRole("group", { name: "Events" }).getByRole("button", { name: "Left" }).click(),
        eventTypes: ["action"],
        after: { attribute: "b", value: "b" },
        change: () => page.getByRole("group", { name: "Events" }).getByRole("button", { name: "Right" }).click(),
        ignored: "a",
      },
      {
        name: "chips remove",
        markup: `<m-chips id="x" value="ada,bob" aria-label="Events"><m-chip variant="input" value="ada">Ada</m-chip>
          <m-chip variant="input" value="bob">Bob</m-chip><m-chip variant="input" value="cy">Cy</m-chip></m-chips>`,
        // Removing a selected chip changes the selection without a change event
        event: () => page.getByRole("grid", { name: "Events" }).getByRole("button", { name: "Remove Ada" }).click(),
        eventTypes: ["remove"],
        after: { attribute: "cy", value: ["bob"] },
        change: () => page.getByRole("grid", { name: "Events" }).getByRole("checkbox", { name: "Cy", exact: true }).click({ position: { x: 10, y: 10 } }),
        ignored: "ada",
      },
    ];
    const value = (): Promise<unknown> => page.evaluate(() => (document.getElementById("x") as Model).value);
    const setValue = async (attribute: string): Promise<unknown> => {
      await page.evaluate((attribute) => document.getElementById("x")?.setAttribute("value", attribute), attribute);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
      return value();
    };
    const results: Record<string, unknown> = {};
    const expected: Record<string, unknown> = {};
    for (const item of cases) {
      await fresh(page, item.markup);
      await page.evaluate(() => {
        const w = window as unknown as Win & { __model: string[] };
        w.__model = [];
        for (const type of ["activate", "action", "remove", "change"]) {
          document.getElementById("x")?.addEventListener(type, () => w.__model.push(type));
        }
      });
      await item.event();
      const types = await page.evaluate(() => (window as unknown as Win & { __model: string[] }).__model.splice(0));
      const afterEvent = await setValue(item.after.attribute);
      await item.change();
      const changeTypes = await page.evaluate(() => (window as unknown as Win & { __model: string[] }).__model.filter((t) => t === "change"));
      const live = await value();
      const afterChange = await setValue(item.ignored);
      results[item.name] = { types, afterEvent, changed: changeTypes.length > 0, kept: JSON.stringify(afterChange) === JSON.stringify(live) };
      expected[item.name] = { types: item.eventTypes, afterEvent: item.after.value, changed: true, kept: true };
    }
    assert.deepEqual(results, expected, "events beside the model");
    check("list activate and button group action leave the element clean: the value attribute still moves it, and not after a change");
    check("chips: removing a selected input chip changes the selection and marks the set dirty; a change does too");
  }
  // ---------------------------------------------------------------- date and time pickers
  await checkPickers({ page, browser: browser.browser()!, js, fresh, check });
  // ---------------------------------------------------------------- <m-search>
  const { checkSearch } = await import("../scripts/check-elements-search");
  await checkSearch({ browser: browser.browser()!, page, origin: `http://127.0.0.1:${server.port}`, check, fresh });

  // ---------------------------------------------------------------- pickers and search: open and close are state
  // Opening and closing without a choice leaves the element clean: its value
  // attribute still moves it (state events, #257).
  await fresh(
    page,
    `<m-datepicker id="sd" variant="modal" label="Due" value="2026-09-10"></m-datepicker>
     <m-timepicker id="st" value="09:30"></m-timepicker>
     <m-search id="ss" aria-label="Query" value="ap"></m-search>`
  );
  {
    const moved = await page.evaluate(async () => {
      type Host = HTMLElement & { value: string; show: () => void; close: () => void };
      const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));
      const cases: Array<[string, string]> = [["sd", "2026-09-20"], ["st", "10:45"], ["ss", "apr"]];
      const result: Record<string, string> = {};
      for (const [id, next] of cases) {
        const host = document.getElementById(id) as Host;
        host.show();
        await frame();
        host.close();
        await frame();
        host.setAttribute("value", next);
        result[id] = host.value;
      }
      return result;
    });
    assert.deepEqual(moved, { sd: "2026-09-20", st: "10:45", ss: "apr" });
    check("date picker, time picker and search: opening and closing leave the value attribute in charge");
  }

  // ---------------------------------------------------------------- named slots
  // Each element's `slots` are the named slots it reads, and no other: given
  // a child per declared name, its shadow root has exactly those named
  // <slot>s, and each child is assigned to one.
  await fresh(page, `<section id="slots"></section>`);
  {
    const slots = await page.evaluate(async () => {
      type Spec = { name: string; slots?: readonly string[] };
      const registry = (window as unknown as { mtrl: { elements: Record<string, { spec: Spec }> } }).mtrl.elements;
      const section = document.getElementById("slots") as HTMLElement;
      const hosts = Object.values(registry).map(({ spec }) => {
        const host = document.createElement(`m-${spec.name}`);
        for (const name of spec.slots ?? []) {
          const child = document.createElement("span");
          child.slot = name;
          child.textContent = name;
          host.append(child);
        }
        section.append(host);
        return { spec, host };
      });
      await new Promise((r) => setTimeout(r, 300));
      return hosts.map(({ spec, host }) => ({
        name: spec.name,
        declared: [...(spec.slots ?? [])].sort(),
        rendered: [...new Set([...(host.shadowRoot?.querySelectorAll<HTMLSlotElement>("slot[name]") ?? [])].map((slot) => slot.name))].sort(),
        unassigned: [...host.children].filter((child) => !child.assignedSlot).map((child) => child.slot),
      }));
    });
    const wrong = slots.filter(({ declared, rendered, unassigned }) => declared.join() !== rendered.join() || unassigned.length > 0);
    assert.deepEqual(wrong, [], "an element reads a slot it does not declare, or declares one it does not read");
    assert.ok(slots.filter(({ declared }) => declared.length > 0).length >= 7);
    check(`named slots: every element's declared slots are the ones it renders and assigns (${slots.length} elements)`);
  }

  // ---------------------------------------------------------------- parts
  // Every piece is a part named after its BEM class without the
  // prefix; the element holding the slot is also the slot attribute's part.
  await fresh(
    page,
    `<style>
       m-button::part(label) { color: rgb(1, 2, 3); }
       m-button::part(icon) { color: rgb(4, 5, 6); }
       m-switch::part(track) { outline: 3px solid rgb(7, 8, 9); }
       m-switch::part(helper) { color: rgb(10, 11, 12); }
       m-tabs::part(indicator) { background-color: rgb(13, 14, 15); }
     </style>
     <m-button id="pb" icon="${ICON.replace(/"/g, "'")}">Styled</m-button>
     <m-switch id="ps">Parts</m-switch>
     <m-tabs id="pt" value="a"><m-tab value="a">A</m-tab><m-tab value="b">B</m-tab></m-tabs>`
  );
  {
    const parts = await page.evaluate(async () => {
      const shadow = (id: string): ShadowRoot => (document.getElementById(id) as HTMLElement).shadowRoot as ShadowRoot;
      const style = (id: string, part: string): CSSStyleDeclaration =>
        getComputedStyle(shadow(id).querySelector(`[part~="${part}"]`) as Element);
      const names = (id: string): string[] =>
        Array.from(shadow(id).querySelectorAll("[part]"), (node) => node.getAttribute("part") as string);
      // A piece the component adds later is named too.
      document.getElementById("ps")?.setAttribute("supporting-text", "Later");
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return {
        button: names("pb"),
        label: style("pb", "label").color,
        icon: style("pb", "icon").color,
        track: style("ps", "track").outlineColor,
        helper: style("ps", "helper").color,
        indicator: style("pt", "indicator").backgroundColor,
        tabs: names("pt").filter((name) => name.includes("tab")),
      };
    });
    assert.deepEqual(parts.button, ["button", "icon", "text label", "ripple"]);
    assert.equal(parts.label, "rgb(1, 2, 3)");
    assert.equal(parts.icon, "rgb(4, 5, 6)");
    assert.equal(parts.track, "rgb(7, 8, 9)");
    assert.equal(parts.helper, "rgb(10, 11, 12)");
    assert.equal(parts.indicator, "rgb(13, 14, 15)");
    assert.deepEqual(parts.tabs, ["tabs", "button tab", "button tab"]);
    check("parts: page CSS styles m-button::part(label) and (icon), m-switch::part(track) and a helper added later, m-tabs::part(indicator)");
  }

  // ---------------------------------------------------------------- payload parity, part 2
  await fresh(
    page,
    `<m-navigation-rail id="pr" aria-label="Rail" value="a">
       <m-navigation-rail-item value="a" icon='${ICON}'>A</m-navigation-rail-item><m-navigation-rail-item value="b" icon='${ICON}'>B</m-navigation-rail-item>
     </m-navigation-rail>
     <m-drawer id="pd" aria-label="Drawer" value="a"><m-drawer-item value="a">A</m-drawer-item><m-drawer-item value="b">B</m-drawer-item></m-drawer>
     <m-list id="pl" aria-label="List"><m-list-item value="a">A</m-list-item><m-list-item value="b">B</m-list-item></m-list>
     <m-menu id="pm" aria-label="Menu"><m-menu-item value="a">A</m-menu-item><m-menu-item value="b">B</m-menu-item></m-menu>
     <m-search id="ps" aria-label="Search"></m-search>
     <m-datepicker id="pdp" label="Date" value="2026-09-10"></m-datepicker>
     <m-timepicker id="ptp" value="09:30"></m-timepicker>`
  );
  {
    const click = 'host.shadowRoot.querySelector(\'[data-id="b"]\').click();';
    assert.deepEqual(await eventParity(page, "pr", { factoryEvent: "select", elementEvent: "change", act: click }), { factory: ["b"], element: ["b"] }, "navigation rail");
    assert.deepEqual(await eventParity(page, "pd", { factoryEvent: "select", elementEvent: "change", act: click }), { factory: ["b"], element: ["b"] }, "drawer");
    assert.deepEqual(await eventParity(page, "pl", { factoryEvent: "select", elementEvent: "activate", act: click }), { factory: ["b"], element: ["b"] }, "list");
    assert.deepEqual(
      await eventParity(page, "pm", {
        factoryEvent: "select", elementEvent: "select",
        act: 'host.component.open(); await new Promise((r) => setTimeout(r, 300)); host.shadowRoot.querySelector(\'[data-id="b"]\').click();',
      }),
      { factory: ["b"], element: ["b"] }, "menu",
    );
    assert.deepEqual(
      await eventParity(page, "ps", {
        factoryEvent: "submit", elementEvent: "change",
        act: `const input = host.shadowRoot.querySelector("input");
          input.value = "apple"; input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));`,
      }),
      { factory: ["apple"], element: ["apple"] }, "search",
    );
    // The factory's `value` stays a Date: its `iso` is the element's `value`,
    // and the element's `date` is the factory's Date.
    // Entered by hand: setValue is silent.
    const enter = (text: string): string =>
      `const input = host.shadowRoot.querySelector("input"); input.value = "${text}"; input.dispatchEvent(new Event("change", { bubbles: true }));`;
    const date = enter("09/12/2026");
    assert.deepEqual(await eventParity(page, "pdp", { factoryEvent: "change", elementEvent: "change", act: date, field: "iso" }), { factory: ["2026-09-12"], element: ["2026-09-12"] }, "date picker");
    const dates = await page.evaluate(() => {
      const host = document.getElementById("pdp") as HTMLElement;
      const seen: string[] = [];
      host.addEventListener("change", (e) => void seen.push(((e as CustomEvent<{ date: Date }>).detail.date).toDateString()));
      const input = host.shadowRoot?.querySelector("input") as HTMLInputElement;
      input.value = "09/14/2026";
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return seen;
    });
    assert.deepEqual(dates, [new Date(2026, 8, 14).toDateString()], "date picker: the element's date");
    assert.deepEqual(
      await eventParity(page, "ptp", {
        factoryEvent: "change", elementEvent: "change", factory: "host.component.picker",
        // Committed by OK: setValue is silent.
        act: `const p = host.component.picker; p.setType("input"); p.open();
          const set = (type, v) => { const f = p.dialogElement.querySelector('[data-type="' + type + '"]'); f.value = v; f.dispatchEvent(new Event("change", { bubbles: true })); };
          set("hour", "10"); set("minute", "45");
          p.dialogElement.querySelector('[class~="mtrl-time-picker__confirm"]').click();`,
      }),
      { factory: ["10:45"], element: ["10:45"] }, "time picker",
    );
    check("rail, drawer, list, menu, search and both pickers: a handler reading value reads the same on the factory and the element");
  }

  // ---------------------------------------------------------------- theme
  await fresh(page, `<m-switch id="s" checked>Theme</m-switch><section id="factory"></section>`);
  {
    const colors = await page.evaluate(() => {
      const track = (): string => {
        const root = (document.getElementById("s") as HTMLElement).shadowRoot as ShadowRoot;
        // The token, not the painted colour, which is mid-transition right after the switch.
        return getComputedStyle(root.querySelector('[class*="switch__track"]') as HTMLElement)
          .getPropertyValue("--mtrl-sys-color-primary").trim();
      };
      const before = track();
      document.documentElement.dataset.theme = "highcontrast";
      const after = track();
      document.documentElement.dataset.theme = "baseline";
      return { before, after };
    });
    assert.notEqual(colors.before, colors.after);
    check("theme: a theme on the document reaches the shadow root");
  }

  // The typeface and the corners are tokens, the compiled values their
  // fallback. Unset, a button and a card render as before; set on the document,
  // the tokens reach an element's shadow root and a factory alike.
  await fresh(
    page,
    `<m-button id="tb">Save</m-button> <m-button id="tq" shape="square">Square</m-button><section id="factory"></section>`
  );
  {
    const read = (): Promise<Record<string, string>> =>
      page.evaluate(() => {
        const w = window as unknown as Win & { mtrl: Record<string, (c: object) => { element: HTMLElement }> };
        const factory = document.getElementById("factory") as HTMLElement;
        if (!factory.firstElementChild) {
          factory.append(w.mtrl.createButton({ text: "Save" }).element);
          factory.append(w.mtrl.createButton({ text: "Square", shape: "square" }).element);
          factory.append(w.mtrl.createCard({ variant: "filled" }).element);
        }
        const [button, square, card] = Array.from(factory.children) as HTMLElement[];
        const inner = (id: string): HTMLElement =>
          (document.getElementById(id) as HTMLElement).shadowRoot?.firstElementChild as HTMLElement;
        const style = (el: HTMLElement): CSSStyleDeclaration => getComputedStyle(el);
        return {
          elementFont: style(inner("tb")).fontFamily,
          factoryFont: style(button!).fontFamily,
          elementSquare: style(inner("tq")).borderTopLeftRadius,
          factorySquare: style(square!).borderTopLeftRadius,
          card: style(card!).borderTopLeftRadius,
        };
      });
    const unset = await read();
    assert.deepEqual(unset, {
      elementFont: '"Google Sans Text", Roboto, sans-serif',
      factoryFont: '"Google Sans Text", Roboto, sans-serif',
      elementSquare: "12px",
      factorySquare: "12px",
      card: "12px",
    });
    check("tokens: unset, the typeface and corners are the compiled values");

    await page.evaluate(() => {
      document.documentElement.style.setProperty("--mtrl-ref-typeface-plain", "Georgia");
      document.documentElement.style.setProperty("--mtrl-sys-shape-corner-medium", "3px");
    });
    // the square button eases its corner; wait past the transition
    await settle(page);
    const set = await read();
    await page.evaluate(() => {
      document.documentElement.style.removeProperty("--mtrl-ref-typeface-plain");
      document.documentElement.style.removeProperty("--mtrl-sys-shape-corner-medium");
    });
    assert.deepEqual(set, {
      elementFont: "Georgia",
      factoryFont: "Georgia",
      elementSquare: "3px",
      factorySquare: "3px",
      card: "3px",
    });
    check("tokens: --mtrl-ref-typeface-plain and --mtrl-sys-shape-corner-medium reach <m-button> and the factories");
  }

  // ---------------------------------------------------------------- the sheets' and the dialog's close target
  // The side sheet's and the dialog's close buttons are hand-built
  // 40 x 40 buttons with no expanded target, so a click a few pixels outside
  // them does not reach them. m3.material.io, Density: "The default target size
  // should be at least 48x48 CSS pixels". The case, ltr and rtl: on every side
  // the target reaches at least 4 px past the visible 40 px button (a hit 3 px
  // outside reaches the button, and the outward walk finds the change no sooner
  // than 4 px out and prints its x or y); the visible button stays 40 x 40 where
  // it was (16 px from the header's inline end, centred on the side sheet's
  // header row and 16 px from the top of the dialog's); and the header holds no
  // other control the
  // target could cover — the side sheet's neighbour is its title, the dialog's
  // the header-content block with the title and subtitle, and neither is
  // focusable.
  await fresh(page, `<div id="close-ltr" dir="ltr"></div><div id="close-rtl" dir="rtl"></div>`);
  {
    const measured = await page.evaluate(async () => {
      type Close = { element: HTMLElement; open: () => void; close: () => void; destroy: () => void };
      const w = window as unknown as Window & { mtrl: {
        createSideSheet: (config: object) => Close;
        createDialog: (config: object) => Close;
      } };
      const failures: string[] = [];
      const measured: string[] = [];
      const round = (value: number): string => value.toFixed(2);
      const controls = 'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
      const show = (el: Element): string => `${el.localName}.${(el.className || "").toString().split(" ")[0]}`;
      /** Let the open motion finish: a fixed wait, then two stable samples. */
      const settle = async (el: HTMLElement): Promise<void> => {
        await new Promise((r) => setTimeout(r, 700));
        let last = "";
        for (let i = 0; i < 40; i++) {
          const r = el.getBoundingClientRect();
          const now = `${r.left},${r.top}`;
          if (now === last) return;
          last = now;
          await new Promise((r2) => setTimeout(r2, 50));
        }
      };
      const checkTarget = (where: string, button: HTMLElement): void => {
        const r = button.getBoundingClientRect();
        const cx = (r.left + r.right) / 2;
        const cy = (r.top + r.bottom) / 2;
        const reaches = (x: number, y: number): boolean => {
          const el = document.elementFromPoint(x, y);
          return !!el && (el === button || button.contains(el));
        };
        if (Math.round(r.width) !== 40 || Math.round(r.height) !== 40) {
          failures.push(`${where}: the visible button is ${round(r.width)} x ${round(r.height)}, not 40 x 40`);
        }
        const changes: string[] = [];
        for (const side of ["left", "right", "top", "bottom"] as const) {
          const at = (d: number): [number, number] =>
            side === "left" ? [r.left - d, cy] : side === "right" ? [r.right + d, cy] : side === "top" ? [cx, r.top - d] : [cx, r.bottom + d];
          const axis = side === "left" || side === "right" ? "x" : "y";
          const coordinateOf = (d: number): number =>
            side === "left" ? r.left - d : side === "right" ? r.right + d : side === "top" ? r.top - d : r.bottom + d;
          const [x3, y3] = at(3);
          if (!reaches(x3, y3)) failures.push(`${where}: the hit 3 px past the ${side} edge (${axis} ${round(coordinateOf(3))}) does not reach the button`);
          // Walk outward and assert where the hit changes, not the last integer
          // that hits: a 48 box centred on the 40 px button spans
          // [edge - 4, edge + 4], Chromium covers integer points only up to
          // edge + 3 on a box whose right edge falls on an integer, and the
          // change on that side sits exactly 4 px out.
          let change: number | null = null;
          for (let d = 1; d <= 64; d++) {
            const [x, y] = at(d);
            if (!reaches(x, y)) { change = d; break; }
          }
          if (change !== null && change < 4) failures.push(`${where}: the hit changes ${change} px past the ${side} edge (${axis} ${round(coordinateOf(change))}), under the 4 px a 48 box needs`);
          changes.push(change === null
            ? `${side}: the hit still reaches 64 px out`
            : `${side}: changes at ${axis} ${round(coordinateOf(change))} (${change} px out)`);
        }
        measured.push(`${where}: ${changes.join("; ")}`);
      };
      for (const dir of ["ltr", "rtl"] as const) {
        const wrap = document.getElementById(`close-${dir}`) as HTMLElement;

        const sheet = w.mtrl.createSideSheet({ title: "Data tools", variant: "standard", content: "<p>Data tools</p>", width: 360, container: wrap });
        sheet.open();
        const sheetButton = sheet.element.querySelector(".mtrl-side-sheet__close") as HTMLElement;
        await settle(sheetButton);
        const sheetHeader = sheet.element.querySelector(".mtrl-side-sheet__header") as HTMLElement;
        checkTarget(`side sheet ${dir}`, sheetButton);
        const sb = sheetButton.getBoundingClientRect();
        const sh = sheetHeader.getBoundingClientRect();
        const endGap = dir === "ltr" ? sh.right - sb.right : sb.left - sh.left;
        if (Math.abs(endGap - 16) > 0.5) failures.push(`side sheet ${dir}: the visible button is ${round(endGap)} px from the header's inline end, not 16`);
        const offCentre = Math.abs((sb.top + sb.bottom) / 2 - (sh.top + sh.bottom) / 2);
        if (offCentre > 0.5) failures.push(`side sheet ${dir}: the visible button is ${round(offCentre)} px off the header's row centre`);
        const sheetOthers = Array.from(sheetHeader.querySelectorAll(controls)).filter((el) => el !== sheetButton);
        if (sheetOthers.length > 0) failures.push(`side sheet ${dir}: the header holds another control (${sheetOthers.map(show).join(", ")})`);
        sheet.close();
        sheet.destroy();
        sheet.element.remove();

        const dialog = w.mtrl.createDialog({ title: "Discard draft?", subtitle: "This cannot be undone.", closeButton: true, content: "<p>Your changes will be lost.</p>", container: wrap });
        dialog.open();
        const dialogButton = dialog.element.querySelector(".mtrl-dialog__header-close") as HTMLElement;
        await settle(dialogButton);
        const dialogHeader = dialog.element.querySelector(".mtrl-dialog__header") as HTMLElement;
        checkTarget(`dialog ${dir}`, dialogButton);
        const db = dialogButton.getBoundingClientRect();
        const dh = dialogHeader.getBoundingClientRect();
        const dialogEndGap = dir === "ltr" ? dh.right - db.right : db.left - dh.left;
        if (Math.abs(dialogEndGap - 16) > 0.5) failures.push(`dialog ${dir}: the visible button is ${round(dialogEndGap)} px from the header's inline end, not 16`);
        if (Math.abs(db.top - dh.top - 16) > 0.5) failures.push(`dialog ${dir}: the visible button is ${round(db.top - dh.top)} px from the header's top, not 16`);
        const dialogOthers = Array.from(dialogHeader.querySelectorAll(controls)).filter((el) => el !== dialogButton);
        if (dialogOthers.length > 0) failures.push(`dialog ${dir}: the header holds another control (${dialogOthers.map(show).join(", ")})`);
        dialog.close();
        dialog.destroy();
        dialog.element.remove();
      }
      return { failures, measured };
    });
    for (const line of measured.measured) console.log(`  ${line}`);
    for (const line of measured.failures) console.log(`  FAIL ${line}`);
    assert.deepEqual(measured.failures, []);
    check("side sheet and dialog: the close button's target reaches at least 4 px past the 40 px button on all four sides, ltr and rtl");
  }

  // ---------------------------------------------------------------- a dialog in a collapsed container
  // A container with no box of its own -- an empty div has its width and no
  // height -- must not move the dialog: scoping the scrim to the container
  // centred the dialog on the container's zero height, above the top of the
  // page. Such a container keeps the page's scrim and centring, and is left
  // untouched, so a dialog mounted in an unsized container renders where it
  // did before the container scoped the scrim.
  await fresh(page, `<div id="collapsed-container" dir="ltr"></div>`);
  {
    const measured = await page.evaluate(async () => {
      type Dialog = { element: HTMLElement; overlay: HTMLElement; open: () => void; close: () => void; destroy: () => void };
      const w = window as unknown as Window & { mtrl: { createDialog: (config: object) => Dialog } };
      const wrap = document.getElementById("collapsed-container") as HTMLElement;
      const dialog = w.mtrl.createDialog({
        title: "Discard draft?",
        subtitle: "This cannot be undone.",
        closeButton: true,
        content: "<p>Your changes will be lost.</p>",
        container: wrap,
      });
      dialog.open();
      await new Promise((r) => setTimeout(r, 700));
      let last = "";
      for (let i = 0; i < 40; i++) {
        const r = dialog.element.getBoundingClientRect();
        const now = `${r.left},${r.top}`;
        if (now === last) break;
        last = now;
        await new Promise((r2) => setTimeout(r2, 50));
      }
      const round = (value: number): string => value.toFixed(2);
      const failures: string[] = [];
      const box = dialog.element.getBoundingClientRect();
      const scrim = dialog.overlay.getBoundingClientRect();
      const position = getComputedStyle(dialog.overlay).position;
      const container = wrap.getBoundingClientRect();
      if (container.height !== 0) failures.push(`the collapsed container is ${round(container.height)} px high, not 0`);
      if (position !== "fixed") failures.push(`the scrim is ${position}, not fixed over the page`);
      if (!(scrim.left === 0 && scrim.top === 0 && scrim.width === innerWidth && scrim.height === innerHeight)) {
        failures.push(`the scrim is ${round(scrim.width)} x ${round(scrim.height)} at (${round(scrim.left)}, ${round(scrim.top)}), not the ${innerWidth} x ${innerHeight} viewport`);
      }
      if (box.top < 0 || box.left < 0 || box.right > innerWidth || box.bottom > innerHeight) {
        failures.push(`the dialog is ${round(box.width)} x ${round(box.height)} at (${round(box.left)}, ${round(box.top)}), outside the viewport`);
      }
      const centred = Math.abs((box.left + box.right) / 2 - innerWidth / 2) <= 1 &&
        Math.abs((box.top + box.bottom) / 2 - innerHeight / 2) <= 1;
      if (!centred) failures.push("the dialog is not centred in the viewport");
      if (wrap.style.position !== "") failures.push(`the container's inline position is "${wrap.style.position}", not untouched`);
      const described = `${position} scrim ${round(scrim.width)} x ${round(scrim.height)}; dialog ${round(box.left)},${round(box.top)} ${round(box.width)} x ${round(box.height)}`;
      dialog.close();
      dialog.destroy();
      return { failures, described };
    });
    console.log(`  collapsed container: ${measured.described}`);
    for (const line of measured.failures) console.log(`  FAIL ${line}`);
    assert.deepEqual(measured.failures, []);
    check("dialog: a collapsed container keeps the page's scrim and the dialog's viewport centring");
  }

  // ---------------------------------------------------------------- the side-sheet close under a page reset
  // Round 2 (#55): the close button got its `position` only from the state
  // layer's zero-specificity `:where()` rule, which a page rule like
  // `button { position: static }` (0,0,1) outranks. The button then went
  // static: the layer (`inset: 0`) covered the nearest positioned ancestor —
  // the whole sheet panel — and the 48 px target centred on that ancestor.
  // The button now carries its own `position: relative`, so both stay on it.
  await page.addStyleTag({ content: "button { position: static }" });
  await fresh(page, `<div id="reset-ltr" dir="ltr"></div><div id="reset-rtl" dir="rtl"></div>`);
  {
    const measured = await page.evaluate(async () => {
      type Close = { element: HTMLElement; open: () => void; close: () => void; destroy: () => void };
      const w = window as unknown as Window & { mtrl: { createSideSheet: (config: object) => Close } };
      const failures: string[] = [];
      const measured: string[] = [];
      const round = (value: number): string => value.toFixed(2);
      for (const dir of ["ltr", "rtl"] as const) {
        const wrap = document.getElementById(`reset-${dir}`) as HTMLElement;
        const sheet = w.mtrl.createSideSheet({ title: "Data tools", variant: "standard", content: "<p>Data tools</p>", width: 360, container: wrap });
        sheet.open();
        await new Promise((r) => setTimeout(r, 700));
        const button = sheet.element.querySelector(".mtrl-side-sheet__close") as HTMLElement;
        const box = button.getBoundingClientRect();
        const position = getComputedStyle(button).position;
        measured.push(`side sheet ${dir}: close button ${round(box.width)} x ${round(box.height)} at position ${position}`);
        if (position === "static") failures.push(`side sheet ${dir}: the close button is static under a page 'button { position: static }'`);
        const layer = getComputedStyle(button, "::before");
        measured.push(`side sheet ${dir}: layer ${layer.width} x ${layer.height} at position ${layer.position}`);
        if (Math.abs(parseFloat(layer.width) - box.width) > 0.5 || Math.abs(parseFloat(layer.height) - box.height) > 0.5) {
          failures.push(`side sheet ${dir}: the layer is ${layer.width} x ${layer.height}, not the button's own ${round(box.width)} x ${round(box.height)}`);
        }
        const reaches = (x: number, y: number): boolean => {
          const el = document.elementFromPoint(x, y);
          return !!el && (el === button || button.contains(el));
        };
        const cx = (box.left + box.right) / 2;
        const cy = (box.top + box.bottom) / 2;
        for (const side of ["left", "right", "top", "bottom"] as const) {
          const at = (d: number): [number, number] =>
            side === "left" ? [box.left - d, cy] : side === "right" ? [box.right + d, cy] : side === "top" ? [cx, box.top - d] : [cx, box.bottom + d];
          const [x3, y3] = at(3);
          if (!reaches(x3, y3)) failures.push(`side sheet ${dir}: the hit 3 px past the ${side} edge does not reach the button`);
          // As in the case above: a 48 box centred on the 40 px button changes
          // the hit exactly 4 px out; a target that escaped to the ancestor
          // changes it at the button's own edge instead.
          let change: number | null = null;
          for (let d = 1; d <= 64; d++) {
            const [x, y] = at(d);
            if (!reaches(x, y)) { change = d; break; }
          }
          if (change !== null && change < 4) failures.push(`side sheet ${dir}: the target's hit changes ${change} px past the ${side} edge, under the 4 px a 48 box needs`);
          measured.push(`side sheet ${dir}: target hit changes ${change === null ? "> 64 px" : `${change} px`} past the ${side} edge`);
        }
        sheet.close();
        sheet.destroy();
        sheet.element.remove();
      }
      return { failures, measured };
    });
    for (const line of measured.measured) console.log(`  ${line}`);
    for (const line of measured.failures) console.log(`  FAIL ${line}`);
    assert.deepEqual(measured.failures, []);
    check("side sheet: under a page 'button { position: static }', the close button keeps its own position, layer and 48 px target, ltr and rtl");
  }
  }

  assert.deepEqual(errors, [], "no page errors");
  // Printed once across the two CI rows: part a owns the name, part b still
  // asserts its own page errors above and fails its row on them.
  if (selected("a")) check("no page errors");
} finally {
  if (webkitBrowser) await webkitBrowser.close();
  else await browser.close();
}

console.log(`elements: ${checks} checks passed`);
}

// The script ran in Chromium and, for three of its parts, in WebKit. This
// line leaves the file out of Firefox; each describe names its own engines.
engines("chromium", "webkit");

test.describe("elements chromium + webkit", () => {
  engines("chromium", "webkit");
  for (const part of ["card-actions-gap", "menu-opening-focus", "menu-dense-padding"]) {
    test(`elements @${part}`, async ({ launch, browserName }) => {
      await runElements(launch, browserName, [part]);
    });
  }
});

test.describe("elements chromium", () => {
  engines("chromium");
  for (const part of ["a", "b"]) {
    test(`elements @${part}`, async ({ launch, browserName }) => {
      await runElements(launch, browserName, [part]);
    });
  }
});
