// Converted from scripts/check-tooltip-updates.ts
/**
 * `<m-tooltip for>` whose text is content stays responsive when its content
 * or an attribute changes.
 *
 * The element's mutation observer watches the host's attributes, and
 * `describe()` writes `aria-label` on the host. When the callback repeated its
 * work on every record, the write triggered the observer again without end,
 * freezing the page on a content change or an attribute change such as
 * `position`. The check runs the plain and rich variants in Chromium and
 * WebKit: it changes the content and the position, then reads the description
 * and the surface classes back. A frozen page cannot answer within the cap.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";

import * as sass from "sass";
import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import { engines, test, type BrowserContext, type Page } from "./fixtures";

type Engine = "chromium" | "webkit";
type Variant = "plain" | "rich";
type Change = "content" | "position";

const STEP_MS = 3_000;

const entry = resolve("test/fixtures/tooltip-updates-entry.ts");

let js: string;
let css: string;
let manifest: string;
let server: ReturnType<typeof Bun.serve>;

engines("chromium", "webkit");

test.beforeAll(async () => {
  const bundle = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", minify: true });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
  css = sass.compileString(directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()), sassOptions()).css;
  // The shadow root adopts its component sheet and the ripple base a shadow
  // tree does not inherit (src/elements/define.ts).
  const sheets = {
    tooltip: sass.compileString(`@use "components/tooltip";`, sassOptions()).css,
    ripple: sass.compileString(`@use "utilities/ripple";`, sassOptions()).css,
  };
  manifest = JSON.stringify({ sheets });

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      const path = url.pathname;
      if (path === "/tooltip-element.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
      if (path === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
      if (path === "/manifest.json") return new Response(manifest, { headers: { "Content-Type": "application/json" } });
      const variant = url.searchParams.get("variant") === "rich" ? "rich" : "plain";
      return new Response(
        `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0;padding:48px;font-family:sans-serif}.mtrl-tooltip{transition:none!important}</style></head>
<body><button id="t" type="button">Target</button><m-tooltip id="tip" for="t" variant="${variant}">Body</m-tooltip>
<script type="module">
import "/tooltip-element.js";
const m = await (await fetch("/manifest.json")).json();
window.el.registerStyles(m.sheets);
window.el.defineTooltip();
await customElements.whenDefined("m-tooltip");
window.ready = true;
</script></body></html>`,
        { headers: { "Content-Type": "text/html" } },
      );
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

/** Rejects when `promise` does not settle in `ms`; clears its timer otherwise. */
const within = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolvePromise, reject) => {
    const timer = setTimeout(() => reject(new Error(`no response in ${ms} ms`)), ms);
    promise.then(
      value => {
        clearTimeout(timer);
        resolvePromise(value);
      },
      error => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });

const mount = async (page: Page, variant: Variant): Promise<void> => {
  await page.goto(`${server.url.href}/?variant=${variant}`);
  await page.waitForFunction(() => {
    const host = document.querySelector("m-tooltip");
    return (Reflect.get(window, "ready") === true) && host?.getAttribute("aria-label") === "Body";
  });
};

const runCase = async (context: BrowserContext, engine: Engine, variant: Variant, change: Change): Promise<string> => {
  const page = await context.newPage();
  try {
    await mount(page, variant);
    const result = await within(page.evaluate(async (change) => {
      const host = document.querySelector("m-tooltip") as HTMLElement;
      if (change === "content") host.textContent = "Updated";
      else host.setAttribute("position", "bottom");
      // Let the observer's microtasks run and the page take another task;
      // a frozen page never reaches the timer.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const surface = host.shadowRoot?.querySelector(".mtrl-tooltip") as HTMLElement | null;
      return {
        label: host.getAttribute("aria-label"),
        text: surface?.textContent?.trim() ?? null,
        bottom: surface?.classList.contains("mtrl-tooltip--bottom") ?? false,
      };
    }, change), STEP_MS);
    if (change === "content" && (result.label !== "Updated" || result.text !== "Updated")) {
      return `${engine} ${variant} ${change}: aria-label ${JSON.stringify(result.label)}, surface text ${JSON.stringify(result.text)}, expected "Updated"`;
    }
    if (change === "position" && (!result.bottom || result.label !== "Body")) {
      return `${engine} ${variant} ${change}: bottom class ${result.bottom}, aria-label ${JSON.stringify(result.label)}, expected true and "Body"`;
    }
    return "";
  } catch (error) {
    return `${engine} ${variant} ${change}: ${(error as Error).message}`;
  } finally {
    await within(page.close(), 5_000).catch(() => {});
  }
};

test("tooltip updates", async ({ launch, launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  for (const variant of ["plain", "rich"] as const) {
    for (const change of ["content", "position"] as const) {
      // A fresh browser context per case, as the script's launch per case.
      let context: BrowserContext;
      let close: () => Promise<unknown>;
      if (engine === "chromium") {
        context = await launch() as BrowserContext;
        close = () => context.close();
      } else {
        const browser = await launchBrowser();
        context = await browser.newContext();
        close = () => browser.close();
      }
      let failure = "";
      try {
        failure = await runCase(context, engine, variant, change);
      } finally {
        await within(close(), 5_000).catch(() => {});
      }
      console.log(failure || `${engine} ${variant} ${change}: ok`);
      if (failure) failures.push(failure);
    }
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log("Tooltip content and attribute updates passed (4 cases).");
});
