#!/usr/bin/env bun
// scripts/check-ssr-upgrade.ts
// Per-engine pixel parity is independent of Chromium's structural parity exceptions.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { launchChromium } from "./browser-profile";
import { captureSsrScreenshot } from "./ssr-screenshot";
import { chromium, firefox, webkit, type Page } from "playwright";
import { parseHTML } from "linkedom";
import { renderElement } from "../dist/ssr/index.js";
import { elements } from "../dist/elements/index.js";
import { cases } from "./fixtures/preupgrade-cases";
import allowed from "./fixtures/ssr-upgrade-exceptions.json";
import { paintedSliderTicks, sliderTickCenters } from "./fixtures/slider-tick-paint";
import type { UpgradeAPI } from "./fixtures/ssr-observe";
declare global { interface Window { ssrUpgrade: UpgradeAPI } }
const engine = process.argv.find(arg => arg.startsWith("--engine="))?.split("=")[1] ?? "chromium";
assert(engine === "chromium" || engine === "firefox" || engine === "webkit");
const fixtures = cases.filter(c => c.variant === "default");
// Hosts that opt out of SSR: the server emits the authored host and light DOM.
const FALLBACK: string[] = [];
// Light children that have their own declarative roots and are measured across
// the upgrade. The toolbar renders its own root; its icon
// buttons still do, and each must upgrade in place.
const RENDERED_CHILDREN: Record<string, string> = { toolbar: "m-icon-button" };
assert.deepEqual(fixtures.map(c => c.element).sort(), Object.values(elements).map(e => e.spec.name).sort());
const bundle = await Bun.build({ entrypoints: ["scripts/fixtures/ssr-upgrade.ts"], target: "browser" });
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0].text();
const observer = await Bun.build({ entrypoints: ["scripts/fixtures/ssr-observe.ts"], target: "browser" });
assert(observer.success, String(observer.logs));
const observeJS = await observer.outputs[0].text();
const mutation = process.argv.find(arg => arg.startsWith("--mutate="))?.split("=")[1];
assert(mutation === undefined || ["root", "styles", "pixels", "layout"].includes(mutation), "Unknown mutation");
const only = process.argv.find(arg => arg.startsWith("--element="))?.split("=")[1] ?? (mutation ? "button" : undefined);
assert(only === undefined || only === "scaffold" || fixtures.some(f => f.element === only), "Unknown element");
const directory = `analysis/ssr-upgrade/${engine}${mutation ? `/mutation-${mutation}` : only ? `/element-${only}` : ""}`;
await mkdir(directory, { recursive: true });
// A new page's pointer rests at the viewport origin, and whether the browser has
// applied :hover there by the time of a capture is timing. With the fixture at the
// origin, CI captured a button group's first button hovered before the upgrade and
// not after (2,713 pixels); ten of the fixtures change under a pointer there. So
// the stage starts below the origin, clear of the tallest touch target that
// overflows its host, and each pass checks that nothing of the fixture is under
// the pointer. No pointer event is dispatched: moving the pointer away instead
// starts the un-hover transition it was meant to avoid.
const CLEAR = 32;
// Placed at the viewport's top edge whatever the stage does. Its surface has no
// hover state; the check below still refuses a control of it under the pointer.
const AT_ORIGIN = ["app-bar", "top-app-bar"];
/**
 * What is under the resting pointer: the page itself, the fixture's surface, one of
 * its controls, or something else. Anything but the page counts, inside the host or
 * not: a fixture may render a scrim or a menu elsewhere in the document.
 */
const underPointer = (page: Page): Promise<string> => page.evaluate(() => {
  const host = document.querySelector("#stage > :first-child")!;
  let hit = document.elementFromPoint(0, 0);
  if (!hit || hit === document.body || hit === document.documentElement) return "page";
  if (!(hit === host || host.contains(hit))) return `<${hit.localName}> outside the fixture`;
  // elementFromPoint stops at a shadow host; look inside it.
  for (let inner = hit.shadowRoot?.elementFromPoint(0, 0); inner && inner !== hit; inner = hit.shadowRoot?.elementFromPoint(0, 0)) hit = inner;
  // Landmark roles (the bar is a banner) are surfaces; these are what a pointer changes.
  const controls = "button, a, input, select, textarea, label, summary, [tabindex], " +
    ["button", "link", "tab", "menuitem", "option", "switch", "checkbox", "radio", "slider"].map(role => `[role=${role}]`).join(", ");
  return hit.closest(controls) ? "control of the fixture" : "surface of the fixture";
});
const clearOfPointer = async (page: Page, fixture: string, when: string): Promise<void> => {
  const under = await underPointer(page);
  assert(under === "page" || (under === "surface of the fixture" && AT_ORIGIN.includes(fixture)),
    `${engine}/${fixture}: a ${under} is under the resting pointer ${when}`);
};
let html = "";
let pageDirection = "ltr";
let stageWidth = 600;
let stageStyle = "";
let preupgrade = false;
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
  const path = new URL(request.url).pathname;
  if (path === "/fixture.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
  if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
  if (path === "/preupgrade.css") return new Response(Bun.file("dist/elements/preupgrade.css"));
  return new Response(`<!doctype html><html dir="${pageDirection}" data-theme="baseline"><head><link rel="stylesheet" href="/styles.css">${preupgrade ? '<link rel="stylesheet" href="/preupgrade.css">' : ""}<style>body{width:${stageWidth}px;margin:0;padding-top:${CLEAR}px}#stage{width:${stageWidth}px;${stageStyle}}</style></head><body><main id="stage">${html}<div id="following">Following content</div></main></body></html>`, { headers: { "Content-Type": "text/html" } });
} });
// Chromium keeps its profile inside the worktree (browser-profile.ts); the
// other engines launch as before.
const browser = engine === "chromium"
  ? (await launchChromium()).browser()!
  : await ({ chromium, firefox, webkit })[engine].launch();
