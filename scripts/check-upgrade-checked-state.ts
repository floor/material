// scripts/check-upgrade-checked-state.ts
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

const tags = ["checkbox", "switch", "radios"] as const;
type Kind = typeof tags[number];
const styles = Object.fromEntries(["ripple", ...tags].map(name => [name,
  sass.compileString(`@use "${name === "ripple" ? "utilities/" : "components/"}${name}";`, {
    loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent,
  }).css,
]));
registerStyles(styles);

const path = resolve(root, "upgrade-checked-state-entry.ts");
const entry = `
import { defineCheckbox, defineSwitch, defineRadios, elements } from "${root}/src/elements/index.ts";
import { registerStyles } from "${root}/src/elements/styles.ts";
registerStyles(${JSON.stringify(styles)});
window.upgradeForm = {
  checkbox: defineCheckbox, switch: defineSwitch, radios: defineRadios,
};
window.upgradeSpecs = Object.fromEntries(Object.values(elements).map(({ spec }) => [spec.name, spec]));
`;
const build = await Bun.build({
  entrypoints: [path], target: "browser", format: "iife",
  plugins: [{ name: "upgrade-form-fixture", setup(builder) {
    builder.onResolve({ filter: /upgrade-checked-state-entry\.ts$/ }, () => ({ path }));
    builder.onLoad({ filter: /upgrade-checked-state-entry\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
  } }],
});
assert.ok(build.success, String(build.logs));
const client = await build.outputs[0]!.text();

type TestHost = HTMLElement & { dirty?: boolean; value?: string | null; checked?: boolean; internals?: ElementInternals };
type Write = { value: FormDataEntryValue | FormData | null; state: unknown };
declare global {
  interface Window {
    upgradeForm: Record<Kind, () => void>;
    upgradeSpecs: Record<Kind, { keep?: { capture: (root: ShadowRoot, ...args: unknown[]) => unknown } }>;
    upgradeWrites: Write[];
    upgradeReplay: string[];
    captureCalls: number;
    restoreCalls: number;
  }
}
const itemMarkup = '<m-radio value="alpha">Alpha</m-radio><m-radio value="beta">Beta</m-radio>';
const host = "#subject";
const field = host + " input";

async function render(page: Page, kind: Kind, attributes: RenderAttributes = {}, extra = ""): Promise<void> {
  const markup = renderElement("m-" + kind, {
    id: "subject", name: "q", "aria-label": "Field", ...attributes,
  }, kind === "radios" ? itemMarkup : "");
  await page.setContent(`<!doctype html><form id="form">${markup}${extra}</form><input id="outside">`);
  assert.equal(await page.locator(host).evaluate(node => !!node.shadowRoot && !customElements.get(node.localName)), true);
}

const read = (page: Page) => page.locator(host).evaluate((node: TestHost) => {
  const controls = Array.from(node.shadowRoot!.querySelectorAll("input"));
  const control = controls[0]!;
  return {
    value: node.localName === "m-radios" ? controls.find(input => input.checked)?.value ?? null : control.value,
    checked: control.checked,
    submitted: new FormData(document.querySelector<HTMLFormElement>("#form")!).get("q"),
    dirty: node.dirty,
    valueMissing: node.internals?.validity.valueMissing ?? control.validity.valueMissing,
  };
});

type UpgradeOptions = { browserState?: string; beforeBuild?: string };

async function instrument(page: Page, kind: Kind, options: UpgradeOptions = {}): Promise<void> {
  await page.addScriptTag({ content: client });
  await page.evaluate(({ kind, browserState, beforeBuild }) => {
    const node = document.getElementById("subject")!;
    window.upgradeWrites = [];
    window.upgradeReplay = [];
    window.captureCalls = 0;
    window.restoreCalls = 0;
    const keep = window.upgradeSpecs[kind].keep;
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
    const owners = new WeakMap<ElementInternals, HTMLElement>();
    const attach = HTMLElement.prototype.attachInternals;
    HTMLElement.prototype.attachInternals = function () {
      const internals = attach.call(this);
      owners.set(internals, this);
      if (this.id === "subject") {
        if (beforeBuild) this.setAttribute(beforeBuild, "");
        if (browserState !== undefined)
          (this as HTMLElement & { formStateRestoreCallback(state: string): void }).formStateRestoreCallback(browserState);
      }
      return internals;
    };
    const set = ElementInternals.prototype.setFormValue;
    ElementInternals.prototype.setFormValue = function (value, state) {
      const owner = owners.get(this);
      if (owner?.id === "subject") window.upgradeWrites.push({ value, state });
      return set.call(this, value, state);
    };
    for (const event of ["input", "change"]) document.addEventListener(event, e => {
      if (!e.isTrusted && e.composedPath().includes(node)) window.upgradeReplay.push(e.type);
    }, true);
  }, { kind, ...options });
}

async function upgrade(page: Page, kind: Kind, options: UpgradeOptions = {}): Promise<void> {
  await instrument(page, kind, options);
  await page.evaluate(kind => window.upgradeForm[kind](), kind);
  assert.deepEqual(await page.evaluate(() => window.upgradeReplay), [], kind + " must not replay input or change");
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
    for (const kind of ["checkbox", "switch"] as const) for (const initial of [false, true]) await check(
      kind + (initial ? " checked → unchecked" : " unchecked → checked"), async page => {
        await render(page, kind, { checked: initial, value: "yes", required: true });
        await page.locator(field).focus();
        await page.keyboard.press("Space");
        assert.equal((await read(page)).checked, !initial);
        await upgrade(page, kind);
        const after = await read(page);
        assert.equal(after.checked, !initial);
        assert.equal(after.submitted, initial ? null : "yes");
        assert.equal(after.valueMissing, initial);
        assert.equal(after.dirty, true);
        const writes = await page.evaluate(() => window.upgradeWrites);
        assert.equal(writes.length, 1, "sync the restored form only once");
        assert.equal(writes.at(-1)?.state, initial ? "unchecked" : "checked");
        await page.locator("#form").evaluate((form: HTMLFormElement) => form.reset());
        assert.equal((await read(page)).checked, initial);
      });

    for (const initial of ["alpha", ""] as const) await check("radios " + (initial || "unselected") + " → beta", async page => {
      await render(page, "radios", { value: initial });
      const beta = page.locator(host + ' input[value="beta"]');
      await beta.focus();
      await page.keyboard.press("Space");
      assert.equal((await read(page)).value, "beta");
      await upgrade(page, "radios");
      assert.equal((await read(page)).submitted, "beta");
      assert.equal((await read(page)).dirty, true);
      await page.locator("#form").evaluate((form: HTMLFormElement) => form.reset());
      assert.equal((await read(page)).value, initial || null);
    });
    await check("removed radio target leaves the default", async page => {
      await render(page, "radios", { value: "alpha" });
      await page.locator(host + ' input[value="beta"]').focus();
      await page.keyboard.press("Space");
      assert.equal((await read(page)).value, "beta");
      await page.locator(host + ' m-radio[value="beta"]').evaluate(node => node.remove());
      await upgrade(page, "radios");
      assert.equal((await read(page)).submitted, "alpha");
      assert.equal((await read(page)).dirty, false);
    });

    await check("radio handoff matches the declared option without reading its live value", async page => {
      await render(page, "radios", { value: "alpha" });
      const beta = page.locator(host + ' input[value="beta"]');
      await beta.focus();
      await page.keyboard.press("Space");
      await beta.evaluate(node => Object.defineProperty(node, "value", {
        get() { throw new Error("Read the old native value"); },
      }));
      await upgrade(page, "radios");
      assert.equal((await read(page)).submitted, "beta");
    });

    await check("a pre-upgrade edit wins over property and browser state", async page => {
      await render(page, "checkbox", { value: "yes" });
      await page.locator(host).evaluate((node: TestHost) => { node.checked = false; });
      await page.locator(field).focus();
      await page.keyboard.press("Space");
      assert.equal((await read(page)).checked, true);
      await upgrade(page, "checkbox", { browserState: "unchecked" });
      assert.equal((await read(page)).submitted, "yes");
    });

    await check("client render takes no snapshot", async page => {
      await page.setContent('<!doctype html><form id="form"></form>');
      await instrument(page, "checkbox");
      await page.evaluate(() => {
        window.upgradeForm.checkbox();
        const node = document.createElement("m-checkbox");
        node.id = "subject";
        node.setAttribute("checked", "");
        document.querySelector("form")!.append(node);
      });
      assert.equal((await read(page)).checked, true);
      assert.equal(await page.evaluate(() => window.captureCalls), 0);
    });

    for (const [kind, attribute] of [
      ["checkbox", "readonly"], ["checkbox", "disabled"],
      ["switch", "disabled"], ["radios", "disabled"],
    ] as const) for (const phase of ["capture", "build"] as const) await check(
      `${kind} ${attribute} at ${phase}`, async page => {
        const radio = kind === "radios";
        await render(page, kind, { value: radio ? "alpha" : "yes" });
        if (radio) {
          // A person can leave a group without a checked option after its selected item disappears.
          await page.locator(host + ' input[value="alpha"]').evaluate((node: HTMLInputElement) => { node.checked = false; });
          assert.equal((await read(page)).value, null);
        } else {
          await page.locator(field).focus();
          await page.keyboard.press("Space");
          assert.equal((await read(page)).checked, true);
        }
        if (phase === "capture") {
          await page.locator(field + (radio ? '[value="alpha"]' : "")).evaluate(
            (node, name) => node.setAttribute(name, ""), attribute);
        }
        await upgrade(page, kind, { beforeBuild: phase === "build" ? attribute : undefined });
        const after = await read(page);
        assert.equal(after.dirty, false);
        if (radio) assert.equal(after.value, "alpha");
        else assert.equal(after.checked, false);
      });

    await check("a detached upgrade does not replay an edit after the task", async page => {
      await render(page, "checkbox", { value: "yes" });
      await page.locator(field).focus();
      await page.keyboard.press("Space");
      assert.equal((await read(page)).checked, true);
      await instrument(page, "checkbox");
      const value = await page.locator(host).evaluate(async node => {
        const form = node.parentElement!;
        node.remove();
        window.upgradeForm.checkbox();
        customElements.upgrade(node);
        // The constructor ran in this task, then the snapshot expired.
        await Promise.resolve();
        form.append(node);
        return new FormData(form as HTMLFormElement).get("q");
      });
      assert.equal(value, null);
      assert.equal(await page.evaluate(() => window.captureCalls), 1);
      assert.equal(await page.evaluate(() => window.restoreCalls), 0);
    });
  } finally { await browser.close(); }
}
console.log(`${checked} passed, ${failures.length} failed`);
assert.equal(failures.length, 0, failures.join("\n"));
