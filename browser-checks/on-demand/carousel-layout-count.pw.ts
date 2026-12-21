/**
 * Layout-count check for #1103: creating and appending 200 carousel factories
 * in one task must trigger at most 4 Layout events across the creation task
 * plus the first animation frame (including ResizeObserver callbacks).
 *
 * Build first (`bun run build`), then run `bun run scripts/check-carousel-layout-count.ts`.
 */
import assert from "node:assert/strict";
import { engines, test } from "../fixtures";

engines("chromium");

const COUNT = 200;
const BUDGET = 4;

let server: ReturnType<typeof Bun.serve>;
test.beforeAll(() => {
server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/dist/")) {
      return new Response(Bun.file(`.${url.pathname}`));
    }
    return new Response(
      `<!doctype html>
<html data-theme="baseline" data-theme-mode="light">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
  <style>
    body { margin: 0; padding: 16px; }
    #host { width: 480px; }
    .mtrl-carousel { height: 120px; margin-bottom: 8px; }
  </style>
</head>
<body>
  <div id="host"></div>
  <script type="module">
    import createCarousel from '/dist/components/carousel/index.js';
    window.__mountAll = (count) => {
      const host = document.querySelector('#host');
      const instances = [];
      for (let i = 0; i < count; i += 1) {
        const c = createCarousel({
          variant: 'multi-browse',
          slides: [
            { content: '<div>One</div>', label: 'One' },
            { content: '<div>Two</div>', label: 'Two' },
            { content: '<div>Three</div>', label: 'Three' },
            { content: '<div>Four</div>', label: 'Four' },
          ],
        });
        host.append(c.element);
        instances.push(c);
      }
      window.__instances = instances;
    };
    window.__verifySized = () => {
      const instances = window.__instances || [];
      let sized = 0;
      for (const c of instances) {
        if (c.slides.getElements().length > 0) sized += 1;
      }
      return { total: instances.length, sized };
    };
    window.__ready = true;
  </script>
</body>
</html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});
});
test.afterAll(() => { server.stop(true); });

test("carousel layout count", async ({ launch }) => {
  const context = await launch() as import("../fixtures").BrowserContext;
  const browser = context.browser()!;
  const page = await browser.newPage({ viewport: { width: 800, height: 900 } });
  const cdp = await page.context().newCDPSession(page);

  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => (window as Window & { __ready?: boolean }).__ready === true);
  // Settle initial empty document layout before tracing.
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

  const traceChunks: string[] = [];
  cdp.on("Tracing.dataCollected", (params: { value?: unknown[] }) => {
    if (params.value) {
      for (const ev of params.value) {
        const e = ev as { name?: string; ph?: string };
        if (e.name === "Layout" && (e.ph === "X" || e.ph === "B")) {
          traceChunks.push(e.name);
        }
      }
    }
  });
  const traceComplete = new Promise<void>((resolve) => {
    cdp.once("Tracing.tracingComplete", () => resolve());
  });

  await cdp.send("Tracing.start", { categories: "devtools.timeline" });
  await page.evaluate((count) => {
    (window as unknown as { __mountAll: (n: number) => void }).__mountAll(count);
    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => resolve());
      });
    });
  }, COUNT);
  await cdp.send("Tracing.end");
  await traceComplete;

  const verify = await page.evaluate(() =>
    (window as unknown as { __verifySized: () => { total: number; sized: number } }).__verifySized(),
  );
  const layouts = traceChunks.length;
  console.log(`carousel factory (${COUNT} instances): ${layouts} Layout event(s) (budget <= ${BUDGET}), sized=${verify.sized}/${verify.total}`);
  assert.equal(verify.sized, COUNT, `expected all ${COUNT} carousels to size on first frame, got ${verify.sized}`);
  assert.ok(layouts <= BUDGET, `expected <= ${BUDGET} Layout events for ${COUNT} carousel factories, got ${layouts}`);
  console.log("Passed #1103 layout-count check.");
});
