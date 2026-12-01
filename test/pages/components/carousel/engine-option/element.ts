// test/pages/components/carousel/engine-option/element.ts
//
// <m-carousel engine="windowed">, from the built package: the registration,
// the upgrade of a server's markup, the live element. Build first.
//   ENGINES=chromium,firefox,webkit bun run test/pages/components/carousel/engine-option/element.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";

const root = resolve(import.meta.dir, "../../../../..");
process.chdir(root);
const { renderElement } = await import(resolve(root, "dist/ssr/index.js")) as typeof import("../../../../../src/ssr");
const items = (count: number) => Array.from({ length: count }, (_, i) => `<m-carousel-item value="v${i}" label="Slide ${i + 1}" description="About ${i + 1}"></m-carousel-item>`).join("");
const carousel = (attributes: Record<string, string>, count = 40) => renderElement("m-carousel", { id: "c", style: "height:240px", ...attributes }, items(count));
const page = (body: string) => `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/dist/styles.css"><link rel="stylesheet" href="/dist/elements/preupgrade.css">
<body style="margin:0;padding:20px"><button id="before">Before</button>${body}<button id="after">After</button>
<script type="module">
window.shifts = 0;
try { new PerformanceObserver((list) => { for (const entry of list.getEntries()) window.shifts += entry.value; }).observe({ type: "layout-shift", buffered: true }); } catch {}
window.start = async (register) => {
  const elements = await import("/dist/elements/index.js");
  await import("/dist/elements/css/carousel.js");
  const { registerCarouselEngine, windowedEngine } = await import("/dist/components/carousel/windowed-engine.js");
  window.windowed = () => registerCarouselEngine("windowed", windowedEngine);
  if (register) window.windowed();
  elements.defineCarousel();
};
window.mounted = (id = "c") => [...document.getElementById(id).shadowRoot.querySelectorAll(".mtrl-carousel__item")].map((el) => Number(el.dataset.index));
window.ready = true;
</script>`;
let body = "";
const types: Record<string, string> = { js: "text/javascript", css: "text/css" };
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
  const { pathname } = new URL(request.url);
  if (pathname === "/") return new Response(page(body), { headers: { "Content-Type": "text/html" } });
  const file = resolve(root, `.${pathname}`);
  if (!file.startsWith(resolve(root, "dist/"))) return new Response(null, { status: 404 });
  return new Response(Bun.file(file), { headers: { "Content-Type": types[file.split(".").pop()!] ?? "application/octet-stream" } });
} });

