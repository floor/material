// Verifies #2348: changing <m-text-field type> keeps focus.
// Single-line types update the input in place (caret/selection and icon focus
// survive); a change to or from multiline rebuilds the control and returns
// focus to the new field when the old one had it. Password protection, values
// and form reset stay as before. Runs in Chromium, Firefox and WebKit.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { engines, test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
let css: string;
let client: string;

test.beforeAll(async () => {
  const styles = Object.fromEntries(["ripple", "text-field"].map(name => [name,
    sass.compileString(`@use "${name === "ripple" ? "utilities/" : "components/"}${name}";`, {
      loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent,
    }).css,
  ]));
  const entry = resolve(root, "__text_field_type_focus_entry.ts");
  const build = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "text-field-type-focus-entry",
      setup(builder) {
        builder.onResolve({ filter: /__text_field_type_focus_entry\.ts$/ }, () => ({ path: entry }));
        builder.onLoad({ filter: /__text_field_type_focus_entry\.ts$/ }, () => ({
          contents: `
import { defineTextField } from ${JSON.stringify(resolve(root, "src/elements/text-field.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
registerStyles(${JSON.stringify(styles)});
window.__defineField = defineTextField;
`,
          loader: "ts",
        }));
      },
    }],
  });
  assert.ok(build.success, String(build.logs));
  client = await build.outputs[0]!.text();
  css = Object.values(styles).join("\n");
});

type FieldHost = HTMLElement & {
  value: string;
  internals: ElementInternals;
  formStateRestoreCallback(state: string): void;
};

type FixtureWindow = Window & {
  __defineField: () => void;
};

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setContent(`<!doctype html><html data-theme="baseline"><head><meta charset="utf-8"><style>${css}\n.mtrl-text-field, .mtrl-text-field * { transition: none !important; }</style></head><body></body></html>`);
  await page.addScriptTag({ content: client });
  await page.evaluate(() => {
    const w = window as unknown as FixtureWindow;
    w.__defineField();
    const icon = '<svg viewBox="0 0 24 24"><path d="M12 5C7 5 3 8 3 12s4 7 9 7 9-3 9-7-4-7-9-7Z"/></svg>';
    const field = (id: string, attrs: Record<string, string> = {}) => {
      const host = document.createElement("m-text-field");
      host.id = id;
      host.setAttribute("name", id);
      host.setAttribute("label", id);
      for (const [name, value] of Object.entries(attrs)) host.setAttribute(name, value);
      return host;
    };
    const form = document.createElement("form");
    form.id = "pw-form";
    const pw = field("pw", {
      type: "password", value: "secret",
      "trailing-icon": icon, "trailing-icon-label": "Show password",
    });
    pw.addEventListener("trailing", () => {
      const show = pw.getAttribute("type") === "password";
      pw.setAttribute("type", show ? "text" : "password");
      pw.setAttribute("trailing-icon-label", show ? "Hide password" : "Show password");
    });
    form.append(pw);
    document.body.append(form);

    const resetForm = document.createElement("form");
    resetForm.id = "reset-form";
    resetForm.append(field("rf", { value: "Seed" }));
    document.body.append(resetForm);

    const pressForm = document.createElement("form");
    pressForm.id = "press-form";
    const press = field("press", {
      type: "password", value: "secret",
      "trailing-icon": icon, "trailing-icon-label": "Show password",
    });
    press.addEventListener("trailing", () => {
      const show = press.getAttribute("type") === "password";
      press.setAttribute("type", show ? "text" : "password");
      press.setAttribute("trailing-icon-label", show ? "Hide password" : "Show password");
    });
    pressForm.append(press);
    document.body.append(pressForm);

    const numberForm = document.createElement("form");
    numberForm.id = "number-form";
    numberForm.append(field("number", { type: "text", value: "abc", label: "Number" }));
    const dateForm = document.createElement("form");
    dateForm.id = "date-form";
    dateForm.append(field("date", { type: "text", value: "abc", label: "Date" }));
    document.body.append(numberForm, dateForm, field("badnum", { type: "number", label: "Invalid number" }));

    document.body.append(
      field("caret", { type: "password", value: "secret" }),
      field("mf", { value: "hello" }),
      field("plain", { type: "text", value: "plain" }),
      field("emptyref", { type: "text", value: "" }),
      Object.assign(document.createElement("button"), { id: "outside", type: "button", textContent: "Outside" }),
    );
  });
  return errors;
}

