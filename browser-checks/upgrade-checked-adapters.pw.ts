// Hydrate a form control's own server markup in each published adapter.
import assert from "node:assert/strict";
import { mkdtemp, unlink, rmdir } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { compile } from "svelte/compiler";
import { engines, test } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const dist = resolve(process.env.CHECKED_ADAPTER_DIST ?? resolve(root, "dist"));
const adapters = ["react", "vue", "solid", "svelte"] as const;
type Adapter = typeof adapters[number];

interface AdapterFixture {
  code: string;
  markup: [controlled: string, defaults: string];
  head: string;
}

// The script ran in Chromium, Firefox and WebKit.
engines("chromium", "firefox", "webkit");

// `upgrade-checked-state:check` ran the script with no flag,
// `upgrade-text-state:check` with `--text-field` and `upgrade-focus-rest:check`
// with `--button-focus-known`. One test for each command line.
for (const flag of [undefined, "--text-field", "--button-focus-known"] as const) {
  test(flag ? `upgrade checked adapters @${flag.slice(2)}` : "upgrade checked adapters", async ({ launchBrowser, browserName: engine }) => {
    const text = flag === "--text-field";
    const knownSvelteFocus = flag === "--button-focus-known";
    const file = knownSvelteFocus ? "button" : text ? "text-field" : "checkbox";
    const exported = knownSvelteFocus ? "Button" : text ? "TextField" : "Checkbox";
    const model = text ? '{ value: "Seed" } : { defaultValue: "Seed" }' : '{ checked: false } : { defaultChecked: false }';
    const fixtures = {
      props: `const props = controlled => ({
    id: "subject", name: "q", "aria-label": "Choice",
    ${knownSvelteFocus ? 'label: "Save",' : text ? "" : 'value: "yes",'}
    ...(${knownSvelteFocus ? "{}" : `controlled ? ${model}`})
  });`,
      App: resolve(root, "scripts/upgrade-checked-app.svelte"),
    };

    const loading = {
      react: `import React from "react"; import { ${exported} as Field } from "${dist}/react/${file}.js";`,
      vue: `import { createSSRApp, h } from "vue"; import { M${exported} as Field } from "${dist}/vue/${file}.js";`,
      solid: `import { createComponent } from "solid-js"; import { ${exported} as Field } from "${dist}/solid/${file}.js";`,
      svelte: `import App from "${fixtures.App}";`,
    };
    const server = {
      react: `import { renderToString } from "react-dom/server";
    export const render = controlled => renderToString(React.createElement(Field, props(controlled)));`,
      vue: `import { renderToString } from "@vue/server-renderer";
    export const render = controlled => renderToString(createSSRApp({ render: () => h(Field, props(controlled)) }));`,
      solid: `import { generateHydrationScript, renderToString } from "solid-js/web";
    export const render = controlled => renderToString(() => createComponent(Field, props(controlled)));
    export { generateHydrationScript as head };`,
      svelte: `import { render as renderApp } from "svelte/server";
    export const render = controlled => renderApp(App, { props: props(controlled) }).body;`,
    };
    const client = {
      react: `import { hydrateRoot } from "react-dom/client";
    window.hydrateCase = controlled => {
      function App() {
        React.useEffect(() => { window.caseReady = true; }, []);
        return React.createElement(Field, props(controlled));
      }
      hydrateRoot(document.querySelector("#root"), React.createElement(App));
    };`,
      vue: `window.hydrateCase = controlled => {
    createSSRApp({ render: () => h(Field, props(controlled)) }).mount("#root");
    window.caseReady = true;
  };`,
      solid: `import { hydrate } from "solid-js/web";
    window.hydrateCase = controlled => {
      hydrate(() => createComponent(Field, props(controlled)), document.querySelector("#root"));
      window.caseReady = true;
    };`,
      svelte: `import { hydrate } from "svelte";
    window.hydrateCase = controlled => {
      hydrate(App, { target: document.querySelector("#root"), props: props(controlled) });
      window.caseReady = true;
    };`,
    };

    async function bundle(adapter: Adapter, target: "browser" | "bun"): Promise<string> {
      const inBrowser = target === "browser";
      const path = resolve(root, "scripts/upgrade-checked-adapter-entry.ts");
      const side = inBrowser
        ? `import { define${exported} } from "${dist}/elements/${file}.js"; window.defineCase = define${exported};
       ${client[adapter]}`
        : `import "${dist}/ssr/${adapter}.js"; ${server[adapter]}`;
      const result = await Bun.build({
        entrypoints: [path], target, format: inBrowser ? "iife" : "esm",
        define: { "process.env.NODE_ENV": '"production"' },
        plugins: [{
          name: "upgrade-checked-adapter",
          setup(plugin) {
            plugin.onResolve({ filter: /upgrade-checked-adapter-entry\.ts$/ }, () => ({ path }));
            plugin.onLoad({ filter: /upgrade-checked-adapter-entry\.ts$/ }, () => ({
              contents: [loading[adapter], fixtures.props, side].join("\n"), loader: "ts",
            }));
            plugin.onResolve({ filter: /\.svelte$/ }, args => ({
              path: isAbsolute(args.path) ? args.path : resolve(dirname(args.importer), args.path),
              namespace: "svelte-compiled",
            }));
            plugin.onLoad({ filter: /./, namespace: "svelte-compiled" }, async ({ path }) => ({
              contents: compile(path === fixtures.App ? `
    <script>
      import Field from "${dist}/svelte/${exported}.svelte";
      let props = $props();
    </script>
    ${knownSvelteFocus ? "<Field {...props}>Save</Field>" : "<Field {...props} />"}`
                : await Bun.file(path).text(), { filename: path, generate: inBrowser ? "client" : "server" }).js.code,
              loader: "js",
            }));
          },
        }],
      });
      assert.ok(result.success, String(result.logs));
      return result.outputs[0]!.text();
    }

    const output = await mkdtemp(resolve(root, "scripts/.checked-adapters-"));
    const files: string[] = [];
    const fixturesByAdapter = new Map<Adapter, AdapterFixture>();
    try {
      for (const adapter of knownSvelteFocus ? ["svelte"] as const : adapters) {
        const file = resolve(output, adapter + ".mjs");
        const code = await bundle(adapter, "bun");
        await Bun.write(file, code);
        files.push(file);
        const server = await import(pathToFileURL(file).href) as {
          render: (controlled: boolean) => string | Promise<string>;
          head?: () => string;
        };
        fixturesByAdapter.set(adapter, {
          code: await bundle(adapter, "browser"),
          markup: [await server.render(true), await server.render(false)],
          head: server.head?.() ?? "",
        });
      }

      let passed = 0;
      const failures: string[] = [];
      const browser = await launchBrowser();
      try {
        for (const [adapter, fixture] of fixturesByAdapter) for (const controlled of knownSvelteFocus ? [false] : [true, false])
          for (const definedFirst of [true, false]) {
            const label = [engine, adapter, knownSvelteFocus ? "known hydration focus loss" : controlled ? "controlled" : "default", definedFirst ? "definition first" : "adapter first"].join(" | ");
            const page = await browser.newPage();
            page.setDefaultTimeout(5_000);
            const errors: Error[] = [];
            page.on("pageerror", error => { errors.push(error); });
            try {
              const markup = fixture.markup[controlled ? 0 : 1];
              await page.setContent(`<!doctype html><head>${fixture.head}</head><form id="form"><div id="root">${markup}</div></form>`);
              const host = page.locator("#subject");
              assert.equal(await host.evaluate(node => !!node.shadowRoot && !customElements.get(node.localName)), true);
              const input = page.locator("#subject input");
              if (knownSvelteFocus) {
                await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
                assert.equal(await host.evaluate(node => node.shadowRoot!.activeElement?.localName), "button");
              } else if (text) {
                await input.fill("Edited");
                assert.equal(await input.inputValue(), "Edited");
              } else {
                await input.focus();
                await page.keyboard.press("Space");
                assert.equal(await input.isChecked(), true);
              }
              await page.addScriptTag({ content: fixture.code });
              if (definedFirst) {
                await page.evaluate(() => (window as unknown as { defineCase(): void }).defineCase());
                if (knownSvelteFocus)
                  assert.equal(await host.evaluate(node => node.shadowRoot!.activeElement?.localName), "button", "definition alone keeps focus");
              }
              await page.evaluate(controlled => (window as unknown as { hydrateCase(controlled: boolean): void }).hydrateCase(controlled), controlled);
              await page.waitForFunction(tag =>
                (window as unknown as { caseReady?: boolean }).caseReady === true && !!customElements.get(tag), "m-" + file);
              await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
              assert.deepEqual(errors, []);
              if (knownSvelteFocus) {
                // Svelte hydration keeps focus on the focused button (both definition-first and adapter-first).
                assert.equal(await page.evaluate(() => document.activeElement?.id), "subject");
                assert.equal(await host.evaluate(node => node.shadowRoot!.activeElement?.localName), "button");
              } else {
                const submitted = await page.locator("#form").evaluate((form: HTMLFormElement) => new FormData(form).get("q"));
                if (text) {
                  const value = controlled ? "Seed" : "Edited";
                  assert.equal(await input.inputValue(), value);
                  assert.equal(submitted, value);
                } else {
                  assert.equal(await input.isChecked(), !controlled);
                  assert.equal(submitted, controlled ? null : "yes");
                }
              }
              passed++;
              console.log(label + " | passed");
            } catch (error) {
              failures.push(label + " | " + String(error));
            } finally {
              await page.close();
            }
          }
      } finally {
        await browser.close();
      }
      console.log(`${passed} passed, ${failures.length} failed`);
      assert.equal(failures.length, 0, failures.join("\n"));
    } finally {
      for (const path of files) await unlink(path);
      await rmdir(output);
    }
  });
}
