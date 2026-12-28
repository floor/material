import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { compile } from "svelte/compiler";
import { engines, expect, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
const dist = resolve(process.env.HYDRATION_ADAPTER_DIST ?? join(root, "dist"));
const frameworks = ["react", "vue", "solid", "svelte"] as const;
type Framework = typeof frameworks[number];

const controls = [
  ["TextField", "text-field"], ["Checkbox", "checkbox"], ["Select", "select"],
  ["SelectOption", "select-option"], ["Slider", "slider"],
] as const;

const appPath = join(root, "scripts/hydration-edits-app.svelte");
const svelteApp = `<script>
  import { untrack } from "svelte";
  ${controls.map(([name]) => `import ${name} from "${dist}/svelte/${name}.svelte";`).join("\n")}
  let { lower: initialLower } = $props();
  let text = $state("Ada");
  let autofill = $state("Ada");
  let checked = $state(false);
  let selected = $state("a");
  let lower = $state(untrack(() => initialLower));
  let upper = $state(75);
</script>
<TextField id="edit-text" label="Name" bind:value={text} />
<TextField id="edit-autofill" label="Autofill" autocomplete="given-name" bind:value={autofill} />
<Checkbox id="edit-checkbox" aria-label="Choice" bind:checked />
<Select id="edit-select" label="Option" bind:value={selected}>
  <SelectOption value="a">Alpha</SelectOption>
  <SelectOption value="b">Beta</SelectOption>
</Select>
<Slider id="edit-range" range min={0} max={100} step={1} defaultSecondValue={75} bind:value={lower} bind:secondValue={upper} />
<output id="bound-state">{JSON.stringify([text, autofill, checked, selected, lower, upper])}</output>`;

const view = `
const view = (h, lower) => [
  h(TextField, { id: "edit-text", label: "Name", value: "Ada" }),
  h(TextField, { id: "edit-autofill", label: "Autofill", value: "Ada", autocomplete: "given-name" }),
  h(Checkbox, { id: "edit-checkbox", "aria-label": "Choice", checked: false }),
  h(Select, { id: "edit-select", label: "Option", value: "a" }, () => [
    h(SelectOption, { value: "a", key: "a" }, () => "Alpha"),
    h(SelectOption, { value: "b", key: "b" }, () => "Beta"),
  ]),
  h(Slider, { id: "edit-range", min: 0, max: 100, step: 1, range: true, defaultSecondValue: 75, value: lower, secondValue: 75 }),
];
`;

const entries = {
  react: (client: boolean) => `
    import React from "react";
    ${client ? 'import { hydrateRoot } from "react-dom/client";' : 'import { renderToString } from "react-dom/server";'}
    const h = (component, props, children) => React.createElement(component, props, children?.());
    const App = ({ lower }) => {
      ${client ? "React.useEffect(ready, []);" : ""}
      return React.createElement(React.Fragment, null, ...view(h, lower));
    };
    ${client ? "window.hydrateEdits = () => hydrateRoot(root(), h(App, { lower: 30 }));"
      : "export const render = () => renderToString(h(App, { lower: 25 }));"}
  `,
  vue: (client: boolean) => `
    import { createSSRApp, h as vnode, nextTick, ref, vModelCheckbox, vModelSelect, vModelText, withDirectives } from "vue";
    ${client ? "" : 'import { renderToString } from "@vue/server-renderer";'}
    const app = lower => createSSRApp({
      setup() {
        const models = { "edit-text": ref("Ada"), "edit-autofill": ref("Ada") };
        const reports = ref({ "edit-text": [], "edit-autofill": [] });
        const plainText = ref("Ada");
        const plainAutofill = ref("Ada");
        const h = (component, props, children) => {
          const model = models[props.id];
          return vnode(component, model ? {
            ...props, value: undefined, modelValue: model.value,
            "onUpdate:modelValue": value => { reports.value[props.id].push(value); model.value = value; },
          } : props, children ? { default: children } : undefined);
        };
        const native = (tag, id, directive, value, props, children, update = () => {}) =>
          withDirectives(vnode(tag, { id, ...props, "onUpdate:modelValue": update }, children), [[directive, value]]);
        return () => [
          ...view(h, lower),
          // Let v-model supply the SSR value. A vnode value prop is written during
          // hydration before the directive can adopt edits from the native input.
          native("input", "plain-text", vModelText, plainText.value, {}, undefined,
            value => { plainText.value = value; }),
          native("input", "plain-autofill", vModelText, plainAutofill.value,
            { autocomplete: "given-name" }, undefined, value => { plainAutofill.value = value; }),
          native("input", "plain-checkbox", vModelCheckbox, false, { type: "checkbox" }),
          native("select", "plain-select", vModelSelect, "a", {}, [
            vnode("option", { value: "a" }, "Alpha"), vnode("option", { value: "b" }, "Beta"),
          ]),
          native("input", "plain-lower", vModelText, lower, { type: "range", value: lower }),
          native("input", "plain-upper", vModelText, 75, { type: "range", value: 75 }),
          vnode("output", { id: "vue-bound-state" }, JSON.stringify(reports.value)),
        ];
      },
    });
    ${client ? "window.hydrateEdits = async () => { app(30).mount(root()); await nextTick(); ready(); };"
      : "export const render = () => renderToString(app(25));"}
  `,
  solid: (client: boolean) => `
    import { createComponent } from "solid-js";
    ${client ? 'import { hydrate } from "solid-js/web";' : 'import { generateHydrationScript, renderToString } from "solid-js/web";'}
    const h = (component, props, children) => createComponent(component,
      children ? { ...props, get children() { return children(); } } : props);
    ${client ? "window.hydrateEdits = () => { hydrate(() => view(h, 30), root()); ready(); };"
      : "export const render = () => renderToString(() => view(h, 25)); export { generateHydrationScript as head };"}
  `,
  svelte: (client: boolean) => `
    import App from "${appPath}";
    ${client ? 'import { hydrate, tick } from "svelte"; window.hydrateEdits = async () => { hydrate(App, { target: root(), props: { lower: 30 } }); await tick(); ready(); };'
      : 'import { render as renderApp } from "svelte/server"; export const render = () => renderApp(App, { props: { lower: 25 } }).body;'}
  `,
};

async function bundle(framework: Framework, client: boolean): Promise<string> {
  const entry = join(root, "scripts/hydration-edits-entry.ts");
  const imports = framework === "svelte" ? "" : controls.map(([name, file]) =>
    `import { ${framework === "vue" ? `M${name} as ` : ""}${name} } from "${dist}/${framework}/${file}.js";`).join("\n");
  const environment = client ? `
    import { defineSelect } from "${dist}/elements/select.js";
    import { defineSlider } from "${dist}/elements/slider.js";
    window.upgradeInteractiveControls = () => { defineSelect(); defineSlider(); };
    const root = () => document.querySelector("#root");
    const ready = () => { window.hydrationReady = true; };
  ` : `import "${dist}/ssr/${framework}.js";`;
  const result = await Bun.build({
    entrypoints: [entry],
    target: client ? "browser" : "bun",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{
      name: "hydration-edits",
      setup(build) {
        build.onResolve({ filter: /hydration-edits-entry\.ts$/ }, () => ({ path: entry }));
        build.onLoad({ filter: /hydration-edits-entry\.ts$/ }, () => ({
          contents: [environment, imports, framework === "svelte" ? "" : view, entries[framework](client)].join("\n"),
          loader: "ts",
        }));
        build.onResolve({ filter: /\.svelte$/ }, args => ({
          path: isAbsolute(args.path) ? args.path : resolve(dirname(args.importer), args.path),
          namespace: "svelte",
        }));
        build.onLoad({ filter: /.*/, namespace: "svelte" }, async ({ path }) => ({
          contents: compile(path === appPath ? svelteApp : await Bun.file(path).text(), {
            filename: path, generate: client ? "client" : "server",
          }).js.code,
          loader: "js",
        }));
      },
    }],
  });
  if (!result.success) throw new Error(result.logs.map(String).join("\n"));
  return result.outputs[0]!.text();
}

