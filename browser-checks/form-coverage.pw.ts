// Permanent #1498 / #2377 form coverage: required submission blocking,
// fieldset disabling, and real back-navigation state restoration with
// out-of-order element definitions in Chromium, Firefox and WebKit.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
let client = "";
let server: ReturnType<typeof Bun.serve>;
const pages = new Map<string, string>();

const STATE_PREFIX = "\x1em1:";
const STATE_SEP = "\x1f";
const tagged = (tag: string, raw: string): string => `${STATE_PREFIX}${tag}${STATE_SEP}${raw}`;

const FORM_HTML = `
<form id="form">
  <fieldset id="fs">
    <m-checkbox id="cb" name="agree" value="yes" aria-label="Agree">Agree</m-checkbox>
    <m-datepicker id="dp" name="date" variant="modal" label="Date" value="2026-09-10"></m-datepicker>
    <m-radios id="rd" name="choice" value="a" aria-label="Choice">
      <m-radio value="a">Alpha</m-radio><m-radio value="b">Beta</m-radio><m-radio value="c">Gamma</m-radio>
    </m-radios>
    <m-search id="sr" name="query" no-expand-on-focus value="kiwi" aria-label="Query"></m-search>
    <m-select id="sl" name="fruit" label="Fruit" value="a">
      <m-select-option value="a">Alpha</m-select-option><m-select-option value="b">Beta</m-select-option>
    </m-select>
    <m-slider id="slv" name="volume" value="30" aria-label="Volume"></m-slider>
    <m-slider id="rs" name="price" range value="20" second-value="80" aria-label="Price"></m-slider>
    <m-switch id="sw" name="notify" value="on" aria-label="Notify"></m-switch>
    <m-text-field id="tf" name="name" label="Name" value="Ada"></m-text-field>
    <m-timepicker id="tp" name="time" format="24h" label="Time" value="09:30"></m-timepicker>
  </fieldset>
  <input id="native" name="native" value="native-default">
  <button id="submit" type="submit">Submit</button>
</form>`;

const SINGLES: Record<string, string> = {
  dp: `<m-datepicker id="dp" name="date" variant="modal" label="Date" value="2026-09-10"></m-datepicker>`,
  rd: `<m-radios id="rd" name="choice" value="a" aria-label="Choice"><m-radio value="a">Alpha</m-radio><m-radio value="b">Beta</m-radio></m-radios>`,
  sl: `<m-select id="sl" name="fruit" label="Fruit" value="a"><m-select-option value="a">Alpha</m-select-option><m-select-option value="b">Beta</m-select-option></m-select>`,
};
const NATIVES = `<input id="native" name="native" value="native-default"><select id="nsel" name="nsel"><option value="n1">One</option><option value="n2">Two</option></select>`;

const INSTRUMENT = `<script>
window.__instance = Math.random().toString(36).slice(2);
window.__loads = Number(sessionStorage.getItem("__formCoverageLoads") || "0") + 1;
sessionStorage.setItem("__formCoverageLoads", String(window.__loads));
window.__restoreCalls = [];
window.__formWrites = [];
const owners = new WeakMap();
const attach = HTMLElement.prototype.attachInternals;
HTMLElement.prototype.attachInternals = function () {
  const internals = attach.call(this);
  owners.set(internals, this);
  return internals;
};
const set = ElementInternals.prototype.setFormValue;
ElementInternals.prototype.setFormValue = function (value, state) {
  const host = owners.get(this);
  if (host && host.id) window.__formWrites.push([host.id, state]);
  return set.apply(this, arguments);
};
const define = customElements.define.bind(customElements);
customElements.define = function (name, ctor, options) {
  const restore = ctor.prototype.formStateRestoreCallback;
  if (typeof restore === "function") {
    ctor.prototype.formStateRestoreCallback = function (state) {
      window.__restoreCalls.push([this.id, state]);
      return restore.call(this, state);
    };
  }
  return define(name, ctor, options);
};
</script>`;

