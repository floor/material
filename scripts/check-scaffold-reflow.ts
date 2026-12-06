// Run one case with --row=<name> --engine=chromium|firefox|webkit.
// With neither flag, run all cases in all three engines.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { renderScaffold } from "../src/components/scaffold/server";
import { registerStyles } from "../src/elements/styles";

const engines = { chromium, firefox, webkit };
const directions = ["ltr", "dir-rtl", "css-rtl"] as const;
const rows = ["stack", "shared-scroll", "split-scroll", "extra", "leading-order", "motion", "reduced-motion",
  "declarative-upgrade", "handwritten-upgrade", "default"] as const;
type Row = typeof rows[number];
type Direction = typeof directions[number];
type Layout = "list-detail" | "supporting-pane" | "split-pane";
type Api = "element" | "factory" | "declarative" | "handwritten";
type Fixture = {
  direction: Direction;
  layout: Layout;
  api: Api;
  width: number;
  splitRows?: boolean;
  leading?: boolean;
  extra?: boolean;
  focusSupporting?: boolean;
  useDefault?: boolean;
  taller?: boolean;
  reducedMotion?: boolean;
};

const root = resolve(import.meta.dir, "..");
const names = { "list-detail": ["list", "detail"], "supporting-pane": ["main", "supporting"], "split-pane": ["primary", "secondary"] };
const css = sass.compileString('@use "components/scaffold";', {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
registerStyles({ scaffold: css });

const bundle = await Bun.build({
  entrypoints: ["scaffold-reflow-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "scaffold-reflow-check",
    setup(plugin) {
      plugin.onResolve({ filter: /^scaffold-reflow-entry\.ts$/ }, () => ({
        path: "scaffold-reflow-entry.ts", namespace: "virtual",
      }));
      plugin.onLoad({ filter: /.*/, namespace: "virtual" }, () => ({
        contents: `
          import createScaffold from ${JSON.stringify(resolve(root, "src/components/scaffold/scaffold.ts"))};
          import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
          import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
          window.scaffoldCheck = { createScaffold, defineScaffold, registerStyles };
        `,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, bundle.logs.map(String).join("\n"));
const script = await bundle.outputs[0]!.text();

const paneContent = (name: string, index: number, taller: boolean) =>
  `<div slot="${name}" id="content-${name}" style="height:${taller ? 930 + index * 190 : 84 + index * 43}px">
    <button id="focus-${name}" style="margin-top:${taller ? 180 : 0}px">${name}</button>
  </div>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/entry.js") return new Response(script, { headers: { "content-type": "text/javascript" } });
    const fixture = url.searchParams.get("fixture");
    if (!fixture) return new Response(null, { status: 404 });
    const f: Fixture = JSON.parse(fixture);
    const paneNames = f.extra ? [...names[f.layout], "extra"] : names[f.layout];
    const children = paneNames.map((name, i) => paneContent(name, i, !!f.taller)).join("");
    const attrs = {
      id: "sc", layout: f.layout, adapt: f.useDefault ? undefined : "reflow",
      "supporting-position": f.leading ? "leading" : undefined,
      "extra-open": f.extra ? "extra-open" : undefined,
    };
    const markup = f.api === "declarative" ? renderScaffold(attrs, "", { trustedChildren: children })
      : f.api === "factory" ? children
      : `<m-scaffold ${Object.entries(attrs).filter(([, value]) => value).map(([key, value]) => `${key}="${value}"`).join(" ")}>${children}</m-scaffold>`;
    return new Response(`<!doctype html><html${f.direction === "dir-rtl" ? ' dir="rtl"' : ""}><head><meta charset="utf-8">
      <style>${css}</style><style>body{margin:0}#fixture{height:480px;overflow:hidden;
      ${f.direction === "css-rtl" ? "direction:rtl;" : ""}
      ${f.splitRows ? "--mtrl-scaffold-reflow-rows:minmax(0, 2fr) minmax(0, 1fr);" : ""}}</style>
      </head><body><div id="fixture" style="width:${f.width}px">${markup}</div><script src="/entry.js"></script></body></html>`,
    { headers: { "content-type": "text/html" } });
  },
});

type Factory = { element: HTMLElement; getVisible(): string[] };
declare global {
  interface Window {
    scaffoldCheck: {
      createScaffold(options: Record<string, unknown>): Factory;
      defineScaffold(): void;
      registerStyles(styles: Record<string, string>): void;
    };
  }
}

async function measure(page: Page, row: Row, f: Fixture) {
  await page.emulateMedia({ reducedMotion: f.reducedMotion ? "reduce" : "no-preference" });
  await page.goto(`${server.url.href}?fixture=${encodeURIComponent(JSON.stringify(f))}`);
  return page.evaluate(async ({ css, f, row, paneNames }) => {
    const fixture = document.querySelector<HTMLElement>("#fixture")!;
    const host = document.querySelector<HTMLElement & { visible: string[] }>("m-scaffold");
    let factory: Factory | undefined;
    const { defineScaffold, createScaffold, registerStyles } = window.scaffoldCheck;
    const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
    const settle = async () => { await frame(); await frame(); };
    const content = (name: string) => document.querySelector<HTMLElement>(`#content-${name}`)!;
    const button = (name: string) => document.querySelector<HTMLButtonElement>(`#focus-${name}`)!;
    const tree = () => factory?.element ?? host?.shadowRoot?.querySelector<HTMLElement>(".mtrl-scaffold");
    const cell = (name: string) => tree()?.querySelector<HTMLElement>(`.mtrl-scaffold__pane--${name}`);
    const paneArea = () => tree()!.querySelector<HTMLElement>(".mtrl-scaffold__panes")!;
    const rect = (node: Element | null | undefined) => {
      const r = node?.getBoundingClientRect();
      return r && r.width > 0 && r.height > 0 ? [r.x, r.y, r.width, r.height] : null;
    };
    const snapshot = () => ({
      boxes: paneNames.map((name) => rect(content(name))),
      cells: paneNames.map((name) => rect(cell(name))),
      visible: factory?.getVisible() ?? (host?.matches(":defined") ? host.visible : undefined),
      order: Array.from(tree()?.querySelectorAll(".mtrl-scaffold__pane") ?? []).map((node) =>
        paneNames.find((name) => node === cell(name))),
      adapt: tree()?.getAttribute("data-adapt"),
      focus: document.activeElement?.id,
      direction: getComputedStyle(fixture).direction,
    });

    await settle();
    const before = snapshot();
    const beforeTree = row === "default" ? tree()?.outerHTML : undefined;
    registerStyles({ scaffold: css });
    if (f.api === "factory") {
      factory = createScaffold({
        layout: f.layout, adapt: f.useDefault ? undefined : "reflow", extraOpen: f.extra,
        container: fixture, panes: Object.fromEntries(paneNames.map((name) => [name, content(name)])),
      });
    } else {
      defineScaffold();
    }
    await frame();
    const first = snapshot();
    await settle();
    const after = snapshot();

    if (row === "default") return { before, first, after, beforeTree, afterTree: tree()?.outerHTML };

    if (row === "shared-scroll") {
      const [list, detail] = paneNames;
      const listCell = cell(list!)!;
      const detailCell = cell(detail!)!;
      host!.setAttribute("pane", detail!);
      listCell.scrollTop = 73;
      detailCell.scrollTop = 129;
      button(detail!).focus({ preventScroll: true });
      const saved = [listCell.scrollTop, detailCell.scrollTop];
      const position = (viewport: HTMLElement) => content(detail!).getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      const offsetBefore = position(detailCell);
      fixture.style.width = "500px";
      await settle();
      const stacked = snapshot();
      const shared = paneArea();
      const overflow = [shared, listCell, detailCell].map((node) => getComputedStyle(node).overflowY);
      const innerOverflow = [listCell, detailCell].map((node) => node.scrollHeight - node.clientHeight);
      const grown = [listCell, detailCell].map((node) => node.clientHeight);
      const sharedOffset = shared.scrollTop;
      const offsetAfter = position(shared);
      fixture.style.width = "1200px";
      await settle();
      return { before, first, after, stacked, saved, restored: [listCell.scrollTop, detailCell.scrollTop],
        sharedOffset, offsetBefore, offsetAfter, overflow, innerOverflow, grown, restoredFocus: snapshot().focus };
    }
    if (row === "split-scroll") {
      const scrollers = paneNames.map((name) => cell(name)!);
      scrollers.forEach((node, i) => { node.scrollTop = 61 + i * 36; });
      const area = paneArea();
      area.scrollTop = 31;
      return { before, first, after, tracks: scrollers.map((node) => node.clientHeight),
        scroll: [area, ...scrollers].map((node) => node.scrollTop) };
    }
    if (row === "extra") {
      fixture.style.width = "1599px";
      await settle();
      const below = snapshot();
      fixture.style.width = "1600px";
      await settle();
      return { before, first, after, below, wide: snapshot() };
    }
    if (row === "leading-order") {
      const nodes = paneNames.map(cell);
      const focus = f.focusSupporting ? "supporting" : "main";
      button(focus).focus({ preventScroll: true });
      fixture.style.width = "500px";
      await settle();
      const stacked = snapshot();
      fixture.style.width = "1200px";
      await settle();
      return { before, first, after, stacked, restoredOrder: snapshot().order, restoredFocus: snapshot().focus,
        sameNodes: paneNames.every((name, i) => nodes[i] === cell(name)), expectedFocus: button(focus).id };
    }
    if (row === "motion" || row === "reduced-motion") {
      fixture.style.width = "500px";
      // Commit the compact layout first. A selection made at the fit boundary
      // exposes the old hidden pane's horizontal entry in normal motion.
      await settle();
      const narrow = snapshot();
      host!.setAttribute("pane", paneNames[1]!);
      const samples = [];
      for (let i = 0; i < 4; i++) {
        const node = cell(paneNames[1]!)!;
        samples.push({ translate: getComputedStyle(node).translate,
          horizontal: node.getAnimations().some((animation) =>
            animation instanceof CSSTransition && animation.transitionProperty === "translate") });
        await frame();
      }
      return { before, first, after, narrow, selected: snapshot(), samples };
    }
    return { before, first, after };
  }, { css, f, row, paneNames: f.extra && row === "extra" ? [...names[f.layout], "extra"] : names[f.layout] });
}

const stack = (boxes: (number[] | null)[], label: string) => {
  const [a, b] = boxes;
  assert(a && b, `${label}: expected both panes; got ${JSON.stringify(boxes)}`);
  assert(Math.abs(a[0]! - b[0]!) <= 0.5 && Math.abs(a[2]! - b[2]!) <= 0.5 &&
    Math.abs(b[1]! - a[1]! - a[3]! - 24) <= 0.5, `${label}: expected one column and 24px row gap; got ${JSON.stringify(boxes)}`);
};
const nearBoxes = (after: (number[] | null)[], before: (number[] | null)[], label: string) => {
  assert(before.every((box, i) => box && after[i]?.every((value, j) => Math.abs(value - box[j]!) <= 0.5)),
    `${label}: expected boxes within 0.5px of ${JSON.stringify(before)}, got ${JSON.stringify(after)}`);
};

async function runCase(page: Page, row: Row, f: Fixture) {
  const result = await measure(page, row, f);
  const { before, first, after } = result;
  const [a, b] = names[f.layout];
  const description = `${f.direction}/${f.api}/${f.layout}${f.focusSupporting ? "/supporting-focused" : ""}`;
  const { beforeTree, afterTree, ...measurements } = result;
  console.log(`${row} ${description} ${JSON.stringify(measurements)}`);
  assert.equal(after.direction, f.direction === "ltr" ? "ltr" : "rtl", description);
  switch (row) {
    case "stack":
      stack(after.cells, description);
      assert.equal(after.adapt, "reflow");
      assert.deepEqual(after.visible, [a, b]);
      break;
    case "shared-scroll": {
      assert(result.stacked && result.saved && result.restored && result.grown);
      assert.deepEqual(result.saved, [73, 129]);
      stack(result.stacked.cells, description);
      assert.match(result.overflow![0]!, /^(auto|scroll)$/);
      assert.deepEqual(result.innerOverflow, [0, 0]);
      assert(result.grown[0]! >= 930 && result.grown[1]! >= 1120);
      assert(result.sharedOffset! > 0);
      assert(Math.abs(result.offsetAfter! - result.offsetBefore!) <= 0.5);
      assert.deepEqual(result.restored, result.saved);
      assert.equal(result.stacked.focus, "focus-detail");
      assert.equal(result.restoredFocus, "focus-detail");
      break;
    }
    case "split-scroll": {
      stack(after.cells, description);
      const [top, bottom] = result.tracks!;
      assert(Math.abs(top! - 2 * bottom!) <= 1, `expected 2:1 tracks, got ${result.tracks}`);
      assert.deepEqual(result.scroll, [0, 61, 97]);
      break;
    }
    case "extra": {
      assert(result.wide && result.below);
      const [one, two, extra] = result.wide.boxes;
      assert(one && two && extra && Math.abs(one[1]! - extra[1]!) <= 0.5 &&
        Math.abs(two[1]! - extra[1]!) <= 0.5, "extra must share the horizontal pane row at 1600px");
      assert(!after.boxes[2] && !result.below.boxes[2], "extra must be absent from the pane area below 1600px");
      stack(after.cells.slice(0, 2), description);
      break;
    }
    case "leading-order": {
      assert(result.stacked);
      assert.deepEqual(after.order, [b, a]);
      assert.deepEqual(result.stacked.order, [a, b], "stacked reading order");
      stack(result.stacked.cells, description);
      assert.equal(result.stacked.focus, result.expectedFocus);
      assert.equal(result.restoredFocus, result.expectedFocus);
      assert(result.sameNodes);
      assert.deepEqual(result.restoredOrder, [b, a]);
      await page.locator("#fixture").evaluate(async (fixture) => {
        fixture.style.width = "500px";
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      });
      await page.locator("#focus-main").focus();
      const engine = page.context().browser()?.browserType().name();
      await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "focus-supporting", "stacked Tab order");
      break;
    }
    case "motion":
    case "reduced-motion":
      assert(result.narrow && result.selected && result.samples);
      assert(result.samples.every(({ translate, horizontal }) =>
        !horizontal && (translate === "none" || /^0px( 0px)?$/.test(translate))), "horizontal slide at the fit threshold");
      stack(result.narrow.cells, description);
      assert.deepEqual(result.selected.visible, [a, b]);
      break;
    case "declarative-upgrade":
    case "handwritten-upgrade":
      assert(before.boxes.every(Boolean), "both panes must paint before upgrade");
      if (row === "declarative-upgrade") assert.equal(before.adapt, "reflow");
      stack(after.cells, description);
      nearBoxes(first.boxes, before.boxes, "first upgrade frame");
      nearBoxes(after.boxes, before.boxes, "settled upgrade");
      break;
    case "default":
      assert.equal(afterTree, beforeTree, "default rendered tree bytes");
      assert.equal(after.adapt, null);
      assert.deepEqual(after.visible, [a]);
      assert(after.cells[0] && !after.cells[1]);
      assert.deepEqual(before.cells, [[f.direction === "dir-rtl" ? 1216 : 16, 0, 468, 480], null]);
      assert.deepEqual(first.boxes, before.boxes);
      assert.deepEqual(after.boxes, before.boxes);
      break;
  }
}

function fixtures(row: Row, direction: Direction): Fixture[] {
  const base: Fixture = { direction, layout: "list-detail", api: "element", width: 500 };
  switch (row) {
    case "stack":
      return (Object.keys(names) as Layout[]).flatMap((layout) =>
        (["element", "factory"] as const).map((api) => ({ ...base, layout, api })));
    case "shared-scroll":
      return [{ ...base, width: 1200, taller: true }];
    case "split-scroll":
      return [{ ...base, splitRows: true, taller: true }];
    case "extra":
      return [{ ...base, extra: true }];
    case "leading-order":
      return [false, true].map((focusSupporting) => ({
        ...base, width: 1200, layout: "supporting-pane", leading: true, focusSupporting,
      }));
    case "motion":
    case "reduced-motion":
      return [{ ...base, width: 1200, reducedMotion: row === "reduced-motion" }];
    case "handwritten-upgrade":
      return [{ ...base, api: "handwritten" }];
    case "declarative-upgrade":
    case "default":
      return [{ ...base, api: "declarative", useDefault: row === "default" }];
  }
}

// Lock the default markup at the red-first base independently of the expected
// opt-in CSS additions. The browser cases also lock the default at first paint.
const defaultMarkup = renderScaffold({ id: "sc", layout: "list-detail" }).replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, "");
const defaultDigest = createHash("sha256").update(defaultMarkup).digest("hex");
const defaultBaseline = "c50704966d19c07b9cbd86f10acb25c049eb3ab1d05259f472116cf30bd65417";

const wantedRow = process.argv.find((arg) => arg.startsWith("--row="))?.slice(6);
const wantedEngine = process.argv.find((arg) => arg.startsWith("--engine="))?.slice(9);
assert(!wantedRow || rows.includes(wantedRow as Row), `Unknown row: ${wantedRow}`);
assert(!wantedEngine || Object.hasOwn(engines, wantedEngine), `Unknown engine: ${wantedEngine}`);
const failures: string[] = [];
try {
  for (const [engine, launcher] of Object.entries(engines)) {
    if (wantedEngine && wantedEngine !== engine) continue;
    const browser = await launcher.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1700, height: 600 } });
      for (const row of rows) {
        if (wantedRow && wantedRow !== row) continue;
        for (const direction of directions) {
          for (const f of fixtures(row, direction)) {
            try {
              await runCase(page, row, f);
              if (row === "default") assert.equal(defaultDigest, defaultBaseline, "default server markup bytes");
            } catch (error) {
              if (!(error instanceof assert.AssertionError)) throw error;
              failures.push(`${engine} ${row} ${direction} ${f.api}/${f.layout}: ${error.message}`);
            }
          }
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}

assert.equal(failures.length, 0, failures.join("\n"));
console.log("Scaffold reflow check passed.");
