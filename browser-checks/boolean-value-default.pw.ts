// Converted from scripts/check-boolean-value-default.ts: the per-engine
// launches are gone, each project opens its own browser, and the server and
// the generated fixtures move to beforeAll/afterAll.
// The three option attributes keep their built-in booleans when omitted.
// Clearing an adapter prop removes the attribute on both mount paths.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { compile } from "svelte/compiler";
import type { BunPlugin } from "bun";
import { engines, test, type BrowserContext, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const options = [
  { suffix: "card", component: "Card", attribute: "ripple", property: "ripple", expected: true, selector: ".mtrl-ripple", props: { clickable: true, headline: "Card" } },
  { suffix: "snackbar", component: "Snackbar", attribute: "compact-close", property: "compactClose", expected: false, selector: ".mtrl-snackbar__close--compact", props: { message: "Snackbar", dismissible: true } },
  { suffix: "tooltip", component: "Tooltip", attribute: "caret", property: "caret", expected: false, selector: ".mtrl-tooltip__arrow", props: { text: "Tooltip", for: "target" } },
] as const;
const paths = ["element", "react", "vue", "solid", "svelte"] as const;
type Path = typeof paths[number];

const markupOptions = options.flatMap(option => ["absent", "on", "off"].map(state => ({ ...option, state, id: `${option.suffix}-${state}` })));
const fixture = JSON.stringify(markupOptions);
const initial = 'row => row.state === "absent" ? undefined : row.state === "on"';
const prelude = (path: Path) => options.map(({ suffix, component }) =>
  `import { ${path === "vue" ? `M${component} as ${component}` : component} } from "../../dist/${path}/${suffix}.js";`,
).join("\n") + `\nconst components={Card,Snackbar,Tooltip}; const fixture=${fixture}; const initial=${initial};\n`;

const react = (server: boolean) => prelude("react") + `
  import React from "react";
  ${server ? 'import "material/ssr/react"; import { renderToString } from "react-dom/server";' : 'import { createRoot, hydrateRoot } from "react-dom/client";'}
  const h = React.createElement;
  const App = () => {
    const [cleared, clear] = React.useState(false);
    ${server ? "" : "React.useEffect(() => { window.clearOptions = () => clear(true); }, []);"}
    return h(React.Fragment, null, ...fixture.map(row => h(components[row.component], {
      key: row.id, id: row.id, ...row.props, [row.property]: cleared ? undefined : initial(row),
    })));
  };
  ${server ? "export const render = () => renderToString(h(App));" : 'const root = document.getElementById("root"); if (root.hasChildNodes()) hydrateRoot(root, h(App)); else createRoot(root).render(h(App));'}
`;

const vue = (server: boolean) => prelude("vue") + `
  import { createSSRApp, createApp, h, ref, onMounted } from "vue";
  ${server ? 'import "material/ssr/vue"; import { renderToString } from "@vue/server-renderer";' : ""}
  const App = {
    setup() {
      const cleared = ref(false);
      ${server ? "" : "onMounted(() => { window.clearOptions = () => { cleared.value = true; }; });"}
      return () => fixture.map(row => h(components[row.component], {
        key: row.id, id: row.id, ...row.props, [row.property]: cleared.value ? undefined : initial(row),
      }));
    }
  };
  ${server ? "export const render = () => renderToString(createSSRApp(App));" : 'const root = document.getElementById("root"); (root.hasChildNodes() ? createSSRApp(App) : createApp(App)).mount(root);'}
`;

const solid = (server: boolean) => prelude("solid") + `
  import { createComponent, createSignal, For } from "solid-js";
  ${server ? 'import "material/ssr/solid"; import { renderToString, generateHydrationScript } from "solid-js/web";' : 'import { hydrate, render } from "solid-js/web";'}
  const App = () => {
    const [cleared, clear] = createSignal(false);
    ${server ? "" : "window.clearOptions = () => clear(true);"}
    return createComponent(For, {
      each: fixture, children: row => {
        const props = { id: row.id, ...row.props };
        Object.defineProperty(props, row.property, { enumerable: true, get: () => cleared() ? undefined : initial(row) });
        return createComponent(components[row.component], props);
      }
    });
  };
  ${server ? "export const render = () => renderToString(App); export const head = generateHydrationScript;" : 'const root = document.getElementById("root"); (root.hasChildNodes() ? hydrate : render)(App, root);'}
`;

const sveltePlugin = (generate: "client" | "server"): BunPlugin => ({
  name: "svelte",
  setup(build) {
    build.onResolve({ filter: /\.svelte$/ }, args => ({
      path: resolve(dirname(args.importer), args.path), namespace: "svelte-compiled",
    }));
    build.onLoad({ filter: /.*/, namespace: "svelte-compiled" }, async ({ path }) => ({
      contents: compile(await Bun.file(path).text(), { filename: path, generate }).js.code, loader: "js",
    }));
  },
});
const svelte = (server: boolean) => server
  ? 'import "material/ssr/svelte"; import { render as ssr } from "svelte/server"; import App from "./App.svelte"; export const render = () => ssr(App).body;'
  : 'import { hydrate, mount } from "svelte"; import App from "./App.svelte"; const target = document.getElementById("root"); (target.hasChildNodes() ? hydrate : mount)(App, { target });';

const element = (server: boolean) => server ? `
  import { renderElement } from "../../dist/ssr/index.js";
  const fixture = ${fixture}; const initial=${initial};
  export const render = () => fixture.map(row => renderElement("m-" + row.suffix, {
    id: row.id, ...row.props, [row.attribute]: initial(row),
  })).join("");
` : `
  import { defineCard } from "../../dist/elements/card.js";
  import { defineSnackbar } from "../../dist/elements/snackbar.js";
  import { defineTooltip } from "../../dist/elements/tooltip.js";
  for (const define of [defineCard, defineSnackbar, defineTooltip]) define();
  const fixture=${fixture}; const initial=${initial};
  const root = document.getElementById("root");
  if (!root.hasChildNodes()) {
    for (const row of fixture) {
      const host = document.createElement("m-" + row.suffix);
      host.id = row.id;
      for (const [key, value] of Object.entries(row.props)) host.setAttribute(key, value === true ? "" : value);
      if (initial(row) !== undefined) host[row.property] = initial(row);
      root.append(host);
    }
  }
  window.clearOptions = () => {
    for (const row of fixture) document.getElementById(row.id)[row.property] = undefined;
  };
`;

const entries = { element, react, vue, solid, svelte };
const build = async (path: Path, server: boolean) => {
  const file = resolve(generated, path + (server ? "-server.ts" : "-client.ts"));
  await Bun.write(file, entries[path](server));
  const result = await Bun.build({
    entrypoints: [file], target: server ? "bun" : "browser",
    plugins: path === "svelte" ? [sveltePlugin(server ? "server" : "client")] : [],
    define: { "process.env.NODE_ENV": '"development"' },
  });
  assert(result.success, String(result.logs));
  return result.outputs[0]!.text();
};

const read = (page: Page) => page.evaluate(rows => rows.map(row => {
  const host = document.getElementById(row.id)!;
  const value = (host as unknown as Record<string, unknown>)[row.property];
  return {
    id: row.id, attr: host.getAttribute(row.attribute), value, type: typeof value,
    feature: !!host.shadowRoot?.querySelector(row.selector), mounted: !!host.shadowRoot?.firstElementChild,
  };
}), markupOptions);

let generated: string;
let data: Map<Path, { html: string; js: string; head: string }>;
let http: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  await mkdir(resolve(root, "analysis"), { recursive: true });
  generated = await mkdtemp(resolve(root, "analysis/boolean-value-"));
  const imports = options.map(({ component }) => `import ${component} from "../../dist/svelte/${component}.svelte";`).join("\n");
  await Bun.write(resolve(generated, "App.svelte"), `<script>
    import { onMount } from "svelte";
    ${imports}
    const components={Card,Snackbar,Tooltip}; const fixture=${fixture}; const initial=${initial};
    let cleared = $state(false);
    onMount(() => { window.clearOptions = () => { cleared = true; }; });
  </script>
  {#each fixture as row (row.id)}
    {@const Component = components[row.component]}
    <Component id={row.id} {...row.props} {...{[row.property]: cleared ? undefined : initial(row)}} />
  {/each}`);

  data = new Map<Path, { html: string; js: string; head: string }>();
  for (const path of paths) {
    const file = resolve(generated, `${path}.mjs`);
    await Bun.write(file, await build(path, true));
    const server = await import(file) as { render(): string | Promise<string>; head?(): string };
    data.set(path, { html: await server.render(), js: await build(path, false), head: server.head?.() ?? "" });
  }
  http = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(request) {
      const [name, mode] = new URL(request.url).pathname.slice(1).split("/");
      const row = data.get(name as Path);
      if (!row) return new Response(null, { status: 404 });
      if (mode === "client.js") return new Response(row.js, { headers: { "Content-Type": "text/javascript" } });
      return new Response(`<!doctype html><meta charset="utf-8">${mode === "ssr" ? row.head : ""}<button id="target">Target</button><div id="root">${mode === "ssr" ? row.html : ""}</div>`, {
        headers: { "Content-Type": "text/html" },
      });
    },
  });
});