const pageHtml = (body: string): string => `<!doctype html><html><head><meta charset="utf-8">
<style>body{margin:0;padding:24px;font-family:sans-serif}#host{display:block;width:640px}</style>
${INSTRUMENT}</head><body>${body}<script src="/elements.js"></script></body></html>`;

function addRestore(name: string, body: string): void {
  pages.set(`/restore/${name}`, pageHtml(`<main id="host">${body}</main><a id="go" href="/away">away</a>`));
}
addRestore("full", `<form id="form"><fieldset id="fs">${FORM_HTML.slice(FORM_HTML.indexOf("<fieldset"), FORM_HTML.lastIndexOf("</fieldset>") + "</fieldset>".length)}</fieldset>${NATIVES}</form>`);
addRestore("pair", `<form id="form">${SINGLES.dp!}<m-slider id="slv" name="volume" value="30" aria-label="Volume"></m-slider>${NATIVES}</form>`);
addRestore("same-tag", `<form id="form"><m-datepicker id="d1" name="from" variant="modal" label="From" value="2026-09-10"></m-datepicker><m-datepicker id="d2" name="to" variant="modal" label="To" value="2026-09-11"></m-datepicker></form>`);
for (const [key, markup] of Object.entries(SINGLES)) {
  addRestore(`single-${key}-alone`, `<form id="form">${markup}</form>`);
  addRestore(`single-${key}-native`, `<form id="form">${markup}${NATIVES}</form>`);
}
pages.set("/mount", pageHtml(`<main id="host"></main>`));
pages.set("/away", "<!doctype html><p>away</p>");

type Model = Record<string, unknown>;
const readyMount = (page: Page, ids: string[]) => page.waitForFunction((list) => list.every((id) => {
  if (id === "native" || id === "nsel") return true;
  const el = document.getElementById(id) as (HTMLElement & { component?: unknown }) | null;
  return !!el?.component;
}), ids, { timeout: 8_000 });

const read = (page: Page, ids: string[]): Promise<{ values: Model; entries: Array<[string, unknown]> }> => page.evaluate((list) => {
  const values: Record<string, unknown> = {};
  for (const id of list) {
    const el = document.getElementById(id) as (HTMLElement & { value?: unknown; checked?: boolean; secondValue?: unknown }) | null;
    if (!el) continue;
    if (id === "native" || id === "nsel") values[id] = (el as HTMLInputElement).value;
    else values[id] = { value: el.value ?? null, checked: el.checked ?? null, secondValue: el.secondValue ?? null };
  }
  const form = document.getElementById("form") as HTMLFormElement | null;
  return { values, entries: form ? [...new FormData(form).entries()] : [] };
}, ids);

async function open(page: Page, path: string, ids: string[]): Promise<void> {
  await page.goto(`http://127.0.0.1:${server.port}${path}`);
  await readyMount(page, ids);
  await page.waitForTimeout(20);
}

async function back(page: Page, ids: string[]): Promise<void> {
  await page.click("#go");
  await page.waitForURL(/\/away$/);
  await page.goBack();
  await readyMount(page, ids);
  await page.waitForTimeout(300);
}

async function editDate(page: Page, id: string, date: string): Promise<void> {
  await page.locator(`#${id} [data-action="open"]`).first().click();
  await page.locator(`#${id} dialog [data-date="${date}"]`).first().click();
  await page.locator(`#${id} dialog [data-action="confirm"]`).click();
  await page.waitForFunction(({ id, date }) => {
    const host = document.getElementById(id) as (HTMLElement & { value?: string }) | null;
    return host?.value === date;
  }, { id, date });
}

async function editControl(page: Page, key: string): Promise<void> {
  if (key === "dp") await editDate(page, "dp", "2026-09-17");
  else if (key === "rd") {
    await page.getByRole("radiogroup", { name: "Choice" }).getByText("Beta", { exact: true }).click();
    await page.waitForFunction(() => (document.getElementById("rd") as HTMLElement & { value?: string | null }).value === "b");
  } else if (key === "sl") {
    const combo = page.locator("#sl").getByRole("combobox");
    await combo.focus();
    await combo.press("ArrowDown");
    await page.getByRole("option", { name: "Beta", exact: true }).click();
    await page.waitForFunction(() => (document.getElementById("sl") as HTMLElement & { value?: string | null }).value === "b");
  }
}