type SlideBox = { x: number; y: number; width: number; height: number; text: string };
/**
 * Visible carousel slides. A declarative root's items win; otherwise the
 * authored light children are the slides. A positive box is what a reader sees.
 */
const carouselSlides = (page: Page): Promise<SlideBox[]> => page.evaluate(() => {
  const host = document.querySelector("#stage > :first-child")!;
  const shadowItems = host.shadowRoot ? Array.from(host.shadowRoot.querySelectorAll('[class$="__item"]')) : [];
  const lightItems = Array.from(host.children).filter(node => node.localName.endsWith("carousel-item"));
  const seen = shadowItems.length > 0 ? shadowItems : lightItems;
  return seen.flatMap(node => {
    const rect = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || rect.width <= 0 || rect.height <= 0) return [];
    return [{
      x: rect.x, y: rect.y, width: rect.width, height: rect.height,
      text: (node.textContent ?? "").replace(/\s+/g, " ").trim(),
    }];
  });
});
const checkCarouselSlides = async (markup: string, reducedMotion: "reduce" | "no-preference" = "reduce", allVisible = true, tolerance = 1, caseLabel?: string): Promise<void> => {
  const options = { viewport: { width: 1024, height: 768 }, reducedMotion };
  const label = `${engine}/carousel (${caseLabel ?? pageDirection}, ${reducedMotion})`;
  const authored = parseHTML(`<html><body>${markup}</body></html>`).document.body.firstElementChild!;
  const labels = Array.from(authored.querySelectorAll("*")).filter(node => node.localName.endsWith("carousel-item")).map(node => (node.textContent ?? "").replace(/\s+/g, " ").trim());
  assert(labels.length > 1 && new Set(labels).size === labels.length, `${label}: the fixture's slide names must be unique`);
  preupgrade = false;
  const inert = await browser.newPage({ ...options, javaScriptEnabled: false });
  await inert.goto(server.url.href);
  const before = await carouselSlides(inert);
  await inert.close();
  const page = await browser.newPage(options);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto(server.url.href);
  await page.addScriptTag({ content: observeJS });
  await page.waitForFunction(() => !!window.ssrUpgrade);
  await page.evaluate(url => window.ssrUpgrade.observe(async () => { await import(url); }, "m-carousel-item"), `${server.url}fixture.js`);
  await page.evaluate(() => {
    const host = document.querySelector("#stage > :first-child")!;
    for (const animation of host.getAnimations({ subtree: true })) animation.finish();
  });
  assert.equal(errors.length, 0, `${label}: ${errors.join("\n")}`);
  const after = await carouselSlides(page);
  await page.close();
  const visibleLabels = after.map(slide => slide.text);
  assert(visibleLabels.length > 1, `${label}: multiple slides must be visible`);
  assert.deepEqual(visibleLabels, allVisible ? labels : labels.filter(name => visibleLabels.includes(name)), `${label}: visible slides must be authored slides, once each and in order`);
  assert.equal(before.length, after.length, `${label}: ${before.length} slides before the upgrade, ${after.length} after`);
  before.forEach((slide, index) => {
    const next = after[index]!;
    assert.equal(slide.text, next.text, `${label}: slide ${index} must retain its authored label`);
    const moved = Math.abs(slide.x - next.x) > tolerance || Math.abs(slide.y - next.y) > tolerance || Math.abs(slide.width - next.width) > tolerance || Math.abs(slide.height - next.height) > tolerance;
    assert.equal(moved, false, `${label}: slide ${index} (${slide.text}) moved from ${slide.width}×${slide.height} at ${slide.x},${slide.y} to ${next.width}×${next.height} at ${next.x},${next.y}`);
  });
};
type Box = { x: number; y: number; width: number; height: number };
const regions = (page: Page, selector: string): Promise<Box[]> => page.evaluate(selector =>
  Array.from(document.querySelector("#stage > :first-child")!.shadowRoot!.querySelectorAll(selector), node => {
    const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };
  }), selector);
