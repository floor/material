import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { compile } from "svelte/compiler";
import { scaffoldSpec } from "../../src/components/scaffold/element";
import { componentSource } from "../svelte-package";

export const frameworks = ["react", "vue", "solid", "svelte"] as const;
export type Framework = (typeof frameworks)[number];
export type FixtureMode = "default" | "accept" | "refuse" | "route" | "wrong"
  | "default-only" | "live-only" | "both" | "neither" | "invalid" | "nested" | "style-only"
  | "solid-null" | "vue-model" | "supporting-position" | "custom-layout";
export type ServerSetup = "normal" | "standalone" | "script-only" | "bridge-only";

const root = resolve(import.meta.dir, "../..");
const path = (file: string) => JSON.stringify(join(root, file));
const entries = (framework: Framework, baseline: boolean) => {
  const name = framework === "vue" ? "MScaffold" : "Scaffold";
  if (!baseline) return `import { ${name} as Scaffold } from "material/${framework}/scaffold";`;
  return `import { createComponent as createAdapter } from ${path(`dist/${framework}/create.js`)};
    import { scaffoldSpec, defineScaffold } from "material/components/scaffold/element";
    import "material/elements/css/scaffold";
    const Scaffold = createAdapter(scaffoldSpec, defineScaffold, "${name}");`;
};

// A native event runs these callbacks through the adapter. The bad pattern
// feeds pane back from panechange after a task, after React restores the old prop.
const handlers = `
function handlers(mode, setPane) {
  const record = (event) => window.fixtureEvents.push({
    type: event.type, pane: event.detail?.pane, cancelable: event.cancelable,
  });
  return {
    request: (event) => {
      record(event);
      if (mode === "refuse" || mode === "accept") event.preventDefault();
      if (mode === "accept") setPane(event.detail.pane);
    },
    change: (event) => {
      record(event);
      if (mode === "wrong") setTimeout(() => setPane(event.detail.pane), 60);
    },
    size: record,
  };
}
const controlled = mode => mode === "accept" || mode === "refuse" || mode === "route" || mode === "wrong";
const initial = mode => mode === "route" ? "detail" : "list";
const defaultFor = mode => ({
  "default-only": "detail", "live-only": undefined, both: "list", neither: undefined, invalid: "feed",
})[mode] ?? (["live-only", "neither", "vue-model"].includes(mode) ? undefined : initial(mode));
const solidDefaultFor = mode => mode === "solid-null" ? null : defaultFor(mode);
const liveFor = (mode, pane) => mode === "live-only" || ["both", "solid-null"].includes(mode) ? "detail" : controlled(mode) ? pane : undefined;
`;

const serverSetup = (framework: Framework, baseline: boolean) => baseline ? "" : `
  if (setup === "normal" || setup === "standalone") await import("material/components/scaffold/server");
  if (setup === "normal" || setup === "bridge-only") await import("material/ssr/${framework}");
`;

const customLayout = (baseline: boolean) => baseline ? "const layout = null;" : `
import { defineLayout } from "material/components/scaffold";
const layout = defineLayout({
  panes: [{ name: "inbox", width: 216, label: "Inbox & folders" }, { name: "message", width: "flex" }],
  home: "message",
  shows: { two: 560 },
});`;

