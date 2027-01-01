// Browser form submission and restoration have separate state.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
let client: string;

test.beforeAll(async () => {
  const styles = Object.fromEntries(["ripple", "text-field", "search", "menu", "select", "button", "progress", "checkbox", "scroll-field"].map(name => [name,
    sass.compileString(`@use "${name === "ripple" ? "utilities/" : "components/"}${name}";`, {
      loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent,
    }).css,
  ]));
  const entry = `
import { defineTextField } from "./elements/text-field";
import { setComponentDefaults } from "./core/config/global";
import { defineButton } from "./elements/button";
import { defineSearch } from "./elements/search";
import { defineSelect } from "./elements/select";
import { defineCheckbox } from "./elements/checkbox";
import { defineScrollField } from "./elements/scroll-field";
import { registerStyles } from "./elements/styles";
registerStyles(${JSON.stringify(styles)});
window.defineControls = () => { defineTextField(); defineSearch(); defineSelect(); defineButton(); defineCheckbox(); defineScrollField(); };
window.disableButtonsByDefault = () => setComponentDefaults("button", { disabled: true });
window.disableScrollFieldsByDefault = () => setComponentDefaults("scroll-field", { disabled: true });
`;
  const path = resolve(root, "src/form-control-state-fixture.ts");
  const build = await Bun.build({
    entrypoints: [path],
    format: "iife",
    target: "browser",
    plugins: [{
      name: "form-control-state-fixture",
      setup(plugin) {
        plugin.onResolve({ filter: /form-control-state-fixture\.ts$/ }, () => ({ path }));
        plugin.onLoad({ filter: /form-control-state-fixture\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
      },
    }],
  });
  assert.ok(build.success, String(build.logs));
  client = await build.outputs[0]!.text();
});

type Host = HTMLElement & {
  dirty: boolean;
  value: string;
  type?: string;
  formStateRestoreCallback: (state: string) => void;
};
type Write = { value: FormDataEntryValue | FormData | null; state: unknown; arguments: number };
declare global {
  interface Window {
    defineControls: () => void;
    disableButtonsByDefault: () => void;
    disableScrollFieldsByDefault: () => void;
    formControlWrites: Record<string, Write[]>;
  }
}

const synthetic = "Fixture entry";
const tagged = (tag: string, raw: string): string => `\x1em1:${tag}\x1f${raw}`;
const state = (page: Page, id: string) => page.locator("#" + id).evaluate((host: Host) => ({
  tag: host.localName,
  write: window.formControlWrites[host.id]?.at(-1),
  value: host.value,
  submitted: new FormData(document.querySelector("form")!).get(host.getAttribute("name")!),
  dirty: host.dirty,
}));

async function setup(
  page: Page, markup: string, beforeDefinition?: (page: Page) => Promise<void>, pendingState?: string,
): Promise<void> {
  await page.setContent(`<!doctype html><form>${markup}</form><input id="outside" aria-label="Outside">`);
  await page.addScriptTag({ content: client });
  await page.evaluate((pendingState) => {
    const owners = new WeakMap<ElementInternals, HTMLElement>();
    const attach = HTMLElement.prototype.attachInternals;
    const setFormValue = ElementInternals.prototype.setFormValue;
    window.formControlWrites = {};
    HTMLElement.prototype.attachInternals = function () {
      const internals = attach.call(this);
      owners.set(internals, this);
      if (pendingState && this.id === "field") (this as Host).formStateRestoreCallback(pendingState);
      return internals;
    };
    ElementInternals.prototype.setFormValue = function (value, state) {
      const host = owners.get(this);
      if (host?.id) (window.formControlWrites[host.id] ??= []).push({ value, state, arguments: arguments.length });
      return Reflect.apply(setFormValue, this, arguments);
    };
  }, pendingState);
  await beforeDefinition?.(page);
  await page.evaluate(() => window.defineControls());
}

async function edit(page: Page, id: string): Promise<void> {
  await page.locator("#" + id + " input").fill(synthetic);
  await page.locator("#outside").focus();
}

function expectValue(
  result: Awaited<ReturnType<typeof state>>,
  expectedState: string | null,
  value = synthetic,
): void {
  assert.equal(result.value, value);
  assert.equal(result.submitted, value);
  assert.deepEqual(result.write, {
    value, state: expectedState === null ? null : tagged(result.tag, expectedState), arguments: 2,
  });
}

const field = '<m-text-field id="field" name="query" value="Ada"></m-text-field>';
const button = '<button id="send" name="intent" value="send">Send</button>';

type Submission = { submitter: string | null; query: FormDataEntryValue | null; intent: FormDataEntryValue | null };
type EnterCase = {
  name: string;
  markup: string;
  disabledDefault?: boolean;
  external?: boolean;
  noKeydown?: boolean;
  cancel?: "input" | "host" | "form" | "document" | "window" | "button" | "awaited" | "later" | "capture";
  synthetic?: "composing" | "ordinary";
  expected?: { clicks?: string[]; submit?: Submission };
};

const withButton = { clicks: ["send"], submit: { submitter: "send", query: "Ada", intent: "send" } };
const withoutButton = { submit: { submitter: null, query: "Ada", intent: null } };
const implicitCases: EnterCase[] = [
  { name: "one field activates the native default button", markup: field + button, expected: withButton },
  { name: "several fields still activate the default button", markup: field + '<input name="other">' + button, expected: withButton },
  { name: "one field can submit without a button", markup: field, expected: withoutButton },
  { name: "buttonless submit works with a control named elements", markup: field + '<input name="elements" type="hidden">', expected: withoutButton },
  { name: "an image input can be the first submitter", markup: field + '<input id="image" type="image" alt="Send">' + button,
    expected: { clicks: ["image"], submit: { submitter: "image", query: "Ada", intent: null } } },
  { name: "a default button still runs constraint validation", markup: field.replace('name="query"', 'name="query" type="email"') + button,
    expected: { clicks: ["send"] } },
  { name: "a second native field blocks buttonless submission", markup: field + '<input name="other">' },
  { name: "a second custom field blocks buttonless submission", markup: field + '<m-text-field></m-text-field>' },
  { name: "hidden and textarea controls do not block buttonless submission", markup: field + '<input type="hidden"><textarea></textarea><m-text-field type="multiline"></m-text-field>', expected: withoutButton },
  { name: "the custom submit button activates through its host", markup: field + '<m-button id="send" type="submit">Send</m-button>' + button,
    expected: { ...withoutButton, clicks: ["send"] } },
  { name: "a custom button needs an explicit submit type", markup: field + '<m-button id="first">First</m-button>' + button, expected: withButton },
  { name: "a disabled default button stops submission", markup: field + '<button disabled>First</button>' + button },
  { name: "a disabled custom default button stops submission", markup: field + '<m-button type="submit" disabled>First</m-button>' + button },
  { name: "a submit button disabled by an app default stops Enter submission", disabledDefault: true,
    markup: field + '<m-button id="send" type="submit">Send</m-button>', expected: { clicks: ["send"] } },
  { name: "a readonly field can submit", markup: field.replace('name="query"', 'name="query" readonly') + button, expected: withButton },
  { name: "a disabled field does not submit", markup: field.replace('name="query"', 'name="query" disabled') + button, noKeydown: true },
  { name: "a fieldset-disabled custom default button stops submission", markup: field + '<fieldset disabled><m-button type="submit">First</m-button></fieldset>' + button },
  { name: "external text field and default button use the explicit form", markup: field + button, external: true, expected: withButton },
  { name: "Enter on textarea adds a newline", markup: field.replace('name="query"', 'type="multiline" name="query"') + button },
  { name: "composing Enter leaves the form alone", markup: field + button, synthetic: "composing" },
  { name: "synthetic Enter leaves the form alone", markup: field + button, synthetic: "ordinary" },
  { name: "cancelled default button click stops submission", markup: field + button, cancel: "button" },
  { name: "awaited keydown cancellation stops element submission in every engine", markup: field + button, cancel: "awaited" },
  { name: "cancellation in a later task misses submission", markup: field + button, cancel: "later", expected: withButton },
  { name: "host capture can stop Enter from reaching the shadow input", markup: field + button, cancel: "capture" },
  ...(["input", "host", "form", "document", "window"] as const).map(cancel => ({
    name: `Enter cancelled by the ${cancel} stops submission`, markup: field + button, cancel,
  })),
];

async function checkEnter(page: Page, row: EnterCase): Promise<void> {
  await setup(page, row.markup, async page => {
    if (row.disabledDefault) await page.evaluate(() => window.disableButtonsByDefault());
    if (!row.external) return;
    await page.evaluate(() => {
      const form = document.querySelector("form")!;
      form.id = "owner";
      for (const control of [document.getElementById("field")!, document.getElementById("send")!]) {
        control.setAttribute("form", form.id);
        form.before(control);
      }
      form.append(Object.assign(document.createElement("input"), { name: "elements", type: "hidden" }));
    });
  });
  const keyTarget = page.locator("#field :is(input, textarea)");
  const combined = await keyTarget.evaluateHandle((input, cancel) => {
    const owner = document.querySelector("form")!;
    const state: { keydowns: number; clicks: string[]; submissions: Submission[] } = { keydowns: 0, clicks: [], submissions: [] };
    document.addEventListener("click", e => state.clicks.push((e.target as Element).id));
    input.addEventListener("keydown", () => state.keydowns++);
    owner.addEventListener("submit", e => {
      e.preventDefault();
      const data = new FormData(owner, e.submitter);
      state.submissions.push({ submitter: e.submitter?.id ?? null, query: data.get("query"), intent: data.get("intent") });
    });
    if (cancel === "button") document.getElementById("send")!.addEventListener("click", e => e.preventDefault());
    else if (cancel === "capture") document.getElementById("field")!.addEventListener("keydown", e => e.stopPropagation(), true);
    else if (cancel === "awaited") window.addEventListener("keydown", async e => { await Promise.resolve(); e.preventDefault(); });
    else if (cancel === "later") window.addEventListener("keydown", e => { setTimeout(() => e.preventDefault()); });
    else if (cancel) {
      const target = { input, host: document.getElementById("field")!, form: owner, document, window }[cancel];
      target.addEventListener("keydown", e => e.preventDefault());
    }
    return state;
  }, row.cancel);
  await keyTarget.focus();
  if (row.synthetic) await keyTarget.dispatchEvent("keydown", {
    key: "Enter", isComposing: row.synthetic === "composing", bubbles: true, composed: true, cancelable: true,
  });
  else await page.keyboard.press("Enter");
  // An outer keydown listener can cancel after the component saw the event.
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 40)));
  const result = await combined.jsonValue();
  assert.equal(result.keydowns, row.cancel === "capture" || row.noKeydown ? 0 : 1);
  assert.deepEqual(result.submissions, row.expected?.submit ? [row.expected.submit] : []);
  assert.deepEqual(result.clicks, row.cancel === "button" ? ["send"] : row.expected?.clicks ?? []);
  if (row.name.startsWith("Enter on textarea")) assert.match(await keyTarget.inputValue(), /\n/);
}