const references = `
  <label>Plain text <input id="plain-text" value="Ada"></label>
  <label>Plain autofill <input id="plain-autofill" value="Ada" autocomplete="given-name"></label>
`;
const nativeChoices = `
  <label>Plain checkbox <input type="checkbox" id="plain-checkbox"></label>
  <label>Plain select <select id="plain-select"><option value="a">Alpha</option><option value="b">Beta</option></select></label>
  <label>Plain lower <input type="range" id="plain-lower" value="25"></label>
  <label>Plain upper <input type="range" id="plain-upper" value="75"></label>
`;

let directory: string;
let server: ReturnType<typeof Bun.serve>;
test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "material-hydration-edits-"));
  const fixtures = new Map<string, { html: string; js: string }>();
  for (const framework of frameworks) {
    const file = join(directory, framework + ".mjs");
    await Bun.write(file, await bundle(framework, false));
    const fixture = await import(pathToFileURL(file).href) as {
      render(): string | Promise<string>; head?(): string;
    };
    fixtures.set(framework, {
      html: `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/styles.css">${fixture.head?.() ?? ""}
        <main>${framework === "vue" ? "" : references + nativeChoices}<div id="root">${await fixture.render()}</div></main><script type="module" src="client.js"></script>`,
      js: await bundle(framework, true),
    });
  }
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/styles.css") return new Response(Bun.file(join(dist, "styles.css")));
      const [, framework, filename] = path.split("/");
      const fixture = fixtures.get(framework);
      if (!fixture) return new Response(null, { status: 404 });
      return filename === "client.js"
        ? new Response(fixture.js, { headers: { "Content-Type": "text/javascript" } })
        : new Response(fixture.html, { headers: { "Content-Type": "text/html" } });
    },
  });
});
test.afterAll(async () => {
  server?.stop(true);
  if (directory) await rm(directory, { recursive: true, force: true });
});