function app(framework: Exclude<Framework, "svelte">, baseline: boolean): string {
  const scaffold = entries(framework, baseline);
  const setup = serverSetup(framework, baseline);
  if (framework === "react") return `
    import { createElement as h, useEffect, useState } from "react";
    import { flushSync } from "react-dom";
    ${scaffold}
    ${customLayout(baseline)}
    import { Button } from "material/react";
    ${handlers}
    export function App({ mode }) {
      const [pane, setPane] = useState(initial(mode));
      const [defaultPane, setDefault] = useState(defaultFor(mode));
      const [title, setLabel] = useState(undefined);
      useEffect(() => { window.updateFixture = (key, value) =>
        flushSync(() => (key === "default" ? setDefault(value) : setLabel(value))); }, []);
      const change = handlers(mode, next => flushSync(() => setPane(next)));
      if (mode === "style-only") return h(Scaffold, { layout: "list-detail" });
      if (mode === "custom-layout") return h(Scaffold, { layout },
        h("p", { slot: "inbox" }, "Folders"), h("input", { slot: "message", id: "custom-message" }));
      if (mode === "supporting-position") return h(Scaffold, {
        layout: "supporting-pane", supportingPosition: "leading", twoPaneMinWidth: 560, fixedPaneWidth: 216,
        main: h("p", null, "Primary content"),
        supporting: h("p", { id: "supporting-content" }, "Supporting content"),
      });
      return h(Scaffold, {
        layout: "list-detail", defaultPane, title, pane: liveFor(mode, pane),
        onPanerequest: change.request, onPanechange: change.change, onSizechange: change.size,
        list: h("div", null, h("input", { id: "list-input", defaultValue: "list value" }), h(Button, { id: "nested" }, "Nested")),
        detail: mode === "nested" ? h(Scaffold, { id: "inner", layout: "feed", feed: h("p", null, "Inner") })
          : h("input", { id: "detail-input", defaultValue: "detail value" }),
        top: h("m-app-bar", { id: "top" }),
      });
    }
    export async function render(mode, setup) {
      ${setup}
      const { renderToString } = await import("react-dom/server");
      return { body: renderToString(h(App, { mode })), head: "" };
    }
    export async function otherTags() {
      await import("material/ssr/react");
      const bridge = globalThis[Symbol.for("mtrl.ssr")];
      const tags = ["m-button", "m-text-field", "m-app-bar", "x-button", "x-app-bar"];
      return tags.map(tag => bridge.react(tag, { id: "probe" }, h("span", null, "Probe"), tag[0]));
    }
    export async function mount(target, mode) {
      const { createRoot } = await import("react-dom/client");
      createRoot(target).render(h(App, { mode }));
    }
    export async function hydrate(target, mode) {
      const { hydrateRoot } = await import("react-dom/client");
      hydrateRoot(target, h(App, { mode }), { onRecoverableError: error => window.fixtureErrors.push(String(error)) });
    }`;
  if (framework === "vue") return `
    import { createSSRApp, h, onMounted, ref } from "vue";
    ${scaffold}
    ${customLayout(baseline)}
    import { MButton } from "material/vue";
    ${handlers}
    function app(mode) {
      return createSSRApp({ setup() {
        const pane = ref(initial(mode));
        const defaultPane = ref(defaultFor(mode));
        const title = ref(undefined);
        onMounted(() => { window.updateFixture = (key, value) => {
          if (key === "default") defaultPane.value = value;
          else title.value = value;
        }; });
        const change = handlers(mode, next => { pane.value = next; });
        return () => {
          if (mode === "custom-layout") return h(Scaffold, { layout }, {
            default: () => [h("p", { slot: "inbox" }, "Folders"), h("input", { slot: "message", id: "custom-message" })],
          });
          return mode === "supporting-position" ? h(Scaffold, {
            layout: "supporting-pane", supportingPosition: "leading", twoPaneMinWidth: 560, fixedPaneWidth: 216,
          }, {
            main: () => h("p", "Primary content"),
            supporting: () => h("p", { id: "supporting-content" }, "Supporting content"),
          }) : h(Scaffold, {
            layout: "list-detail", defaultPane: defaultPane.value, title: title.value, pane: mode === "vue-model" ? "list" : liveFor(mode, pane.value),
            modelValue: mode === "vue-model" ? "detail" : undefined,
            onPanerequest: change.request, onPanechange: change.change, onSizechange: change.size,
          }, {
            list: () => h("div", null, [h("input", { id: "list-input" }), h(MButton, { id: "nested" }, () => "Nested")]),
            detail: () => mode === "nested" ? h(Scaffold, { id: "inner", layout: "feed" }, { feed: () => h("p", "Inner") })
              : h("input", { id: "detail-input", value: "detail value" }),
            top: () => h("m-app-bar", { id: "top" }),
          });
        };
      } });
    }
    export async function render(mode, setup) {
      ${setup}
      const { renderToString } = await import("@vue/server-renderer");
      return { body: await renderToString(app(mode)), head: "" };
    }
    export async function otherTags() {
      await import("material/ssr/vue");
      const bridge = globalThis[Symbol.for("mtrl.ssr")];
      const tags = ["m-button", "m-text-field", "m-app-bar", "x-button", "x-app-bar"];
      return Promise.all(tags.map(tag => bridge.vue(tag, { id: "probe" }, () => [h("span", null, "Probe")], tag[0])));
    }
    export function hydrate(target, mode) {
      const fixture = app(mode);
      fixture.config.warnHandler = message => window.fixtureErrors.push(message);
      fixture.mount(target);
    }`;
  return `
    import { createComponent, createSignal, onMount } from "solid-js";
    import { Dynamic, generateHydrationScript, renderToString, hydrate as hydrateSolid } from "solid-js/web";
    ${scaffold}
    ${customLayout(baseline)}
    import { Button } from "material/solid";
    ${handlers}
    const native = (tag, props) => createComponent(Dynamic, { component: tag, ...props });
    function App({ mode }) {
      const [pane, setPane] = createSignal(initial(mode));
      const [defaultPane, setDefault] = createSignal(solidDefaultFor(mode));
      const [title, setLabel] = createSignal(undefined);
      onMount(() => { window.updateFixture = (key, value) => (key === "default" ? setDefault(value) : setLabel(value)); });
      const change = handlers(mode, setPane);
      if (mode === "custom-layout") return createComponent(Scaffold, {
        layout,
        get children() { return [
          native("p", { slot: "inbox", children: "Folders" }), native("input", { slot: "message", id: "custom-message" }),
        ]; },
      });
      if (mode === "supporting-position") return createComponent(Scaffold, {
        layout: "supporting-pane", supportingPosition: "leading", twoPaneMinWidth: 560, fixedPaneWidth: 216,
        get main() { return native("p", { children: "Primary content" }); },
        get supporting() { return native("p", { id: "supporting-content", children: "Supporting content" }); },
      });
      return createComponent(Scaffold, {
        layout: "list-detail", get defaultPane() { return defaultPane(); }, get title() { return title(); },
        get pane() { return liveFor(mode, pane()); },
        onPanerequest: change.request, onPanechange: change.change, onSizechange: change.size,
        get list() { return native("div", { children: [
          native("input", { id: "list-input" }),
          createComponent(Button, { id: "nested", children: "Nested" }),
        ] }); },
        get detail() { return mode === "nested"
          ? createComponent(Scaffold, { id: "inner", layout: "feed", get feed() { return native("p", { children: "Inner" }); } })
          : native("input", { id: "detail-input", value: "detail value" }); },
        get top() { return native("m-app-bar", { id: "top" }); },
      });
    }
    export async function render(mode, setup) {
      ${setup}
      return { body: renderToString(() => createComponent(App, { mode })), head: generateHydrationScript() };
    }
    export async function otherTags() {
      await import("material/ssr/solid");
      const bridge = globalThis[Symbol.for("mtrl.ssr")];
      const tags = ["m-button", "m-text-field", "m-app-bar", "x-button", "x-app-bar"];
      return tags.map(tag => renderToString(() => bridge.solid(tag, { id: "probe" }, "Probe", tag[0])));
    }
    export function hydrate(target, mode) {
      hydrateSolid(() => createComponent(App, { mode }), target);
    }`;
}

