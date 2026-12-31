// Diagnostic only. The capability test runs synchronously, without a real tab.
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { registerStyles } from "../src/elements/styles";
import { renderElement } from "../src/ssr";
import { engines, test } from "./fixtures";

function probe(doc: Document) {
  if (!doc.defaultView?.CSS.supports("anchor-name: --a")) {
    return { place: false, interpolated: false, layouts: 0 };
  }
  const host = doc.createElement("div");
  host.style.cssText = "position:fixed;top:0;left:0;visibility:hidden;pointer-events:none";
  const shadow = host.attachShadow({ mode: "closed" });
  const row = doc.createElement("div");
  row.style.cssText = "position:relative;display:flex;direction:rtl;overflow:auto;scrollbar-width:none;width:100px;height:24px";
  const a = doc.createElement("div");
  const b = doc.createElement("div");
  const indicator = doc.createElement("div");
  a.style.cssText = "flex:none;width:40px;anchor-name:--tabs-probe";
  b.style.cssText = "flex:none;width:80px";
  indicator.style.cssText = "position:absolute;top:0;height:3px;position-anchor:--tabs-probe;" +
    "width:max(24px,calc(anchor-size(width) - 4px));left:calc(anchor(center) - 0.5 * max(24px,anchor-size(width) - 4px));" +
    "transition:left 100s linear -50s,width 100s linear -50s";
  row.append(a, b, indicator);
  shadow.append(row);
  try {
    doc.body.append(host);
    const box = (node: HTMLElement) => {
      const rect = node.getBoundingClientRect();
      return { center: rect.left + rect.width / 2, width: rect.width };
    };
    const first = box(a);
    const second = box(b);
    const initial = box(indicator);
    if (!first.width || !second.width) {
      return { place: null, interpolated: null, layouts: 1, first, second, initial };
    }
    a.style.removeProperty("anchor-name");
    b.style.setProperty("anchor-name", "--tabs-probe");
    const changed = box(indicator);
    const scale = first.width / 40;
    const near = (actual: number, expected: number) => Math.abs(actual - expected) < scale;
    const place = near(initial.center, first.center) && near(initial.width, first.width - 4 * scale);
    const interpolated = near(changed.center, (first.center + second.center) / 2) &&
      near(changed.width, (first.width + second.width) / 2 - 4 * scale);
    return { place, interpolated, layouts: 2, first, second, initial, changed };
  } finally {
    host.remove();
  }
}

type Probe = typeof probe;
const root = resolve(import.meta.dir, "..");
const bundle = async (contents: string, minify = false) => {
  const output = await Bun.build({
    entrypoints: ["tabs-anchor-entry.ts"],
    target: "browser",
    format: minify ? "esm" : "iife",
    minify,
    plugins: [{
      name: "tabs-anchor-probe",
      setup(build) {
        build.onResolve({ filter: /^tabs-anchor-entry/ }, () => ({ path: resolve(root, "tabs-anchor-entry.ts") }));
        build.onLoad({ filter: /tabs-anchor-entry\.ts$/ }, () => ({ contents, loader: "ts" }));
      },
    }],
  });
  if (!output.success) throw new Error(String(output.logs));
  return output.outputs[0]!;
};

let client: string;
let markup: string;
engines("chromium", "firefox", "webkit");
test.use({ plainChromium: true, contextOptions: { viewport: { width: 420, height: 300 } } });

test.beforeAll(async () => {
  const bytes = new Uint8Array(await (await bundle("export " + probe.toString(), true)).arrayBuffer());
  console.log(`probe alone: ${bytes.length} minified, ${Bun.gzipSync(bytes).length} gzip bytes`);
  const sheets = Object.fromEntries(["ripple", "badge", "progress", "button", "tabs"].map(name => [
    name, compileString(`@use "${name === "ripple" ? "utilities" : "components"}/${name}";`, {
      loadPaths: [resolve(root, "src/styles")], logger: Logger.silent,
    }).css,
  ]));
  registerStyles(sheets);
  const tabs = Array.from({ length: 4 }, (_, i) => `<m-tab value="s${i}">Tab ${i}</m-tab>`).join("");
  markup = renderElement("m-tabs", { value: "s3" }, tabs);
  client = await (await bundle(`
    import { defineTabs } from "./src/elements/tabs";
    import { registerStyles } from "./src/elements/styles";
    registerStyles(${JSON.stringify(sheets)});
    defineTabs();
  `)).text();
});

