/** Creation-time expand-more overrides, with styled factory and element controls. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { componentStyles } from "../scripts/style-manifest";
import type { ExpandMoreRegistryReport } from "../scripts/fixtures/icon-registry-expand-more";
import { engines, test, type BrowserContext } from "./fixtures";

let server: ReturnType<typeof Bun.serve> | undefined;

engines("chromium");

test.beforeAll(async () => {
  const options = { loadPaths: [resolve("src/styles")], logger: sass.Logger.silent };
  const css: Record<string, string> = {};
  for (const name of ["text-field", "menu", "select", "chips"]) {
    css[name] = sass.compileString(`@use "${componentStyles[name].source}";`, options).css;
  }
  css.ripple = sass.compileString('@use "utilities/ripple";', options).css;
  const full = sass.compile("src/styles/main.scss", { logger: sass.Logger.silent }).css;
  const built = await Bun.build({ entrypoints: ["scripts/fixtures/icon-registry-expand-more.ts"], target: "browser" });
  assert(built.success, String(built.logs));
  const js = await built.outputs[0].text();
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/app.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/shadow.json") return Response.json(css);
    if (path === "/styles.css") return new Response(full, { headers: { "Content-Type": "text/css" } });
    return new Response('<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"></head><body><script type="module" src="/app.js"></script></body></html>', { headers: { "Content-Type": "text/html" } });
  } });
});

test.afterAll(() => {
  server?.stop(true);
});

test("icon registry expand-more", async ({ launch }) => {
  const browser = await launch() as BrowserContext;
  try {
    const page = await browser.browser()!.newPage({ viewport: { width: 1000, height: 900 }, reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "warning" && message.text().includes("has no CSS")) errors.push(message.text()); });
    await page.goto(server!.url.href);
    await page.waitForFunction(() => Reflect.has(window, "expandMoreRegistryReport"));
    const report = await page.evaluate(() => Reflect.get(window, "expandMoreRegistryReport")) as ExpandMoreRegistryReport;
    assert.deepEqual(errors, []);
    const failed = report.checks.filter(row => !row.pass).map(row => row.name);
    console.log(`Expand-more registry: ${report.checks.length} checks, ${failed.length} failures`, JSON.stringify(failed));
    assert.deepEqual(failed, []);
  } finally {
    await browser.close();
  }
});