const pixels = async (page: Page, before: Buffer, after: Buffer, regions: Box[]) => page.evaluate(async ({ a, b, regions }) => {
  const read = async (base64: string) => {
    const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext("2d")!; ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, image.width, image.height).data;
  };
  const [x, y] = await Promise.all([read(a), read(b)]);
  let changed = 0, outside = 0, maxDelta = 0;
  const bounds = [1024, 768, -1, -1];
  for (let i = 0; i < x.length; i += 4) if (x[i] !== y[i] || x[i + 1] !== y[i + 1] || x[i + 2] !== y[i + 2] || x[i + 3] !== y[i + 3]) {
    changed++;
    const px = (i / 4) % 1024, py = Math.floor(i / 4 / 1024);
    if (!regions.some(r => px >= Math.floor(r.x) && px < Math.ceil(r.x + r.width) && py >= Math.floor(r.y) && py < Math.ceil(r.y + r.height))) outside++;
    bounds[0] = Math.min(bounds[0], px); bounds[1] = Math.min(bounds[1], py);
    bounds[2] = Math.max(bounds[2], px); bounds[3] = Math.max(bounds[3], py);
    maxDelta = Math.max(maxDelta, ...[0, 1, 2, 3].map(c => Math.abs(x[i + c] - y[i + c])));
  }
  return { changed, outside, maxDelta, bounds };
}, { a: before.toString("base64"), b: after.toString("base64"), regions });
const report: object[] = [];
let failures = 0, equal = 0, exceptions = 0;
const started = performance.now();
// A hand-written list-detail scaffold, with its sheet. One pane until the
// frame is wide enough for two, which is 840px unless two-pane-min-width says
// otherwise.
const handWrittenScaffold = async (): Promise<number> => {
  const built = await Bun.build({
    entrypoints: ["scaffold-upgrade-entry.ts"], target: "browser",
    plugins: [{
      name: "scaffold-upgrade",
      setup(plugin) {
        plugin.onResolve({ filter: /^scaffold-upgrade-entry\.ts$/ }, () => ({ path: `${import.meta.dir}/scaffold-upgrade-entry.ts` }));
        plugin.onLoad({ filter: /scaffold-upgrade-entry\.ts$/ }, () => ({
          contents: `import ${JSON.stringify(`${import.meta.dir}/../dist/elements/css/scaffold.js`)};
import { defineScaffold } from ${JSON.stringify(`${import.meta.dir}/../dist/components/scaffold/element.js`)};
defineScaffold();`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(built.success, String(built.logs));
  const client = await built.outputs[0]!.text();
  const stock = `<m-scaffold layout="list-detail">
  <section slot="list"><h2>Messages</h2><p>Project update</p></section>
  <article slot="detail"><h2>Selected conversation</h2><p>Ready to review.</p></article>
</m-scaffold>`;
  const min700 = `<m-scaffold layout="list-detail" two-pane-min-width="700">
  <section slot="list"><h2>Messages</h2><p>Project update</p></section>
  <article slot="detail"><h2>Selected conversation</h2><p>Ready to review.</p><p>The notes run longer than the list, so this pane is the taller one.</p><p>A second paragraph keeps the detail pane taller after the margins collapse.</p><p>A third paragraph keeps the height difference obvious in both engines.</p></article>
</m-scaffold>`;
  const min900 = min700.replace('two-pane-min-width="700"', 'two-pane-min-width="900"');
  const min900Detail = min900.replace("<m-scaffold ", '<m-scaffold pane="detail" ');
  const fixed400 = `<m-scaffold layout="list-detail" fixed-pane-width="400">
  <section slot="list"><h2>Messages</h2><p>Project update</p></section>
  <article slot="detail"><h2>Selected conversation</h2><p>Ready to review.</p></article>
</m-scaffold>`;
  const slots = `<m-scaffold layout="list-detail">
  <header slot="top" style="height:48px">Page header</header>
  <section slot="list"><h2>Inbox</h2><p>One conversation</p></section>
  <article slot="detail"><h2>Conversation</h2><p>Three updates</p>
    <p>Arriving tomorrow</p><p>Reply requested</p></article>
  <footer slot="bottom" style="height:24px">Page footer</footer>
</m-scaffold>`;
  const markups: Record<string, string> = { stock, min700, min900, min900Detail, fixed400, slots };
  const pages = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/scaffold.js") return new Response(client, { headers: { "Content-Type": "text/javascript" } });
    if (url.pathname === "/scaffold.css") return new Response(Bun.file("dist/styles/scaffold.css"));
    const width = url.searchParams.get("width") ?? "760";
    const zoom = url.searchParams.get("zoom");
    const zoomCss = zoom ? `zoom:${zoom};` : "";
    const mode = url.searchParams.get("dir");
    const htmlDir = mode === "rtl" ? ' dir="rtl"' : "";
    const inherited = mode === "css-rtl" ? "direction:rtl;" : "";
    const mark = url.searchParams.get("mark") ?? "stock";
    const typeCss = mark === "slots" ? "h2,p{margin:0;line-height:20px;font-size:16px}" : "";
    return new Response(`<!doctype html><html${htmlDir}><head><meta charset="utf-8"><link rel="stylesheet" href="/scaffold.css"><style>body{margin:0;${inherited}}#stage{width:${width}px;${zoomCss}}${typeCss}</style></head><body><main id="stage">${markups[mark] ?? stock}<div id="following">Following content</div></main></body></html>`, { headers: { "Content-Type": "text/html" } });
  } });
  const boxOf = (page: Page) => page.evaluate(() => {
    const host = document.querySelector("m-scaffold")!;
    const rect = host.getBoundingClientRect();
    const pane = (slot: string) => {
      const box = host.querySelector(`[slot='${slot}']`)!.getBoundingClientRect();
      return [box.x, box.y, box.width, box.height];
    };
    const following = document.querySelector("#following")!.getBoundingClientRect();
    return [rect.x, rect.y, rect.width, rect.height, ...pane("list"), ...pane("detail"), following.y];
  });
  const labelled = (values: number[]) => {
    const names = ["host", "list", "detail"];
    return `${names.map((name, index) => {
      const part = values.slice(index * 4, index * 4 + 4).map(value => value.toFixed(2)).join(", ");
      return `${name} ${part}`;
    }).join("; ")}; following y ${values[12]!.toFixed(2)}`;
  };
  const misses: string[] = [];
  let checked = 0;
  try {
    for (const dir of ["ltr", "rtl", "css-rtl"]) {
      const rows = [
        { name: "list-detail compact", width: 360, mark: "stock" },
        { name: "list-detail at 760", width: 760, mark: "stock" },
        { name: "list-detail at 840", width: 840, mark: "stock" },
        { name: "list-detail at 841", width: 841, mark: "stock" },
        { name: "list-detail at 1024", width: 1024, mark: "stock" },
        { name: "list-detail at 1200", width: 1200, mark: "stock" },
        { name: "list-detail fixed 400 at 1024", width: 1024, mark: "fixed400" },
        { name: "list-detail slots at 360", width: 360, mark: "slots" },
        { name: "list-detail slots at 840", width: 840, mark: "slots" },
        { name: "list-detail slots at 1200", width: 1200, mark: "slots" },
        // A custom minimum between the panes and 840 px, and one above 840 px.
        // Firefox has no if(), so these are the rows that used to skip it.
        { name: "list-detail min 700 at 760", width: 760, mark: "min700" },
        { name: "list-detail min 900 at 860", width: 860, mark: "min900" },
        // Below a custom cutoff above 840 px, the active detail pane keeps the
        // two-pane end margin unless the one-pane rule restores both sides.
        { name: "list-detail min 900 detail at 899", width: 899, mark: "min900Detail" },
      ];
      for (const row of rows) {
        const viewport = { width: row.width, height: 800 };
        const address = `${pages.url.href}?width=${row.width}&dir=${dir}&mark=${row.mark}`;
        const inert = await browser.newPage({ viewport, javaScriptEnabled: false });
        await inert.goto(address);
        const before = await boxOf(inert);
        await inert.close();
        const page = await browser.newPage({ viewport });
        await page.goto(address);
        await page.addScriptTag({ url: `${pages.url}scaffold.js`, type: "module" });
        await page.waitForFunction(() => document.querySelector("m-scaffold")?.matches(":defined"));
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined)))));
        const after = await boxOf(page);
        await page.close();
        // The heading's margin collapses out of the pane after upgrade and stays
        // inside the flex item before it, so the pane's block edges differ while
        // the host, following content, and each pane's inline box do not.
        const axes = [0, 1, 2, 3, 4, 6, 8, 10, 12];
        const delta = Math.max(...axes.map(index => Math.abs(before[index]! - after[index]!)));
        const line = `${engine} ${dir} ${row.name}: ${delta <= 0.5 ? "held" : `shifted ${delta.toFixed(2)} px`} (${labelled(before)} -> ${labelled(after)})`;
        console.log(line);
        checked++;
        if (delta > 0.5) misses.push(line);
      }
    }
    for (const zoom of ["0.9", "1.1"] as const) {
      for (const row of [
        { name: `list-detail at 840 (zoom ${zoom})`, width: 840, mark: "stock" },
        { name: `list-detail at 1024 (zoom ${zoom})`, width: 1024, mark: "stock" },
        { name: `list-detail at 1200 (zoom ${zoom})`, width: 1200, mark: "stock" },
        { name: `list-detail fixed 400 at 1024 (zoom ${zoom})`, width: 1024, mark: "fixed400" },
      ]) {
        const viewport = { width: Math.ceil(row.width * Number(zoom)) + 16, height: 800 };
        const address = `${pages.url.href}?width=${row.width}&dir=ltr&mark=${row.mark}&zoom=${zoom}`;
        const inert = await browser.newPage({ viewport, javaScriptEnabled: false });
        await inert.goto(address);
        const before = await boxOf(inert);
        await inert.close();
        const page = await browser.newPage({ viewport });
        await page.goto(address);
        await page.addScriptTag({ url: `${pages.url}scaffold.js`, type: "module" });
        await page.waitForFunction(() => document.querySelector("m-scaffold")?.matches(":defined"));
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined)))));
        const after = await boxOf(page);
        await page.close();
        const axes = [0, 1, 2, 3, 4, 6, 8, 10, 12];
        const delta = Math.max(...axes.map(index => Math.abs(before[index]! - after[index]!)));
        const line = `${engine} ltr ${row.name}: ${delta <= 0.5 ? "held" : `shifted ${delta.toFixed(2)} px`} (${labelled(before)} -> ${labelled(after)})`;
        console.log(line);
        checked++;
        if (delta > 0.5) misses.push(line);
      }
    }
    // WebKit's custom cutoff under ancestor zoom is the known #982 limit.
    // Record the drift; do not fail the check on it.
    for (const row of [
      { name: "list-detail min 700 at 834.5 (zoom 0.9, #982)", width: 834.5, mark: "min700" },
      { name: "list-detail min 900 at 950 (zoom 0.9, #982)", width: 950, mark: "min900" },
    ]) {
      const viewport = { width: Math.ceil(row.width * 0.9) + 16, height: 800 };
      const address = `${pages.url.href}?width=${row.width}&dir=ltr&mark=${row.mark}&zoom=0.9`;
      const inert = await browser.newPage({ viewport, javaScriptEnabled: false });
      await inert.goto(address);
      const before = await boxOf(inert);
      await inert.close();
      const page = await browser.newPage({ viewport });
      await page.goto(address);
      await page.addScriptTag({ url: `${pages.url}scaffold.js`, type: "module" });
      await page.waitForFunction(() => document.querySelector("m-scaffold")?.matches(":defined"));
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined)))));
      const after = await boxOf(page);
      await page.close();
      const axes = [0, 1, 2, 3, 4, 6, 8, 10, 12];
      const delta = Math.max(...axes.map(index => Math.abs(before[index]! - after[index]!)));
      console.log(`${engine} ltr ${row.name}: drift ${delta.toFixed(2)} px (${labelled(before)} -> ${labelled(after)})`);
    }
  } finally { pages.stop(true); }
  assert.equal(misses.length, 0, misses.join("\n"));
  return checked;
};
try {
  let scaffoldRows = 0;
  if (!mutation && (!only || only === "scaffold")) scaffoldRows = await handWrittenScaffold();
  const filledField = cases.find(f => f.element === "text-field" && f.variant === "value")!;
  const screenshotFixtures = mutation ? fixtures : [...fixtures, filledField];
  for (const fixture of screenshotFixtures.filter(f => !only || f.element === only)) {
    const row = fixture.variant === "default" ? fixture.element : `${fixture.element}/${fixture.variant}`;
    const imageName = row.replace("/", "-");
    const host = parseHTML(`<html><body>${fixture.html}</body></html>`).document.body.firstElementChild!;
    html = renderElement(`m-${fixture.element}`, Object.fromEntries(Array.from(host.attributes, a => [a.name, a.value])), host.innerHTML);
    if (fixture.element === "slider" && !mutation) {
      const original = html;
      try {
        pageDirection = "rtl";
        html = renderElement("m-slider", { value: "25", "aria-label": "Volume" }, "");
        const options = { viewport: { width: 1024, height: 768 }, reducedMotion: "reduce" as const };
        const readSliderParts = () => {
          const root = document.querySelector("#stage > :first-child")!.shadowRoot!;
          return Array.from(root.querySelectorAll(".mtrl-slider__handle, .mtrl-slider__segment, .mtrl-slider__dot"), (node) => {
            const r = node.getBoundingClientRect();
            const hidden = (node as HTMLElement).hidden || getComputedStyle(node).visibility === "hidden";
            return { cls: node.className, hidden, x: r.x, y: r.y, w: r.width, h: r.height };
          });
        };
        const page = await browser.newPage(options);
        const rtlErrors: string[] = [];
        page.on("pageerror", error => rtlErrors.push(error.message));
        await page.goto(server.url.href);
        const beforeParts = await page.evaluate(readSliderParts);
        await page.addScriptTag({ url: `${server.url}fixture.js`, type: "module" });
        await page.waitForFunction(() => !!document.querySelector("#stage > :first-child")?.matches(":defined"));
        const firstFrameParts = await page.evaluate(readSliderParts);
        await page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
        const settledParts = await page.evaluate(readSliderParts);
        // Check keyboard in RTL: ArrowLeft raises value, ArrowRight lowers value.
        await page.evaluate(() => {
          document.querySelector("#stage > :first-child")!.shadowRoot!.querySelector<HTMLElement>(".mtrl-slider__handle")!.focus();
        });
        await page.keyboard.press("ArrowLeft");
        const afterLeft = await page.evaluate(() => (document.querySelector("#stage > :first-child") as HTMLElement & { value: number }).value);
        await page.keyboard.press("ArrowRight");
        const afterRight = await page.evaluate(() => (document.querySelector("#stage > :first-child") as HTMLElement & { value: number }).value);
        await page.close();
        assert.deepEqual(rtlErrors, [], `${engine}/slider (rtl): page errors`);
        assert.equal(afterLeft > 25, true, `${engine}/slider (rtl): ArrowLeft should raise value from 25 (got ${afterLeft})`);
        assert.equal(afterRight, 25, `${engine}/slider (rtl): ArrowRight should return value to 25 (got ${afterRight})`);
        for (const [phase, parts] of [["first-frame", firstFrameParts], ["settled", settledParts]] as const) {
          assert.equal(parts.length, beforeParts.length, `${engine}/slider (rtl, ${phase}): part count changed`);
          beforeParts.forEach((b, i) => {
            const a = parts[i]!;
            assert.equal(a.hidden, b.hidden, `${engine}/slider (rtl, ${phase}): ${b.cls} hidden changed`);
            if (b.hidden) return;
            const delta = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.w - b.w), Math.abs(a.h - b.h));
            assert(delta <= 0.5, `${engine}/slider (rtl, ${phase}): ${b.cls} moved ${delta.toFixed(2)}px (from ${b.x.toFixed(1)},${b.w.toFixed(1)} to ${a.x.toFixed(1)},${a.w.toFixed(1)})`);
          });
        }
        console.log(`${engine}/slider: RTL first-frame and settled part boxes match (<=0.5px), ArrowLeft/ArrowRight mirror`);
        // CSS direction: rtl without any dir attribute: handle at 50% must stay
        // centred on the track both before and after upgrade (no :dir(rtl) mismatch).
        pageDirection = "ltr";
        html = `<div style="direction:rtl">${renderElement("m-slider", { value: "50", "aria-label": "Volume" }, "")}</div>`;
        const cssRtlPage = await browser.newPage(options);
        const cssRtlErrors: string[] = [];
        cssRtlPage.on("pageerror", error => cssRtlErrors.push(error.message));
        await cssRtlPage.goto(server.url.href);
        const readCenterOffset = () => {
          const host = document.querySelector("m-slider")!;
          const root = host.shadowRoot!;
          const track = root.querySelector(".mtrl-slider__track")!.getBoundingClientRect();
          const handle = root.querySelector(".mtrl-slider__handle")!.getBoundingClientRect();
          return (handle.x + handle.width / 2) - (track.x + track.width / 2);
        };
        const cssBeforeOffset = await cssRtlPage.evaluate(readCenterOffset);
        await cssRtlPage.addScriptTag({ url: `${server.url}fixture.js`, type: "module" });
        await cssRtlPage.waitForFunction(() => !!document.querySelector("m-slider")?.matches(":defined"));
        await cssRtlPage.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
        const cssAfterOffset = await cssRtlPage.evaluate(readCenterOffset);
        await cssRtlPage.close();
        assert.deepEqual(cssRtlErrors, [], `${engine}/slider (css direction:rtl): page errors`);
        assert(Math.abs(cssBeforeOffset) <= 0.5, `${engine}/slider (css direction:rtl, before): 50% handle off centre by ${cssBeforeOffset.toFixed(2)}px`);
        assert(Math.abs(cssAfterOffset) <= 0.5, `${engine}/slider (css direction:rtl, after): 50% handle off centre by ${cssAfterOffset.toFixed(2)}px`);
        console.log(`${engine}/slider: CSS direction:rtl 50% handle centred (before ${cssBeforeOffset.toFixed(2)}px, after ${cssAfterOffset.toFixed(2)}px)`);
        // Discrete slider ticks (#975): tick dots must be present in the server
        // markup before upgrade and keep their count and rendered positions after
        // upgrade in LTR, dir="rtl", and CSS-inherited direction: rtl, including
        // asymmetric steps that do not evenly divide the range.
        const tickPaintFailures: string[] = [];
        for (const [label, attrs, expected] of [
          ["0-100 step 25", { min: "0", max: "100", step: "25", value: "25", ticks: "", "aria-label": "Volume" }, 5],
          ["0-100 step 30", { min: "0", max: "100", step: "30", value: "30", ticks: "", "aria-label": "Volume" }, 4],
          ["5-95 step 20", { min: "5", max: "95", step: "20", value: "25", ticks: "", "aria-label": "Volume" }, 5],
        ] as const) {
          for (const orientation of ["horizontal", "vertical"] as const) {
            const vertical = orientation === "vertical";
            for (const size of ["XS", "XL"] as const) for (const ctx of ["ltr", "dir-rtl", "css-rtl"] as const) {
              const caseLabel: string = `${engine}/slider (${orientation}, ${size}, ${label}, ${ctx})`;
              const markup = renderElement("m-slider", { ...attrs, size, orientation, ...(vertical ? { style: "height:120px" } : {}) }, "");
              pageDirection = ctx === "dir-rtl" ? "rtl" : "ltr";
              html = ctx === "css-rtl" ? `<div style="direction:rtl">${markup}</div>` : markup;
              const tickPage = await browser.newPage(options);
              const tickErrors: string[] = [];
              tickPage.on("pageerror", error => tickErrors.push(error.message));
              try {
                await tickPage.goto(server.url.href);
                const before = await sliderTickCenters(tickPage, vertical);
                const beforePaint = await paintedSliderTicks(tickPage, before, vertical);
                await tickPage.addScriptTag({ url: `${server.url}fixture.js`, type: "module" });
                await tickPage.waitForFunction(() => !!document.querySelector("m-slider")?.matches(":defined"));
                await tickPage.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
                const after = await sliderTickCenters(tickPage, vertical);
                const afterPaint = await paintedSliderTicks(tickPage, after, vertical);
                assert.deepEqual(tickErrors, [], `${caseLabel}: page errors`);
                assert.equal(before.length, expected, `${caseLabel}: expected ${expected} tick positions before define`);
                assert.equal(after.length, expected, `${caseLabel}: expected ${expected} tick positions after define`);
                const maxDrift = Math.max(...before.map((position, index) => Math.abs(position - after[index]!)));
                assert(maxDrift <= 0.5, `${caseLabel}: tick centres shifted ${maxDrift.toFixed(2)}px (before [${before}], after [${after}])`);
                if (!beforePaint.every((paint, i) => paint === afterPaint[i]) || afterPaint.every(paint => paint === "hidden")) {
                  tickPaintFailures.push(`${caseLabel}: painted ticks [${beforePaint}] -> [${afterPaint}]`);
                }
                console.log(`${caseLabel}: ${before.length} -> ${after.length} ticks, max drift ${maxDrift.toFixed(2)}px`);
              } finally {
                await tickPage.close();
              }
            }
          }
        }
        assert.equal(tickPaintFailures.length, 0, tickPaintFailures.join("\n"));
      } finally {
        pageDirection = "ltr";
        html = original;
      }
    }
    if (fixture.element === "carousel" && !mutation) {
      await checkCarouselSlides(fixture.html);
      console.log(`${engine}/carousel: reduced-motion slide boxes match across the upgrade`);
      const original = html;
      const rtlChildren = Array.from({ length: 6 }, (_, index) =>
        `<m-carousel-item>Slide ${index + 1}</m-carousel-item>`).join("");
      const rtlAttributes = { variant: "hero", "item-width": "280", style: "width:600px;height:200px" };
      try {
        for (const [dir, attrs, description] of [
          ["ltr", { ...rtlAttributes, dir: "rtl" }, "authored RTL in LTR document"],
          ["rtl", rtlAttributes, "inherited RTL"],
          ["rtl", { ...rtlAttributes, variant: "uncontained" }, "inherited RTL, uncontained"],
          ["rtl", { ...rtlAttributes, dir: "ltr" }, "authored LTR in RTL document"],
        ] as const) {
          pageDirection = dir;
          html = renderElement("m-carousel", attrs, rtlChildren);
          for (const motion of ["no-preference", "reduce"] as const) {
            await checkCarouselSlides(`<m-carousel>${rtlChildren}</m-carousel>`, motion, false);
            console.log(`${engine}/carousel: ${description} slide boxes match across the upgrade (${motion})`);
          }
        }
        for (const [variantLabel, width, attrs] of [
          ["authored-width", 600, { variant: "multi-browse", style: "width:600px;height:200px" }],
          ["fluid-width", 1024, { variant: "multi-browse", style: "height:200px" }],
        ] as const) {
          for (const [dirLabel, dir, css] of [
            ["LTR", "ltr", ""],
            ["document RTL", "rtl", ""],
            ["CSS-inherited RTL", "ltr", "direction:rtl"],
          ] as const) {
            pageDirection = dir;
            stageWidth = width;
            stageStyle = css;
            html = renderElement("m-carousel", attrs, rtlChildren);
            const description = `${variantLabel}, ${dirLabel}`;
            for (const motion of ["no-preference", "reduce"] as const) {
              await checkCarouselSlides(`<m-carousel>${rtlChildren}</m-carousel>`, motion, false, 0.5, description);
              console.log(`${engine}/carousel: ${description} slide boxes match across the upgrade (${motion})`);
            }
          }
        }
      } finally {
        pageDirection = "ltr";
        stageWidth = 600;
        stageStyle = "";
        html = original;
      }
    }
    if (mutation === "root") html = html.replace('shadowrootmode="open"', 'data-no-shadow="open"');
    if (mutation === "styles") html = html.replace(/<style>[\s\S]*?<\/style>/g, "");
    const carousel = fixture.element === "carousel";
    // The server cannot know the visitor's motion preference. The carousel's
    // opening keylines use the default setting before the first measurement.
    const options = { viewport: { width: 1024, height: 768 },
      reducedMotion: carousel ? "no-preference" as const : "reduce" as const };
    preupgrade = false;
    const children = RENDERED_CHILDREN[fixture.element] ?? "";
    let roots: boolean[] = [];
    let inert = await browser.newPage({ ...options, javaScriptEnabled: false });
    await inert.goto(server.url.href);
    const firstPaint = await inert.evaluate(() => {
      const root = document.querySelector("#stage > :first-child")!.shadowRoot;
      if (!root) return { root: false, rules: 0, styled: false };
      const style = root.querySelector("style");
      if (!style?.sheet) return { root: true, rules: 0, styled: false };
      const nodes = [root.host, ...Array.from(root.querySelectorAll("*"))];
      const signature = () => nodes.map(node => {
        const css = getComputedStyle(node);
        return [css.display, css.position, css.fontFamily, css.color, css.backgroundColor, css.width, css.height, css.padding, css.borderRadius].join(";");
      }).join("\n");
      const before = signature();
      const rules = style.sheet?.cssRules.length ?? 0;
      style.sheet!.disabled = true;
      const styled = before !== signature();
      style.sheet!.disabled = false;
      // Turning the sheet back on restyles the root from its unstyled values, which starts
      // every transition the root allows. Under reduced motion the host rule lets colours
      // fade, so an extended FAB's label was still fading when WebKit took the
      // "before" screenshot (422 pixels). The probe is this check's own doing: resolve the
      // style again and finish what it started, so the screenshot shows the settled root.
      signature();
      for (const animation of root.getAnimations()) animation.finish();
      return { root: true, rules, styled };
    });
    if (FALLBACK.includes(fixture.element)) {
      assert.deepEqual(firstPaint, { root: false, rules: 0, styled: false }, `${engine}/${fixture.element}: opted-out host must have no declarative root`);
      assert(await inert.evaluate(markup => {
        const expected = document.createElement("template");
        expected.innerHTML = markup;
        return document.querySelector("#stage > :first-child")!.isEqualNode(expected.content.firstElementChild);
      }, fixture.html), `${engine}/${fixture.element}: fallback must contain only the authored host and light DOM`);
      if (!children) {
        await clearOfPointer(inert, fixture.element, "without JavaScript");
        await captureSsrScreenshot(inert, `${directory}/${imageName}-before.png`);
        await inert.close();
        equal++;
        report.push({ element: fixture.element, firstPaint, fallback: true });
        console.log(`${engine}/${fixture.element}: host/light DOM only, no declarative root`);
        continue;
      }
      roots = await inert.evaluate(selector => Array.from(document.querySelectorAll(`#stage > :first-child ${selector}`),
        child => (child.shadowRoot?.querySelector("style")?.sheet?.cssRules.length ?? 0) > 0), children);
      assert(roots.length > 0 && roots.every(Boolean), `${engine}/${fixture.element}: every ${children} must have a styled declarative root without JavaScript`);
      await inert.close();
      preupgrade = true;
      inert = await browser.newPage({ ...options, javaScriptEnabled: false });
      await inert.goto(server.url.href);
    } else {
      assert(firstPaint.root && firstPaint.rules > 0 && firstPaint.styled, `${engine}/${fixture.element}: unstyled no-JS root ${JSON.stringify(firstPaint)}`);
      // Child roots used to be recorded only for an opted-out host. The toolbar
      // has its own root now, and its icon buttons are still measured.
      if (children) {
        roots = await inert.evaluate(selector => Array.from(document.querySelectorAll(`#stage > :first-child ${selector}`),
          child => (child.shadowRoot?.querySelector("style")?.sheet?.cssRules.length ?? 0) > 0), children);
        assert(roots.length > 0 && roots.every(Boolean), `${engine}/${fixture.element}: every ${children} must have a styled declarative root without JavaScript`);
      }
    }
    const anchors = await inert.evaluate(() => CSS.supports("anchor-name", "none"));
    const allowance = allowed.find(e => e.element === fixture.element && e.engines.includes(engine) && (!e.withoutAnchors || !anchors));
    const beforeRegions = allowance ? await regions(inert, allowance.selector) : [];
    if (allowance) assert(beforeRegions.length, `${fixture.element}: exception selector matches no SSR node`);
    await clearOfPointer(inert, fixture.element, "before the upgrade");
    const before = await captureSsrScreenshot(inert, `${directory}/${imageName}-before.png`);
    await inert.close();
    const page = await browser.newPage(options);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    await page.goto(server.url.href);
    const beforeSlides = carousel ? await page.evaluate(() => {
      const host = document.querySelector("m-carousel")!;
      const nodes = Array.from(host.shadowRoot!.querySelectorAll('[part="layer"] > [part="item"]'));
      Object.assign(window, { ssrCarouselSlides: nodes });
      return nodes.map(node => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return { index: node.getAttribute("data-index"), box: [x, y, width, height] };
      });
    }) : [];
    if (carousel) {
      assert.deepEqual(beforeSlides.map(slide => slide.index), ["0", "1", "2"], "Carousel must render its initial slides before upgrade");
      assert(beforeSlides.every(({ box }) => box[2]! > 0 && box[3]! > 0), "All server slides must have a box");
    }
    await page.addScriptTag({ content: observeJS });
    await page.waitForFunction(() => !!window.ssrUpgrade);
    await page.evaluate(({ url, mutation, children }) => window.ssrUpgrade.observe(async () => {
      // The children's roots before the upgrade. A constructor's attachShadow returns a
      // declarative root as the same object, emptied, so comparing them afterwards shows
      // that each host survived and upgraded, not that its root was never rebuilt: the
      // pixel and geometry comparison is what would show a rebuild.
      const parsed = children ? Array.from(document.querySelectorAll(`#stage > :first-child ${children}`), child => child.shadowRoot) : [];
      Object.assign(window, { ssrParsedRoots: parsed });
      await import(url);
      const host = document.querySelector<HTMLElement>("#stage > :first-child")!;
      if (mutation === "layout") host.style.marginTop = "10px";
      if (mutation === "pixels") host.shadowRoot!.querySelector<HTMLElement>("button")!.style.backgroundColor = "red";
    }, children), { url: `${server.url}fixture.js`, mutation, children });
    assert(await page.evaluate(() => {
      const host = document.querySelector("#stage > :first-child") as HTMLElement & { component?: unknown };
      return !!host.shadowRoot && !!host.component;
    }), `${fixture.element}: upgrade must retain the shadow root and construct the component`);
    if (children) assert.deepEqual(await page.evaluate(selector => {
      const parsed = (window as unknown as { ssrParsedRoots: (ShadowRoot | null)[] }).ssrParsedRoots;
      return Array.from(document.querySelectorAll<HTMLElement & { component?: unknown }>(`#stage > :first-child ${selector}`),
        (child, i) => !!child.component && !!parsed[i] && child.shadowRoot === parsed[i]);
    }, children), roots.map(() => true), `${fixture.element}: every ${children} must upgrade in place`);
    if (carousel) {
      const afterSlides = await page.evaluate(() => {
        const { ssrCarouselSlides } = window as unknown as { ssrCarouselSlides: Element[] };
        const root = document.querySelector("m-carousel")!.shadowRoot!;
        const layers = root.querySelectorAll('[part="layer"]');
        if (layers.length !== 1) throw new Error("Duplicate carousel layer after upgrade");
        if (root.querySelector("style[data-mtrl-carousel-preview]")) throw new Error("Carousel preview CSS survived live layout");
        return Array.from(layers[0]!.querySelectorAll(':scope > [part="item"]'), (node, i) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return { index: node.getAttribute("data-index"), box: [x, y, width, height], adopted: node === ssrCarouselSlides[i] };
        });
      });
      assert.deepEqual(afterSlides, beforeSlides.map(slide => ({ ...slide, adopted: true })),
        "Carousel must adopt every server slide in order without changing its box");
    }
    const state = await page.evaluate(() => window.ssrUpgrade.state);
    const tabs = fixture.element === "tabs" ? await page.evaluate(() => {
      const indicator = document.querySelector("m-tabs")!.shadowRoot!.querySelector<HTMLElement>('[part="indicator"]')!;
      return { anchors: CSS.supports("anchor-name", "none"), width: getComputedStyle(indicator).width, transform: indicator.style.transform, inlineWidth: indicator.style.width };
    }) : undefined;
    await clearOfPointer(page, fixture.element, "after the upgrade");
    const after = await captureSsrScreenshot(page, `${directory}/${imageName}-after.png`);
    const afterRegions = allowance ? await regions(page, allowance.selector) : [];
    if (allowance) assert(afterRegions.length, `${fixture.element}: exception selector matches no upgraded node`);
    const pixelDiff = await pixels(page, before, after, [...beforeRegions, ...afterRegions]);
    const changedPixels = pixelDiff.changed;
    const issues = [ ...(changedPixels ? ["pixels"] : []), ...(state.nativeCLS || state.maxGeometryDelta ? ["layout"] : []), ...errors ];
    if (tabs) {
      console.log(`${engine} tabs: ${tabs.anchors ? "CSS anchors" : "measurement fallback"}, indicator width ${tabs.width}`);
      assert(parseFloat(tabs.width) > 0, "Tabs indicator must have a visible width");
      if (!tabs.anchors) assert(parseFloat(tabs.inlineWidth) > 0 && tabs.transform, "Tabs measurement fallback must run");
    }
    const exception = issues.length === 1 && issues[0] === "pixels" && allowance && !pixelDiff.outside &&
      changedPixels <= (allowance.maxPixels ?? Infinity) && pixelDiff.maxDelta <= (allowance.maxDelta ?? 255) ? allowance.reason : undefined;
    if (!issues.length) equal++;
    else if (exception) exceptions++;
    else failures++;
    report.push({ element: fixture.element, variant: fixture.variant, firstPaint, changedPixels, pixelDiff, ...state, tabs, issues, exception });
    console.log(`${engine}/${row}: pixels=${changedPixels}, CLS=${state.nativeSupported ? state.nativeCLS : "unsupported"}, geometry=${state.maxGeometryDelta}, ${exception ? "exception" : issues.length ? "FAIL" : "equal"}`);
    if (carousel) {
      // A client may edit the author declarations before the library loads.
      // Keep the valid wrapper, replace its old content, and discard duplicate
      // or malformed wrappers while rebuilding the measured window.
      await page.reload();
      await page.evaluate(() => {
        const host = document.querySelector("m-carousel")!;
        const layer = host.shadowRoot!.querySelector('[part="layer"]')!;
        const [first, second] = Array.from(layer.children);
        Object.assign(window, { ssrCarouselSlides: [first, second] });
        layer.append(first!.cloneNode(true));
        second!.removeAttribute("data-index");
        host.querySelector("m-carousel-item")!.setAttribute("label", "Updated");
      });
      await page.addScriptTag({ url: `${server.url}fixture.js`, type: "module" });
      await page.waitForFunction(() => {
        const host = document.querySelector("m-carousel");
        return host?.matches(":defined") && host.shadowRoot!.querySelectorAll('[part="layer"] > [part="item"]').length === 3;
      });
      const mismatch = await page.evaluate(() => {
        const { ssrCarouselSlides } = window as unknown as { ssrCarouselSlides: Element[] };
        const root = document.querySelector("m-carousel")!.shadowRoot!;
        const slides = Array.from(root.querySelectorAll('[part="layer"] > [part="item"]'));
        return {
          indices: slides.map(node => node.getAttribute("data-index")),
          adopted: slides[0] === ssrCarouselSlides[0],
          rebuilt: !slides.includes(ssrCarouselSlides[1]!),
          title: slides[0]!.querySelector('[part="title"]')?.textContent,
          label: slides[0]!.getAttribute("aria-label"),
        };
      });
      assert.deepEqual(mismatch, {
        indices: ["0", "1", "2"], adopted: true, rebuilt: true, title: "Updated", label: "Updated, 1 of 3",
      }, "Carousel must reconcile changed declarations and stale previews");
      assert.deepEqual(errors, [], "Carousel mismatch handling must not throw");
    }
    await page.close();
  }
  const summary = { engine, equal, exceptions, failures, scaffoldRows, seconds: (performance.now() - started) / 1000 };
  await Bun.write(`${directory}/report.json`, JSON.stringify({ summary, report }, null, 2));
  console.log(`SSR upgrade ${engine}: ${equal} equal, ${exceptions} exceptions, ${failures} failures, ${scaffoldRows} scaffold rows (${summary.seconds.toFixed(1)}s)`);
  if (!mutation && (!only || only === "scaffold")) {
    assert(scaffoldRows > 0, `${engine}: expected scaffold rows in ${only ? "scaffold" : "unfiltered"} SSR upgrade check, got ${scaffoldRows}`);
  }
  assert.equal(failures, 0, `${directory}/report.json`);
} finally { await browser.close(); server.stop(true); }
