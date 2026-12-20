#!/usr/bin/env bun
// scripts/check-carousel-ssr-preview.ts
// The server preview must paint what the upgraded element paints: under
// prefers-reduced-motion: reduce (#1615), and for fluid contained carousels
// at any host width, with no authored width, in Chromium, Firefox and WebKit.
//
// For each layout (multi-browse and hero at 682x240, LTR and RTL) the check
// server-renders <m-carousel>, loads the markup in Chromium and WebKit with
// reduced motion forced, measures every slide's item box and image rect,
// then upgrades the element with the client bundle and measures again.
// Every per-item delta (box x/width, image x/width) must stay within 1 px.
// Fluid rows server-render multi-browse, hero and hero-center into hosts of
// 360, 600, 700, 880 and 1200 px with no authored width, then compare each
// painted item box at first paint and after upgrade in Chromium, Firefox and
// WebKit. Each variant also starts at 360 px, resizes its host to 880 px
// before upgrade, and must match the upgraded boxes at the resized width.
//
//   bun run scripts/check-carousel-ssr-preview.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { firefox, webkit, type Browser, type BrowserContext, type Page } from "playwright";
import { compileString, Logger } from "sass";
import { launchChromium } from "./browser-profile";
import { renderElement } from "../src/ssr/index";
import "./fixtures/ssr-css";
import { componentStyles, resolveStyleDependencies } from "./style-manifest";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;
const css = [compile("themes/baseline"), compile("base/reset"), compile("components/carousel")].join("\n");
// The client bundle cannot import sass, so compile the full registry here and inline it.
const allCss = Object.fromEntries(
  [["ripple", "utilities/ripple"], ...resolveStyleDependencies(Object.keys(componentStyles)).map((name) => [name, componentStyles[name].source])]
    .map(([name, source]) => [name, compile(source)]),
);

const entry = "carousel-ssr-preview-entry.ts";
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "carousel-ssr-preview-fixture",
    setup(build) {
      build.onResolve({ filter: /^carousel-ssr-preview-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
      build.onLoad({ filter: /carousel-ssr-preview-entry\.ts$/ }, () => ({
        contents: `
          import { defineCarousel } from "./src/elements/carousel";
          import { registerStyles } from "./src/elements/styles";
          registerStyles(${JSON.stringify(allCss)});
          defineCarousel();
        `,
        loader: "ts",
      }));
    },
  }],
});
assert.ok(bundle.success, String(bundle.logs));
const client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");

