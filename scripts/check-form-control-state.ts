// Browser form submission and restoration have separate state.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";

const root = resolve(import.meta.dir, "..");
const styles = Object.fromEntries(["ripple", "text-field", "search", "menu", "select", "button", "progress"].map(name => [name,
  sass.compileString(`@use "${name === "ripple" ? "utilities/" : "components/"}${name}";`, {
    loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent,
  }).css,
]));
const entry = `
import { defineTextField } from "./elements/text-field";
import { defineButton } from "./elements/button";
import { defineSearch } from "./elements/search";
import { defineSelect } from "./elements/select";
import { registerStyles } from "./elements/styles";
registerStyles(${JSON.stringify(styles)});
window.defineControls = () => { defineTextField(); defineSearch(); defineSelect(); defineButton(); };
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
const client = await build.outputs[0]!.text();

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
    formControlWrites: Record<string, Write[]>;
  }
}

const synthetic = "Fixture entry";
const state = (page: Page, id: string) => page.locator("#" + id).evaluate((host: Host) => ({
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
  assert.deepEqual(result.write, { value, state: expectedState, arguments: 2 });
}

const field = '<m-text-field id="field" name="query" value="Ada"></m-text-field>';
const button = '<button id="send" name="intent" value="send">Send</button>';

type Submission = { submitter: string | null; query: FormDataEntryValue | null; intent: FormDataEntryValue | null };
type EnterCase = {
  name: string;
  markup: string;
  external?: boolean;
  noKeydown?: boolean;
  cancel?: "input" | "form" | "window" | "button" | "awaited" | "later" | "capture";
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
  { name: "a readonly field can submit", markup: field.replace('name="query"', 'name="query" readonly') + button, expected: withButton },
  { name: "a disabled field does not submit", markup: field.replace('name="query"', 'name="query" disabled') + button, noKeydown: true },
  { name: "a fieldset-disabled custom default button stops submission", markup: field + '<fieldset disabled><m-button type="submit">First</m-button></fieldset>' + button },
  { name: "external text field and default button use the explicit form", markup: field + button, external: true, expected: withButton },
  { name: "Enter on textarea adds a newline", markup: field.replace('name="query"', 'type="multiline" name="query"') + button },
  { name: "composing Enter leaves the form alone", markup: field + button, synthetic: "composing" },
  { name: "synthetic Enter leaves the form alone", markup: field + button, synthetic: "ordinary" },
  { name: "cancelled default button click stops submission", markup: field + button, cancel: "button" },
  { name: "awaited keydown cancellation follows native behavior", markup: field + button, cancel: "awaited" },
  { name: "cancellation in a later task misses submission", markup: field + button, cancel: "later", expected: withButton },
  { name: "host capture can stop Enter from reaching the shadow input", markup: field + button, cancel: "capture" },
  ...(["input", "form", "window"] as const).map(cancel => ({
    name: `Enter cancelled by the ${cancel} stops submission`, markup: field + button, cancel,
  })),
];

async function checkEnter(page: Page, row: EnterCase, native = false): Promise<void> {
  await setup(page, row.markup, async page => {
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
  const keyTarget = page.locator(native ? "#field" : "#field :is(input, textarea)");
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
    else if (cancel === "later") window.addEventListener("keydown", e => { setTimeout(() => e.preventDefault()); }, true);
    else if (cancel) (cancel === "input" ? input : cancel === "form" ? owner : window)
      .addEventListener("keydown", e => e.preventDefault());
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

const failures: string[] = [];
let passed = 0;
for (const [name, engine] of Object.entries({ chromium, firefox, webkit })) {
  const browser = await engine.launch();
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
    for (const row of implicitCases) await check(row.name, async page => {
      if (row.cancel === "awaited") {
        // Firefox submits before the promise continuation. Chromium and WebKit
        // give it a chance to cancel, as the native control establishes here.
        const expected = name === "firefox" ? withButton : undefined;
        await checkEnter(page, { ...row, markup: '<input id="field" name="query" value="Ada">' + button, expected }, true);
        await checkEnter(page, { ...row, expected });
      } else await checkEnter(page, row);
    });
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
    await check("held and modified Enter match a native input", async page => {
      const results: number[][] = [];
      for (const native of [true, false]) {
        const markup = native ? '<input id="field" name="query" value="Ada">' : field;
        await setup(page, markup + button);
        const trace = await page.evaluateHandle(() => {
          const state = { count: 0 };
          document.querySelector("form")!.addEventListener("submit", event => { event.preventDefault(); state.count++; });
          return state;
        });
        await page.locator(native ? "#field" : "#field input").focus();
        const counts: number[] = [];
        await page.keyboard.down("Enter");
        await page.keyboard.down("Enter");
        await page.keyboard.up("Enter");
        await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 40)));
        counts.push((await trace.jsonValue()).count);
        for (const key of ["Shift+Enter", "Control+Enter", "Alt+Enter", "Meta+Enter"]) {
          await page.keyboard.press(key);
          await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 40)));
          counts.push((await trace.jsonValue()).count);
        }
        results.push(counts);
      }
      assert.deepEqual(results[1], results[0]);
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
}
console.log(`${passed} passed, ${failures.length} failed`);
assert.equal(failures.length, 0, failures.join("\n"));