test.afterAll(async () => {
  http.stop(true);
  await rm(generated, { recursive: true, force: true });
});

engines("chromium", "firefox", "webkit");

test("boolean value default", async ({ launch, browserName: engine }) => {
  const failures: string[] = [];
  const run = async (context: BrowserContext, engine: string) => {
    for (const path of paths) {
      for (const mode of ["client", "ssr"]) {
        const page = await context.newPage();
        const label = `${engine}/${path}/${mode}`;
        page.on("pageerror", error => failures.push(`${label}: ${error.message}`));
        try {
          await page.goto(new URL(`${path}/${mode}`, http.url).href);
          if (mode === "ssr") {
            const markup = await read(page);
            markup.forEach((value, i) => {
              const state = markupOptions[i]!.state;
              const expected = state === "absent" ? null : state === "on" ? "" : "false";
              if (value.attr !== expected) failures.push(`${label}/markup/${value.id}: ${JSON.stringify(value)}`);
            });
          }
          await page.addScriptTag({ url: new URL(`${path}/client.js`, http.url).href, type: "module" });
          await page.waitForFunction(() => typeof Reflect.get(window, "clearOptions") === "function");
          for (const phase of ["initial", "cleared"]) {
            if (phase === "cleared") {
              await page.evaluate(async () => {
                (Reflect.get(window, "clearOptions") as () => void)();
                await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
              });
            }
            const readings = await read(page);
            for (const [i, value] of readings.entries()) {
              const row = markupOptions[i]!;
              const useDefault = phase === "cleared" || row.state === "absent";
              const expected = useDefault ? row.expected : row.state === "on";
              const attr = useDefault ? null : expected ? "" : "false";
              const at = `${label}/${phase}/${value.id}`;
              console.log(JSON.stringify({ at, ...value }));
              if (value.value !== expected || value.feature !== expected || value.attr !== attr || !value.mounted) {
                failures.push(`${at} expected ${JSON.stringify({ value: expected, attr, feature: expected, mounted: true })}, got ${JSON.stringify(value)}`);
              }
            }
          }
        } catch (error) {
          failures.push(`${label}: ${String(error)}`);
        } finally {
          await page.close();
        }
      }
    }
  };
  const host = await launch();
  const context = ("newContext" in host ? await host.newContext() : host) as BrowserContext;
  await run(context, engine);
  assert.deepEqual(failures, [], `${failures.length} failed observations\n${failures.join("\n")}`);
  console.log("Boolean-value properties and adapters preserve the default when cleared.");
});