const fieldsetCases = [
  ["text-field", "", 'value="Ada"', "Ada"],
  ["checkbox", "", 'checked value="yes"', "yes"],
  ["select", '<m-select-option value="apple">Apple</m-select-option>', 'value="apple"', "apple"],
  ["scroll-field", "", 'values="1,2" value="1"', "1"],
] as const;

async function checkFieldset(page: Page, row: typeof fieldsetCases[number], detached: boolean): Promise<void> {
  const [name, children, filled, value] = row;
  const tag = `m-${name}`;
  const markup = `<fieldset disabled>
    <legend><${tag} name="legend" ${filled}>${children}</${tag}></legend>
    <${tag} name="empty" required>${children}</${tag}>
    <${tag} name="filled" required ${filled}>${children}</${tag}>
    <${tag} name="own" disabled ${filled}>${children}</${tag}>
  </fieldset><fieldset></fieldset>`;
  await setup(page, detached ? "" : markup);
  const states = await page.evaluate(({ detached, markup }) => {
    const form = document.querySelector("form")!;
    if (detached) {
      const container = document.createElement("div");
      container.innerHTML = markup;
      form.append(...container.children);
    }
    const [off, on] = Array.from(form.querySelectorAll("fieldset"));
    const controls = Array.from(form.querySelectorAll("[name]")) as (HTMLElement & {
      disabled: boolean; internals: ElementInternals;
    })[];
    const [, empty, filled, own] = controls;
    const read = () => ({
      valid: form.checkValidity(),
      missing: empty!.internals.validity.valueMissing,
      enabled: controls.map(host => host.internals.willValidate),
      data: Object.fromEntries(new FormData(form)),
    });
    const initial = read();
    own!.disabled = false;
    filled!.disabled = false;
    const cleared = read();
    const ownAttribute = own!.hasAttribute("disabled");
    off!.disabled = false;
    const released = read();
    off!.disabled = true;
    on!.append(empty!, filled!, own!);
    const moved = read();
    off!.append(empty!, filled!, own!);
    return { initial, cleared, ownAttribute, released, moved, returned: read() };
  }, { detached, markup });
  const barred = {
    valid: true, enabled: [true, false, false, false], data: { legend: value },
  };
  const enabled = {
    valid: false, missing: true, enabled: [true, true, true, true],
    data: { legend: value, ...(name === "text-field" ? { empty: "" } : {}), filled: value, own: value },
  };
  for (const state of [states.initial, states.cleared, states.returned]) {
    const { missing: _, ...rest } = state;
    assert.deepEqual(rest, barred);
  }
  assert.equal(states.ownAttribute, false);
  assert.deepEqual(states.released, enabled);
  assert.deepEqual(states.moved, enabled);
}

