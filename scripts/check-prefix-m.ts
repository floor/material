// scripts/check-prefix-m.ts
//
// Parity and equivalence check for the opt-in `m-` prefix build (#1950):
//   1. Proves `rewriteStylePrefix(defaultSheet, "m")` equals the Sass-compiled
//      `$prefix: "m"` sheet byte-for-byte for every element sheet (including
//      ripple and scaffold), preserves `url(...)`, quoted `content` strings,
//      and `data-mtrl-*`, and measures median first-use rewrite cost (ms).
//   2. Verifies SSR `renderElement` of an open `<m-fab-menu>` (`auto`, `menu`,
//      `list`) emits `m-` classes and `m-` selectors with zero `mtrl-` leaks.
//   3. Renders factories, custom elements (including `<m-scaffold>`), and
//      shadow sheets in Chromium and WebKit under both default `mtrl-` and
//      opt-in `m-` (`material/styles/m` + `material/elements/styles-m`),
//      asserting zero `mtrl-*` classes and matching geometry/styles.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { webkit, type Browser, type BrowserContext, type Page } from "playwright";
import * as sass from "sass";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";
import { componentStyles, standaloneThemes } from "./style-manifest";
import { rewriteStylePrefix } from "../src/elements/styles";
import { DEFAULT_CLASS_PREFIX } from "../src/core/config";

const root = resolve(import.meta.dir, "..");
const sassOpts: sass.StringOptions<"sync"> = {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
};

// ---------------------------------------------------------------------------
// 1. Byte-for-byte equivalence: rewriteStylePrefix(default, "m") === Sass(m)
//    for every element sheet (ripple + every componentStyles entry, incl. scaffold)
// ---------------------------------------------------------------------------
const sheetEntries: Array<{ name: string; source: string }> = [
  { name: "ripple", source: "utilities/ripple" },
  ...Object.entries(componentStyles).map(([name, entry]) => ({ name, source: entry.source })),
];

const compiledPairs = sheetEntries.map(({ name, source }) => {
  const defCss = sass.compileString(`@use "${source}";`, sassOpts).css;
  const mCss = sass.compileString(`@use "abstract/base" with ($prefix: "m");\n@use "${source}";`, sassOpts).css;
  return { name, defCss, mCss };
});

for (const { name, defCss, mCss } of compiledPairs) {
  assert.strictEqual(rewriteStylePrefix(defCss, DEFAULT_CLASS_PREFIX), defCss, `${name}: default path must return input untouched`);
  const actual = rewriteStylePrefix(defCss, "m");
  assert.equal(actual, mCss, `${name}: runtime-rewritten m- sheet differs from Sass-compiled m- sheet`);
}

// Synthetic edge cases: url(), quoted content strings, and data-mtrl-* must be kept untouched.
const synthetic =
  `.mtrl-btn[data-mtrl-ssr][data-mtrl-dir="rtl"]{background:url(mtrl-bg.png);content:"mtrl-label";--mtrl-color:var(--mtrl-sys-color-primary)}`;
const expectedSynthetic =
  `.m-btn[data-mtrl-ssr][data-mtrl-dir="rtl"]{background:url(mtrl-bg.png);content:"mtrl-label";--m-color:var(--m-sys-color-primary)}`;
assert.equal(rewriteStylePrefix(synthetic, "m"), expectedSynthetic, "rewriteStylePrefix must preserve url(), quoted strings, and data-mtrl-*");

// CSS comments may hold apostrophes; the comment is skipped before quote handling.
const commented =
  `/* role's .mtrl-button */ .mtrl-card{--mtrl-color:var(--mtrl-sys-color-primary);content:"mtrl-keep"}/* 'quote */`;
const expectedCommented =
  `/* role's .mtrl-button */ .m-card{--m-color:var(--m-sys-color-primary);content:"mtrl-keep"}/* 'quote */`;
assert.equal(rewriteStylePrefix(commented, "m"), expectedCommented, "rewriteStylePrefix must skip CSS comments containing apostrophes");
assert.equal(rewriteStylePrefix(commented, DEFAULT_CLASS_PREFIX), commented, "default prefix must return commented CSS untouched");

// Public gateway forwards $prefix to each standalone theme; output has --m-* only.
for (const theme of standaloneThemes) {
  const themeCss = sass.compileString(`@use "config" with ($prefix: "m");\n@use "themes/${theme}";`, sassOpts).css;
  assert(themeCss.includes("--m-sys-color-"), `${theme}: compiled under $prefix: m but has no --m-* tokens`);
  assert(!themeCss.includes("--mtrl-"), `${theme}: compiled under $prefix: m still emits --mtrl-*`);
}
console.log(`Sass m- themes: ${standaloneThemes.length}/${standaloneThemes.length} standalone themes compile under --m-* only via the public config gateway`);