const svelteApp = (baseline: boolean): string => `
<script>
  import { flushSync, onMount } from "svelte";
  import Scaffold from "${baseline ? "./Baseline.svelte" : "material/svelte/scaffold"}";
  import { Button } from "material/svelte";
  ${customLayout(baseline)}
  ${handlers}
  let { mode } = $props();
  let pane = $state(initial(mode));
  let defaultPane = $state(defaultFor(mode));
  let title = $state(undefined);
  onMount(() => { window.updateFixture = (key, value) => flushSync(() => {
    if (key === "default") defaultPane = value;
    else title = value;
  }); });
  const change = handlers(mode, next => flushSync(() => { pane = next; }));
</script>
{#if mode === "custom-layout"}
  <Scaffold {layout}>
    {#snippet inbox()}<p>Folders</p>{/snippet}
    {#snippet message()}<input id="custom-message">{/snippet}
  </Scaffold>
{:else if mode === "supporting-position"}
  <Scaffold layout="supporting-pane" supportingPosition="leading" twoPaneMinWidth={560} fixedPaneWidth={216}>
    {#snippet main()}<p>Primary content</p>{/snippet}
    {#snippet supporting()}<p id="supporting-content">Supporting content</p>{/snippet}
  </Scaffold>
{:else}
<Scaffold layout="list-detail" {defaultPane} {title} pane={liveFor(mode, pane)}
  onpanerequest={change.request} onpanechange={change.change} onsizechange={change.size}>
  {#snippet list()}
    <div><input id="list-input"><Button id="nested">Nested</Button></div>
  {/snippet}
  {#snippet detail()}
    {#if mode === "nested"}<Scaffold id="inner" layout="feed">{#snippet feed()}<p>Inner</p>{/snippet}</Scaffold>
    {:else}<input id="detail-input" value="detail value">{/if}
  {/snippet}
  {#snippet top()}<m-app-bar id="top"></m-app-bar>{/snippet}
</Scaffold>
{/if}
`;

