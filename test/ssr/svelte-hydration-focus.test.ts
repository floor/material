import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { compile } from "svelte/compiler";
import { componentSource } from "../../scripts/svelte-package";
import { buttonElement, cardElement, textFieldElement } from "../../src/elements";

const root = resolve(import.meta.dir, "../..");
const app = resolve(root, "src/svelte/HydrationFocusFixture.svelte");
const wrapperSpecs = [
  ["Button", buttonElement.spec],
  ["Card", cardElement.spec],
  ["TextField", textFieldElement.spec],
] as const;
const wrappers = new Map(wrapperSpecs.map(([name, spec]) => [
  resolve(root, "src/svelte", name + ".svelte"),
  componentSource(spec.name, Object.keys(spec.properties ?? {}), spec.name, [], spec.slots ?? []),
]));

let scratch: string;
let markup: string;
let client: string;

const fixture = `<script>
  import Button from "./Button.svelte";
  import Card from "./Card.svelte";
  import TextField from "./TextField.svelte";
</script>
<Button id="button">Save</Button>
<Card id="card"><button id="slotted">Slotted action</button></Card>
<TextField id="field" label="Name" defaultValue="Ada" />`;

async function bundle(target: "browser" | "bun"): Promise<string> {
  const inBrowser = target === "browser";
  const entry = resolve(root, "src/svelte/hydration-focus-fixture.ts");
  const source = `
import { registerStyles } from "../elements/styles";
import App from "./HydrationFocusFixture.svelte";
registerStyles({ ripple: "", progress: "", button: "", card: "", "text-field": "" });
${inBrowser
    ? 'import { hydrate, tick } from "svelte"; window.runHydration = async () => { hydrate(App, { target: document.getElementById("root"), recover: false }); await tick(); };'
    : 'import "../ssr/svelte"; import { render } from "svelte/server"; export const markup = render(App).body;'}
`;
  const result = await Bun.build({
    target,
    format: inBrowser ? "iife" : "esm",
    // The test imports the TypeScript source of the side-effect entry.
    ignoreDCEAnnotations: !inBrowser,
    entrypoints: [entry],
    plugins: [{
      name: "svelte-hydration-focus",
      setup(build) {
        build.onResolve({ filter: /hydration-focus-fixture\.ts$/ }, () => ({ path: entry }));
        build.onLoad({ filter: /hydration-focus-fixture\.ts$/ }, () => ({ contents: source, loader: "ts" }));
        build.onResolve({ filter: /\.svelte$/ }, args => ({
          path: resolve(dirname(args.importer), args.path), namespace: "svelte-fixture",
        }));
        build.onLoad({ filter: /.*/, namespace: "svelte-fixture" }, ({ path }) => {
          const input = path === app ? fixture : wrappers.get(path);
          if (!input) throw new Error(`Unexpected Svelte fixture import: ${path}`);
          return {
            contents: compile(input, { filename: path, generate: inBrowser ? "client" : "server" }).js.code,
            loader: "js",
          };
        });
      },
    }],
  });
  if (!result.success) throw new Error(result.logs.map(String).join("\n"));
  return result.outputs[0]!.text();
}

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "material-svelte-focus-"));
  const file = join(scratch, "server.mjs");
  await Bun.write(file, await bundle("bun"));
  // Keep the installed server bridge out of the unit runner's globals.
  const child = Bun.spawn([process.execPath, "-e",
    `import { markup } from ${JSON.stringify(pathToFileURL(file).href)}; process.stdout.write(markup);`,
  ], { stdout: "pipe", stderr: "pipe" });
  const [html, errors, status] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  if (status !== 0) throw new Error(errors || `Server fixture exited with status ${status}`);
  markup = html;
  client = await bundle("browser");
});

afterAll(async () => {
  if (scratch) await rm(scratch, { recursive: true, force: true });
});

async function replay(
  selector: string, before: (node: HTMLElement) => void, after: (node: HTMLElement) => void,
): Promise<void> {
  const dom = new JSDOM(`<!doctype html><div id="root">${markup}</div>`, {
    runScripts: "outside-only", pretendToBeVisual: true,
  });
  const window = dom.window as typeof dom.window & { runHydration(): Promise<void> };
  const doc = window.document;
  try {
    // Model browser declarative-root parsing and re-attachment. The rest of
    // hydration, including moving the DOM and refocusing, runs unmodified.
    for (const template of doc.querySelectorAll<HTMLTemplateElement>("template[shadowrootmode]")) {
      const host = template.parentElement!;
      const shadow = host.attachShadow({ mode: "open" });
      shadow.append(template.content);
      template.remove();
      Object.defineProperty(host, "attachShadow", {
        value: () => { shadow.replaceChildren(); return shadow; },
      });
    }
    Object.defineProperty(doc, "hasFocus", { value: () => true });
    Object.defineProperty(window.HTMLElement.prototype, "attachInternals", {
      value: () => ({ setFormValue() {}, setValidity() {}, validity: { valid: true } }),
    });
    const host = doc.querySelector<HTMLElement>(selector)!;
    before(host);
    window.eval(client);
    await window.runHydration();
    expect(doc.querySelector(selector) === host).toBe(true);
    after(host);
  } finally {
    doc.body.replaceChildren();
    await Promise.resolve();
    dom.window.close();
  }
}

test("Svelte hydration keeps the Button's focused shadow control", async () => {
  await replay("#button", host => {
    host.shadowRoot!.querySelector("button")!.focus();
    expect(host.ownerDocument.activeElement?.id).toBe(host.id);
  }, host => {
    expect(host.shadowRoot!.activeElement?.localName).toBe("button");
  });
});

test("Svelte hydration keeps a native button focused in the Card slot", async () => {
  await replay("#card", host => {
    host.querySelector("button")!.focus();
    expect(host.ownerDocument.activeElement?.id).toBe("slotted");
  }, host => {
    expect(host.ownerDocument.activeElement?.id).toBe("slotted");
  });
});

test("Svelte hydration keeps the TextField focused with its selection", async () => {
  await replay("#field", host => {
    const input = host.shadowRoot!.querySelector("input")!;
    expect(input.value).toBe("Ada");
    input.focus();
    input.setSelectionRange(1, 3, "backward");
    expect(host.ownerDocument.activeElement?.id).toBe(host.id);
  }, host => {
    const input = host.shadowRoot!.querySelector("input")!;
    expect({
      focused: host.shadowRoot!.activeElement === input,
      value: input.value,
      selection: [input.selectionStart, input.selectionEnd, input.selectionDirection],
    }).toEqual({ focused: true, value: "Ada", selection: [1, 3, "backward"] });
  });
});