// Measure median first-use rewrite cost across 7 runs (per sheet and total).
const RUNS = 7;
const perSheetRuns = new Map<string, number[]>(compiledPairs.map(({ name }) => [name, []]));
const totalRuns: number[] = [];
for (let r = 0; r < RUNS; r++) {
  let sum = 0;
  for (const { name, defCss } of compiledPairs) {
    const t0 = performance.now();
    rewriteStylePrefix(defCss, "m");
    const dt = performance.now() - t0;
    perSheetRuns.get(name)!.push(dt);
    sum += dt;
  }
  totalRuns.push(sum);
}
const median = (arr: number[]): number => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};
const totalMedianMs = median(totalRuns);
const sheetMedians = compiledPairs.map(({ name }) => ({ name, ms: median(perSheetRuns.get(name)!) }));
const slowest = [...sheetMedians].sort((a, b) => b.ms - a.ms)[0]!;
const medianSheetMs = median(sheetMedians.map((s) => s.ms));
console.log(
  `rewriteStylePrefix equivalence: ${compiledPairs.length}/${compiledPairs.length} element sheets byte-identical to Sass m- build ` +
  `(median total ${totalMedianMs.toFixed(2)} ms, median sheet ${medianSheetMs.toFixed(3)} ms, slowest ${slowest.name} ${slowest.ms.toFixed(3)} ms)`,
);

// ---------------------------------------------------------------------------
// 2. SSR open <m-fab-menu> in all three presentations under setPrefix("m")
// ---------------------------------------------------------------------------
{
  const ssrScript = `
    import { setPrefix } from ${JSON.stringify(resolve(root, "dist/core/config.js"))};
    import ${JSON.stringify(resolve(root, "dist/elements/styles.js"))};
    import { renderElement } from ${JSON.stringify(resolve(root, "dist/ssr/index.js"))};
    import { preupgradeStyles } from ${JSON.stringify(resolve(root, "dist/elements/preupgrade.js"))};
    setPrefix("m");
    let linkRefused = false;
    try {
      renderElement("m-button", {}, "", { styles: "link", cssBase: "/css" });
    } catch (error) {
      linkRefused = error instanceof TypeError && String(error.message).includes('styles: "link"');
    }
    if (!linkRefused) {
      console.error("FAIL: SSR styles:link must refuse a non-default class prefix");
      process.exit(1);
    }
    const preupgrade = preupgradeStyles();
    if (preupgrade.includes("--mtrl-") || !preupgrade.includes("--m-")) {
      console.error("FAIL: preupgradeStyles did not follow PREFIX=m");
      process.exit(1);
    }
    const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
    const items = '<m-fab-menu-item value="a" label="Alpha"></m-fab-menu-item><m-fab-menu-item value="b" label="Beta"></m-fab-menu-item>';
    for (const presentation of ["auto", "menu", "list"]) {
      const html = renderElement("m-fab-menu", { open: "", icon, presentation }, items);
      const scrubbed = html.replace(/data-mtrl-[a-z0-9-]*/g, "");
      if (scrubbed.includes("mtrl-")) {
        console.error("FAIL: SSR fab-menu (" + presentation + ") emitted mtrl- after setPrefix(m)");
        process.exit(1);
      }
      if (!html.includes("m-fab-menu")) {
        console.error("FAIL: SSR fab-menu (" + presentation + ") missing m-fab-menu");
        process.exit(1);
      }
    }
    for (const [name, attrs] of [
      ["linear", { value: 40 }],
      ["linear indeterminate", { indeterminate: true }],
      ["linear wavy", { value: 40, shape: "wavy" }],
      ["circular", { variant: "circular", value: 40 }],
      ["circular indeterminate", { variant: "circular", indeterminate: true }],
    ]) {
      const html = renderElement("m-progress", attrs, "");
      if (html.includes("--mtrl-")) {
        console.error("FAIL: SSR progress (" + name + ") emitted --mtrl- after setPrefix(m): " + html.slice(0, 400));
        process.exit(1);
      }
      if (!html.includes("--m-")) {
        console.error("FAIL: SSR progress (" + name + ") emitted no --m- token under setPrefix(m)");
        process.exit(1);
      }
    }
    console.log("SSR fab-menu (auto, menu, list) and progress (linear, circular, wavy, indeterminate): 0 mtrl- leaks under setPrefix(m); styles:link refused under m-; preupgradeStyles follows PREFIX=m");
  `;
  const ssrRes = Bun.spawnSync(["bun", "-e", ssrScript], { stdout: "pipe", stderr: "pipe" });
  assert.equal(ssrRes.exitCode, 0, ssrRes.stderr.toString() || ssrRes.stdout.toString());
  process.stdout.write(ssrRes.stdout.toString());
}

