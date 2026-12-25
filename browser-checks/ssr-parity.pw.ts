// browser-checks/ssr-parity.pw.ts
// Build first. Structural parity and its owned exceptions stay in Chromium.
// Converted from scripts/check-ssr-parity.ts.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { settle } from "../scripts/browser-settle";
import { parseHTML } from "linkedom";
import { renderElement } from "../src/ssr/index.ts";
import { elements } from "../dist/elements/index.js";
import { cases } from "../scripts/fixtures/preupgrade-cases";
import exceptions from "../scripts/fixtures/ssr-parity-exceptions.json";
import type { ParityAPI, Snapshot } from "../scripts/fixtures/ssr-parity";
import { engines, test, type BrowserContext } from "./fixtures";

declare global { interface Window { ssrParity: ParityAPI } }
type Difference = { property: string; server: string | null; browser: string | null };
type Exception = Difference & { element: string; phase: string; issue: string };
const allowed = exceptions as Exception[];
const ICON = "<svg viewBox='0 0 24 24'><path d='M4 4h16v16H4z'/></svg>";

const compare = (a: Snapshot, b: Snapshot): Difference[] => [...new Set([...Object.keys(a), ...Object.keys(b)])]
  .filter(key => a[key] !== b[key]).map(property => ({ property, server: a[property] ?? null, browser: b[property] ?? null }));

engines("chromium");

let fixtures: Array<{ element: string; variant: string; html: string }>;
let html = "";
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  await import("../scripts/fixtures/ssr-css");
  const defaults = cases.filter(c => c.variant === "default");
  assert.equal(defaults.length, 41); // every registered element
  assert.deepEqual(defaults.map(c => c.element).sort(), Object.values(elements).map(e => e.spec.name).sort());
  fixtures = [
    ...defaults,
    { element: "text-field", variant: "multiline value", html: '<m-text-field label="Name" type="multiline" value="Ada"></m-text-field>' },
    // The toolbar's shadow root holds the overflow button, which the
    // factory's roving sync reaches at creation on both sides.
    { element: "toolbar", variant: "overflow", html: `<m-toolbar aria-label="Actions"><m-icon-button icon="${ICON}" aria-label="Archive"></m-icon-button><m-icon-button icon="${ICON}" aria-label="Delete"></m-icon-button><m-menu slot="overflow"><m-menu-item value="copy">Copy</m-menu-item><m-menu-item value="paste">Paste</m-menu-item></m-menu></m-toolbar>` },
  ];
  assert.equal(fixtures.length, 43);
  const bundle = await Bun.build({ entrypoints: ["scripts/fixtures/ssr-parity.ts"], target: "browser" });
  assert(bundle.success, String(bundle.logs));
  const js = await bundle.outputs[0].text();
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/fixture.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
    return new Response(`<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"><style>body{width:600px;margin:0}</style></head><body>${html}</body></html>`, { headers: { "Content-Type": "text/html" } });
  } });
});

test.afterAll(() => {
  server?.stop(true);
});

