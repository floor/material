// The segmented button's adapters, each at its own subpath
// (`material/{react,vue,solid,svelte}/segmented-button`), as an app imports
// them from the package (run after a build), in Chromium.
import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { compile } from "svelte/compiler";
import { engines, test } from "./fixtures";

const root = resolve(".");
const dir = join(root, "analysis/segmented-button-adapters");
const frameworks = ["react", "vue", "solid", "svelte"] as const;
type Framework = (typeof frameworks)[number];

// Each app renders three segments with value "week", reports each change on
// window.changes, and exposes window.setValue for a new value prop.
const apps: Record<Exclude<Framework, "svelte">, string> = {
  react: `
    import { createElement as h, useState } from "react";
    import { flushSync } from "react-dom";
    import { createRoot } from "react-dom/client";
    import { SegmentedButton, Segment } from "material/react/segmented-button";
    function App() {
      const [value, setValue] = useState("week");
      window.setValue = (next) => flushSync(() => setValue(next));
      return h(SegmentedButton, { id: "host", value, onChange: (event) => window.changes.push(event.detail.value) },
        h(Segment, { value: "day" }, "Day"), h(Segment, { value: "week" }, "Week"), h(Segment, { value: "month" }, "Month"));
    }
    createRoot(document.getElementById("root")).render(h(App));`,
  vue: `
    import { createApp, h, ref, nextTick } from "vue";
    import { MSegmentedButton, MSegment } from "material/vue/segmented-button";
    const value = ref("week");
    window.setValue = async (next) => { value.value = next; await nextTick(); };
    createApp({ render: () => h(MSegmentedButton, { id: "host", value: value.value, onChange: (event) => window.changes.push(event.detail.value) },
      () => [h(MSegment, { value: "day" }, () => "Day"), h(MSegment, { value: "week" }, () => "Week"), h(MSegment, { value: "month" }, () => "Month")]) })
      .mount("#root");`,
  solid: `
    import { createComponent, createSignal } from "solid-js";
    import { render } from "solid-js/web";
    import { SegmentedButton, Segment } from "material/solid/segmented-button";
    const [value, setValue] = createSignal("week");
    window.setValue = setValue;
    render(() => createComponent(SegmentedButton, {
      id: "host", get value() { return value(); }, onChange: (event) => window.changes.push(event.detail.value),
      get children() { return [createComponent(Segment, { value: "day", children: "Day" }),
        createComponent(Segment, { value: "week", children: "Week" }), createComponent(Segment, { value: "month", children: "Month" })]; },
    }), document.getElementById("root"));`,
};
const svelteApp = `
<script>
  import { flushSync } from "svelte";
  import SegmentedButton from "material/svelte/segmented-button";
  import Segment from "material/svelte/segment";
  let value = $state("week");
  window.setValue = (next) => flushSync(() => { value = next; });
</script>
<SegmentedButton id="host" {value} onchange={(event) => window.changes.push(event.detail.value)}>
  <Segment value="day">Day</Segment><Segment value="week">Week</Segment><Segment value="month">Month</Segment>
</SegmentedButton>
`;

async function bundle(framework: Framework): Promise<string> {
  const folder = join(dir, framework);
  await mkdir(folder, { recursive: true });
  if (framework === "svelte") await Bun.write(join(folder, "App.svelte"), svelteApp);
  const entry = join(folder, "client.ts");
  await Bun.write(
    entry,
    "window.changes = [];\n" +
      (framework === "svelte"
        ? `import { mount } from "svelte";\nimport App from "./App.svelte";\nmount(App, { target: document.getElementById("root") });`
        : apps[framework]),
  );
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "esm",
    conditions: ["browser", "development"],
    define: {
      "process.env.NODE_ENV": '"development"',
      __VUE_OPTIONS_API__: "true",
      __VUE_PROD_DEVTOOLS__: "false",
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
    },
    plugins: [
      {
        name: "segmented-button-svelte",
        setup(plugin) {
          plugin.onLoad({ filter: /\.svelte$/ }, async ({ path }) => ({
            contents: compile(await Bun.file(path).text(), { filename: path, generate: "client", dev: true }).js.code,
            loader: "js",
          }));
        },
      },
    ],
  });
  assert(
    result.success,
    result.logs.map((log) => log.message).join("\n"),
  );
  return result.outputs[0]!.text();
}

