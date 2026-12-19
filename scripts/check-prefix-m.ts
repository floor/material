// scripts/check-prefix-m.ts
//
// Browser parity check for the opt-in `m-` prefix build (#1950):
// Renders representative factories and custom elements (button, text-field,
// switch, checkbox, card) in Chromium and WebKit with the default `mtrl-`
// build and with the opt-in `m-` build (`setPrefix("m")`, `dist/styles-m.css`,
// `dist/elements/styles-m.js`). Verifies:
//   1. The `m-` build emits `.m-*` classes and zero `.mtrl-*` classes in both
//      light DOM and shadow roots.
//   2. Computed geometry and visual styles match the default `mtrl-` build.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { webkit, type Browser, type BrowserContext, type Page } from "playwright";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";

const root = resolve(import.meta.dir, "..");
const defaultCss = readFileSync(resolve(root, "dist/styles.css"), "utf8");
const mCss = readFileSync(resolve(root, "dist/styles-m.css"), "utf8");

const bundle = async (code: string): Promise<string> => {
  const built = await Bun.build({
    entrypoints: [resolve(root, "dist/index.js")],
    target: "browser",
    format: "esm",
    plugins: [{
      name: "entry",
      setup(build) {
        build.onLoad({ filter: /dist\/index\.js$/ }, () => ({ contents: code, loader: "js" }));
      },
    }],
  });
  assert(built.success, String(built.logs));
  return built.outputs[0]!.text();
};

const defaultJs = await bundle(`
  export { createButton, createTextField, createSwitch, createCheckbox, createCard } from ${JSON.stringify(resolve(root, "dist/components/index.js"))};
  export { defineButton, defineTextField, defineSwitch, defineCheckbox, defineCard } from ${JSON.stringify(resolve(root, "dist/elements/index.js"))};
  import ${JSON.stringify(resolve(root, "dist/elements/css/index.js"))};
`);

const mJs = await bundle(`
  import ${JSON.stringify(resolve(root, "dist/elements/styles-m.js"))};
  export { setPrefix, getPrefix } from ${JSON.stringify(resolve(root, "dist/core/config.js"))};
  export { createButton, createTextField, createSwitch, createCheckbox, createCard } from ${JSON.stringify(resolve(root, "dist/components/index.js"))};
  export { defineButton, defineTextField, defineSwitch, defineCheckbox, defineCard } from ${JSON.stringify(resolve(root, "dist/elements/index.js"))};
`);

const htmlFor = (mode: "default" | "m"): string => `<!doctype html>
<html data-theme="baseline"><head><meta charset="utf-8"><style>${mode === "m" ? mCss : defaultCss}
  body { margin: 0; padding: 24px; }
  #stage { display: flex; flex-direction: column; gap: 16px; width: 320px; }
</style></head><body><div id="stage"></div><script type="module">
  const mod = await import("/${mode}.js");
  mod.defineButton();
  mod.defineTextField();
  mod.defineSwitch();
  mod.defineCheckbox();
  mod.defineCard();
  const stage = document.getElementById("stage");
  const btn = mod.createButton({ text: "Save", variant: "filled" });
  const tf = mod.createTextField({ label: "Name", value: "Ada" });
  const sw = mod.createSwitch({ label: "Alerts", checked: true });
  const cb = mod.createCheckbox({ label: "Accept", checked: true });
  const card = mod.createCard({ variant: "outlined" });
  stage.append(btn.element, tf.element, sw.element, cb.element, card.element);
  const elBtn = document.createElement("m-button");
  elBtn.textContent = "Save";
  elBtn.setAttribute("variant", "filled");
  const elTf = document.createElement("m-text-field");
  elTf.setAttribute("label", "Name");
  elTf.setAttribute("value", "Ada");
  stage.append(elBtn, elTf);
  window._nodes = { btn: btn.element, tf: tf.element, sw: sw.element, cb: cb.element, card: card.element, elBtn, elTf };
  window.ready = true;
</script></body></html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/default.js") return new Response(defaultJs, { headers: { "Content-Type": "text/javascript" } });
    if (pathname === "/m.js") return new Response(mJs, { headers: { "Content-Type": "text/javascript" } });
    if (pathname === "/default") return new Response(htmlFor("default"), { headers: { "Content-Type": "text/html" } });
    if (pathname === "/m") return new Response(htmlFor("m"), { headers: { "Content-Type": "text/html" } });
    return new Response(null, { status: 404 });
  },
});

interface Sample {
  width: number;
  height: number;
  bg: string;
  color: string;
  radius: string;
}

interface PageMeasure {
  mtrlClasses: string[];
  mClasses: number;
  samples: Record<string, Sample>;
}

const measurePage = async (page: Page, path: string): Promise<PageMeasure> => {
  await page.goto(`${server.url.origin}${path}`, { waitUntil: "load" });
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
  await settle(page);
  return page.evaluate(() => {
    const mtrlClasses: string[] = [];
    let mClasses = 0;
    const scan = (rootNode: ParentNode) => {
      for (const el of rootNode.querySelectorAll("*")) {
        for (const cls of el.classList) {
          if (cls.startsWith("mtrl-")) mtrlClasses.push(cls);
          if (cls.startsWith("m-")) mClasses++;
        }
        if (el.shadowRoot) scan(el.shadowRoot);
      }
    };
    scan(document.getElementById("stage")!);

    const snap = (el: Element): Sample => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        width: Math.round(r.width * 10) / 10,
        height: Math.round(r.height * 10) / 10,
        bg: cs.backgroundColor,
        color: cs.color,
        radius: cs.borderRadius,
      };
    };

    const n = (window as unknown as { _nodes: Record<string, HTMLElement> })._nodes;
    return {
      mtrlClasses,
      mClasses,
      samples: {
        btn: snap(n.btn!),
        tfInput: snap(n.tf!.querySelector("input")!),
        sw: snap(n.sw!),
        cb: snap(n.cb!),
        card: snap(n.card!),
        elBtn: snap(n.elBtn!.shadowRoot!.querySelector("button")!),
        elTfInput: snap(n.elTf!.shadowRoot!.querySelector("input")!),
      },
    };
  });
};

const runEngine = async (engine: "chromium" | "webkit", host: Browser | BrowserContext): Promise<void> => {
  const ownsContext = "newContext" in host;
  const context = ownsContext ? await host.newContext({ viewport: { width: 800, height: 800 } }) : host;
  const page = await context.newPage();
  try {
    const def = await measurePage(page, "/default");
    const m = await measurePage(page, "/m");
    assert.deepEqual(m.mtrlClasses, [], `${engine}: m- build still emitted mtrl-* classes: ${m.mtrlClasses.slice(0, 10).join(", ")}`);
    assert(m.mClasses > 10, `${engine}: m- build emitted too few m-* classes (${m.mClasses})`);
    for (const [key, defSample] of Object.entries(def.samples)) {
      assert.deepEqual(m.samples[key], defSample, `${engine} ${key}: m- build differs from default build`);
    }
    console.log(`${engine}: m- prefix parity passed (${m.mClasses} m-* classes, 0 mtrl-* classes, 7/7 samples match default build)`);
  } finally {
    await page.close();
    if (ownsContext) await context.close();
  }
};

const chromium = await launchChromium({ viewport: { width: 800, height: 800 } });
const wk = await webkit.launch({ headless: true });
try {
  await runEngine("chromium", chromium);
  await runEngine("webkit", wk);
} finally {
  await Promise.all([chromium.close(), wk.close()]);
  server.stop(true);
}
console.log("prefix-m:check passed (chromium + webkit)");
