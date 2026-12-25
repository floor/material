import assert from "node:assert/strict";
import { BREAKPOINT_NAMES, DEFAULT_BREAKPOINT_PROFILE } from "../src/core/layout/breakpoints";
import type { Breakpoint, SizeObserver } from "../src/core/breakpoints";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

type Lab = Window & {
  observeSize: (target?: Window | Element) => SizeObserver;
  observer: SizeObserver;
  readings: Breakpoint[];
  unsubscribe: () => void;
};

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const bundle = await Bun.build({ entrypoints: ["src/core/breakpoints/index.ts"], target: "browser" });
  assert(bundle.success, String(bundle.logs));
  const module = await bundle.outputs[0]!.text();
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/module.js") return new Response(module, { headers: { "content-type": "text/javascript" } });
    return new Response(`<!doctype html><style>
      html, body { margin: 0 }
      iframe { display: block; border: 0; height: 100px }
      #pane { width: 100px; height: 100px; padding: 8px; border: 2px solid; transform: scale(.5) }
    </style>
    <div id="pane"></div><script type="module">
    import { observeSize } from "/module.js";
    window.observeSize = observeSize;
    </script>`, { headers: { "content-type": "text/html" } });
  } });
});
test.afterAll(() => server?.stop());

const visit = async (page: Page) => {
  await page.goto(server.url.href);
  await page.waitForFunction(() => typeof (window as unknown as Lab).observeSize === "function");
};
const nextLayout = (page: Page) => page.evaluate(() => new Promise<void>(
  resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
));

test("an element uses fractional content width and reports class transitions", async ({ page }) => {
  await visit(page);
  const initial = await page.evaluate(() => {
    const lab = window as unknown as Lab;
    const pane = document.getElementById("pane")!;
    lab.observer = lab.observeSize(pane);
    lab.readings = [];
    lab.unsubscribe = lab.observer.on("change", size => lab.readings.push(size));
    return lab.observer.get();
  });
  assert.equal(initial, null);
  const read = () => page.evaluate(() => (window as unknown as Lab).readings);
  const waitSize = (size: Breakpoint) => page.waitForFunction(size => (window as unknown as Lab).observer.get() === size, size);
  const resize = (width: number) => page.locator("#pane").evaluate((pane, width) => {
    (pane as HTMLElement).style.width = `${width}px`;
  }, width);
  await waitSize(BREAKPOINT_NAMES[0]);
  const expected: Breakpoint[] = [BREAKPOINT_NAMES[0]];
  for (let index = 1; index < BREAKPOINT_NAMES.length; index++) {
    const name = BREAKPOINT_NAMES[index]!;
    const boundary = DEFAULT_BREAKPOINT_PROFILE[name];
    await resize(boundary - .25);
    await nextLayout(page);
    assert.deepEqual(await read(), expected);
    await resize(boundary);
    await waitSize(name);
    expected.push(name);
    await resize(boundary + .25);
    await nextLayout(page);
    assert.deepEqual(await read(), expected);
  }

  await page.evaluate(() => (window as unknown as Lab).unsubscribe());
  await resize(100);
  await waitSize(BREAKPOINT_NAMES[0]);
  assert.deepEqual(await read(), expected);
  await page.evaluate(() => {
    const { observer } = window as unknown as Lab;
    observer.destroy();
    observer.destroy();
  });
  await resize(DEFAULT_BREAKPOINT_PROFILE.large);
  await nextLayout(page);
  assert.equal(await page.evaluate(() => (window as unknown as Lab).observer.get()), BREAKPOINT_NAMES[0]);
});

test("a window uses its own viewport and the profile read on attach", async ({ page }) => {
  await visit(page);
  const result = await page.evaluate(async () => {
    const lab = window as unknown as Lab;
    const frame = document.createElement("iframe");
    frame.style.width = "639px";
    const loaded = new Promise<void>(resolve => frame.addEventListener("load", () => resolve(), { once: true }));
    frame.srcdoc = '<style>html { --mtrl-breakpoint-compact: 0; --mtrl-breakpoint-medium: 640px; --mtrl-breakpoint-expanded: 900px; --mtrl-breakpoint-large: 1280px; --mtrl-breakpoint-extra-large: 1920px }</style>';
    document.body.append(frame);
    await loaded;
    lab.observer = lab.observeSize(frame.contentWindow!);
    lab.readings = [];
    lab.observer.on("change", size => lab.readings.push(size));

    const detached = lab.observeSize(document.createElement("div"));
    const destroyedBeforeSample = lab.observeSize();
    destroyedBeforeSample.destroy();
    return [lab.observer.get(), detached.get(), destroyedBeforeSample.get()];
  });
  assert.deepEqual(result, [null, null, null]);
  await page.waitForFunction(() => (window as unknown as Lab).observer.get() === "compact");
  // A later profile edit should not replace the four queries of this observer.
  await page.locator("iframe").evaluate(frame => {
    (frame as HTMLIFrameElement).contentDocument!.documentElement.style.setProperty("--mtrl-breakpoint-medium", "700px");
    (frame as HTMLIFrameElement).style.width = "640px";
  });
  await page.waitForFunction(() => (window as unknown as Lab).observer.get() === "medium");
  await page.locator("iframe").evaluate(frame => { (frame as HTMLIFrameElement).style.width = "650px"; });
  await nextLayout(page);
  assert.deepEqual(await page.evaluate(() => (window as unknown as Lab).readings), ["compact", "medium"]);
});
