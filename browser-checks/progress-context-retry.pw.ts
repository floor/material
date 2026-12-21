// browser-checks/progress-context-retry.pw.ts
//
// A client-only page: no SSR entry is loaded, so the first-frame bridge is not
// installed. A linear progress connects inside a zero-width box and is widened
// on the next animation frame. Two cases, on every engine:
//
// - "zero start": the canvas can get its 2D context at connect. It need not
//   paint at width 0; it must paint once it has a box.
// - "deferred context": getContext answers null on its first call and the real
//   context after — the case the element's one-frame retry exists for. The
//   canvas cannot paint at connect and must paint after the retry.
//
// The element must paint in both, with or without the server entry's bridge.
//
// Converted from scripts/check-progress-context-retry.ts.
import { engines, test } from "./fixtures";

const fixture = `<!doctype html><meta charset="utf-8"><title>Progress context retry</title>
<style>body { margin: 0 }</style>
<script type="module">
const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
const painted = canvas => {
  const { width, height } = canvas;
  if (!width || !height) return 0;
  const data = canvas.getContext("2d").getImageData(0, 0, width, height).data;
  let count = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) count++;
  return count;
};

window.checkContextRetry = async ({ deferred }) => {
  // The probe runs before any patch: does a 0x0 canvas get a context at all?
  const probe = document.createElement("canvas");
  const sizeContextAtZero = probe.getContext("2d") !== null;
  if (deferred) {
    const original = HTMLCanvasElement.prototype.getContext;
    let answered = false;
    HTMLCanvasElement.prototype.getContext = function (...args) {
      if (!answered) { answered = true; return null; }
      return original.apply(this, args);
    };
  }
  const { defineProgress } = await import("/dist/elements/progress.js");
  defineProgress();
  const host = document.createElement("section");
  host.style.width = "0px";
  document.body.append(host);
  const element = document.createElement("m-progress");
  element.setAttribute("value", "40");
  host.append(element);
  const canvas = element.shadowRoot.querySelector("canvas");
  // The box arrives within one frame, as the brief's page does.
  await frame();
  host.style.width = "400px";
  const deadline = performance.now() + 1000;
  let frames = 0;
  while (!painted(canvas) && performance.now() < deadline) { await frame(); frames++; }
  return { sizeContextAtZero, painted: painted(canvas), width: canvas.width, frames };
};
</script>`;

declare global {
  interface Window {
    checkContextRetry: (options: { deferred: boolean }) => Promise<{
      sizeContextAtZero: boolean;
      painted: number;
      width: number;
      frames: number;
    }>;
  }
}

engines("chromium", "webkit");

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/") return new Response(fixture, { headers: { "content-type": "text/html" } });
      if (path.startsWith("/dist/")) {
        const file = Bun.file(new URL(`..${path}`, import.meta.url));
        if (await file.exists()) return new Response(file);
      }
      return new Response("Not found", { status: 404 });
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

test("progress context retry", async ({ launchBrowser, browserName }) => {
  const failures: string[] = [];
  const check = (name: string, assertion: () => void) => {
    try {
      assertion();
      console.log(`${name} passed`);
    } catch (error) {
      failures.push(`${name}: ${error}`);
    }
  };

  const browser = await launchBrowser();
  try {
    for (const deferred of [false, true]) {
      const page = await browser.newPage({ reducedMotion: "reduce", deviceScaleFactor: 1 });
      try {
        await page.goto(server.url.href);
        await page.waitForFunction(() => !!window.checkContextRetry);
        const result = await page.evaluate((options) => window.checkContextRetry(options), { deferred });
        const label = `${browserName} ${deferred ? "deferred context" : "zero start"}`;
        console.log(
          `${label}: painted ${result.painted} px, bitmap ${result.width} px, ` +
            `${result.frames} frames after widening, context at 0x0 ${result.sizeContextAtZero}`
        );
        check(`${label} paints after it gets a box`, () => {
          if (!result.sizeContextAtZero) throw new Error("a 0x0 canvas did not get a context, so the page cannot tell the cases apart");
          if (result.painted === 0) throw new Error("the canvas never painted");
        });
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }

  if (failures.length > 0) throw new Error(failures.join("\n"));
  console.log("progress context retry: every case paints");
});