async function checkNestedLegend(page: Page, detached: boolean, engine: string): Promise<void> {
  const markup = `<fieldset disabled><fieldset disabled>
    <legend><m-text-field name="field" value="Ada"></m-text-field><input name="native" value="Ada"></legend>
  </fieldset></fieldset>`;
  await setup(page, detached ? "" : markup);
  const states = await page.evaluate(({ detached, markup }) => {
    const form = document.querySelector("form")!;
    if (detached) {
      const container = document.createElement("div");
      container.innerHTML = markup;
      form.append(...container.children);
    }
    const outer = form.querySelector("fieldset")!;
    const host = form.querySelector("m-text-field")!;
    const native = form.querySelector<HTMLInputElement>('input[name="native"]')!;
    const read = () => {
      const data = new FormData(form);
      return {
        element: { disabled: host.component!.isDisabled(), willValidate: host.internals!.willValidate, entry: data.get("field") },
        native: { disabled: native.matches(":disabled"), willValidate: native.willValidate, entry: data.get("native") },
      };
    };
    const initial = read();
    const original = host.component;
    host.setAttribute("label", "New label");
    const rebuilt = host.component !== original;
    const afterRebuild = read();
    outer.disabled = false;
    const released = read();
    outer.disabled = true;
    const disabledAgain = read();
    outer.disabled = false;
    return { rebuilt, readings: [initial, afterRebuild, released, disabledAgain, read()] };
  }, { detached, markup });
  const native = states.readings.map(row => row.native);
  if (engine === "webkit") {
    const readings = native.map(row => `${row.disabled}/${row.willValidate}/${row.entry}`);
    console.log(`webkit | nested legend ${detached ? "detached" : "HTML"} | native disabled/willValidate/entry: ${readings.join(" ")}`);
  }
  assert.equal(states.rebuilt, true);
  assert.deepEqual(states.readings.map(row => row.element), native);
  if (engine === "chromium" || engine === "firefox") {
    const disabled = { disabled: true, willValidate: false, entry: null };
    const enabled = { disabled: false, willValidate: true, entry: "Ada" };
    assert.deepEqual(native, [disabled, disabled, enabled, disabled, enabled]);
  }
}

