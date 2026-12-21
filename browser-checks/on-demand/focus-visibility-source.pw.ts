/** Source runner for red/green measurements without a package build. CI also exercises the packed elements. */
// Converted from scripts/check-focus-visibility-source.ts. The script took the
// source root as its first argument; no package.json line passes one, so the
// spec runs the bare command, the current folder.
import assert from "node:assert/strict";
import { resolve } from "node:path";

import * as sass from "sass";
import { componentStyles } from "../../scripts/style-manifest";
import { checkFocusVisibility } from "../../scripts/check-focus-visibility";
import { engines, test, type BrowserContext } from "../fixtures";

const sourceRoot = resolve(".");
const compile = (source: string) => sass.compileString(`@use "${source}";`, { loadPaths: [resolve(sourceRoot, "src/styles")], style: "compressed", logger: sass.Logger.silent }).css;
let css: string;
let registry: Record<string, string>;
let source: string;
let js: string;
let server: ReturnType<typeof Bun.serve>;

// The script ran in Chromium only.
engines("chromium");

test.beforeAll(async () => {
css = compile("main");
registry = Object.fromEntries(Object.entries(componentStyles).map(([name, entry]) => [name, compile(entry.source)]));
registry.ripple = compile("utilities/ripple");
source = `import * as mtrl from ${JSON.stringify(resolve(sourceRoot, "src/index.ts"))};
import { defineAll } from ${JSON.stringify(resolve(sourceRoot, "src/elements/index.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(sourceRoot, "src/elements/styles.ts"))};
registerStyles(${JSON.stringify(registry)}); defineAll(); window.mtrl=mtrl; window.ready=true;`;
const bundle = await Bun.build({ entrypoints: ["focus-entry"], target: "browser", plugins: [{ name: "focus-entry", setup(build) {
  build.onResolve({ filter: /^focus-entry$/ }, () => ({ path: "focus-entry", namespace: "focus" }));
  build.onLoad({ filter: /.*/, namespace: "focus" }, () => ({ contents: source, loader: "ts", resolveDir: process.cwd() }));
} }] });
assert(bundle.success, String(bundle.logs));
js = await bundle.outputs[0]!.text();
server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
  return new URL(request.url).pathname === "/entry.js" ? new Response(js, { headers: { "Content-Type": "text/javascript" } })
    : new Response(`<!doctype html><html data-theme="baseline"><head><style>${css}</style></head><body><main id="host"></main><script type="module" src="/entry.js"></script></body></html>`, { headers: { "Content-Type": "text/html" } });
} });
});

test.afterAll(() => {
  server?.stop(true);
});

// The script opened its page in a new context of the launched browser: its own code stays, with the launch replaced.
test("focus visibility from source", async ({ launch }) => {
  const browser = await launch({ headless: true }) as BrowserContext;
  const page = await browser.browser()!.newPage({ viewport: { width: 1280, height: 900 } });
  page.on("pageerror", error => console.error(error));
  await page.goto(`http://127.0.0.1:${server.port}`);
  await page.waitForFunction(() => (window as unknown as { ready: boolean }).ready);
  await checkFocusVisibility(page, process.env.FOCUS_CASES?.split(","));
});
