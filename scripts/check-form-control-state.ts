// Browser form submission and restoration have separate state.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";

const root = resolve(import.meta.dir, "..");
const styles = Object.fromEntries(["ripple", "text-field", "search", "menu", "select"].map(name => [name,
  sass.compileString(`@use "${name === "ripple" ? "utilities/" : "components/"}${name}";`, {
    loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent,
  }).css,
]));
const entry = `
import { defineTextField } from "./elements/text-field";
import { defineSearch } from "./elements/search";
import { defineSelect } from "./elements/select";
import { registerStyles } from "./elements/styles";
registerStyles(${JSON.stringify(styles)});
window.defineControls = () => { defineTextField(); defineSearch(); defineSelect(); };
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