async function checkScrollDisabled(page: Page, disabled: boolean): Promise<void> {
  await setup(page, '<fieldset disabled><m-scroll-field name="choice" values="1,2" value="1"></m-scroll-field></fieldset>');
  const states = await page.evaluate(disabled => {
    const fieldset = document.querySelector("fieldset")!;
    const host = document.querySelector("m-scroll-field")!;
    const read = () => ({
      attribute: host.hasAttribute("disabled"), disabled: host.component!.isDisabled(),
      entry: new FormData(document.querySelector("form")!).get("choice"),
    });
    host.component!.setDisabled(disabled);
    const during = read();
    fieldset.disabled = false;
    return { during, released: read() };
  }, disabled);
  assert.deepEqual(states.during, { attribute: disabled, disabled: true, entry: null });
  assert.deepEqual(states.released, { attribute: disabled, disabled, entry: disabled ? null : "1" });
}

async function checkRebuild(page: Page, name: "text-field" | "scroll-field"): Promise<void> {
  await setup(page, `<fieldset disabled><m-${name} name="field"></m-${name}></fieldset>`);
  const states = await page.evaluate(name => {
    const fieldset = document.querySelector("fieldset")!;
    const host = document.querySelector(name === "text-field" ? "m-text-field" : "m-scroll-field")!;
    const original = host.component!;
    const before = original.isDisabled();
    if (name === "text-field") host.setAttribute("label", "New label");
    else host.setAttribute("size", "large");
    const rebuilt = host.component !== original;
    const after = host.component!.isDisabled();
    fieldset.disabled = false;
    return { before, rebuilt, after, released: host.component!.isDisabled() };
  }, name);
  assert.deepEqual(states, { before: true, rebuilt: true, after: true, released: false });
}