async function editNative(page: Page): Promise<void> {
  await page.locator("#native").fill("native-edited");
  if (await page.locator("#nsel").count()) await page.locator("#nsel").selectOption("n2");
}

async function mount(page: Page, html: string, ids: string[]): Promise<void> {
  await page.evaluate((markup) => { document.getElementById("host")!.innerHTML = markup; }, html);
  await readyMount(page, ids);
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

const restoreCalls = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __restoreCalls?: Array<[string, unknown]> };
  return w.__restoreCalls ?? [];
});

let activeFailures: string[] = [];
async function run(engine: string, label: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`${engine} | ${label} | passed`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    activeFailures.push(`${engine} | ${label} | ${message}`);
    console.error(`${engine} | ${label} | FAILED: ${message}`);
  }
}

test.beforeAll(async () => {
  const styles = Object.fromEntries(["ripple", "checkbox", "datepicker", "icon-button", "radios", "search", "select", "slider", "switch", "text-field", "timepicker", "menu", "progress", "button"].map((name) => [
    name,
    sass.compileString(`@use "${name === "ripple" ? "utilities/" : "components/"}${name}";`, {
      loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent,
    }).css,
  ]));
  const path = resolve(root, "src/form-coverage-fixture.ts");
  const entry = `
    import { defineSwitch } from "./elements/switch";
    import { defineCheckbox } from "./elements/checkbox";
    import { defineSlider } from "./elements/slider";
    import { defineTextField } from "./elements/text-field";
    import { defineRadios } from "./elements/radios";
    import { defineSelect } from "./elements/select";
    import { defineDatepicker } from "./elements/datepicker";
    import { defineTimepicker } from "./elements/timepicker";
    import { defineSearch } from "./elements/search";
    import { registerStyles } from "./elements/styles";
    registerStyles(${JSON.stringify(styles)});
    defineSwitch(); defineCheckbox(); defineSlider(); defineTextField(); defineRadios();
    defineSelect(); defineDatepicker(); defineTimepicker(); defineSearch();
    window.__defined = true;
  `;
  const build = await Bun.build({
    entrypoints: [path], format: "iife", target: "browser",
    plugins: [{
      name: "form-coverage-fixture",
      setup(plugin) {
        plugin.onResolve({ filter: /form-coverage-fixture\.ts$/ }, () => ({ path }));
        plugin.onLoad({ filter: /form-coverage-fixture\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
      },
    }],
  });
  assert.ok(build.success, String(build.logs));
  client = await build.outputs[0]!.text();
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const pathname = new URL(request.url).pathname;
      if (pathname === "/elements.js") return new Response(client, { headers: { "Content-Type": "text/javascript" } });
      const html = pages.get(pathname);
      return html ? new Response(html, { headers: { "Content-Type": "text/html" } }) : new Response("not found", { status: 404 });
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

test("form coverage", async ({ launchBrowser, browserName: engine }) => {
  test.setTimeout(180_000);
  const failures: string[] = [];
  activeFailures = failures;
  const browser = await launchBrowser();
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  try {
    for (const row of [
      { key: "checkbox", markup: `<m-checkbox id="c" name="agree" value="yes" required aria-label="Agree">Agree</m-checkbox>`, clear: "cb", fill: "cb" },
      { key: "date-picker", markup: `<m-datepicker id="c" name="date" variant="modal" label="Date" required value="2026-09-10"></m-datepicker>`, clear: "dp", fill: "dp" },
      { key: "radio", markup: `<m-radios id="c" name="choice" aria-label="Choice" required value="a"><m-radio value="a">Alpha</m-radio><m-radio value="b">Beta</m-radio></m-radios>`, clear: "rd", fill: "rd" },
      { key: "select", markup: `<m-select id="c" name="fruit" label="Fruit" required value="a"><m-select-option value="a">Alpha</m-select-option><m-select-option value="b">Beta</m-select-option></m-select>`, clear: "sl", fill: "sl" },
      { key: "switch", markup: `<m-switch id="c" name="notify" value="on" required aria-label="Notify">Notify</m-switch>`, clear: "sw", fill: "sw" },
      { key: "text-field", markup: `<m-text-field id="c" name="name" label="Name" required value="Ada"></m-text-field>`, clear: "tf", fill: "tf" },
      { key: "time-picker", markup: `<m-timepicker id="c" name="time" format="24h" label="Time" required value="09:30"></m-timepicker>`, clear: "tp", fill: "tp" },
    ]) await run(engine, `required submit blocking ${row.key}`, async () => {
      await open(page, "/mount", []);
      await mount(page, `<form id="form">${row.markup}<button id="submit" type="submit">Submit</button></form>`, ["c"]);
      const result = await page.evaluate(({ clear }) => {
        const form = document.getElementById("form") as HTMLFormElement;
        const host = document.getElementById("c") as HTMLElement & { value?: unknown; checked?: boolean };
        let submits = 0;
        form.addEventListener("submit", (event) => { event.preventDefault(); submits++; });
        if (clear === "cb" || clear === "sw") host.checked = false;
        else if (clear === "rd" || clear === "sl") host.value = null;
        else host.value = "";
        const invalid = { matches: host.matches(":invalid"), valid: form.checkValidity() };
        (document.getElementById("submit") as HTMLButtonElement).click();
        const blocked = submits;
        if (clear === "cb" || clear === "sw") host.checked = true;
        else if (clear === "dp") host.value = "2026-09-17";
        else if (clear === "tp") host.value = "10:30";
        else if (clear === "rd") host.value = "b";
        else if (clear === "sl") host.value = "b";
        else host.value = "Ada";
        const valid = { matches: host.matches(":invalid"), valid: form.checkValidity() };
        (document.getElementById("submit") as HTMLButtonElement).click();
        return { invalid, blocked, valid, submits };
      }, { clear: row.clear });
      assert.deepEqual(result, { invalid: { matches: true, valid: false }, blocked: 0, valid: { matches: false, valid: true }, submits: 1 });
    });

    await run(engine, "fieldset disabled all controls + FormData + re-enable", async () => {
      await open(page, "/mount", []);
      await mount(page, FORM_HTML, ["cb", "dp", "rd", "sr", "sl", "slv", "rs", "sw", "tf", "tp"]);
      const ids = ["cb", "dp", "rd", "sr", "sl", "slv", "rs", "sw", "tf", "tp", "native"];
      const before = await read(page, ids);
      const result = await page.evaluate((list) => {
        const form = document.getElementById("form") as HTMLFormElement;
        const fs = document.getElementById("fs") as HTMLFieldSetElement;
        const disabledState = () => list.filter((id) => id !== "native").map((id) => (document.getElementById(id) as HTMLElement).matches(":disabled"));
        fs.disabled = true;
        const disabled = disabledState();
        const off = [...new FormData(form).entries()].map(([key]) => key);
        fs.disabled = false;
        const enabled = disabledState();
        const on = [...new FormData(form).entries()];
        return { disabled, off, enabled, on };
      }, ids);
      assert.ok(result.disabled.every(Boolean), `disabled: ${JSON.stringify(result.disabled)}`);
      assert.ok(result.enabled.every((value) => !value), `enabled: ${JSON.stringify(result.enabled)}`);
      for (const name of ["agree", "date", "choice", "query", "fruit", "volume", "price", "notify", "name", "time"]) {
        assert.ok(!result.off.includes(name), `FormData kept ${name} while fieldset disabled: ${JSON.stringify(result.off)}`);
      }
      assert.deepEqual(result.on.map(([key, value]) => [key, String(value)]), before.entries.map(([key, value]) => [key, String(value)]));
    });

    for (const [key, path, ids] of [
      ["single date-picker alone", "/restore/single-dp-alone", ["dp"]],
      ["single date-picker + natives", "/restore/single-dp-native", ["dp", "native", "nsel"]],
      ["single radio + natives", "/restore/single-rd-native", ["rd", "native", "nsel"]],
      ["single select + natives", "/restore/single-sl-native", ["sl", "native", "nsel"]],
    ] as const) await run(engine, key, async () => {
      await open(page, path, [...ids]);
      await editControl(page, ids[0]!);
      if ((ids as readonly string[]).includes("native")) await editNative(page);
      const edited = await read(page, [...ids]);
      await back(page, [...ids]);
      const final = await read(page, [...ids]);
      assert.deepEqual(final, edited);
    });

    await run(engine, "reversed definitions pair (date-picker + slider)", async () => {
      const ids = ["dp", "slv", "native", "nsel"];
      await open(page, "/restore/pair", ids);
      await editDate(page, "dp", "2026-09-17");
      const sliderHandle = page.getByRole("slider", { name: "Volume", exact: true });
      await sliderHandle.focus();
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(() => (document.getElementById("slv") as HTMLElement & { value?: number }).value !== 30);
      await editNative(page);
      await back(page, ids);
      const final = await read(page, ids);
      assert.equal((final.values.slv as { value: number }).value, 31);
      assert.equal(final.values.native, "native-edited");
      assert.equal(final.values.nsel, "n2");
      assert.equal((final.values.dp as { value: string }).value, engine === "firefox" ? "2026-09-10" : "2026-09-17",
        `date-picker must not receive another control's state; calls=${JSON.stringify(await restoreCalls(page))}`);
    });

    await run(engine, "same-tag pair restores both", async () => {
      const ids = ["d1", "d2"];
      await open(page, "/restore/same-tag", ids);
      await editDate(page, "d1", "2026-09-17");
      await editDate(page, "d2", "2026-09-18");
      await back(page, ids);
      const final = await read(page, ids);
      assert.equal((final.values.d1 as { value: string }).value, "2026-09-17");
      assert.equal((final.values.d2 as { value: string }).value, "2026-09-18");
    });

    await run(engine, "full SSR initial values survive back navigation", async () => {
      const ids = ["cb", "dp", "rd", "sr", "sl", "slv", "rs", "sw", "tf", "tp", "native", "nsel"];
      await open(page, "/restore/full", ids);
      const initial = await read(page, ids);
      await back(page, ids);
      const final = await read(page, ids);
      assert.deepEqual(final.values, initial.values, `restore calls=${JSON.stringify(await restoreCalls(page))}`);
      assert.deepEqual(final.entries.map(([key, value]) => [key, String(value)]), initial.entries.map(([key, value]) => [key, String(value)]));
    });

    for (const target of ["fieldset", "host"] as const) await run(engine, `disabled ${target} stays disabled through restore and resets`, async () => {
      await open(page, "/mount", []);
      const markup = target === "fieldset"
        ? `<form id="form"><fieldset id="fs" disabled><m-text-field id="tf" name="q" label="Q" value="Seed"></m-text-field></fieldset><button id="submit" type="submit">Submit</button></form>`
        : `<form id="form"><m-text-field id="tf" name="q" label="Q" value="Seed" disabled></m-text-field><button id="submit" type="submit">Submit</button></form>`;
      await mount(page, markup, ["tf"]);
      const result = await page.evaluate((which) => {
        const form = document.getElementById("form") as HTMLFormElement;
        const host = document.getElementById("tf") as HTMLElement & {
          value?: string; dirty?: boolean; formStateRestoreCallback(state: string): void; disabled?: boolean;
        };
        let submits = 0;
        let last: string | null = null;
        form.addEventListener("submit", (event) => {
          event.preventDefault();
          submits++;
          last = new FormData(form).get("q") as string | null;
        });
        host.formStateRestoreCallback("\x1em1:m-text-field\x1fRestored");
        const disabledAfterRestore = host.matches(":disabled") && (host.shadowRoot!.querySelector("input") as HTMLInputElement).disabled;
        const valueAfterRestore = host.value;
        if (which === "fieldset") (document.getElementById("fs") as HTMLFieldSetElement).disabled = false;
        else host.removeAttribute("disabled");
        const enabledAfter = !host.matches(":disabled") && !(host.shadowRoot!.querySelector("input") as HTMLInputElement).disabled;
        (document.getElementById("submit") as HTMLButtonElement).click();
        const firstSubmit = last;
        form.reset();
        const valueAfterReset = host.value;
        (document.getElementById("submit") as HTMLButtonElement).click();
        return {
          disabledAfterRestore, valueAfterRestore, enabledAfter, firstSubmit,
          valueAfterReset, last, submits,
        };
      }, target);
      assert.deepEqual(result, {
        disabledAfterRestore: true,
        valueAfterRestore: "Restored",
        enabledAfter: true,
        firstSubmit: "Restored",
        valueAfterReset: "Seed",
        last: "Seed",
        submits: 2,
      });
    });

    await run(engine, "raw untagged state and keep-checked values stay accepted", async () => {
      await open(page, "/mount", []);
      await mount(page, `<form id="form">
        <m-text-field id="tf" name="name" label="Name" value="Seed"></m-text-field>
        <m-checkbox id="cb" name="agree" value="yes" aria-label="Agree">Agree</m-checkbox>
        <m-radios id="rd" name="choice" value="a" aria-label="Choice"><m-radio value="a">Alpha</m-radio><m-radio value="b">Beta</m-radio></m-radios>
      </form>`, ["tf", "cb", "rd"]);
      const result = await page.evaluate(async () => {
        const call = (id: string, state: string) => (document.getElementById(id) as HTMLElement & { formStateRestoreCallback(state: string): void }).formStateRestoreCallback(state);
        call("tf", "Autofill value");
        call("cb", "checked");
        call("rd", "beta");
        await new Promise((done) => setTimeout(done, 30));
        const writes = (window as unknown as { __formWrites: Array<[string, unknown]> }).__formWrites;
        return {
          tf: (document.getElementById("tf") as HTMLElement & { value?: string }).value,
          cb: (document.getElementById("cb") as HTMLElement & { checked?: boolean }).checked,
          rd: (document.getElementById("rd") as HTMLElement & { value?: string | null }).value,
          tfState: writes.filter(([id]) => id === "tf").at(-1)?.[1],
          cbState: writes.filter(([id]) => id === "cb").at(-1)?.[1],
          rdState: writes.filter(([id]) => id === "rd").at(-1)?.[1],
        };
      });
      assert.deepEqual(result, {
        tf: "Autofill value",
        cb: true,
        rd: "beta",
        tfState: tagged("m-text-field", "Autofill value"),
        cbState: tagged("m-checkbox", "checked"),
        rdState: tagged("m-radios", "beta"),
      });
    });

    await run(engine, "range slider refuses partial states and accepts two finite numbers", async () => {
      await open(page, "/mount", []);
      await mount(page, `<form id="form"><m-slider id="rs" name="price" range value="20" second-value="80" aria-label="Price"></m-slider></form>`, ["rs"]);
      const result = await page.evaluate((tag) => {
        const host = document.getElementById("rs") as HTMLElement & {
          value?: number; secondValue?: number | null; formStateRestoreCallback(state: string): void;
        };
        const invalid: Array<[number | undefined, number | null | undefined]> = [];
        for (const raw of ["50", "50 ", "50 NaN", "NaN 80", "50 80 90", "50 80x"]) {
          host.formStateRestoreCallback(`${tag}\x1f${raw}`);
          invalid.push([host.value, host.secondValue]);
        }
        host.formStateRestoreCallback(`${tag}\x1f30 70`);
        return { invalid, valid: [host.value, host.secondValue] };
      }, tagged("m-slider", "").slice(0, -1));
      assert.deepEqual(result, {
        invalid: Array.from({ length: 6 }, () => [20, 80]),
        valid: [30, 70],
      });
    });

    assert.equal(failures.length, 0, failures.join("\n"));
  } finally {
    await context.close();
    await browser.close();
  }
});