export async function buildAdapterFixture(framework: Framework, baseline: boolean) {
  const react18 = framework === "react" && process.argv.includes("--react-18");
  const dir = join(root, "analysis/scaffold-adapters", react18 ? "react-18" : framework);
  await mkdir(dir, { recursive: true });
  if (framework === "svelte") {
    await Bun.write(join(dir, "App.svelte"), svelteApp(baseline));
    if (baseline) {
      const source = componentSource("scaffold", ["pane"], "scaffold", ["scaffold"], [], scaffoldSpec.slots)
        .replace('import { scaffoldElement, defineScaffold } from "../elements/scaffold.js";',
          `import { scaffoldSpec, defineScaffold } from "material/components/scaffold/element";`)
        .replace('from "./runtime.js"', `from ${path("dist/svelte/runtime.js")}`)
        .replace('from "./slots.js"', `from ${path("dist/svelte/slots.js")}`)
        .replace('from "../elements/adapter.js"', `from ${path("dist/elements/adapter.js")}`)
        .replaceAll("scaffoldElement.spec", "scaffoldSpec");
      await Bun.write(join(dir, "Baseline.svelte"), source);
    }
  }
  const files = { server: join(dir, "server.ts"), client: join(dir, "client.ts") };
  for (const side of ["server", "client"] as const) {
    const svelteEntry = side === "server" ? `
      import { render as renderSvelte } from "svelte/server";
      import App from "./App.svelte";
      export async function render(mode, setup) {
        ${serverSetup("svelte", baseline)}
        return renderSvelte(App, { props: { mode } });
      }
      export async function otherTags() {
        await import("material/ssr/svelte");
        const bridge = globalThis[Symbol.for("mtrl.ssr")];
        const tags = ["m-button", "m-text-field", "m-app-bar", "x-button", "x-app-bar"];
        return tags.map(tag => bridge.svelte(tag, { id: "probe" }, undefined, [], tag[0]));
      }
    ` : `
      import { hydrate as hydrateSvelte } from "svelte";
      import App from "./App.svelte";
      function hydrate(target, mode) { hydrateSvelte(App, { target, props: { mode } }); }
    `;
    const source = framework === "svelte" ? svelteEntry : app(framework, baseline);
    const entry = side === "server" ? source : source.replace("export async function render", "async function render").replace("export async function otherTags", "async function otherTags");
    const client = `
      window.hydrateFixture = () => {
        const scope = document.querySelector("fixture-shell")?.shadowRoot ?? document;
        return hydrate(scope.querySelector("#root"), window.fixtureMode);
      };
    `;
    const mount = framework === "react" ? 'window.mountFixture = () => mount(document.querySelector("#root"), window.fixtureMode);' : "";
    await Bun.write(files[side], entry + (side === "client" ? client + mount : ""));
  }
  const build = async (side: "server" | "client") => {
    const result = await Bun.build({
      entrypoints: [files[side]], outdir: join(dir, "built"), target: side === "server" ? "bun" : "browser",
      format: "esm",
      conditions: ["development"],
      define: {
        "process.env.NODE_ENV": '"development"',
        __VUE_OPTIONS_API__: "true",
        __VUE_PROD_DEVTOOLS__: "false",
        __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
      },
      plugins: [{
        name: "scaffold-svelte-fixture",
        setup(plugin) {
          if (react18) plugin.onResolve({ filter: /^react(-dom)?(\/|$)/ }, ({ path }) => ({
            path: Bun.resolveSync(path.replace(/^react-dom(?=\/|$)/, "react-dom-18").replace(/^react(?=\/|$)/, "react-18"), root),
          }));
          plugin.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
            const source = await Bun.file(path).text();
            const output = compile(source, {
              filename: path, generate: side === "server" ? "server" : "client", dev: true,
            });
            return { contents: output.js.code, loader: "js" };
          });
        },
      }],
    });
    assert(result.success, result.logs.map(log => log.message).join("\n"));
    return result.outputs[0]!;
  };
  const server = await build("server");
  const client = await build("client");
  const built = await import(server.path);
  return {
    otherTags: built.otherTags as (() => Promise<string[]>) | undefined,
    render: built.render as (mode: FixtureMode, setup: ServerSetup) => Promise<{ body: string; head: string }>,
    client: await client.text(),
  };
}
