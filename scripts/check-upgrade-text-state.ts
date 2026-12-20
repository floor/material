// scripts/check-upgrade-text-state.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { registerStyles } from "../src/elements/styles";
import { renderElement, type RenderAttributes } from "../src/ssr/index";

const root = resolve(import.meta.dir, "..");
const engines = { chromium, firefox, webkit };
const chosen = process.argv.find(arg => arg.startsWith("--engine="))?.split("=")[1];
assert(!chosen || chosen in engines, "unknown browser engine");

const styles = Object.fromEntries(["ripple", "text-field"].map(name => [name,
  sass.compileString(`@use "${name === "ripple" ? "utilities/" : "components/"}${name}";`, {
    loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent,
  }).css,
]));
registerStyles(styles);

const path = resolve(root, "upgrade-text-state-entry.ts");
const entry = `
import { defineTextField, textFieldElement } from "${root}/src/elements/index.ts";
import { registerStyles } from "${root}/src/elements/styles.ts";
registerStyles(${JSON.stringify(styles)});
window.defineField = defineTextField;
window.fieldSpec = textFieldElement.spec;
`;
const build = await Bun.build({
  entrypoints: [path], target: "browser", format: "iife",
  plugins: [{ name: "upgrade-form-fixture", setup(builder) {
    builder.onResolve({ filter: /upgrade-text-state-entry\.ts$/ }, () => ({ path }));
    builder.onLoad({ filter: /upgrade-text-state-entry\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
  } }],
});
assert.ok(build.success, String(build.logs));
const client = await build.outputs[0]!.text();

type TestHost = HTMLElement & { dirty?: boolean; value?: string | null; internals?: ElementInternals };
type Write = { value: FormDataEntryValue | FormData | null; state: unknown; selection: Array<string | number | null> };
declare global {
  interface Window {
    defineField: () => void;
    fieldSpec: {
      keep?: { capture: (root: ShadowRoot, ...args: unknown[]) => unknown };
      setup?: (host: HTMLElement, component: { input: HTMLInputElement | HTMLTextAreaElement }) => unknown;
    };
    textUpgradeWrites: Write[];
    upgradeReplay: string[];
    forbiddenReads: number;
    captureCalls: number;
    restoreCalls: number;
  }
}
const host = "#subject";
const field = host + " input";
const textControl = host + " :is(input, textarea)";
const textEdit = "Typed before upgrade";
const selection = [3, 9, "backward"];

async function render(page: Page, attributes: RenderAttributes = {}): Promise<void> {
  const markup = renderElement("m-text-field", {
    id: "subject", name: "q", "aria-label": "Field", ...attributes,
  });
  await page.setContent(`<!doctype html><form id="form">${markup}</form><input id="outside">`);
  assert.equal(await page.locator(host).evaluate(node => !!node.shadowRoot && !customElements.get(node.localName)), true);
}

async function typeText(page: Page, text: string): Promise<void> {
  await page.locator(textControl).focus();
  await page.keyboard.press("ControlOrMeta+A");
  if (text) await page.keyboard.insertText(text);
  else await page.keyboard.press("Backspace");
}

const read = (page: Page) => page.locator(host).evaluate((node: TestHost) => {
  const control = node.shadowRoot!.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")!;
  return {
    value: control.value,
    selection: [control.selectionStart, control.selectionEnd, control.selectionDirection],
    scroll: [control.scrollTop, control.scrollLeft],
    submitted: new FormData(document.querySelector<HTMLFormElement>("#form")!).get("q"),
    dirty: node.dirty,
    valueMissing: node.internals?.validity.valueMissing ?? control.validity.valueMissing,
    patternMismatch: node.internals?.validity.patternMismatch ?? control.validity.patternMismatch,
    tooLong: node.internals?.validity.tooLong ?? control.validity.tooLong,
  };
});

type UpgradeOptions = { password?: boolean; browserState?: string; beforeBuild?: string };

async function instrument(page: Page, options: UpgradeOptions = {}): Promise<void> {
  await page.addScriptTag({ content: client });
  await page.evaluate(({ password, browserState, beforeBuild }) => {
    const node = document.getElementById("subject")!;
    window.textUpgradeWrites = [];
    window.upgradeReplay = [];
    window.forbiddenReads = 0;
    window.captureCalls = 0;
    window.restoreCalls = 0;
    const keep = window.fieldSpec.keep;
    if (keep) {
      const { capture } = keep;
      keep.capture = (root, ...args) => {
        window.captureCalls++;
        const kept = capture(root, ...args);
        if (typeof kept !== "function") return kept;
        return (target: ShadowRoot) => {
          window.restoreCalls++;
          return kept(target);
        };
      };
    }
    if (beforeBuild) {
      const setup = window.fieldSpec.setup;
      window.fieldSpec.setup = (host, component) => {
        const cleanup = setup?.(host, component);
        if (beforeBuild === "password") component.input.setAttribute("type", "password");
        else component.input.setAttribute(beforeBuild, "");
        return cleanup;
      };
    }
    if (password) {
      const input = node.shadowRoot!.querySelector("input")!;
      for (const name of ["value", "defaultValue"]) {
        const get = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, name)!.get!;
        Object.defineProperty(input, name, { get() {
          window.forbiddenReads++;
          return get.call(input);
        } });
      }
    }
    const owners = new WeakMap<ElementInternals, HTMLElement>();
    const attach = HTMLElement.prototype.attachInternals;
    HTMLElement.prototype.attachInternals = function () {
      const internals = attach.call(this);
      owners.set(internals, this);
      if (this.id === "subject") {
        if (browserState !== undefined)
          (this as HTMLElement & { formStateRestoreCallback(state: string): void }).formStateRestoreCallback(browserState);
      }
      return internals;
    };
    const set = ElementInternals.prototype.setFormValue;
    ElementInternals.prototype.setFormValue = function (value, state) {
      const owner = owners.get(this);
      if (owner?.id === "subject") {
        const input = owner.shadowRoot?.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
        window.textUpgradeWrites.push({
          value, state, selection: [input?.selectionStart ?? null, input?.selectionEnd ?? null, input?.selectionDirection ?? null],
        });
      }
      return set.call(this, value, state);
    };
    for (const event of ["input", "change"]) document.addEventListener(event, e => {
      if (!e.isTrusted && e.composedPath().includes(node)) window.upgradeReplay.push(e.type);
    }, true);
  }, options);
}

async function upgrade(page: Page, options: UpgradeOptions = {}): Promise<void> {
  await instrument(page, options);
  await page.evaluate(() => window.defineField());
  assert.deepEqual(await page.evaluate(() => window.upgradeReplay), [], "upgrade must not replay input or change");
}

const failures: string[] = [];
let checked = 0;
for (const [name, engine] of Object.entries(engines)) {
  if (chosen && chosen !== name) continue;
  const browser = await engine.launch();
  const check = async (label: string, scenario: (page: Page) => Promise<void>) => {
    const page = await browser.newPage();
    try {
      await scenario(page);
      checked++;
      console.log(`${name} | ${label} | passed`);
    } catch (error) {
      failures.push(`${name} | ${label} | ${String(error)}`);
    } finally { await page.close(); }
  };
  try {
    await check("text and backward range beyond the default", async page => {
      await render(page, { value: "Seed" });
      await typeText(page, textEdit);
      await page.locator(field).evaluate((input: HTMLInputElement) => input.setSelectionRange(3, 9, "backward"));
      const before = await read(page);
      assert.equal(before.value, textEdit);
      assert.deepEqual(before.selection, selection);
      assert.equal(before.submitted, null);
      await upgrade(page);
      const after = await read(page);
      assert.equal(after.value, textEdit);
      assert.equal(after.submitted, textEdit);
      assert.deepEqual(after.selection, selection);
      assert.equal(after.dirty, true);
      const writes = await page.evaluate(() => window.textUpgradeWrites);
      assert.equal(writes.length, 1, "sync the restored form only once");
      assert.equal(writes.at(-1)?.value, textEdit);
      assert.equal(writes.at(-1)?.state, null);
      assert.notDeepEqual(writes.at(-1)?.selection, selection, "selection is applied after the form value and state");
      await page.locator(host).evaluate(node => node.setAttribute("value", "New default"));
      assert.equal((await read(page)).value, textEdit, "an attribute does not overwrite the kept edit");
      await page.locator("#form").evaluate((form: HTMLFormElement) => form.reset());
      assert.equal((await read(page)).value, "New default");
    });

    await check("a range applied before the edited value is clamped", async page => {
      await render(page, { value: "Seed" });
      await page.locator(field).evaluate((input: HTMLInputElement) => input.setSelectionRange(3, 9, "backward"));
      assert.deepEqual((await read(page)).selection, [3, 4, "backward"]);
    });

    await check("multiline edit with backward selection and nested scroll", async page => {
      // A fixed height makes the multi-line field scroll (m3.material.io text
      // fields Layout: fixed-height maintains an expanded height and scrolls).
      await render(page, { type: "multiline", value: "Seed", style: "height:120px" });
      const text = Array.from({ length: 25 }, (_, index) => "Edited row " + index).join("\n");
      await typeText(page, text);
      await page.locator("#outside").focus();
      await page.locator(textControl).evaluate(async (area: HTMLTextAreaElement) => {
        area.setSelectionRange(3, 9, "backward");
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        area.scrollTop = 80;
      });
      const before = await read(page);
      assert.equal(before.value, text);
      assert.deepEqual(before.selection, selection);
      assert.equal(before.scroll[0], 80);
      await upgrade(page);
      const after = await read(page);
      assert.equal(after.submitted, text);
      assert.deepEqual(after.selection, selection);
      assert.deepEqual(after.scroll, before.scroll);
    });

    await check("empty required text", async page => {
      await render(page, { value: "Seed", required: true });
      await typeText(page, "");
      assert.equal((await read(page)).valueMissing, true);
      await upgrade(page);
      assert.equal((await read(page)).submitted, "");
      assert.equal((await read(page)).valueMissing, true);
    });

    await check("pattern and later length limit", async page => {
      await render(page, { value: "AB", pattern: "[A-Z]+" });
      await typeText(page, "123456");
      assert.equal((await read(page)).patternMismatch, true);
      await page.locator(host).evaluate(node => node.setAttribute("maxlength", "2"));
      await upgrade(page);
      const after = await read(page);
      assert.equal(after.submitted, "123456");
      assert.equal(after.patternMismatch, true);
      assert.equal(after.tooLong, false, "tooLong is limited to native editing");
    });

    await check("email value has no native selection range", async page => {
      await render(page, { type: "email", value: "one@example.test" });
      await typeText(page, "two@example.test");
      await upgrade(page);
      const after = await read(page);
      assert.equal(after.submitted, "two@example.test");
      assert.equal(after.selection[0], null);
      assert.equal(after.dirty, true);
    });

    await check("same value as the default remains pristine", async page => {
      await render(page, { value: "Seed" });
      await typeText(page, "Changed");
      await typeText(page, "Seed");
      await upgrade(page);
      assert.equal((await read(page)).dirty, false);
      await page.locator(host).evaluate(node => node.setAttribute("value", "Later"));
      assert.equal((await read(page)).value, "Later");
    });

    await check("person wins the build and the later app value wins", async page => {
      await render(page, { value: "Seed" });
      await page.locator(host).evaluate((node: TestHost) => { node.value = "Before definition"; });
      await typeText(page, textEdit);
      await upgrade(page, { browserState: "Browser state" });
      assert.equal((await read(page)).submitted, textEdit);
      await page.locator(host).evaluate((node: TestHost) => { node.value = "App owns the value"; });
      assert.equal((await read(page)).submitted, "App owns the value");
    });

    for (const browserState of [undefined, "Browser state"]) await check(
      browserState ? "browser state wins over a pre-definition property" : "a pre-definition property wins over the server default",
      async page => {
        await render(page, { value: "Seed" });
        await page.locator(host).evaluate((node: TestHost) => { node.value = "Before definition"; });
        await upgrade(page, { browserState });
        assert.equal((await read(page)).submitted, browserState ?? "Before definition");
      });

    for (const route of ["server", "native", "attribute", "property", "revealed", "accessor", "legacy"] as const) await check("password via " + route, async page => {
      await render(page, { type: ["server", "revealed", "legacy"].includes(route) ? "password" : "text" });
      await typeText(page, "fixture-only");
      await page.locator(host).evaluate((node, route) => {
        const input = node.shadowRoot!.querySelector("input")!;
        if (route === "native") input.type = "password";
        if (route === "attribute") node.setAttribute("type", " PaSsWoRd ");
        if (route === "property") Object.assign(node, { type: " PaSsWoRd " });
        if (route === "accessor") Object.defineProperty(node, "type", { configurable: true, get: () => "password" });
        if (route === "revealed" || route === "legacy") {
          node.setAttribute("type", "text");
          input.type = "text";
          if (route === "legacy") input.removeAttribute("data-mtrl-text-origin");
        }
      }, route);
      await upgrade(page, { password: true });
      assert.equal(await page.evaluate(() => window.forbiddenReads), 0, "do not read a password value");
      assert.equal((await read(page)).value, "");
      assert.equal((await read(page)).dirty, false);
      assert.ok(await page.evaluate(() => window.textUpgradeWrites.every(write => write.value === "")));
      if (["server", "attribute", "property", "revealed", "accessor"].includes(route)) {
        assert.equal(await page.evaluate(() => window.textUpgradeWrites.at(-1)?.state), null);
      }
    });

    await check("a type that becomes protected before build refuses the handoff", async page => {
      await render(page, { type: "text", value: "Seed" });
      await typeText(page, textEdit);
      await upgrade(page, { beforeBuild: "password" });
      assert.equal((await read(page)).submitted, "Seed");
      assert.equal((await read(page)).dirty, false);
      assert.equal(await page.evaluate(() => window.textUpgradeWrites.at(-1)?.state), null);
    });

    await check("an upgraded edit never supplies restoration state for that host", async page => {
      await render(page, { type: "text", value: "Seed" });
      await page.locator(host).evaluate(node => {
        node.setAttribute("type", "password");
        node.shadowRoot!.querySelector("input")!.type = "password";
      });
      await typeText(page, "Synthetic edit");
      await page.locator(host).evaluate(node => {
        node.setAttribute("type", "text");
        node.shadowRoot!.querySelector("input")!.type = "text";
      });
      await upgrade(page);
      assert.equal((await read(page)).submitted, "Synthetic edit");
      await typeText(page, "Later edit");
      await page.locator("#outside").focus();
      assert.equal((await read(page)).submitted, "Later edit");
      await page.locator(host).evaluate(node => node.setAttribute("type", "search"));
      assert.equal((await read(page)).submitted, "Later edit");
      await page.locator("#form").evaluate((form: HTMLFormElement) => form.reset());
      assert.equal((await read(page)).submitted, "Seed");
      const writes = await page.evaluate(() => window.textUpgradeWrites);
      assert.ok(writes.length >= 4 && writes.every(write => write.state === null));
    });

    await check("autocomplete off keeps a live pre-upgrade edit out of browser history", async page => {
      await render(page, { value: "Seed", autocomplete: "off" });
      await typeText(page, textEdit);
      await upgrade(page, { browserState: "Browser value" });
      const kept = await read(page);
      assert.equal(kept.value, textEdit);
      assert.equal(kept.submitted, textEdit);
      assert.equal(await page.evaluate(() => window.textUpgradeWrites.at(-1)?.state), null);
      await page.locator(host).evaluate(node => node.removeAttribute("autocomplete"));
      assert.equal((await read(page)).submitted, textEdit);
      assert.equal(await page.evaluate(() => window.textUpgradeWrites.at(-1)?.state), null);
    });

    await check("setting and removing autocomplete off gates browser restoration after upgrade", async page => {
      await render(page, { value: "Seed" });
      await upgrade(page);
      const field = page.locator(host);
      await field.evaluate(node => node.setAttribute("autocomplete", "off"));
      assert.equal(await page.evaluate(() => window.textUpgradeWrites.at(-1)?.state), null);
      await field.evaluate(node =>
        (node as HTMLElement & { formStateRestoreCallback(state: string): void }).formStateRestoreCallback("Browser value"));
      assert.equal((await read(page)).submitted, "Seed");
      await field.evaluate(node => node.removeAttribute("autocomplete"));
      assert.equal(await page.evaluate(() => window.textUpgradeWrites.at(-1)?.state), "Seed");
      await field.evaluate(node =>
        (node as HTMLElement & { formStateRestoreCallback(state: string): void }).formStateRestoreCallback("Browser value"));
      assert.equal((await read(page)).submitted, "Browser value");
      assert.equal(await page.evaluate(() => window.textUpgradeWrites.at(-1)?.state), "Browser value");
    });

    await check("autocomplete off and password both refuse browser state", async page => {
      await render(page, { type: "password", autocomplete: "off" });
      await typeText(page, textEdit);
      await upgrade(page, { password: true, browserState: "Browser value" });
      assert.equal(await page.evaluate(() => window.forbiddenReads), 0);
      assert.equal((await read(page)).value, "");
      await page.locator(host).evaluate(node => {
        node.removeAttribute("autocomplete");
        node.setAttribute("type", "text");
        (node as HTMLElement & { formStateRestoreCallback(state: string): void }).formStateRestoreCallback("Browser value");
      });
      assert.equal((await read(page)).value, "");
      assert.ok(await page.evaluate(() => window.textUpgradeWrites.every(write => write.state === null)));
    });

    await check("an untouched server field keeps normal browser state", async page => {
      await render(page, { value: "Seed" });
      await upgrade(page);
      assert.equal(await page.evaluate(() => window.textUpgradeWrites.at(-1)?.state), "Seed");
      await typeText(page, "Later edit");
      await page.locator("#outside").focus();
      assert.equal(await page.evaluate(() => window.textUpgradeWrites.at(-1)?.state), "Later edit");
    });

    await check("client render takes no snapshot", async page => {
      await page.setContent('<!doctype html><form id="form"></form>');
      await instrument(page);
      await page.evaluate(() => {
        window.defineField();
        const node = document.createElement("m-text-field");
        node.id = "subject";
        node.setAttribute("value", "Client");
        document.querySelector("form")!.append(node);
      });
      assert.equal((await read(page)).value, "Client");
      assert.equal(await page.evaluate(() => window.captureCalls), 0);
    });

    for (const attribute of ["readonly", "disabled"]) for (const phase of ["capture", "build"]) await check(
      `${attribute} at ${phase}`, async page => {
        await render(page, { value: "Seed" });
        await typeText(page, textEdit);
        if (phase === "capture") await page.locator(textControl).evaluate((node, name) => node.setAttribute(name, ""), attribute);
        await upgrade(page, { beforeBuild: phase === "build" ? attribute : undefined });
        const after = await read(page);
        assert.equal(after.value, "Seed");
        assert.equal(after.dirty, false);
      });

    await check("a detached upgrade does not replay an edit after the task", async page => {
      await render(page, { value: "Seed" });
      await typeText(page, textEdit);
      await instrument(page);
      const value = await page.locator(host).evaluate(async node => {
        const form = node.parentElement!;
        node.remove();
        window.defineField();
        customElements.upgrade(node);
        // The constructor ran in this task, then the snapshot expired.
        await Promise.resolve();
        form.append(node);
        return new FormData(form as HTMLFormElement).get("q");
      });
      assert.equal(value, "Seed");
      assert.equal(await page.evaluate(() => window.captureCalls), 1);
      assert.equal(await page.evaluate(() => window.restoreCalls), 0);
    });
  } finally { await browser.close(); }
}
console.log(`${checked} passed, ${failures.length} failed`);
assert.equal(failures.length, 0, failures.join("\n"));