test("form control state", async ({ launchBrowser, browserName: name }) => {
  const failures: string[] = [];
  let passed = 0;
  const browser = await launchBrowser();
  const check = async (label: string, run: (page: Page) => Promise<void>): Promise<void> => {
    const page = await browser.newPage();
    page.setDefaultTimeout(5_000);
    try {
      await run(page);
      passed++;
      console.log(`${name} | ${label} | passed`);
    } catch (error) {
      failures.push(`${name} | ${label} | ${String(error)}`);
    } finally {
      await page.close();
    }
  };
  try {
    for (const row of implicitCases) await check(row.name, page => checkEnter(page, row));
    for (const row of fieldsetCases) {
      for (const detached of [false, true]) {
        await check(`${row[0]} in a fieldset, ${detached ? "detached" : "HTML"}`, page => checkFieldset(page, row, detached));
      }
    }
    for (const detached of [false, true]) {
      await check(`nested disabled fieldsets with a first legend, ${detached ? "detached" : "HTML"}`, page => checkNestedLegend(page, detached, name));
    }
    for (const disabled of [false, true]) {
      await check(`scroll field setDisabled(${disabled}) in a disabled fieldset`, page => checkScrollDisabled(page, disabled));
    }
    await check("removing scroll field disabled keeps the inner control disabled by the fieldset", async page => {
      await setup(page, '<fieldset disabled><m-scroll-field disabled values="1,2"></m-scroll-field></fieldset>');
      const state = await page.evaluate(() => {
        const host = document.querySelector("m-scroll-field")!;
        host.removeAttribute("disabled");
        return {
          own: host.disabled, effective: host.isDisabled(),
          inner: host.shadowRoot!.querySelector("input")!.disabled,
        };
      });
      assert.deepEqual(state, { own: false, effective: true, inner: true });
    });
    for (const withDefault of [false, true]) {
      await check(`scroll field returns to a disabled fieldset after attribute removal (default=${withDefault})`, async page => {
        await setup(page, '<m-scroll-field disabled values="1,2"></m-scroll-field><fieldset disabled></fieldset>',
          withDefault ? p => p.evaluate(() => window.disableScrollFieldsByDefault()) : undefined);
        const state = await page.evaluate(() => {
          const host = document.querySelector("m-scroll-field")!;
          const fieldset = document.querySelector("fieldset")!;
          host.remove();
          host.setAttribute("size", "large");
          host.removeAttribute("disabled");
          const pending = host.disabled;
          fieldset.append(host);
          const read = () => ({
            own: host.disabled, effective: host.isDisabled(),
            inner: host.shadowRoot!.querySelector("input")!.disabled,
          });
          const during = read();
          fieldset.disabled = false;
          return { pending, during, released: read() };
        });
        assert.deepEqual(state, {
          pending: withDefault ? false : undefined,
          during: { own: false, effective: true, inner: true },
          released: { own: false, effective: false, inner: false },
        });
      });
    }
    await check("writing back scroll field disabled does not copy the fieldset state", async page => {
      await setup(page, '<fieldset disabled><m-scroll-field values="1,2"></m-scroll-field></fieldset>');
      const state = await page.evaluate(() => {
        const host = document.querySelector("m-scroll-field")!;
        const read = () => ({ attribute: host.hasAttribute("disabled"), effective: host.isDisabled() });
        const own = host.disabled;
        host.disabled = own;
        const during = read();
        host.closest("fieldset")!.disabled = false;
        return { during, released: read() };
      });
      assert.deepEqual(state, {
        during: { attribute: false, effective: true },
        released: { attribute: false, effective: false },
      });
    });
    for (const control of ["text-field", "scroll-field"] as const) {
      await check(`rebuild ${control} in a disabled fieldset`, page => checkRebuild(page, control));
    }
  await check("an edited value changes before submit", async page => {
    for (const native of [true, false]) {
      const markup = native ? '<input id="field" name="query" value="Ada">' : field;
      await setup(page, markup + button);
      const trace = await page.evaluateHandle(() => {
        const events: string[] = [];
        const target = document.getElementById("field")!;
        for (const type of ["input", "change"]) target.addEventListener(type, () => events.push(type));
        document.querySelector("form")!.addEventListener("submit", event => {
          event.preventDefault();
          events.push(`submit:${new FormData(event.currentTarget as HTMLFormElement).get("query")}`);
        });
        return events;
      });
      await page.locator(native ? "#field" : "#field input").fill("Ada Lovelace");
      await page.keyboard.press("Enter");
      await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 40)));
      assert.deepEqual(await trace.jsonValue(), ["input", "change", "submit:Ada Lovelace"], native ? "native" : "element");
    }
  });
  await check("held Enter and Shift submit, Ctrl Alt and Meta do not", async page => {
    await setup(page, field + button);
    const trace = await page.evaluateHandle(() => {
      const state = { count: 0 };
      document.querySelector("form")!.addEventListener("submit", event => { event.preventDefault(); state.count++; });
      return state;
    });
    await page.locator("#field input").focus();
    await page.keyboard.down("Enter");
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 40)));
    assert.equal((await trace.jsonValue()).count, 2);
    await page.keyboard.press("Shift+Enter");
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 40)));
    assert.equal((await trace.jsonValue()).count, 3);
    for (const key of ["Control+Enter", "Alt+Enter", "Meta+Enter"]) {
      await page.keyboard.press(key);
      await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 40)));
      assert.equal((await trace.jsonValue()).count, 3, key);
    }
  });
  await check("a host custom error survives fieldset release until an edit", async page => {
    await setup(page, `<fieldset>${field}</fieldset>`);
    const released = await page.locator("#field").evaluate((host: HTMLElement & { internals: ElementInternals }) => {
      const { internals } = host;
      internals.setValidity({ customError: true }, "Set by the app");
      const fieldset = host.closest("fieldset")!;
      fieldset.disabled = true;
      fieldset.disabled = false;
      return { message: internals.validationMessage, valid: internals.form!.checkValidity() };
    });
    assert.deepEqual(released, { message: "Set by the app", valid: false });
    await edit(page, "field");
    assert.equal(await page.locator("form").evaluate(form => (form as HTMLFormElement).checkValidity()), true);
  });
  await check("a host custom error survives entering a barred state", async page => {
    await setup(page, field);
    const result = await page.locator("#field").evaluate((host: HTMLElement & { internals: ElementInternals }) => {
      const { internals } = host;
      internals.setValidity({ customError: true }, "Set by the app");
      host.setAttribute("readonly", "");
      return [internals.willValidate, internals.validity.customError];
    });
    assert.deepEqual(result, [false, true]);
  });
  if (name === "chromium") await check("trusted IME Enter leaves the form alone", async page => {
    await setup(page, field + button);
    const trace = await page.evaluateHandle(() => {
      const events: Array<{ composing: boolean; trusted: boolean }> = [];
      const result = { events, submits: 0 };
      document.addEventListener("keydown", event => {
        if (event.key === "Enter") events.push({ composing: event.isComposing, trusted: event.isTrusted });
      });
      document.querySelector("form")!.addEventListener("submit", event => { event.preventDefault(); result.submits++; });
      return result;
    });
    await page.locator("#field input").focus();
    const session = await page.context().newCDPSession(page);
    await session.send("Input.imeSetComposition", { text: "あ", selectionStart: 1, selectionEnd: 1 });
    await page.keyboard.press("Enter");
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 40)));
    assert.deepEqual(await trace.jsonValue(), { events: [{ composing: true, trusted: true }], submits: 0 });
  });
  await check("barred malformed email clears mirrored validity and keeps its value", async page => {
    const errors: Error[] = [];
    page.on("pageerror", error => errors.push(error));
    const input = '<m-text-field id="field" name="email" type="email" value="nope" pattern="[a-z]+@[a-z]+" readonly></m-text-field>';
    await setup(page, input);
    const states = await page.locator("#field").evaluate((host: HTMLElement & {
      internals: ElementInternals; disabled: boolean; readOnly?: boolean;
    }) => {
      const read = () => [host.internals.willValidate, host.internals.validity.valid, host.internals.validity.typeMismatch];
      const readonly = read();
      host.removeAttribute("readonly");
      const editable = read();
      host.setAttribute("readonly", "");
      const readonlyAgain = read();
      host.removeAttribute("readonly");
      host.disabled = true;
      const disabled = read();
      host.disabled = false;
      return { readonly, editable, readonlyAgain, disabled, enabled: read(), data: new FormData(host.internals.form!).get("email") };
    });
    assert.deepEqual(errors.map(error => error.message), []);
    assert.deepEqual(states, {
      readonly: [false, true, false], editable: [true, false, true],
      readonlyAgain: [false, true, false], disabled: [false, true, false],
      enabled: [true, false, true], data: "nope",
    });
  });
  await check("field keeps its submission value with explicit null state", async page => {
    await setup(page, '<m-text-field id="field" name="field" type="password"></m-text-field>');
    await edit(page, "field");
    expectValue(await state(page, "field"), null);
    await page.locator("#field").evaluate(host => host.setAttribute("type", "text"));
    expectValue(await state(page, "field"), null);
  });
  await check("protected fields ignore incoming state without becoming dirty", async page => {
    await setup(page, '<m-text-field id="field" name="field" type="password" value="Seed"></m-text-field>');
    const writes = await page.evaluate(() => window.formControlWrites.field!.length);
    await page.locator("#field").evaluate((host: Host) => host.formStateRestoreCallback("Restoration fixture"));
    const result = await state(page, "field");
    expectValue(result, null, "Seed");
    assert.equal(result.dirty, false);
    assert.equal(await page.evaluate(() => window.formControlWrites.field!.length), writes);
  });
  await check("changing the type withdraws prior state in both directions", async page => {
    await setup(page, '<m-text-field id="field" name="field" type="text"></m-text-field>');
    await edit(page, "field");
    expectValue(await state(page, "field"), synthetic);
    for (const type of ["password", "text", "password", "text"]) {
      await page.locator("#field").evaluate((host, next) => host.setAttribute("type", next), type);
      expectValue(await state(page, "field"), null);
    }
  });
  await check("a pre-definition type property wins for restore eligibility", async page => {
    await setup(page, '<m-text-field id="field" name="field" value="Seed"></m-text-field>', async page => {
      await page.locator("#field").evaluate((host: Host) => { host.type = " PaSsWoRd "; });
    }, "Pending fixture");
    await page.locator("#field").evaluate((host: Host) => host.formStateRestoreCallback("Restoration fixture"));
    const result = await state(page, "field");
    expectValue(result, null, "Seed");
    assert.equal(result.dirty, false);
  });
  await check("ordinary text retains its form restoration state", async page => {
    await setup(page, '<m-text-field id="field" name="field"></m-text-field>');
    await edit(page, "field");
    expectValue(await state(page, "field"), synthetic);
    await page.locator("#field").evaluate((host: Host) => host.formStateRestoreCallback("Restoration fixture"));
    expectValue(await state(page, "field"), "Restoration fixture", "Restoration fixture");
  });
  await check("the field preference withdraws state and leaves the form value", async page => {
    await setup(page, '<m-text-field id="field" name="field"></m-text-field>');
    await edit(page, "field");
    expectValue(await state(page, "field"), synthetic);
    await page.locator("#field").evaluate(host => host.setAttribute("autocomplete", "off"));
    expectValue(await state(page, "field"), null);
    await page.locator("#field").evaluate((host: Host) => host.formStateRestoreCallback("Restoration fixture"));
    expectValue(await state(page, "field"), null);
    await page.locator("#field").evaluate(host => host.setAttribute("autocomplete", "one-time-code"));
    expectValue(await state(page, "field"), synthetic);
  });
  await check("the form owner preference is left to the browser", async page => {
    await setup(page, '<m-text-field id="field" name="field" autocomplete="on"></m-text-field>', async page => {
      await page.evaluate(() => {
        const form = document.querySelector("form")!;
        form.id = "owner";
        form.setAttribute("autocomplete", "off");
        const host = document.getElementById("field")!;
        host.setAttribute("form", form.id);
        document.body.append(host);
      });
    });
    await edit(page, "field");
    expectValue(await state(page, "field"), synthetic);
    await page.locator("#field").evaluate(host => host.setAttribute("autocomplete", "off"));
    expectValue(await state(page, "field"), null);
  });
  await check("search uses its ordinary text value and select stores only the option", async page => {
    await setup(page, `
      <m-search id="search" name="search" no-expand-on-focus></m-search>
      <m-select id="select" name="select" value="apple">
        <m-select-option value="apple">Apple</m-select-option>
        <m-select-option value="pear">Pear</m-select-option>
      </m-select>`);
    assert.equal(await page.locator("#search input").evaluate((input: HTMLInputElement) => input.type), "text");
    await page.locator("#search").evaluate((host: Host, value) => { host.value = value; }, synthetic);
    expectValue(await state(page, "search"), synthetic);
    const select = page.locator("#select input");
    await select.press("ArrowDown");
    await select.press("p");
    const before = await state(page, "select");
    expectValue(before, "apple", "apple");
    await page.waitForFunction(() => {
      const root = document.getElementById("select")!.shadowRoot!;
      const active = root.querySelector("input")?.getAttribute("aria-activedescendant");
      return active && root.getElementById(active)?.getAttribute("data-id") === "pear";
    });
      await select.press("Enter");
      expectValue(await state(page, "select"), "pear", "pear");
    });
  } finally {
    await browser.close();
  }
  console.log(`${passed} passed, ${failures.length} failed`);
  assert.equal(failures.length, 0, failures.join("\n"));
});