engines("chromium");

test("segmented button adapters", async ({ launchBrowser }) => {
  for (const framework of frameworks) {
    const index = await Bun.file(join(root, `dist/${framework}/index.js`)).text();
    assert(!/segmented-button|SegmentedButton/.test(index), `material/${framework} does not carry the segmented button`);
  }

  await rm(dir, { recursive: true, force: true });
  const clients = new Map<Framework, string>();
  for (const framework of frameworks) clients.set(framework, await bundle(framework));

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      // The base styles carry the theme's colour roles the element sheet reads.
      if (new URL(request.url).pathname === "/base.css") return new Response(Bun.file(join(root, "dist/styles/base.css")));
      const name = new URL(request.url).pathname.slice(1);
      const client = clients.get(name.replace(/\.js$/, "") as Framework);
      if (!client) return new Response(null, { status: 404 });
      if (name.endsWith(".js")) return new Response(client, { headers: { "Content-Type": "text/javascript" } });
      return new Response(
        `<!doctype html><html><head><link rel="stylesheet" href="/base.css"></head><body><div id="root"></div><script type="module" src="/${name}.js"></script></body></html>`,
        { headers: { "Content-Type": "text/html" } },
      );
    },
  });

  const failures: string[] = [];
  const browser = await launchBrowser();
  try {
    for (const framework of frameworks) {
      const page = await browser.newPage();
      page.on("pageerror", (error) => failures.push(`${framework}: page error: ${error.message}`));
      try {
        await page.goto(`http://127.0.0.1:${server.port}/${framework}`);
        await page.waitForFunction(() => document.getElementById("host")?.shadowRoot?.querySelectorAll("button").length === 3);
        const pressed = () =>
          page.evaluate(() =>
            [...document.getElementById("host")!.shadowRoot!.querySelectorAll("button")].map((button) =>
              button.getAttribute("aria-pressed"),
            ),
          );
        const upgraded = await page.evaluate(() => {
          const buttons = [...document.getElementById("host")!.shadowRoot!.querySelectorAll("button")];
          return {
            labels: buttons.map((button) => button.textContent?.trim()),
            border: getComputedStyle(buttons[0]!, "::before").borderTopWidth,
          };
        });
        assert.deepEqual(upgraded, { labels: ["Day", "Week", "Month"], border: "1px" }, "segments and element sheet");
        assert.deepEqual(await pressed(), ["false", "true", "false"], "selection from the value prop");
        await page.locator("#host").getByRole("button", { name: "Day" }).click();
        assert.deepEqual(
          await page.evaluate(() => (window as unknown as { changes: unknown[] }).changes),
          ["day"],
          "change reaches the handler",
        );
        await page.evaluate(() => (window as unknown as { setValue: (value: string) => unknown }).setValue("month"));
        await page.waitForFunction(
          () => document.getElementById("host")!.shadowRoot!.querySelectorAll("button")[2]!.getAttribute("aria-pressed") === "true",
        );
        assert.deepEqual(await pressed(), ["false", "false", "true"], "a new value prop moves the selection");
        console.log(`ok   ${framework}`);
      } catch (error) {
        failures.push(`${framework}: ${error instanceof Error ? error.message : String(error)}`);
        console.log(`FAIL ${framework}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
    server.stop(true);
    await rm(dir, { recursive: true, force: true });
  }

  for (const failure of failures) console.error(failure);
  if (failures.length) throw new Error(failures.join("\n"));
  console.log("segmented button adapters: ok");
});