// ---------------------------------------------------------------------------
// 3. Chromium + WebKit browser parity (factories, elements, scaffold)
// ---------------------------------------------------------------------------
const defaultCss = readFileSync(resolve(root, "dist/styles.css"), "utf8");
const mCss = sass.compile(resolve(root, "src/styles/m.scss"), sassOpts).css;
assert(mCss.includes("--m-sys-color-") && !mCss.includes("--mtrl-"), "material/styles/m must emit --m-* tokens only");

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
  export { defineScaffold } from ${JSON.stringify(resolve(root, "dist/components/scaffold/element.js"))};
  import ${JSON.stringify(resolve(root, "dist/elements/css/index.js"))};
  import ${JSON.stringify(resolve(root, "dist/elements/css/scaffold.js"))};
`);

const mJs = await bundle(`
  import ${JSON.stringify(resolve(root, "dist/elements/styles-m.js"))};
  import ${JSON.stringify(resolve(root, "dist/elements/css/scaffold.js"))};
  export { createButton, createTextField, createSwitch, createCheckbox, createCard } from ${JSON.stringify(resolve(root, "dist/components/index.js"))};
  export { defineButton, defineTextField, defineSwitch, defineCheckbox, defineCard } from ${JSON.stringify(resolve(root, "dist/elements/index.js"))};
  export { defineScaffold } from ${JSON.stringify(resolve(root, "dist/components/scaffold/element.js"))};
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
  mod.defineScaffold();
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
  const elScaffold = document.createElement("m-scaffold");
  elScaffold.style.height = "120px";
  stage.append(elBtn, elTf, elScaffold);
  window._samples = [
    btn.element,
    tf.element.querySelector("input"),
    sw.element,
    cb.element,
    card.element,
    elBtn.shadowRoot.querySelector("button"),
    elTf.shadowRoot.querySelector("input"),
  ];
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
  fontSize: string;
}

interface PageReport {
  mtrlClasses: string[];
  mClasses: string[];
  samples: Sample[];
}

const measurePage = async (page: Page, path: string): Promise<PageReport> => {
  await page.goto(`${server.url.origin}${path}`, { waitUntil: "load" });
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
  await settle(page);
  return page.evaluate(() => {
    const mtrlClasses: string[] = [];
    const mClasses: string[] = [];
    const walk = (rootNode: ParentNode): void => {
      for (const el of rootNode.querySelectorAll("*")) {
        for (const cls of el.classList) {
          if (cls.startsWith("mtrl-")) mtrlClasses.push(cls);
          else if (cls.startsWith("m-")) mClasses.push(cls);
        }
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document.getElementById("stage")!);
    const samples = ((window as unknown as { _samples: HTMLElement[] })._samples).map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        width: Math.round(r.width * 10) / 10,
        height: Math.round(r.height * 10) / 10,
        bg: cs.backgroundColor,
        color: cs.color,
        radius: cs.borderTopLeftRadius,
        fontSize: cs.fontSize,
      };
    });
    return { mtrlClasses, mClasses, samples };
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
    assert(m.mClasses.length > 0, `${engine}: m- build emitted no m-* classes`);
    assert(m.mClasses.includes("m-scaffold"), `${engine}: <m-scaffold> did not emit m-scaffold class`);
    assert.equal(m.mClasses.length, def.mtrlClasses.length, `${engine}: class count mismatch (${m.mClasses.length} m-* vs ${def.mtrlClasses.length} mtrl-*)`);
    for (let i = 0; i < def.samples.length; i++) {
      const a = def.samples[i]!;
      const b = m.samples[i]!;
      assert(Math.abs(a.width - b.width) <= 0.5, `${engine} sample[${i}] width ${b.width} vs ${a.width}`);
      assert(Math.abs(a.height - b.height) <= 0.5, `${engine} sample[${i}] height ${b.height} vs ${a.height}`);
      assert.equal(b.bg, a.bg, `${engine} sample[${i}] bg ${b.bg} vs ${a.bg}`);
      assert.equal(b.color, a.color, `${engine} sample[${i}] color ${b.color} vs ${a.color}`);
      assert.equal(b.radius, a.radius, `${engine} sample[${i}] radius ${b.radius} vs ${a.radius}`);
      assert.equal(b.fontSize, a.fontSize, `${engine} sample[${i}] fontSize ${b.fontSize} vs ${a.fontSize}`);
    }
    console.log(`${engine}: m- prefix parity passed (${m.mClasses.length} m-* classes incl. m-scaffold, 0 mtrl-* classes, ${m.samples.length}/${def.samples.length} samples match default build)`);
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