test("anchor placement and interpolation", async ({ page, browserName }) => {
  test.setTimeout(30_000);
  const cdp = browserName === "chromium" ? await page.context().newCDPSession(page) : undefined;
  await cdp?.send("Performance.enable");
  const layouts = async () => (await cdp?.send("Performance.getMetrics"))?.metrics.find(m => m.name === "LayoutCount")?.value;
  for (const variant of ["plain", "reduced", "reset", "zoom", "hidden"]) {
    await page.emulateMedia({ reducedMotion: variant === "reduced" ? "reduce" : "no-preference" });
    await page.setContent("<!doctype html><html><body></body></html>");
    if (variant === "reset") await page.addStyleTag({ content: "* { transition: none !important; box-sizing: border-box }" });
    await page.addScriptTag({ content: `window.probe = ${probe.toString()}; window.cache = new WeakMap();` });
    await page.evaluate(variant => {
      if (variant === "zoom") document.documentElement.style.zoom = "1.5";
      if (variant === "hidden") document.body.style.display = "none";
      void document.body.offsetWidth;
    }, variant);
    for (const run of variant === "hidden" ? ["cold", "warm", "revealed"] : ["cold", "warm"]) {
      if (run === "revealed") await page.evaluate(() => { document.body.style.display = ""; void document.body.offsetWidth; });
      const before = await layouts();
      const reading = await page.evaluate(() => {
        const { probe, cache } = window as unknown as {
          probe: Probe;
          cache: WeakMap<Document, ReturnType<Probe>>;
        };
        const children = document.body.childElementCount;
        const start = performance.now();
        const cached = cache.get(document);
        const result = cached ?? probe(document);
        if (result.place !== null) cache.set(document, result);
        const ms = performance.now() - start;
        return {
          ...result, answer: result.place === null ? "not known" : [result.place, result.interpolated],
          cached: !!cached, remembered: cache.has(document), layouts: cached ? 0 : result.layouts,
          ms, clean: children === document.body.childElementCount,
        };
      });
      const after = await layouts();
      console.log(browserName, variant, run, JSON.stringify({
        ...reading, layoutCount: before !== undefined && after !== undefined ? after - before : undefined,
      }));
    }
  }
  await cdp?.detach();
});

test("served RTL indicator and upgrade", async ({ page, browserName }) => {
  test.setTimeout(30_000);
  const inset = "@supports (anchor-name: --a) { :host(:not(:defined)) .mtrl-tabs--primary .mtrl-tabs__indicator {" +
    "left:auto;right:calc(anchor(center) - 0.5 * max(24px,anchor-size(width) - 4px))} }";
  for (const mode of ["original", "mirrored"]) {
    const served = mode === "mirrored" ? markup.replace("</template>", `<style>${inset}</style></template>`) : markup;
    await page.route("http://127.0.0.1/tabs", route => route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html dir="rtl" data-theme="baseline"><body style="margin:0">${served}</body></html>`,
    }));
    await page.goto("http://127.0.0.1/tabs");
    const read = async (phase: string) => {
      const state = await page.evaluate(() => {
        const host = document.querySelector("m-tabs")!;
        const root = host.shadowRoot!;
        const indicator = root.querySelector(".mtrl-tabs__indicator")!;
        const label = root.querySelector(".mtrl-tab--active .mtrl-button__text")!;
        const scroll = root.querySelector(".mtrl-tabs__scroll")!;
        const center = (node: Element) => {
          const box = node.getBoundingClientRect();
          return box.left + box.width / 2;
        };
        const style = getComputedStyle(indicator);
        return {
          defined: host.matches(":defined"), distance: center(indicator) - center(label),
          scrollLeft: scroll.scrollLeft, overflow: scroll.scrollWidth - scroll.clientWidth,
          left: style.left, right: style.right, transform: style.transform,
        };
      });
      console.log(browserName, mode, phase, JSON.stringify(state));
    };
    // Let the declarative shadow root paint before any client script runs.
    await page.evaluate(() => new Promise<void>(resolve => {
      const timer = setTimeout(resolve, 2000);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      }));
    }));
    await read("served");
    await page.addScriptTag({ content: client });
    await read("upgraded");
    await page.waitForTimeout(900);
    await read("settled");
    await page.unroute("http://127.0.0.1/tabs");
  }
});
