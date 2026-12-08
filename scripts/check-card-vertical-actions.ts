#!/usr/bin/env bun
/**
 * Factory card actions that stack, and a wrapped horizontal row.
 * https://m3.material.io/components/cards/specs (Measurements, read
 * 2026-11-29): the card's left/right padding is 16dp. A stacked group keeps
 * that inset on both edges, with 8px between the buttons. A wrapped row
 * keeps 8px between its lines and meets the same edge as the first line.
 *
 * Elevated, filled and outlined, in both directions: one to three stacked
 * actions, and three actions wrapped at the start and at the end. A single
 * horizontal row stays at an 8px gap and a 16px trailing edge. Chromium,
 * Firefox and WebKit.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";

import { firefox, webkit, type Browser, type Page } from "playwright";
import { compileString } from "sass";

import { launchChromium } from "./browser-profile";

const repoRoot = resolve(import.meta.dir, "..");
const css = compileString(`@use "themes/baseline"; @use "components/card";`, {
  loadPaths: [resolve(repoRoot, "src/styles")],
  style: "expanded",
}).css;

const bundle = await Bun.build({
  entrypoints: ["card-vertical-actions-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^card-vertical-actions-entry\.ts$/ }, () => ({ path: "card-vertical-actions-entry.ts", namespace: "card-actions" }));
      build.onLoad({ filter: /.*/, namespace: "card-actions" }, () => ({
        contents: `import { createCard, createCardActions } from ${JSON.stringify(resolve(repoRoot, "src/components/card/index.ts"))};
window.createCard = createCard;
window.createCardActions = createCardActions;`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

type Kind = "vertical" | "wrap" | "row";

interface Reading {
  kind: Kind;
  variant: string;
  dir: "ltr" | "rtl";
  align: string;
  count: number;
  rows: number;
  rowWidth: number;
  insets: Array<{ start: number; end: number }>;
  lineStart: number[];
  lineEnd: number[];
  blockGap: number[];
  inlineGap: number[];
}

const readAll = (): Reading[] => {
  const api = (window as unknown as {
    createCard: (config: object) => { element: HTMLElement; setActions: (node: HTMLElement) => void; destroy: () => void };
    createCardActions: (config: object) => HTMLElement;
  });
  const readings: Reading[] = [];
  const button = (width: number | null): HTMLButtonElement => {
    const node = document.createElement("button");
    node.type = "button";
    node.textContent = "Action";
    node.style.boxSizing = "border-box";
    node.style.padding = "0";
    node.style.border = "0";
    node.style.height = "24px";
    if (width !== null) {
      node.style.flex = "0 0 60px";
      node.style.width = "60px";
    }
    return node;
  };
  const round = (value: number): number => Math.round(value);
  const mount = (kind: Kind, variant: string, dir: "ltr" | "rtl", align: string, count: number, width: number, fixed: boolean): void => {
    const host = document.createElement("div");
    host.dir = dir;
    host.style.width = `${width}px`;
    const card = api.createCard({ variant });
    card.element.style.width = `${width}px`;
    const actions = api.createCardActions({
      ...(kind === "vertical" ? { vertical: true } : {}),
      ...(align ? { align } : {}),
    });
    for (let index = 0; index < count; index += 1) actions.append(button(fixed ? 60 : null));
    card.setActions(actions);
    host.append(card.element);
    document.body.append(host);
    const row = card.element.querySelector(".mtrl-card__actions") as HTMLElement;
    const box = row.getBoundingClientRect();
    const rtl = getComputedStyle(row).direction === "rtl";
    const rects = [...row.querySelectorAll("button")].map(node => node.getBoundingClientRect());
    const tops = [...new Set(rects.map(rect => round(rect.top)))].sort((a, b) => a - b);
    const lines = tops.map(top => rects
      .filter(rect => round(rect.top) === top)
      .sort((a, b) => rtl ? b.left - a.left : a.left - b.left));
    const edge = (rect: DOMRect) => ({
      start: rtl ? box.right - rect.right : rect.left - box.left,
      end: rtl ? rect.left - box.left : box.right - rect.right,
    });
    const ordered = [...rects].sort((a, b) => a.top - b.top || (rtl ? b.left - a.left : a.left - b.left));
    const inlineGap = ordered.slice(1).flatMap((rect, index) => {
      const previous = ordered[index]!;
      if (round(rect.top) !== round(previous.top)) return [];
      return [round(rtl ? previous.left - rect.right : rect.left - previous.right)];
    });
    const blockGap = tops.slice(1).map((top, index) => {
      const above = rects.filter(rect => round(rect.top) === tops[index]);
      const below = rects.filter(rect => round(rect.top) === top);
      return round(Math.min(...below.map(rect => rect.top)) - Math.max(...above.map(rect => rect.bottom)));
    });
    readings.push({
      kind,
      variant,
      dir,
      align,
      count,
      rows: tops.length,
      rowWidth: box.width,
      insets: rects.map(edge),
      lineStart: lines.map(line => edge(line[0]!).start),
      lineEnd: lines.map(line => edge(line[line.length - 1]!).end),
      blockGap,
      inlineGap,
    });
    card.destroy();
    host.remove();
  };
  for (const variant of ["elevated", "filled", "outlined"]) {
    for (const dir of ["ltr", "rtl"] as const) {
      for (const count of [1, 2, 3]) mount("vertical", variant, dir, "", count, 360, false);
      mount("wrap", variant, dir, "start", 3, 180, true);
      mount("wrap", variant, dir, "end", 3, 180, true);
      mount("row", variant, dir, "end", 2, 360, true);
      for (const align of ["start", "center", "end", "space-between"]) {
        mount("row", variant, dir, align, 1, 360, true);
      }
    }
  }
  return readings;
};

const run = async (page: Page, engine: string) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent(`<!doctype html><html lang="en" data-theme="baseline" data-theme-mode="light"><head><meta charset="utf-8"></head><body style="margin:0"></body></html>`);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: js });
  const readings = await page.evaluate(readAll);
  for (const reading of readings) {
    const where = `${engine} ${reading.variant} ${reading.dir} ${reading.kind} ${reading.align || "default"} ×${reading.count}`;
    if (reading.kind === "vertical") {
      assert.equal(reading.rows, reading.count, `${where}: ${reading.rows} rows`);
      reading.insets.forEach((inset, index) => {
        assert.equal(inset.start, 16, `${where}: button ${index + 1} starts at ${inset.start}px`);
        assert.equal(inset.end, 16, `${where}: button ${index + 1} ends at ${inset.end}px`);
      });
      reading.blockGap.forEach((gap, index) => {
        assert.equal(gap, 8, `${where}: gap ${index + 1} is ${gap}px`);
      });
    } else if (reading.kind === "wrap") {
      assert.equal(reading.rows, 2, `${where}: ${reading.rows} rows`);
      assert.equal(reading.blockGap[0], 8, `${where}: the lines are ${reading.blockGap[0]}px apart`);
      assert.deepEqual(reading.inlineGap, [8], `${where}: the line gap is ${reading.inlineGap.join("/")}`);
      if (reading.align === "end") {
        assert.deepEqual(reading.lineEnd, [16, 16], `${where}: trailing edges ${reading.lineEnd.join("/")}px`);
      } else {
        assert.deepEqual(reading.lineStart, [16, 16], `${where}: leading edges ${reading.lineStart.join("/")}px`);
      }
    } else {
      assert.equal(reading.rows, 1, `${where}: ${reading.rows} rows`);
      if (reading.count === 1) {
        const free = reading.rowWidth - 60;
        const start = reading.align === "center" ? free / 2 : reading.align === "end" ? free - 16 : 16;
        assert.deepEqual(reading.insets, [{ start, end: free - start }], `${where}: one action keeps the same insets in both directions`);
      } else {
        assert.deepEqual(reading.inlineGap, [8], `${where}: gap ${reading.inlineGap.join("/")}`);
        assert.equal(reading.lineEnd[0], 16, `${where}: trailing edge ${reading.lineEnd[0]}px`);
      }
    }
  }
  assert.deepEqual(errors, [], `${engine}: ${errors.join("\n")}`);
  console.log(`${engine}: ${readings.length} factory action readings, stacked 16/16 and wrapped lines 8px apart`);
};

const pageOptions = { viewport: { width: 900, height: 800 }, reducedMotion: "reduce" as const };

const chromiumContext = await launchChromium({ headless: true, ...pageOptions });
try {
  const page = await chromiumContext.newPage();
  await run(page, "chromium");
  await page.close();
} finally {
  await chromiumContext.close();
}

const firefoxBrowser: Browser = await firefox.launch({ headless: true });
const firefoxContext = await firefoxBrowser.newContext(pageOptions);
try {
  const page = await firefoxContext.newPage();
  await run(page, "firefox");
  await page.close();
} finally {
  await firefoxBrowser.close();
}

const webkitBrowser: Browser = await webkit.launch({ headless: true });
const webkitContext = await webkitBrowser.newContext(pageOptions);
try {
  const page = await webkitContext.newPage();
  await run(page, "webkit");
  await page.close();
} finally {
  await webkitBrowser.close();
}

console.log("Factory card actions keep 16 px edges when they stack or wrap.");