const colors = ["#1976d2", "#388e3c", "#f57c00", "#7b1fa2", "#c2185b", "#00796b"];
const svgImage = (index: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">` +
  `<rect width="640" height="480" fill="${colors[index % colors.length]}"/>` +
  `<circle cx="320" cy="240" r="140" fill="#ffffff" fill-opacity="0.3"/>` +
  `<text x="320" y="255" text-anchor="middle" font-size="64" fill="#fff">${index + 1}</text></svg>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    const match = /^\/img\/(\d+)\.svg$/.exec(new URL(req.url).pathname);
    if (match) {
      return new Response(svgImage(Number(match[1])), {
        headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    return new Response("not found", { status: 404 });
  },
});
const baseUrl = `http://localhost:${server.port}/`;

interface Spec {
  name: string;
  variant: "multi-browse" | "hero" | "full-screen";
  /** "ltr" | "attr-rtl" (dir attribute) | "css-rtl" (direction: rtl inherited from a stylesheet) */
  dirMode: "ltr" | "attr-rtl" | "css-rtl";
  hostStyle: string;
  vertical: boolean;
}
const SPECS: readonly Spec[] = [
  { name: "multi-browse", variant: "multi-browse", dirMode: "ltr", hostStyle: "width:682px;height:240px;margin:16px", vertical: false },
  { name: "multi-browse-rtl", variant: "multi-browse", dirMode: "attr-rtl", hostStyle: "width:682px;height:240px;margin:16px", vertical: false },
  { name: "multi-browse-css-rtl", variant: "multi-browse", dirMode: "css-rtl", hostStyle: "width:682px;height:240px;margin:16px", vertical: false },
  { name: "hero", variant: "hero", dirMode: "ltr", hostStyle: "width:682px;height:240px;margin:16px", vertical: false },
  { name: "hero-rtl", variant: "hero", dirMode: "attr-rtl", hostStyle: "width:682px;height:240px;margin:16px", vertical: false },
  { name: "hero-css-rtl", variant: "hero", dirMode: "css-rtl", hostStyle: "width:682px;height:240px;margin:16px", vertical: false },
  { name: "full-screen", variant: "full-screen", dirMode: "ltr", hostStyle: "width:420px;height:600px;margin:16px", vertical: true },
  { name: "full-screen-css-rtl", variant: "full-screen", dirMode: "css-rtl", hostStyle: "width:420px;height:600px;margin:16px", vertical: true },
];

// For each slide: the item box and the image rect along the spec's axis, plus
// the image's VISIBLE part (intersected with the item's clip) — clipped slides
// can carry a large raw image rect that is identical on the base, so the visible
// part is what parity is about.
type Rects = Record<string, { box: [number, number]; img: [number, number]; visible: [number, number]; inView: number; hidden: boolean }>;
const measure = (page: Page, vertical: boolean): Promise<Rects> => page.evaluate((vertical: boolean) => {
  const host = document.querySelector("m-carousel")!;
  const scroller = host.shadowRoot!.querySelector<HTMLElement>(".mtrl-carousel__scroller")!;
  const sr = scroller.getBoundingClientRect();
  const axis = (r: { x: number; y: number; width: number; height: number }): [number, number] =>
    vertical ? [r.y, r.height] : [r.x, r.width];
  const out: Record<string, { box: [number, number]; img: [number, number]; visible: [number, number]; inView: number }> = {};
  for (const item of host.shadowRoot!.querySelectorAll<HTMLElement>('[part="layer"] > [part="item"]')) {
    const ir = item.getBoundingClientRect();
    const style = getComputedStyle(item);
    const hidden = item.hasAttribute("data-offscreen") || style.visibility === "hidden" || style.display === "none";
    const img = item.querySelector<HTMLElement>(".mtrl-carousel__image");
    const mr = img?.getBoundingClientRect();
    const visible: [number, number] = mr
      ? vertical
        ? [Math.max(mr.y, ir.y), Math.min(mr.bottom, ir.bottom) - Math.max(mr.y, ir.y)]
        : [Math.max(mr.x, ir.x), Math.min(mr.right, ir.right) - Math.max(mr.x, ir.x)]
      : [NaN, NaN];
    const inView = vertical
      ? Math.min(ir.bottom, sr.bottom) - Math.max(ir.y, sr.y)
      : Math.min(ir.right, sr.right) - Math.max(ir.x, sr.x);
    out[item.getAttribute("data-index") ?? "?"] = {
      box: axis(ir),
      img: mr ? axis(mr) : [NaN, NaN],
      visible,
      inView,
      hidden,
    };
  }
  return out;
}, vertical);

const TOLERANCE_PX = 1;
const failures: string[] = [];

const runSpec = async (context: BrowserContext, engine: string, spec: Spec): Promise<void> => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(15_000);
  try {
    const items = Array.from({ length: 6 }, (_, i) =>
      `<m-carousel-item src="${baseUrl}img/${i}.svg" label="Slide ${i + 1}"></m-carousel-item>`).join("");
    const markup = renderElement("m-carousel", {
      variant: spec.variant,
      style: spec.hostStyle,
      ...(spec.dirMode === "attr-rtl" ? { dir: "rtl" } : {}),
    }, items);
    // css-rtl: direction comes from a stylesheet on an ancestor, no dir attribute.
    const body = spec.dirMode === "css-rtl" ? `<div style="direction:rtl">${markup}</div>` : markup;
    await page.setContent(
      `<!doctype html><html${spec.dirMode === "attr-rtl" ? ' dir="rtl"' : ""}><head><meta charset="utf-8"></head>` +
      `<body style="margin:0">${body}</body></html>`,
      { waitUntil: "domcontentloaded" },
    );
    await page.addStyleTag({ content: css });
    assert.equal(await page.evaluate(() => customElements.get("m-carousel")), undefined, `${engine} ${spec.name}: upgraded too early`);

    // Off-window slides load lazily; wait only for the painted ones to decode.
    await page.waitForFunction(() => {
      const imgs = [...document.querySelector("m-carousel")!.shadowRoot!.querySelectorAll<HTMLImageElement>(".mtrl-carousel__image")];
      return imgs.some((img) => img.complete && img.naturalWidth === 640 && img.naturalHeight === 480);
    });
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const before = await measure(page, spec.vertical);

    // Upgrade with the client bundle and let the engine settle.
    await page.addScriptTag({ content: client });
    try {
      await page.waitForFunction(() => customElements.get("m-carousel") !== undefined);
    } catch (cause) {
      console.log(`${engine} ${spec.name}: upgrade wait failed; pageerrors=${JSON.stringify(errors)} defined=${await page.evaluate(() => customElements.get("m-carousel") !== undefined)}`);
      throw cause;
    }
    await page.waitForTimeout(350);
    await page.waitForFunction(() => {
      const items = [...document.querySelector("m-carousel")!.shadowRoot!.querySelectorAll<HTMLElement>('[part="layer"] > [part="item"]')];
      return items.every((item) => {
        if (item.getBoundingClientRect().width <= 1) return true;
        const img = item.querySelector<HTMLImageElement>(".mtrl-carousel__image");
        return !img || (img.complete && img.naturalWidth === 640);
      });
    });
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const after = await measure(page, spec.vertical);

    let maxDelta = 0;
    for (const index of Object.keys(after)) {
      const b = before[index];
      const a = after[index];
      // Compare only slides painted in both states (the window hides the rest).
      if (!b || b.box[1] <= 1 || a.box[1] <= 1) continue;
      // Vertical (full-screen): off-window slides are windowed to a sliver in
      // the preview and full-height after upgrade identically on the base — a
      // pre-existing parity gap tracked separately. Compare only slides that
      // intersect the viewport in both states, i.e. the visible image.
      if (spec.vertical && (b.inView <= 1 || a.inView <= 1)) continue;
      const [pos, size] = spec.vertical ? ["y", "height"] : ["x", "width"];
      // Vertical compares the visible (clipped) image; horizontal the raw rect.
      const imgA = spec.vertical ? a.visible : a.img;
      const imgB = spec.vertical ? b.visible : b.img;
      for (const [label, bv, av] of [
        [`box.${pos}`, b.box[0], a.box[0]],
        [`box.${size}`, b.box[1], a.box[1]],
        [`img.${pos}`, imgB[0], imgA[0]],
        [`img.${size}`, imgB[1], imgA[1]],
      ] as const) {
        const delta = Math.abs(bv - av);
        maxDelta = Math.max(maxDelta, delta);
        if (delta > TOLERANCE_PX) {
          failures.push(`${engine} ${spec.name} item #${index}: ${label} shifted ${delta.toFixed(1)}px at upgrade (${bv.toFixed(1)} -> ${av.toFixed(1)})`);
        }
      }
    }
    console.log(`${engine} ${spec.name}: items=${Object.keys(after).length} maxUpgradeΔ=${maxDelta.toFixed(1)}px`);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};

// Fluid contained carousels: no authored width on the host, only the width of
// its parent. The preview must paint the upgraded boxes at every width.
const FLUID_VARIANTS = ["multi-browse", "hero", "hero-center"] as const;
const FLUID_WIDTHS = [360, 600, 700, 880, 1200] as const;
const fluidFailures: string[] = [];

const runFluidSpec = async (
  context: BrowserContext,
  engine: string,
  variant: string,
  width: number,
  resizeTo?: number,
): Promise<void> => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(15_000);
  const rowLabel = resizeTo === undefined ? `${width}px` : `${width}px resized to ${resizeTo}px`;
  try {
    const items = Array.from({ length: 6 }, (_, i) =>
      `<m-carousel-item src="${baseUrl}img/${i}.svg" label="Slide ${i + 1}"></m-carousel-item>`).join("");
    const markup = renderElement("m-carousel", { variant, style: "height:240px" }, items);
    await page.setContent(
      `<!doctype html><html><head><meta charset="utf-8"></head>` +
      `<body style="margin:0"><div id="frame" style="width:${width}px">${markup}</div></body></html>`,
      { waitUntil: "domcontentloaded" },
    );
    await page.addStyleTag({ content: css });
    assert.equal(await page.evaluate(() => customElements.get("m-carousel")), undefined, `${engine} ${variant}@${rowLabel}: upgraded too early`);
    await page.waitForFunction(() => {
      const imgs = [...document.querySelector("m-carousel")!.shadowRoot!.querySelectorAll<HTMLImageElement>(".mtrl-carousel__image")];
      return imgs.some((img) => img.complete && img.naturalWidth === 640 && img.naturalHeight === 480);
    });
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    if (resizeTo !== undefined) {
      await page.evaluate((next: number) => { document.querySelector<HTMLElement>("#frame")!.style.width = `${next}px`; }, resizeTo);
      await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    }
    const before = await measure(page, false);

    await page.addScriptTag({ content: client });
    await page.waitForFunction(() => customElements.get("m-carousel") !== undefined);
    await page.waitForTimeout(350);
    await page.waitForFunction(() => {
      const items = [...document.querySelector("m-carousel")!.shadowRoot!.querySelectorAll<HTMLElement>('[part="layer"] > [part="item"]')];
      return items.every((item) => {
        if (item.getBoundingClientRect().width <= 1) return true;
        const img = item.querySelector<HTMLImageElement>(".mtrl-carousel__image");
        return !img || (img.complete && img.naturalWidth === 640);
      });
    });
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const after = await measure(page, false);

    let maxDelta = 0;
    const indices = [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .sort((a, b) => Number(a) - Number(b));
    for (const index of indices) {
      const b = before[index];
      const a = after[index];
      const bVisible = !!b && !b.hidden && b.inView > 0.5 && b.box[1] > 1;
      const aVisible = !!a && !a.hidden && a.inView > 0.5 && a.box[1] > 1;
      if (bVisible !== aVisible) {
        fluidFailures.push(
          `${engine} ${variant}@${rowLabel} item #${index}: visible at first paint=${bVisible} after upgrade=${aVisible}` +
          ` (before ${b ? `${b.box[0].toFixed(1)}+${b.box[1].toFixed(1)}${b.hidden ? " hidden" : ""}` : "absent"}` +
          `, after ${a ? `${a.box[0].toFixed(1)}+${a.box[1].toFixed(1)}${a.hidden ? " hidden" : ""}` : "absent"})`,
        );
        continue;
      }
      if (!bVisible || !aVisible) continue;
      for (const [label, bv, av] of [
        ["box.x", b!.box[0], a!.box[0]],
        ["box.width", b!.box[1], a!.box[1]],
      ] as const) {
        const delta = Math.abs(bv - av);
        maxDelta = Math.max(maxDelta, delta);
        if (delta > TOLERANCE_PX) {
          fluidFailures.push(
            `${engine} ${variant}@${rowLabel} item #${index}: ${label} shifted ${delta.toFixed(1)}px at upgrade` +
            ` (${bv.toFixed(1)} -> ${av.toFixed(1)})`,
          );
        }
      }
    }
    console.log(`${engine} ${variant}@${rowLabel}: items=${Object.keys(after).length} maxUpgradeΔ=${maxDelta.toFixed(1)}px`);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};

const runFluid = async (): Promise<void> => {
  const fluidOptions = { viewport: { width: 1400, height: 900 } } as const;
  for (const engine of ["chromium", "firefox", "webkit"] as const) {
    const run = async (context: BrowserContext): Promise<void> => {
      for (const variant of FLUID_VARIANTS) {
        for (const width of FLUID_WIDTHS) await runFluidSpec(context, engine, variant, width);
        await runFluidSpec(context, engine, variant, 360, 880);
      }
    };
    if (engine === "chromium") {
      const context = await launchChromium({ headless: true, ...fluidOptions });
      try {
        await run(context);
      } finally {
        await context.close();
      }
    } else {
      const browser: Browser = await (engine === "firefox" ? firefox : webkit).launch({ headless: true });
      try {
        const context = await browser.newContext(fluidOptions);
        try {
          await run(context);
        } finally {
          await context.close();
        }
      } finally {
        await browser.close();
      }
    }
  }
};

const options = { viewport: { width: 900, height: 750 }, reducedMotion: "reduce" } as const;
try {
  const chromium = await launchChromium({ headless: true, ...options });
  try {
    for (const spec of SPECS) await runSpec(chromium, "chromium", spec);
  } finally {
    await chromium.close();
  }
  const webkitBrowser: Browser = await webkit.launch({ headless: true });
  try {
    const webkitContext = await webkitBrowser.newContext(options);
    try {
      for (const spec of SPECS) await runSpec(webkitContext, "webkit", spec);
    } finally {
      await webkitContext.close();
    }
  } finally {
    await webkitBrowser.close();
  }
  await runFluid();
} finally {
  server.stop(true);
}

assert.equal(failures.length, 0, failures.join("\n"));
assert.equal(fluidFailures.length, 0, fluidFailures.join("\n"));
console.log("Passed: the server preview paints the upgraded layout under reduced motion and for fluid contained hosts.");