type Host = HTMLElement & { index: number; component: object; next: () => void; engine?: string };
type Win = { start: (register: boolean) => Promise<void>; windowed: () => void; mounted: (id?: string) => number[]; shifts: number; events: unknown[] };
let failures = 0;
const run = async (name: string, page: Page) => {
  const warnings: string[] = [];
  page.on("console", (message) => { if (message.type() === "warning" && message.text().includes("m-carousel")) warnings.push(message.text()); });
  const open = async (html: string) => {
    body = html;
    warnings.length = 0;
    await page.goto(`http://127.0.0.1:${server.port}/`);
    await page.waitForFunction(() => (window as never as { ready?: boolean }).ready);
  };
  const start = async (register: boolean) => {
    await page.evaluate((register) => (window as never as Win).start(register), register);
    await page.waitForTimeout(250);
  };
  const mounted = (id = "c") => page.evaluate((id) => (window as never as Win).mounted(id), id);
  let passed = 0;
  const check = async (label: string, run: () => Promise<void>) => {
    try { await run(); passed++; } catch (error) { failures++; console.log(`FAIL ${name} ${label}: ${(error as Error).message.split("\n").slice(0, 10).join(" ")}`); }
  };

  await check("a server's markup becomes the engine's at its first frame, and nothing on the page moves", async () => {
    await open(carousel({ engine: "windowed", index: "4" }));
    const boxes = () => page.evaluate(() => ["c", "after"].map((id) => { const { x, y, width, height } = document.getElementById(id)!.getBoundingClientRect(); return [x, y, width, height]; }));
    const before = await boxes();
    assert.ok(before[0]![3]! > 200, `the host has its box before its upgrade: ${before[0]}`);
    // The frame in which it is defined, and the one after
    const first = await page.evaluate(async () => {
      const w = window as never as Win;
      let seen: number[] | null = null;
      const define = customElements.define;
      customElements.define = function (...args: Parameters<typeof define>) {
        define.apply(this, args);
        if (args[0] === "m-carousel") requestAnimationFrame(() => requestAnimationFrame(() => { seen = w.mounted(); }));
      };
      await w.start(true);
      while (!seen) await new Promise(requestAnimationFrame);
      return seen as number[];
    });
    assert.ok(first.includes(4) && first.length <= 18, `${first}`);
    assert.deepEqual(await boxes(), before);
    if (name === "chromium") assert.equal(await page.evaluate(() => (window as never as Win).shifts), 0);
    assert.deepEqual(warnings, []);
  });
  await check("the light DOM is the author's, and the items that come into the window have their parts", async () => {
    await open(carousel({ engine: "windowed" }));
    const light = await page.evaluate(() => document.getElementById("c")!.innerHTML);
    await start(true);
    assert.equal(await page.evaluate(() => document.getElementById("c")!.innerHTML), light);
    await page.evaluate(() => { (document.getElementById("c") as Host).index = 30; });
    await page.waitForTimeout(900);
    const parts = await page.evaluate(() => [...document.getElementById("c")!.shadowRoot!.querySelectorAll(".mtrl-carousel__item")].map((el) => [el.getAttribute("part"), el.querySelector(".mtrl-carousel__title")?.getAttribute("part")]));
    assert.ok(parts.length <= 18 && parts.every(([item, title]) => item === "item" && title === "title"), JSON.stringify(parts.slice(0, 3)));
  });
  await check("a name that is not registered scrolls natively, with one warning for all", async () => {
    await open(`${carousel({ engine: "no-such" })}${carousel({ engine: "no-such", id: "d" })}${carousel({ engine: "native", id: "e" })}${carousel({ id: "f" })}`);
    await start(true);
    for (const id of ["c", "d", "e", "f"]) assert.equal((await mounted(id)).length, 40, id);
    assert.equal(warnings.filter((text) => text.includes("no-such")).length, 1, warnings.join("|"));
    assert.equal(warnings.length, 1);
  });
  await check("an engine registered after the element is for the next one", async () => {
    await open(carousel({ engine: "windowed" }));
    await start(false);
    assert.equal((await mounted()).length, 40);
    assert.equal(warnings.length, 1);
    await page.evaluate(() => {
      (window as never as Win).windowed();
      const next = document.getElementById("c")!.cloneNode(true) as HTMLElement;
      next.id = "d";
      document.body.append(next);
    });
    await page.waitForTimeout(200);
    assert.equal((await mounted()).length, 40);
    assert.ok((await mounted("d")).length <= 18);
  });
  await check("the engine is read once: a change of it leaves the carousel as it is, and the carousel does not write it", async () => {
    await open(carousel({ engine: "windowed" }));
    await start(true);
    const kept = await page.evaluate(() => {
      const host = document.getElementById("c") as Host;
      const { component } = host;
      host.next();
      host.setAttribute("engine", "native");
      const same = host.component === component;
      host.removeAttribute("engine");
      return [same, host.component === component, host.hasAttribute("engine"), host.index];
    });
    assert.deepEqual(kept, [true, true, false, 1]);
    assert.ok((await mounted()).length <= 18);
    await page.waitForTimeout(50);
    assert.equal(warnings.length, 1, `two changes, one warning: ${warnings.join("|")}`);
    assert.ok(warnings[0]!.includes("engine"));
  });
  await check("loop: the attribute is the factory's option, off by default, and a change of it builds the carousel again", async () => {
    await open(`${carousel({ engine: "windowed", loop: "" })}${carousel({ engine: "windowed", id: "d" })}${carousel({ loop: "", id: "e" })}`);
    await start(true);
    const before = await page.evaluate(() => ["c", "d", "e"].map((id) => {
      const host = document.getElementById(id) as Host & { prev: () => void };
      host.prev();
      return host.index;
    }));
    // Round the strip; at its end; and native scrolling has ends.
    assert.deepEqual(before, [39, 0, 0]);
    const after = await page.evaluate(async () => {
      const host = document.getElementById("c") as Host & { prev: () => void; loop: boolean };
      const { component } = host;
      const on = host.loop;
      host.loop = false;
      await new Promise((done) => setTimeout(done, 100));
      host.index = 0;
      host.prev();
      return [on, host.component === component, host.hasAttribute("loop"), host.index];
    });
    assert.deepEqual(after, [true, false, false, 0]);
  });
  await check("change, index, next, keys and Tab in the shadow root", async () => {
    await open(carousel({ engine: "windowed" }));
    await start(true);
    await page.evaluate(() => {
      const w = window as never as Win;
      w.events = [];
      document.getElementById("c")!.addEventListener("change", (event) => w.events.push((event as CustomEvent).detail));
    });
    await page.locator("#before").focus();
    await page.keyboard.press(name === "webkit" ? "Alt+Tab" : "Tab");
    const focused = () => page.evaluate(() => Number((document.getElementById("c")!.shadowRoot!.activeElement as HTMLElement | null)?.dataset.index));
    assert.equal(await focused(), 0);
    for (let i = 1; i <= 14; i++) { await page.keyboard.press("ArrowRight"); assert.equal(await focused(), i); }
    await page.keyboard.press("End");
    await page.waitForTimeout(900);
    assert.equal(await focused(), 39);
    const { events, index } = await page.evaluate(() => ({ events: (window as never as Win).events, index: (document.getElementById("c") as Host).index }));
    assert.deepEqual(events, [...Array.from({ length: 14 }, (_, i) => ({ value: i + 1 })), { value: 39 }]);
    assert.equal(index, 39);
  });
  await check("declarations put in and taken out update it in place and keep the slide", async () => {
    await open(carousel({ engine: "windowed", index: "12" }));
    await start(true);
    const result = await page.evaluate(async () => {
      const host = document.getElementById("c") as Host;
      const { component } = host;
      const item = document.createElement("m-carousel-item");
      item.setAttribute("value", "new");
      item.setAttribute("label", "New");
      host.prepend(item);
      await new Promise((done) => setTimeout(done, 100));
      const added = host.index;
      host.querySelector('[value="v0"]')!.remove();
      await new Promise((done) => setTimeout(done, 100));
      return [host.component === component, added, host.index];
    });
    assert.deepEqual(result, [true, 13, 12]);
  });
  await check("a move in the page keeps it, a removal lets go of it", async () => {
    await open(`${carousel({ engine: "windowed" })}<div id="box"></div>`);
    await start(true);
    const result = await page.evaluate(async () => {
      const host = document.getElementById("c") as Host;
      const { component } = host;
      host.next();
      document.getElementById("box")!.append(host);
      await new Promise((done) => setTimeout(done, 700));
      const same = host.component === component;
      const at = host.index;
      host.remove();
      await new Promise((done) => setTimeout(done, 50));
      return [same, at, host.component === null];
    });
    assert.deepEqual(result, [true, 1, true]);
  });
  console.log(`${name}: ${passed} cases passed`);
};
try {
  for (const name of (process.env.ENGINES ?? "chromium").split(",")) {
    const browser = await ({ chromium, firefox, webkit } as Record<string, typeof chromium>)[name]!.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
      page.setDefaultTimeout(8000);
      page.on("pageerror", (error) => { failures++; console.log(name, "page error", error.message); });
      await run(name, page);
    } finally { await browser.close(); }
  }
} finally { server.stop(true); }
console.log(failures ? `${failures} failures` : "no failures");
process.exit(failures ? 1 : 0);
