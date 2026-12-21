#!/usr/bin/env bun
// CSS shape() clip paths in Chromium, Firefox and WebKit: the browser accepts
// the generated clip path, hit testing follows the clipped outline (inside hits
// the element, corners and concave notches miss it), and no SVG nodes appear.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { firefox, webkit, type Browser, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const repoRoot = resolve(import.meta.dir, "..");
const entry = `
import { shapeClip, polygonClip, shapeFlower } from ${JSON.stringify(resolve(repoRoot, "src/core/shapes/index.ts"))};
globalThis.__shapeClipCheck = { shapeClip, polygonClip, shapeFlower };
`;
const bundle = await Bun.build({
  entrypoints: ["shape-clip-check-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "shape-clip-check-entry",
    setup(builder) {
      builder.onResolve({ filter: /^shape-clip-check-entry\.ts$/ }, () => ({
        path: "shape-clip-check-entry.ts",
        namespace: "shape-clip-check-entry",
      }));
      builder.onLoad({ filter: /.*/, namespace: "shape-clip-check-entry" }, () => ({
        contents: entry,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const script = await bundle.outputs[0]!.text();

const insidePoints: [number, number][] = [[0.5, 0.5], [0.5, 0.35], [0.5, 0.65]];
const cornerPoints: [number, number][] = [[0.04, 0.04], [0.96, 0.04], [0.96, 0.96], [0.04, 0.96]];
const notchPoints: Record<string, [number, number][]> = {
  flower: [[0.35, 0.15], [0.65, 0.15], [0.35, 0.85], [0.65, 0.85]],
  "polygonClip(shapeFlower())": [[0.35, 0.15], [0.65, 0.15], [0.35, 0.85], [0.65, 0.85]],
  clover4Leaf: [[0.5, 0.05], [0.95, 0.5], [0.5, 0.95], [0.05, 0.5]],
  heart: [[0.5, 0.1], [0.5, 0.15]],
};

const checkShapeClip = async (page: Page, engine: string, version: string): Promise<void> => {
  await page.setContent(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
#backdrop { position: fixed; inset: 0; background: rgb(220, 220, 220); }
#clipped { position: fixed; left: 40px; top: 40px; width: 400px; height: 400px; background: rgb(30, 120, 60); z-index: 1; }
</style>
</head>
<body><div id="backdrop"></div><div id="clipped"></div></body>
</html>`);
  await page.addScriptTag({ content: script });
  const { rows, svgNodes } = await page.evaluate(({ insidePoints, cornerPoints, notchPoints }) => {
    const api = (globalThis as unknown as {
      __shapeClipCheck: {
        shapeClip(name: string): string;
        polygonClip(polygon: unknown): string;
        shapeFlower(): unknown;
      };
    }).__shapeClipCheck;
    const cases = [
      { name: "circle", clip: api.shapeClip("circle") },
      { name: "diamond", clip: api.shapeClip("diamond") },
      { name: "flower", clip: api.shapeClip("flower") },
      { name: "clover4Leaf", clip: api.shapeClip("clover4Leaf") },
      { name: "heart", clip: api.shapeClip("heart") },
      { name: "polygonClip(shapeFlower())", clip: api.polygonClip(api.shapeFlower()) },
    ];
    const clipped = document.getElementById("clipped")!;
    const rect = clipped.getBoundingClientRect();
    const hitAt = ([u, v]: [number, number]): string => {
      const x = rect.left + u * rect.width;
      const y = rect.top + v * rect.height;
      return document.elementFromPoint(x, y)?.id ?? "";
    };
    const rows = cases.map(({ name, clip }) => {
      clipped.style.clipPath = clip;
      const computed = getComputedStyle(clipped).clipPath;
      const supports = CSS.supports("clip-path", clip);
      const probes = [
        ...insidePoints.map((point) => ({ kind: "inside" as const, point, hit: hitAt(point) })),
        ...cornerPoints.map((point) => ({ kind: "corner" as const, point, hit: hitAt(point) })),
        ...(notchPoints[name] ?? []).map((point) => ({ kind: "notch" as const, point, hit: hitAt(point) })),
      ];
      return { name, clip, computed, supports, svgNodes: document.querySelectorAll("svg").length, probes };
    });
    return { rows, svgNodes: document.querySelectorAll("svg").length };
  }, { insidePoints, cornerPoints, notchPoints });

  for (const row of rows) {
    const label = `${engine} ${version} ${row.name}`;
    console.log(`${label}: CSS.supports=${row.supports}, computed clip-path=${row.computed.slice(0, 72)}...`);
    assert.ok(row.supports, `${label}: CSS.supports("clip-path", clip) is false: ${row.clip}`);
    assert.notEqual(row.computed, "none", `${label}: computed clip-path is none`);
    assert.ok(row.computed.includes("shape("), `${label}: computed clip-path did not keep shape(): ${row.computed}`);
    for (const probe of row.probes) {
      const expected = probe.kind === "inside" ? "clipped" : "backdrop";
      assert.equal(
        probe.hit,
        expected,
        `${label}: ${probe.kind} point (${probe.point.join(", ")}) should hit #${expected}, got #${probe.hit || "(none)"}`,
      );
    }
    assert.equal(row.svgNodes, 0, `${label}: created ${row.svgNodes} <svg> node(s)`);
  }
  assert.equal(svgNodes, 0, `${engine} ${version}: ${svgNodes} <svg> node(s) in the DOM`);
};

const skipFlag = (engine: string) => `--skip-missing-${engine}`;
const skipped = (engine: string) => {
  if (!process.argv.includes(skipFlag(engine))) return false;
  console.log(`shape-clip: ${engine} not installed here, skipped by ${skipFlag(engine)}`);
  return true;
};

const ran: string[] = [];
const labels: Record<string, string> = { chromium: "Chromium", firefox: "Firefox", webkit: "WebKit" };

let chromiumContext: Awaited<ReturnType<typeof launchChromium>> | undefined;
try {
  chromiumContext = await launchChromium({ headless: true, viewport: { width: 560, height: 560 } });
} catch (error) {
  if (!skipped("chromium")) throw error;
}
if (chromiumContext) {
  try {
    const page = await chromiumContext.newPage();
    await checkShapeClip(page, labels.chromium!, chromiumContext.browser()?.version() ?? "unknown");
    ran.push("Chromium");
  } finally {
    await chromiumContext.close();
  }
}

for (const [name, launcher] of [["firefox", firefox], ["webkit", webkit]] as const) {
  let browser: Browser | undefined;
  try {
    browser = await launcher.launch({ headless: true });
  } catch (error) {
    if (!skipped(name)) throw error;
  }
  if (browser) {
    try {
      const page = await browser.newPage({ viewport: { width: 560, height: 560 } });
      await checkShapeClip(page, labels[name]!, browser.version());
      ran.push(labels[name]!);
    } finally {
      await browser.close();
    }
  }
}

assert.ok(ran.length > 0, "shape-clip: no browser engine ran");
console.log(`Shape clip check passed in ${ran.join(", ")}.`);
