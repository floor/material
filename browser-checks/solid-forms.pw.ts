// browser-checks/solid-forms.pw.ts, from scripts/check-solid-forms.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { transformAsync } from "@babel/core";
import { elements } from "../src/elements";
import { engines, test } from "./fixtures";

type FormWindow = Window & { setFormStage: (stage: number) => void };

const submitted: Record<string, string> = {
  checkbox: "yes", datepicker: "2026-11-29", radios: "b", "scroll-field": "Seed", search: "Seed",
  select: "b", slider: "30", switch: "yes", "text-field": "Seed", timepicker: "09:30",
};
const tags = Object.values(elements).filter(({ spec }) => "form" in spec).map(({ spec }) => spec.name).sort();
// Whole paths, without `..`: the plugin below compares the entry's path with
// the one the bundler hands back, and the bundler hands back a whole one.
const fixture = resolve(import.meta.dir, "../scripts/fixtures/solid-forms.tsx");

async function bundle(server: boolean): Promise<string> {
  const entry = resolve(import.meta.dir, "../scripts/solid-forms-entry.tsx");
  const imports = `import { SolidForms } from ${JSON.stringify(fixture)};`;
  const source = server
    ? `${imports}
      import "../dist/ssr/solid.js";
      import { generateHydrationScript, renderToString } from "solid-js/web";
      export const html = renderToString(() => <SolidForms />);
      export const head = generateHydrationScript();`
    : `${imports}
      import { hydrate, render } from "solid-js/web";
      const root = document.getElementById("app");
      (root.hasChildNodes() ? hydrate : render)(() => <SolidForms />, root);`;
  const result = await Bun.build({
    entrypoints: [entry], target: server ? "bun" : "browser", conditions: ["development"],
    format: server ? "esm" : "iife",
    plugins: [{ name: "solid-form-fixture", setup(builder) {
      builder.onResolve({ filter: /solid-forms-entry\.tsx$/ }, () => ({ path: entry }));
      builder.onLoad({ filter: /solid-forms(?:-entry)?\.tsx$/ }, async ({ path }) => ({
        contents: (await transformAsync(path === entry ? source : await Bun.file(path).text(), {
          filename: path, presets: [["babel-preset-solid", {
            generate: server ? "ssr" : "dom", hydratable: true,
          }], "@babel/preset-typescript"],
        }))!.code!, loader: "js",
      }));
    } }],
  });
  assert(result.success, String(result.logs));
  return result.outputs[0]!.text();
}

engines("chromium", "firefox", "webkit");

let rendered: { html: string; head: string };
let client: string;

test.beforeAll(async () => {
  const serverPath = `${process.cwd()}/.check-solid-forms-${process.pid}.mjs`;
  await Bun.write(serverPath, await bundle(true));
  rendered = await (async () => {
    try {
      return await import(serverPath) as { html: string; head: string };
    } finally {
      await Bun.file(serverPath).delete();
    }
  })();
  client = await bundle(false);
});

test("solid forms", async ({ launchBrowser, browserName: engine }) => {
  const browser = await launchBrowser();
  try {
    for (const hydrate of [false, true]) {
      const page = await browser.newPage();
      const label = `${engine} | ${hydrate ? "hydrated" : "client"}`;
      try {
        const errors: string[] = [];
        page.on("pageerror", error => errors.push(error.message));
        page.on("console", message => {
          if (message.type() === "warning" || message.type() === "error") errors.push(message.text());
        });
        await page.setContent(`<!doctype html><head>${hydrate ? rendered.head : ""}</head><div id="app">${hydrate ? rendered.html : ""}</div>`);
        const original = hydrate ? await page.locator("#app [id^=inside-], #app [id^=outside-]").elementHandles() : [];
        if (hydrate) assert.equal(original.length, tags.length * 2, label);
        await page.addScriptTag({ content: client });
        await page.waitForFunction(count => {
          const hosts = document.querySelectorAll("#app [id^=inside-], #app [id^=outside-]");
          return Boolean((window as unknown as FormWindow).setFormStage) && hosts.length === count &&
            [...hosts].every(node => (node as HTMLElement & { internals?: ElementInternals }).internals);
        }, tags.length * 2);
        for (const node of original) assert.ok(await node.evaluate(node => node instanceof Element && node === document.getElementById(node.id)), label);

        for (const stage of [0, 1, 2]) {
          const actual = await page.evaluate(async ({ stage, tags }) => {
            (window as unknown as FormWindow).setFormStage(stage);
            await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
            const read = (form: string) => Object.fromEntries(new FormData(document.getElementById(form) as HTMLFormElement));
            return {
              hosts: tags.flatMap(tag => ["inside", "outside"].map(placement => {
                const host = document.getElementById(`${placement}-${tag}`) as HTMLElement & { internals: ElementInternals };
                return [host.id, host.getAttribute("name"), host.getAttribute("form"), host.internals.form?.id ?? null];
              })),
              primary: read("primary"),
              secondary: read("secondary"),
            };
          }, { stage, tags });
          const hosts = tags.flatMap(tag => ["inside", "outside"].map(placement => {
            const id = `${placement}-${tag}`;
            const name = stage === 0 ? id : stage === 1 ? `moved-${id}` : null;
            const form = stage === 1 ? "secondary" : stage === 0 && placement === "outside" ? "primary" : null;
            return [id, name, form, form ?? (placement === "inside" ? "primary" : null)];
          }));
          const entries = Object.fromEntries(hosts.flatMap(([id, name]) => {
            const value = submitted[id!.replace(/^(inside|outside)-/, "")];
            return name && value !== undefined ? [[name, value]] : [];
          }));
          assert.deepEqual(actual, {
            hosts, primary: stage === 0 ? entries : {}, secondary: stage === 1 ? entries : {},
          }, `${label} | form stage ${stage}`);
        }
        assert.deepEqual(errors, [], label);
        console.log(`${label} | ${tags.length} form-associated wrappers, both placements, initial/change/remove passed`);
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
});