engines("chromium", "firefox", "webkit");

test("text-field type changes keep focus and protection", async ({ launchBrowser, browserName }) => {
  const browser = await launchBrowser();
  const page = await browser.newPage();
  const errors = await open(page);
  try {
    // 1. Show/hide password from the trailing icon keeps the same button and input focused.
    const iconToggle = await page.evaluate(() => {
      const host = document.getElementById("pw") as FieldHost;
      const root = host.shadowRoot!;
      const input = root.querySelector("input")!;
      const button = root.querySelector("button")!;
      button.focus();
      const focusedBefore = root.activeElement === button && document.activeElement === host;
      button.click();
      const reveal = {
        focused: root.activeElement === button,
        sameButton: root.querySelector("button") === button,
        sameInput: root.querySelector("input") === input,
        type: input.type,
        value: input.value,
        label: button.getAttribute("aria-label"),
      };
      button.click();
      const hide = {
        focused: root.activeElement === button,
        sameButton: root.querySelector("button") === button,
        sameInput: root.querySelector("input") === input,
        type: input.type,
        value: input.value,
        label: button.getAttribute("aria-label"),
      };
      return { focusedBefore, reveal, hide };
    });
    assert.equal(iconToggle.focusedBefore, true);
    assert.equal(iconToggle.reveal.focused, true, `${browserName}: reveal keeps button focus`);
    assert.equal(iconToggle.reveal.sameButton, true, `${browserName}: reveal keeps the button node`);
    assert.equal(iconToggle.reveal.sameInput, true, `${browserName}: reveal keeps the input node`);
    assert.equal(iconToggle.reveal.type, "text");
    assert.equal(iconToggle.reveal.value, "secret");
    assert.equal(iconToggle.reveal.label, "Hide password");
    assert.equal(iconToggle.hide.focused, true, `${browserName}: hide keeps button focus`);
    assert.equal(iconToggle.hide.sameButton, true);
    assert.equal(iconToggle.hide.sameInput, true);
    assert.equal(iconToggle.hide.type, "password");
    assert.equal(iconToggle.hide.value, "secret");
    assert.equal(iconToggle.hide.label, "Show password");

    // 1b. Pressing the trailing button keeps focus on it even when the unfocused input still has a selection.
    await page.evaluate(() => {
      const host = document.getElementById("press") as FieldHost;
      const root = host.shadowRoot!;
      const input = root.querySelector("input") as HTMLInputElement;
      input.focus();
      input.setSelectionRange(1, 4, "backward");
    });
    await page.locator("#press").locator("button").click();
    const pressed = await page.evaluate(() => {
      const host = document.getElementById("press") as FieldHost;
      const root = host.shadowRoot!;
      const input = root.querySelector("input") as HTMLInputElement;
      const button = root.querySelector("button")!;
      return {
        buttonFocused: root.activeElement === button && document.activeElement === host,
        inputFocused: root.activeElement === input,
        type: input.type,
        value: input.value,
        selection: [input.selectionStart, input.selectionEnd],
      };
    });
    assert.equal(pressed.buttonFocused, true, `${browserName}: pressing the button keeps focus on the button`);
    assert.equal(pressed.inputFocused, false, `${browserName}: an unfocused input is not refocused`);
    assert.equal(pressed.type, "text");
    assert.equal(pressed.value, "secret");

    // 2. A focused input keeps focus, caret and selection across single-line type changes.
    const caret = await page.evaluate(() => {
      const host = document.getElementById("caret") as FieldHost;
      const root = host.shadowRoot!;
      const input = root.querySelector("input") as HTMLInputElement;
      input.focus();
      input.setSelectionRange(1, 4, "backward");
      host.setAttribute("type", "text");
      const afterText = {
        focused: root.activeElement === input && document.activeElement === host,
        same: root.querySelector("input") === input,
        type: input.type,
        value: input.value,
        selection: [input.selectionStart, input.selectionEnd, input.selectionDirection],
        dir: input.getAttribute("dir"),
      };
      host.setAttribute("type", "email");
      const afterEmail = {
        focused: root.activeElement === input,
        type: input.type,
        value: input.value,
        dir: input.getAttribute("dir"),
      };
      return { afterText, afterEmail };
    });
    assert.deepEqual(caret.afterText, {
      focused: true, same: true, type: "text", value: "secret",
      selection: [1, 4, "backward"], dir: "auto",
    }, `${browserName}: single-line type change keeps input, caret and selection`);
    assert.deepEqual(caret.afterEmail, { focused: true, type: "email", value: "secret", dir: "ltr" }, `${browserName}: email reapplies the dir default`);

    // 3. To and from multiline returns focus to the rebuilt control, and a field that had no focus stays unfocused.
    const multiline = await page.evaluate(() => {
      const host = document.getElementById("mf") as FieldHost;
      const root = host.shadowRoot!;
      const input = root.querySelector("input") as HTMLInputElement;
      input.focus();
      input.setSelectionRange(1, 3, "forward");
      host.setAttribute("type", "multiline");
      const textarea = root.querySelector("textarea") as HTMLTextAreaElement | null;
      const toMultiline = {
        focused: !!textarea && root.activeElement === textarea && document.activeElement === host,
        tag: textarea?.localName ?? null,
        value: textarea?.value ?? null,
        selection: textarea ? [textarea.selectionStart, textarea.selectionEnd] : [],
      };
      textarea?.focus();
      host.setAttribute("type", "text");
      const back = root.querySelector("input") as HTMLInputElement | null;
      const toText = {
        focused: !!back && root.activeElement === back && document.activeElement === host,
        tag: back?.localName ?? null,
        value: back?.value ?? null,
      };
      const outside = document.getElementById("outside") as HTMLButtonElement;
      outside.focus();
      host.setAttribute("type", "multiline");
      const unfocusedChange = {
        outsideFocused: document.activeElement === outside,
        hostFocused: root.activeElement !== null,
        tag: root.querySelector("textarea")?.localName ?? null,
      };
      return { toMultiline, toText, unfocusedChange };
    });
    assert.equal(multiline.toMultiline.focused, true, `${browserName}: converting to multiline returns focus`);
    assert.equal(multiline.toMultiline.tag, "textarea");
    assert.equal(multiline.toMultiline.value, "hello");
    assert.deepEqual(multiline.toMultiline.selection, [1, 3]);
    assert.equal(multiline.toText.focused, true, `${browserName}: converting from multiline returns focus`);
    assert.equal(multiline.toText.tag, "input");
    assert.equal(multiline.toText.value, "hello");
    assert.deepEqual(multiline.unfocusedChange, { outsideFocused: true, hostFocused: false, tag: "textarea" }, `${browserName}: an unfocused field does not steal focus on rebuild`);

    // 3b. Switching text "abc" to number or date empties the value and follows through state, label and form value.
    const sanitized = await page.evaluate(async () => {
      const read = (id: string, formId: string) => {
        const host = document.getElementById(id) as FieldHost;
        const root = host.shadowRoot!;
        const input = root.querySelector("input") as HTMLInputElement;
        const field = root.querySelector(".mtrl-text-field") as HTMLElement;
        const label = root.querySelector(".mtrl-text-field__label") as HTMLElement;
        return {
          value: host.value,
          inputValue: input.value,
          empty: field.classList.contains("mtrl-text-field--empty"),
          labelTransform: getComputedStyle(label).transform,
          submitted: new FormData(document.getElementById(formId) as HTMLFormElement).get(id),
        };
      };
      const emptyRef = document.getElementById("emptyref") as FieldHost;
      const emptyLabel = getComputedStyle(emptyRef.shadowRoot!.querySelector(".mtrl-text-field__label") as HTMLElement).transform;
      const before = { number: read("number", "number-form"), date: read("date", "date-form") };
      document.getElementById("number")!.setAttribute("type", "number");
      document.getElementById("date")!.setAttribute("type", "date");
      // Let the label's float transition settle before reading its transform.
      await new Promise(resolve => setTimeout(resolve, 400));
      const after = { number: read("number", "number-form"), date: read("date", "date-form") };
      return { before, after, emptyLabel };
    });
    assert.notEqual(sanitized.before.number.labelTransform, sanitized.emptyLabel, `${browserName}: a populated label floats`);
    assert.notEqual(sanitized.before.date.labelTransform, sanitized.emptyLabel, `${browserName}: a populated date label floats`);
    assert.equal(sanitized.before.number.submitted, "abc");
    assert.equal(sanitized.before.date.submitted, "abc");
    // Empty number has no visible format text, so its label rests; an empty
    // date still shows the browser's mm/dd/yyyy text, so its label must stay floated.
    assert.deepEqual(sanitized.after.number, {
      value: "", inputValue: "", empty: true,
      labelTransform: sanitized.emptyLabel, submitted: "",
    }, `${browserName}: text to number empties value, field state, label and form value`);
    assert.deepEqual(sanitized.after.date, {
      value: "", inputValue: "", empty: true,
      labelTransform: sanitized.before.date.labelTransform, submitted: "",
    }, `${browserName}: text to date empties value but keeps the label floated over the format text`);

    // 3c. Invalid number text ("e") leaves value empty but text visible; unfocused label stays floated.
    await page.locator("#badnum").locator("input").click();
    await page.keyboard.type("e");
    await page.locator("#outside").focus();
    await page.waitForTimeout(400);
    const badNumber = await page.evaluate(() => {
      const host = document.getElementById("badnum") as FieldHost;
      const root = host.shadowRoot!;
      const input = root.querySelector("input") as HTMLInputElement;
      const field = root.querySelector(".mtrl-text-field") as HTMLElement;
      const label = root.querySelector(".mtrl-text-field__label") as HTMLElement;
      const emptyRef = document.getElementById("emptyref") as FieldHost;
      const emptyLabel = getComputedStyle(emptyRef.shadowRoot!.querySelector(".mtrl-text-field__label") as HTMLElement).transform;
      return {
        focused: root.activeElement === input || document.activeElement === host,
        outsideFocused: document.activeElement === document.getElementById("outside"),
        value: host.value, inputValue: input.value, badInput: input.validity.badInput,
        empty: field.classList.contains("mtrl-text-field--empty"),
        labelTransform: getComputedStyle(label).transform, emptyLabel,
      };
    });
    assert.equal(badNumber.focused, false, `${browserName}: invalid number field is unfocused`);
    assert.equal(badNumber.outsideFocused, true);
    assert.equal(badNumber.value, "");
    assert.equal(badNumber.inputValue, "");
    assert.equal(badNumber.badInput, true, `${browserName}: browser reports bad input text`);
    assert.equal(badNumber.empty, true);
    assert.notEqual(badNumber.labelTransform, badNumber.emptyLabel, `${browserName}: invalid number text keeps the label floated`);
    assert.equal(badNumber.labelTransform, sanitized.before.number.labelTransform, `${browserName}: invalid number label uses the floated transform`);

    if (process.env.PROOF_SCREENSHOT_DIR) {
      await page.locator("#date").scrollIntoViewIfNeeded();
      await page.locator("#date").screenshot({ path: `${process.env.PROOF_SCREENSHOT_DIR}/2348-${browserName}-date.png` });
      await page.locator("#badnum").scrollIntoViewIfNeeded();
      await page.locator("#badnum").screenshot({ path: `${process.env.PROOF_SCREENSHOT_DIR}/2348-${browserName}-number-invalid.png` });
    }

    // 4. Value, form reset and password protection stay as before.
    const protection = await page.evaluate(() => {
      const host = document.getElementById("pw") as FieldHost;
      const form = document.getElementById("pw-form") as HTMLFormElement;
      const root = host.shadowRoot!;
      const input = root.querySelector("input") as HTMLInputElement;
      const button = root.querySelector("button") as HTMLButtonElement;
      const writes: unknown[] = [];
      const internals = host.internals;
      const original = internals.setFormValue.bind(internals);
      internals.setFormValue = ((...args: Parameters<ElementInternals["setFormValue"]>) => {
        writes.push(args.length > 1 ? args[1] : undefined);
        return original(...args);
      }) as ElementInternals["setFormValue"];
      host.value = "changed";
      button.focus();
      button.click();
      const revealed = {
        focused: root.activeElement === button,
        type: input.type,
        value: host.value,
        marker: input.getAttribute("data-mtrl-text-origin"),
        submitted: new FormData(form).get("pw"),
      };
      host.formStateRestoreCallback("Restored");
      const afterRestore = host.value;
      button.click();
      const hidden = {
        focused: root.activeElement === button,
        type: input.type,
        value: host.value,
        marker: input.getAttribute("data-mtrl-text-origin"),
        submitted: new FormData(form).get("pw"),
      };
      form.reset();
      const reset = host.shadowRoot!.querySelector("input") as HTMLInputElement;
      const afterReset = {
        value: host.value,
        type: reset.type,
        marker: reset.getAttribute("data-mtrl-text-origin"),
      };
      const allNullStates = writes.every(state => state === null);
      return { revealed, afterRestore, hidden, afterReset, allNullStates };
    });
    assert.deepEqual(protection.revealed, {
      focused: true, type: "text", value: "changed", marker: "protected", submitted: "changed",
    }, `${browserName}: reveal keeps value and protected state`);
    assert.equal(protection.afterRestore, "changed", `${browserName}: a revealed password keeps refusing browser state`);
    assert.deepEqual(protection.hidden, {
      focused: true, type: "password", value: "changed", marker: "protected", submitted: "changed",
    }, `${browserName}: hide keeps value and protected state`);
    assert.deepEqual(protection.afterReset, { value: "secret", type: "password", marker: "protected" }, `${browserName}: form reset returns the default value`);
    assert.equal(protection.allNullStates, true, `${browserName}: password form state stays explicit null`);

    const textToPassword = await page.evaluate(() => {
      const host = document.getElementById("plain") as FieldHost;
      const root = host.shadowRoot!;
      const input = root.querySelector("input") as HTMLInputElement;
      const writes: unknown[] = [];
      const internals = host.internals;
      const original = internals.setFormValue.bind(internals);
      internals.setFormValue = ((...args: Parameters<ElementInternals["setFormValue"]>) => {
        writes.push(args.length > 1 ? args[1] : undefined);
        return original(...args);
      }) as ElementInternals["setFormValue"];
      input.focus();
      host.setAttribute("type", "password");
      const protectedNow = { marker: input.getAttribute("data-mtrl-text-origin"), focused: root.activeElement === input };
      host.setAttribute("type", "text");
      const back = { marker: input.getAttribute("data-mtrl-text-origin"), focused: root.activeElement === input };
      host.formStateRestoreCallback("Restored");
      return { protectedNow, back, value: host.value, states: writes.map(state => state ?? null) };
    });
    assert.equal(textToPassword.protectedNow.marker, "protected", `${browserName}: becoming password protects the field`);
    assert.equal(textToPassword.protectedNow.focused, true);
    assert.equal(textToPassword.back.marker, "protected", `${browserName}: protection stays after revealing`);
    assert.equal(textToPassword.back.focused, true);
    assert.equal(textToPassword.value, "plain");
    assert.equal(textToPassword.states.every(state => state === null), true, `${browserName}: a revealed text field stays outside browser state`);

    assert.deepEqual(errors, [], `${browserName}: page errors`);
  } finally {
    await page.close();
    await browser.close();
  }
});
