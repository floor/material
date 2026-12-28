// scripts/measure-radios-direction-focus.ts
//
// One-off browser measurement for the <m-radios> direction attribute: reports
// whether the focused inner input and the component survive a live
// `direction` change, before and after, in Chromium, Firefox and WebKit.
// Run after `bun run build`:
//   bun scripts/measure-radios-direction-focus.ts
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type BrowserType } from "playwright";

if (!existsSync("dist/elements/index.js") || !existsSync("dist/styles.css")) {
  throw new Error("dist is missing; run `bun run build` before this measurement");
}
const bundle = await Bun.build({
  entrypoints: [resolve("scripts/fixtures/elements.ts")],
  target: "browser",
  minify: false,
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/elements.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
    return new Response(
      `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"></head><body>
<m-radios id="group" name="size" value="a" aria-label="Size">
  <m-radio value="a">Alpha</m-radio><m-radio value="b">Beta</m-radio>
</m-radios>
<script type="module" src="/elements.js"></script></body></html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});

const engines: Record<string, BrowserType> = { chromium, firefox, webkit };
for (const [engineName, engine] of Object.entries(engines)) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.port}/`);
    await page.waitForFunction(() => (window as unknown as { mtrl?: { ready?: boolean } }).mtrl?.ready === true);
    const probe = await page.evaluate(async () => {
      type RadiosHost = HTMLElement & {
        component?: { element: HTMLElement; radios: Array<{ input: HTMLInputElement }> };
      };
      const host = document.getElementById("group") as RadiosHost;
      const beforeComponent = host.component!;
      const beforeInput = beforeComponent.radios[0]!.input;
      beforeInput.focus();
      const readActive = (input: HTMLInputElement, other: HTMLInputElement | null) => {
        const active = host.shadowRoot?.activeElement ?? null;
        return active === input ? "old input[value=a]" : other && active === other ? "new input[value=a]" : active === null ? null : `${active.tagName}`;
      };
      const before = {
        documentActive: document.activeElement === host ? "host" : document.activeElement?.tagName ?? null,
        shadowRootActive: readActive(beforeInput, null),
        directionClass: beforeComponent.element.className,
      };
      host.setAttribute("direction", "horizontal");
      await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      const afterComponent = host.component!;
      const afterInput = host.shadowRoot?.querySelector<HTMLInputElement>('input[value="a"]') ?? null;
      const after = {
        documentActive: document.activeElement === host ? "host" : document.activeElement?.tagName ?? null,
        shadowRootActive: afterInput ? readActive(beforeInput, afterInput) : null,
        componentSame: afterComponent === beforeComponent,
        inputSame: afterInput === beforeInput,
        directionClass: afterComponent.element.className,
      };
      return { before, after };
    });
    console.log(JSON.stringify({ engine: engineName, ...probe }));
  } finally {
    await browser.close();
  }
}
server.stop(true);
