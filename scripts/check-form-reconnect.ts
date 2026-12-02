import assert from "node:assert/strict";
import { resolve } from "node:path";

import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { registerStyles } from "../src/elements/styles";
import { renderElement, type RenderAttributes } from "../src/ssr/index";

const root = resolve(import.meta.dir, "..");
const specs = {
  button: "Button",
  checkbox: "Checkbox",
  datepicker: "Datepicker",
  "icon-button": "IconButton",
  radios: "Radios",
  search: "Search",
  select: "Select",
  slider: "Slider",
  switch: "Switch",
  "text-field": "TextField",
  timepicker: "Timepicker",
};
const styles = Object.fromEntries([...Object.keys(specs), "menu", "progress", "ripple"].map(name => [
  name, sass.compileString(`@use "${name === "ripple" ? "utilities/" : "components/"}${name}";`, {
    loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent,
  }).css,
]));
registerStyles(styles);
const path = resolve(root, "src/form-reconnect-fixture.ts");
const entry = `
  ${Object.entries(specs).map(([name, define]) => `import { define${define} } from "./elements/${name}";`).join("\n")}
  import { registerStyles } from "./elements/styles";
  registerStyles(${JSON.stringify(styles)});
  ${Object.values(specs).map(define => `define${define}();`).join("\n")}
`;
const bundle = await Bun.build({
  entrypoints: [path], format: "iife", target: "browser",
  plugins: [{
    name: "form-reconnect-fixture",
    setup(plugin) {
      plugin.onResolve({ filter: /form-reconnect-fixture\.ts$/ }, () => ({ path }));
      plugin.onLoad({ filter: /form-reconnect-fixture\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
    },
  }],
});
assert.ok(bundle.success, String(bundle.logs));
const client = await bundle.outputs[0]!.text();

type Model = Partial<Record<"value" | "checked" | "selected" | "secondValue", string | number | boolean | null>>;
type Edit = "type" | "click" | "radio" | "select" | "range";
type Fixture = {
  label: string;
  tag: keyof typeof specs;
  defaults: string;
  children?: string;
  owned: Model;
  ownedSubmission: string[];
  user?: { edit: Edit; model: Model; submission: string[] };
};
const fixtures: Fixture[] = [
  { label: "text field", tag: "text-field", defaults: 'value="Default"',
    owned: { value: "App edit" }, ownedSubmission: ["App edit"],
    user: { edit: "type", model: { value: "Typed edit" }, submission: ["Typed edit"] } },
  { label: "password", tag: "text-field", defaults: 'type="password" autocomplete="off" value="Fixture default"',
    owned: { value: "Fixture app edit" }, ownedSubmission: ["Fixture app edit"],
    user: { edit: "type", model: { value: "Fixture typed edit" }, submission: ["Fixture typed edit"] } },
  { label: "checkbox", tag: "checkbox", defaults: 'value="entry"',
    owned: { checked: true }, ownedSubmission: ["entry"],
    user: { edit: "click", model: { checked: true }, submission: ["entry"] } },
  { label: "switch", tag: "switch", defaults: 'value="entry"',
    owned: { checked: true }, ownedSubmission: ["entry"],
    user: { edit: "click", model: { checked: true }, submission: ["entry"] } },
  { label: "radios", tag: "radios", defaults: 'value="alpha"',
    children: '<m-radio value="alpha">Alpha</m-radio><m-radio value="beta">Beta</m-radio><m-radio value="gamma">Gamma</m-radio>',
    owned: { value: "gamma" }, ownedSubmission: ["gamma"],
    user: { edit: "radio", model: { value: "beta" }, submission: ["beta"] } },
  { label: "select", tag: "select", defaults: 'value="alpha" label="Sample"',
    children: '<m-select-option value="alpha">Alpha</m-select-option><m-select-option value="beta">Beta</m-select-option><m-select-option value="gamma">Gamma</m-select-option>',
    owned: { value: "gamma" }, ownedSubmission: ["gamma"],
    user: { edit: "select", model: { value: "beta" }, submission: ["beta"] } },
  { label: "search", tag: "search", defaults: 'no-expand-on-focus value="Default"',
    owned: { value: "App edit" }, ownedSubmission: ["App edit"],
    user: { edit: "type", model: { value: "Typed edit" }, submission: ["Typed edit"] } },
  { label: "datepicker", tag: "datepicker", defaults: 'value="2026-11-01"',
    owned: { value: "2026-11-25" }, ownedSubmission: ["2026-11-25"] },
  { label: "timepicker", tag: "timepicker", defaults: 'value="08:00"',
    owned: { value: "17:45" }, ownedSubmission: ["17:45"] },
  { label: "slider", tag: "slider", defaults: 'min="0" max="100" value="20"',
    owned: { value: 45 }, ownedSubmission: ["45"] },
  { label: "range slider", tag: "slider", defaults: 'min="0" max="100" range value="20" second-value="40"',
    owned: { secondValue: 80, value: 60 }, ownedSubmission: ["60", "80"],
    user: { edit: "range", model: { value: 21, secondValue: 41 }, submission: ["21", "41"] } },
  { label: "toggle button", tag: "button", defaults: "toggle", children: "Toggle",
    owned: { selected: true }, ownedSubmission: [],
    user: { edit: "click", model: { selected: true }, submission: [] } },
  { label: "toggle icon button", tag: "icon-button", defaults: 'toggle icon="<svg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\'><path d=\'M2 11h20v2H2z\'/></svg>"',
    owned: { selected: true }, ownedSubmission: [],
    user: { edit: "click", model: { selected: true }, submission: [] } },
];

type Host = HTMLElement & Model & { dirty: boolean; component: object | null; internals: ElementInternals };
type Write = { arguments: number; state: unknown };
declare global {
  interface Window {
    reconnectWrites: WeakMap<ElementInternals, Write[]>;
    reconnectProtectedReads: number;
  }
}
const field = (page: Page) => page.locator("#field");

async function openForm(page: Page, markup: string) {
  await page.setContent(`<!doctype html><form>${markup}</form><button id="outside">Outside</button>`);
  await page.evaluate(() => {
    window.reconnectWrites = new WeakMap();
    const set = ElementInternals.prototype.setFormValue;
    ElementInternals.prototype.setFormValue = function (value, state) {
      let writes = window.reconnectWrites.get(this);
      if (!writes) window.reconnectWrites.set(this, writes = []);
      writes.push({ arguments: arguments.length, state });
      return Reflect.apply(set, this, arguments);
    };
  });
}

async function upgrade(page: Page) {
  await page.addScriptTag({ content: client });
  await field(page).evaluate((host: Host) => {
    if (!host.component) throw new Error("fixture did not mount");
  });
}

async function mount(page: Page, fixture: Fixture) {
  await openForm(page, `<m-${fixture.tag} id="field" name="entry" aria-label="Sample" ${fixture.defaults}>${fixture.children ?? ""}</m-${fixture.tag}>`);
  await upgrade(page);
}

async function openServerForm(page: Page, tag: string, attributes: RenderAttributes, children?: string) {
  await openForm(page, renderElement(`m-${tag}`, {
    id: "field", name: "entry", "aria-label": "Sample", ...attributes,
  }, children));
  assert.ok(await field(page).evaluate(host => host.shadowRoot && !customElements.get(host.localName)),
    "the fixture is still the unupgraded server-rendered control");
}

async function reset(page: Page) {
  await page.locator("form").evaluate((form: HTMLFormElement) => form.reset());
}

async function formWrites(page: Page) {
  const writes = await field(page).evaluate((host: Host) => window.reconnectWrites.get(host.internals));
  assert.ok(writes?.length, "the host synced its form value");
  return writes;
}

async function read(page: Page, model: Model) {
  return field(page).evaluate((host: Host, keys) => ({
    model: Object.fromEntries(keys.map(key => [key, host[key]])),
    submitted: new FormData(host.closest("form")!).getAll("entry"),
    dirty: host.dirty,
  }), Object.keys(model) as (keyof Model)[]);
}

function expectRead(
  reading: Awaited<ReturnType<typeof read>>, model: Model, submitted: string[], dirty = true,
) {
  assert.deepEqual(reading, { model, submitted, dirty });
}

async function reconnect(page: Page, attributes: Record<string, string> = {}, property?: Model) {
  await field(page).evaluate(async (host: Host, { attributes, property }) => {
    const form = host.closest("form")!;
    host.remove();
    await Promise.resolve();
    if (host.component) throw new Error("fixture did not cross the teardown microtask");
    for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
    if (property) Object.assign(host, property);
    form.append(host);
  }, { attributes, property });
}

async function userEdit(page: Page, edit: Edit, model: Model) {
  switch (edit) {
    case "type":
      await page.locator("#field input").fill(String(model.value));
      await page.locator("#outside").focus();
      break;
    case "click":
      if (model.checked) await field(page).getByRole("checkbox").or(field(page).getByRole("switch")).press("Space");
      else await field(page).locator("button").click();
      break;
    case "radio":
      await field(page).getByRole("radio", { name: "Beta" }).press("Space");
      break;
    case "select": {
      const input = field(page).getByRole("combobox");
      await input.press("ArrowDown");
      await field(page).getByRole("option", { name: "Beta" }).click();
      break;
    }
    case "range": {
      const handles = field(page).getByRole("slider");
      await handles.nth(0).press("ArrowRight");
      await handles.nth(1).press("ArrowRight");
      break;
    }
  }
}

let passed = 0;
let failed = 0;
for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch();
  const check = async (label: string, run: (page: Page) => Promise<void>) => {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    page.setDefaultTimeout(4_500);
    try {
      await run(page);
      passed++;
      console.log(`${engine.name()} | ${label} | passed`);
    } catch (error) {
      failed++;
      console.error(`${engine.name()} | ${label} | ${error instanceof Error ? error.message : error}`);
    } finally {
      await page.close();
    }
  };
  try {
    for (const fixture of fixtures) {
      await check(`${fixture.label} keeps the app's property and submission`, async page => {
        await mount(page, fixture);
        await field(page).evaluate((host, model) => Object.assign(host, model), fixture.owned);
        expectRead(await read(page, fixture.owned), fixture.owned, fixture.ownedSubmission);
        await reconnect(page);
        expectRead(await read(page, fixture.owned), fixture.owned, fixture.ownedSubmission);
        if (fixture.label === "password") await assertPassword(page);
      });
      const user = fixture.user;
      if (user) await check(`${fixture.label} keeps the user's edit and submission`, async page => {
        await mount(page, fixture);
        await userEdit(page, user.edit, user.model);
        expectRead(await read(page, user.model), user.model, user.submission);
        await reconnect(page);
        expectRead(await read(page, user.model), user.model, user.submission);
        if (fixture.label === "password") await assertPassword(page);
      });
    }

    for (const autocomplete of [undefined, "off"]) await check(
      `server text edit survives reconnect and reset (${autocomplete ?? "default"} autocomplete)`, async page => {
        const edit = { value: "Typed before upgrade" };
        await openServerForm(page, "text-field", { value: "Server default", autocomplete });
        await userEdit(page, "type", edit);
        // The same host is also movable before it is defined.
        await field(page).evaluate(async host => {
          const form = host.closest("form")!;
          host.remove();
          await Promise.resolve();
          form.append(host);
        });
        await upgrade(page);
        expectRead(await read(page, edit), edit, [edit.value]);
        await reconnect(page, { value: "Detached default" });
        expectRead(await read(page, edit), edit, [edit.value]);
        if (autocomplete) await field(page).evaluate(host => host.removeAttribute("autocomplete"));
        await reset(page);
        expectRead(await read(page, edit), { value: "Detached default" }, ["Detached default"], false);
        assert.ok((await formWrites(page)).every(write => write.arguments === 2 && write.state === null),
          "an upgraded text edit and its subsequent form writes stay out of browser history");
      },
    );
    await check("server password edits are skipped at upgrade, while a live edit survives reconnect", async page => {
      const edit = { value: "Synthetic live edit" };
      await openServerForm(page, "text-field", { type: "password", autocomplete: "off" });
      await userEdit(page, "type", { value: "Synthetic pre-upgrade edit" });
      await field(page).locator("input").evaluate(input => {
        window.reconnectProtectedReads = 0;
        for (const name of ["value", "defaultValue"]) {
          const get = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, name)!.get!;
          Object.defineProperty(input, name, { get() {
            window.reconnectProtectedReads++;
            return get.call(input);
          } });
        }
      });
      await upgrade(page);
      assert.equal(await page.evaluate(() => window.reconnectProtectedReads), 0);
      expectRead(await read(page, edit), { value: "" }, [""], false);
      await userEdit(page, "type", edit);
      await reconnect(page);
      expectRead(await read(page, edit), edit, [edit.value]);
      await reset(page);
      expectRead(await read(page, edit), { value: "" }, [""], false);
      await assertPassword(page);
    });
    for (const tag of ["checkbox", "switch"]) for (const checked of [false, true]) await check(
      `server ${tag} edit to ${!checked} survives reconnect and reset`, async page => {
        await openServerForm(page, tag, { checked, value: "entry", required: true });
        const input = field(page).locator("input");
        await input.press("Space");
        assert.equal(await input.evaluate((control: HTMLInputElement) => control.checked), !checked);
        await upgrade(page);
        expectRead(await read(page, { checked }), { checked: !checked }, checked ? [] : ["entry"]);
        await reconnect(page);
        expectRead(await read(page, { checked }), { checked: !checked }, checked ? [] : ["entry"]);
        assert.equal((await formWrites(page)).at(-1)?.state, checked ? "unchecked" : "checked");
        await reset(page);
        expectRead(await read(page, { checked }), { checked }, checked ? ["entry"] : [], false);
      },
    );
    for (const value of ["alpha", null]) await check(
      `server radios edit to ${value ?? "no selection"} survives reconnect and reset`, async page => {
        const radios = fixtures.find(fixture => fixture.tag === "radios")!;
        const initial = value === null ? "alpha" : "beta";
        await openServerForm(page, "radios", { value: initial }, radios.children);
        const input = field(page).locator('input[value="alpha"]');
        if (value === null) {
          // A script can clear the server radio, through the same native state.
          await input.evaluate((control: HTMLInputElement) => { control.checked = false; });
        } else {
          await input.press("Space");
        }
        await upgrade(page);
        expectRead(await read(page, { value }), { value }, value === null ? [] : [value]);
        await reconnect(page, { value: "gamma" });
        expectRead(await read(page, { value }), { value }, value === null ? [] : [value]);
        assert.equal((await formWrites(page)).at(-1)?.state, value ?? "");
        await reset(page);
        expectRead(await read(page, { value }), { value: "gamma" }, ["gamma"], false);
      },
    );

    const text = fixtures[0]!;
    const edited = { value: "User edit" };
    const latest = { value: "New default" };
    await check("later app setter while detached wins over the user edit", async page => {
      await mount(page, text);
      await userEdit(page, "type", edited);
      await reconnect(page, { value: latest.value }, { value: "Later app value" });
      expectRead(await read(page, edited), { value: "Later app value" }, ["Later app value"]);
    });
    await check("dirty state beats a detached default, which reset then uses", async page => {
      await mount(page, text);
      await userEdit(page, "type", edited);
      await reconnect(page, { value: latest.value });
      expectRead(await read(page, edited), edited, [edited.value]);
      await page.locator("form").evaluate((form: HTMLFormElement) => form.reset());
      expectRead(await read(page, latest), latest, [latest.value], false);
    });
    await check("pristine state follows a default changed while detached", async page => {
      await mount(page, text);
      await reconnect(page, { value: latest.value });
      expectRead(await read(page, latest), latest, [latest.value], false);
    });
    await check("attribute rebuild after reconnect still keeps the live value", async page => {
      await mount(page, text);
      await userEdit(page, "type", edited);
      await reconnect(page);
      await field(page).evaluate((host: Host) => {
        const old = host.component;
        host.setAttribute("label", "Rebuilt label");
        if (host.component === old) throw new Error("attribute did not rebuild the component");
      });
      expectRead(await read(page, edited), edited, [edited.value]);
    });
    await check("false checkbox state survives and reset restores the checked default", async page => {
      const unchecked = { checked: false };
      await mount(page, { ...fixtures[2]!, defaults: 'checked value="entry"' });
      await field(page).evaluate((host: Host) => { host.checked = false; });
      await reconnect(page);
      expectRead(await read(page, unchecked), unchecked, []);
      await page.locator("form").evaluate((form: HTMLFormElement) => form.reset());
      expectRead(await read(page, unchecked), { checked: true }, ["entry"], false);
    });
    await check("a disabled field keeps its live value and is omitted from submission", async page => {
      await mount(page, text);
      await userEdit(page, "type", edited);
      await reconnect(page, { disabled: "" });
      expectRead(await read(page, edited), edited, []);
      const input = page.locator("#field input");
      assert.ok(await input.isDisabled(), "rebuilt input is disabled");
      await field(page).evaluate(host => host.removeAttribute("disabled"));
      expectRead(await read(page, edited), edited, [edited.value]);
    });
    await check("a readonly field keeps its live value and still submits it", async page => {
      await mount(page, text);
      await userEdit(page, "type", edited);
      await reconnect(page, { readonly: "" });
      assert.equal(await page.locator("#field input").evaluate((input: HTMLInputElement) => input.readOnly), true);
      expectRead(await read(page, edited), edited, [edited.value]);
    });
    await check("same-task move keeps the live instance", async page => {
      await mount(page, text);
      await userEdit(page, "type", edited);
      const same = await field(page).evaluate(async (host: Host) => {
        const form = host.closest("form")!;
        const component = host.component;
        host.remove();
        form.append(host);
        await Promise.resolve();
        return host.component === component;
      });
      assert.ok(same);
      expectRead(await read(page, edited), edited, [edited.value]);
    });
  } finally {
    await browser.close();
  }
}
console.log(`form-reconnect: ${passed} passed, ${failed} failed`);
assert.equal(failed, 0);

async function assertPassword(page: Page) {
  const writes = await formWrites(page);
  assert.ok(writes.length > 1, "password form value was set before and after reconnect");
  assert.ok(writes.every(write => write.arguments === 2 && write.state === null),
    "every password form-value write carries explicit null restoration state");
}