test("SSR structural parity", async ({ launch, browserName: engine }) => {
  assert.equal(engine, "chromium", "Structural parity is Chromium-only; use ssr:check for three-engine upgrade/paint coverage");
  const browser = await launch() as BrowserContext;
  const report: Array<{ element: string; equal: number; exceptions: number; failures: Array<Difference & { phase: string }> }> = [];
  const observed = new Set<number>();
  const optedOut = new Set<string>();
  try {
    for (const fixture of fixtures) {
      const source = parseHTML(`<html><body>${fixture.html}</body></html>`).document.body.firstElementChild!;
      const attrs = Object.fromEntries(Array.from(source.attributes, a => [a.name, a.value]));
      const authoredIds = [source, ...Array.from(source.querySelectorAll("[id]"))].map(n => n.id).filter(Boolean);
      html = renderElement(`m-${fixture.element}`, attrs, source.innerHTML);
      const measureCarousel = fixture.element === "carousel";
      const page = await browser.browser()!.newPage({ viewport: { width: 1024, height: 768 },
        reducedMotion: measureCarousel ? "no-preference" : "reduce" });
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
      await page.goto(server.url.href);
      // Parser-created shadow root before any library script is loaded.
      const fallback = optedOut.has(fixture.element);
      assert.equal(await page.evaluate(() => !!document.body.firstElementChild?.shadowRoot), !fallback, `${fixture.element}: declarative root policy`);
      if (fallback) {
        const preserved = await page.evaluate(markup => {
          const expected = document.createElement("template");
          expected.innerHTML = markup;
          return document.body.firstElementChild!.cloneNode(true).isEqualNode(expected.content.firstElementChild);
        }, fixture.html);
        assert(preserved, `${fixture.element}: fallback must contain only the authored host and light DOM`);
      }
      await page.addScriptTag({ url: `${server.url}fixture.js`, type: "module" });
      await page.waitForFunction(() => !!window.ssrParity);
      const ssr = await page.evaluate(ids => window.ssrParity.snapshot(document.body.firstElementChild!, ids), authoredIds);
      if (fixture.element === "tabs" || fixture.element === "list" || fixture.element === "button") {
        const negatives = await page.evaluate(({ element, ids }) => {
          const host = document.body.firstElementChild!;
          const shadow = host.shadowRoot!;
          const marker = "data-mtrl-focus-key";
          const subject = shadow.querySelector(element === "tabs" ? 'button[role="tab"]'
            : element === "list" ? ".mtrl-list__action" : "button")!;
          const probe = (node: Element, value: string) => {
            const before = node.getAttribute(marker);
            node.setAttribute(marker, value);
            const seen = Object.entries(window.ssrParity.snapshot(host, ids)).some(([path, found]) => path.endsWith(`/@${marker}`) && found === value);
            if (before === null) node.removeAttribute(marker);
            else node.setAttribute(marker, before);
            return seen;
          };
          if (element === "button") {
            // A matching tab shape and key still belong to the wrong owner.
            const wrapper = document.createElement("div");
            wrapper.className = "mtrl-tabs";
            const tab = document.createElement("button");
            tab.className = "mtrl-tab";
            tab.setAttribute("role", "tab");
            tab.setAttribute("data-value", "planted");
            const declaration = document.createElement("m-tab");
            declaration.setAttribute("value", "planted");
            wrapper.append(tab);
            shadow.append(wrapper);
            host.append(declaration);
            const visible = probe(tab, "planted");
            wrapper.remove();
            declaration.remove();
            return [visible, probe(subject, "unexpected-focus-part")];
          }
          const otherPart = subject.parentElement!;
          return [probe(subject, "unexpected-focus-value"), probe(otherPart, "unexpected-focus-part")];
        }, { element: fixture.element, ids: authoredIds });
        assert.deepEqual(negatives, [true, true], `${fixture.element}: an unrelated marker remains in the snapshot`);
      }
      const upgrade = await page.evaluate(async ({ ids, measureCarousel }) => {
        window.ssrParity.upgrade();
        // Compare both carousels after the first ResizeObserver layout. A
        // parser-upgraded carousel already has its preview in the meantime.
        if (measureCarousel) for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
        return window.ssrParity.snapshot(document.body.firstElementChild!, ids);
      }, { ids: authoredIds, measureCarousel });
      if (fixture.element === "tabs" || fixture.element === "list") {
        const unexpected = await page.evaluate(({ element, ids }) => {
          const host = document.body.firstElementChild!;
          const control = host.shadowRoot!.querySelector(element === "tabs" ? 'button[role="tab"]' : ".mtrl-list__action")!;
          const key = element === "tabs" ? control.getAttribute("data-value") : control.parentElement!.getAttribute("data-id");
          const marker = "data-mtrl-focus-key";
          control.setAttribute(marker, key!);
          const snapshot = window.ssrParity.snapshot(host, ids);
          control.removeAttribute(marker);
          return Object.entries(snapshot).some(([name, value]) => name.endsWith(`/@${marker}`) && value === key);
        }, { element: fixture.element, ids: authoredIds });
        assert(unexpected, `${fixture.element}: the marker must stay visible after definition`);
      }
      if (!fallback) assert.equal(Object.keys(upgrade).filter(k => k.endsWith("/shadow/css")).length, Object.keys(ssr).filter(k => k.endsWith("/shadow/css")).length, "Upgrade lost roots");
      html = "";
      await page.goto(server.url.href);
      await page.addScriptTag({ url: `${server.url}fixture.js`, type: "module" });
      await page.waitForFunction(() => !!window.ssrParity);
      const immediate = await page.evaluate(async ({ markup, ids, measureCarousel }) => {
        const host = window.ssrParity.mount(markup);
        if (measureCarousel) for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
        return window.ssrParity.snapshot(host, ids);
      }, { markup: fixture.html, ids: authoredIds, measureCarousel });
      assert.deepEqual(compare(upgrade, immediate), [], `${fixture.element}: upgrade differs from fresh construction`);
      const order = await page.evaluate(() => window.ssrParity.styleOrder(document.querySelector("main")!.firstElementChild!));
      const linked = renderElement(`m-${fixture.element}`, {}, "", { styles: "link", cssBase: "/css" });
      const urls = [...linked.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
      assert.deepEqual(urls, fallback ? [] : order.names.map(name => `/css/${name.replace("host:", "hosts/")}.css`), `${fixture.element}: link adoption order`);
      assert.deepEqual(order.sources, order.adopted, `${fixture.element}: inline source/adoption order`);
      if (!fallback) assert.equal(ssr["host/shadow/css"], order.expected, `${fixture.element}: inline sheet is the pruned join`);
      await page.evaluate(async () => { for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame); });
      await settle(page);
      const settled = await page.evaluate(ids => window.ssrParity.snapshot(document.querySelector("main")!.firstElementChild!, ids), authoredIds);
      const row = { element: fixture.element, equal: 0, exceptions: 0, failures: [] as Array<Difference & { phase: string }> };
      for (const [phase, actual] of (fallback ? [] : [["immediate", immediate], ["settled", settled]]) as Array<[string, Snapshot]>) {
        const differences = compare(ssr, actual);
        row.equal += new Set([...Object.keys(ssr), ...Object.keys(actual)]).size - differences.length;
        for (const diff of differences) {
          const match = allowed.findIndex(e => e.element === fixture.element && e.phase === phase && e.property === diff.property && e.server === diff.server && e.browser === diff.browser);
          if (match >= 0) { observed.add(match); row.exceptions++; }
          else row.failures.push({ phase, ...diff });
        }
      }
      assert.deepEqual(errors, [], `${fixture.element}: browser errors`);
      report.push(row);
      console.log(`${fixture.element}${fallback ? " (host/light DOM only)" : ""}: ${row.equal} equal, ${row.exceptions} exceptions, ${row.failures.length} failures`);
      await page.close();
    }
    await mkdir("analysis", { recursive: true });
    await Bun.write(`analysis/ssr-parity-${engine}.json`, JSON.stringify(report, null, 2));
    console.log(`SSR parity chromium: ${report.reduce((n, row) => n + row.equal, 0)} equal, ${report.reduce((n, row) => n + row.exceptions, 0)} exceptions, ${report.reduce((n, row) => n + row.failures.length, 0)} failures`);
    assert.equal(allowed.length - observed.size, 0, "Resolved exceptions must be removed");
    assert.equal(report.reduce((n, row) => n + row.failures.length, 0), 0, `Unexpected differences: analysis/ssr-parity-${engine}.json`);
  } finally {
    await browser.close();
  }
});