type HydrationWindow = typeof window & {
  upgradeInteractiveControls(): void;
  hydrateEdits(): void;
  hydrationReady?: boolean;
  serverHosts?: Element[];
};

for (const framework of frameworks) {
  test(`${framework} keeps edits made before hydration`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(new URL(framework + "/", server.url).href);
    await page.waitForFunction(() => typeof (window as HydrationWindow).hydrateEdits === "function");
    const serverState = await page.evaluate(() => {
      const hosts = Array.from(document.querySelectorAll("#root > [id^=edit-]"));
      (window as HydrationWindow).serverHosts = hosts;
      return hosts.map(host => [!!host.shadowRoot, !!customElements.get(host.localName)]);
    });
    expect(serverState).toEqual(Array.from({ length: 5 }, () => [true, false]));

    await page.evaluate(() => (window as HydrationWindow).upgradeInteractiveControls());
    const checkbox = page.locator("#edit-checkbox input");
    await page.locator("#plain-checkbox").check();
    await checkbox.press("Space");
    await expect(checkbox).toBeChecked();
    const select = page.locator("#edit-select").getByRole("combobox");
    await page.locator("#plain-select").selectOption("b");
    await select.press("Enter");
    await expect(page.locator("#edit-select").getByRole("option", { name: "Beta" })).toBeVisible();
    await select.press("ArrowDown");
    await select.press("Enter");
    await expect(page.locator("#edit-select")).toHaveJSProperty("value", "b");

    const handles = page.locator("#edit-range").getByRole("slider");
    await expect(handles.nth(0)).toHaveAttribute("aria-valuenow", "25");
    await expect(handles.nth(1)).toHaveAttribute("aria-valuenow", "75");
    await page.locator("#plain-upper").press("ArrowRight");
    await handles.nth(1).press("ArrowRight");
    await expect(handles.nth(1)).toHaveAttribute("aria-valuenow", "76");

    // Exercise the native value change used by autofill, without a framework event.
    // Playwright does not offer a portable browser-autofill gesture.
    await page.evaluate(() => {
      const input = document.getElementById("edit-autofill")!.shadowRoot!.querySelector("input")!;
      for (const field of [input, document.querySelector<HTMLInputElement>("#plain-autofill")!]) field.value = "Grace";
    });
    const text = page.locator("#edit-text input");
    const reference = page.locator("#plain-text");
    for (const input of [reference, text]) {
      await input.fill("Ada!!");
      await input.press("ArrowLeft");
      expect(await input.evaluate((node: HTMLInputElement) => [node.selectionStart, node.selectionEnd])).toEqual([4, 4]);
    }

    await page.evaluate((vue) => {
      // The app also updates the untouched lower value between the server and client.
      if (!vue) document.querySelector<HTMLInputElement>("#plain-lower")!.value = "30";
      (window as HydrationWindow).hydrateEdits();
    }, framework === "vue");
    await page.waitForFunction(() => (window as HydrationWindow).hydrationReady === true);
    expect(await page.evaluate(() => (window as HydrationWindow).serverHosts!
      .every(host => document.getElementById(host.id) === host))).toBe(true);

    if (framework === "vue") {
      await expect(reference).toHaveValue("Ada!!");
      await expect(page.locator("#plain-autofill")).toHaveValue("Grace");
    }
    await expect(text).toHaveValue(await reference.inputValue());
    expect(await text.evaluate((node: HTMLInputElement) => [node.selectionStart, node.selectionEnd]))
      .toEqual(await reference.evaluate((node: HTMLInputElement) => [node.selectionStart, node.selectionEnd]));
    await expect(page.locator("#edit-autofill input")).toHaveValue(await page.locator("#plain-autofill").inputValue());
    await expect(checkbox).toHaveJSProperty("checked", await page.locator("#plain-checkbox").isChecked());
    await expect(page.locator("#edit-select")).toHaveJSProperty("value", await page.locator("#plain-select").inputValue());
    await expect(handles.nth(0)).toHaveAttribute("aria-valuenow", await page.locator("#plain-lower").inputValue());
    await expect(handles.nth(1)).toHaveAttribute("aria-valuenow", await page.locator("#plain-upper").inputValue());
    if (framework === "vue") {
      await expect(page.locator("#vue-bound-state")).toHaveText(JSON.stringify({
        "edit-text": ["Ada!!"], "edit-autofill": ["Grace"],
      }));
    }
    if (framework === "svelte") {
      await expect(page.locator("#bound-state")).toHaveText(JSON.stringify(["Ada!!", "Grace", true, "b", 30, 76]));
    }
    expect(errors).toEqual([]);
  });
}
