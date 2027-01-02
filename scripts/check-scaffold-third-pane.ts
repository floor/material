// Run each row independently so an early failure cannot hide a later one.
// bun run scripts/check-scaffold-third-pane.ts --row=width|fit|landmark|placement|firstPaint|lifecycle|default --engine=chromium|firefox|webkit
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Browser, type Page } from "playwright";
import * as sass from "sass";
import type { ScaffoldElement } from "../src/components/scaffold/element";
import type { ScaffoldComponent, ScaffoldConfig } from "../src/core/layout/scaffold/types";
import { renderScaffold } from "../src/components/scaffold/server";
import { registerStyles } from "../src/elements/styles";

const root = resolve(import.meta.dir, "..");
const engines = { chromium, firefox, webkit };
const directions = ["ltr", "rtl"] as const;
type Direction = typeof directions[number];
const paneContent = '<div slot="list">List</div><div slot="detail">Detail</div>';
const extraContent = '<div slot="extra">Extra content</div>';

const compile = (entry: string): string => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;

const browserEntry = async (): Promise<string> => {
  const sheets = {
    scaffold: compile("components/scaffold-shadow"),
    "side-sheet": compile("components/side-sheet"),
  };
  const entry = resolve(root, "scaffold-third-pane-entry.ts");
  const build = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "scaffold-third-pane-check",
      setup(plugin) {
        plugin.onResolve({ filter: /scaffold-third-pane-entry\.ts$/ }, () => ({ path: entry }));
        plugin.onLoad({ filter: /scaffold-third-pane-entry\.ts$/ }, () => ({
          contents: `
import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
import { createScaffold } from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/index.ts"))};
import { defineSideSheet } from ${JSON.stringify(resolve(root, "src/elements/side-sheet.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
registerStyles(${JSON.stringify(sheets)});
defineSideSheet();
defineScaffold();
Object.assign(window, { createScaffold });
`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(build.success, String(build.logs));
  return build.outputs[0]!.text();
};

const open = async (
  browser: Browser, js: string, width: number, direction: Direction, markup: string,
): Promise<Page> => {
  const page = await browser.newPage({ viewport: { width: 2000, height: 600 }, reducedMotion: "reduce" });
  await page.setContent(
    `<!doctype html><style>body{margin:0}.frame{width:${width}px;height:400px;direction:${direction}}</style>` +
    `<div class="frame">${markup}</div>`,
  );
  await page.addScriptTag({ content: js });
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  return page;
};

const measure = (page: Page) => page.locator("m-scaffold").evaluate((element: ScaffoldElement) => {
  const root = element.shadowRoot!;
  const box = (suffix: string): DOMRect | null => {
    const node = root.querySelector(`.mtrl-scaffold__${suffix}`);
    return node?.getClientRects().length ? node.getBoundingClientRect() : null;
  };
  const area = box("panes");
  const detail = box("pane--detail");
  const extra = box("pane--extra");
  const direction = getComputedStyle(element).direction;
  const gap = extra && detail ? direction === "rtl" ? detail.left - extra.right : extra.left - detail.right : null;
  const edge = extra && area ? direction === "rtl" ? extra.left - area.left : area.right - extra.right : null;
  return {
    direction,
    dirAttribute: element.getAttribute("dir"),
    paneArea: area?.width ?? null,
    visible: element.visible,
    detailWidth: detail?.width ?? null,
    extraWidth: extra?.width ?? null,
    gap,
    trailingInset: edge,
  };
});

const read = (value: unknown) => console.log(`READ ${JSON.stringify(value)}`);
const twoPanes = ["list", "detail"];
const threePanes = [...twoPanes, "extra"];

const width = async (browser: Browser, js: string) => {
  const cases = directions.flatMap((direction) => [null, 460].map((override) => ({ direction, override })));
  const readings = [];
  for (const { direction, override } of cases) {
    const style = override === null ? "" : ` style="--mtrl-scaffold-extra-width:${override}px"`;
    const page = await open(browser, js, 1800, direction,
      `<m-scaffold extra-open${style}>${paneContent}${extraContent}</m-scaffold>`);
    const value = await measure(page);
    readings.push({
      override, direction: value.direction, dirAttribute: value.dirAttribute,
      visible: value.visible, extraWidth: value.extraWidth, gap: value.gap, trailingInset: value.trailingInset,
    });
    await page.close();
  }
  read(readings);
  assert.deepEqual(readings, cases.map(({ direction, override }) => ({
    override, direction, dirAttribute: null, visible: threePanes,
    extraWidth: override ?? 400, gap: 24, trailingInset: 0,
  })), "the trailing extra pane uses 400px by default and honors a 460px CSS width without clamping");
};

const fit = async (browser: Browser, js: string) => {
  // 1600 - two 24px margins - 372px rail = 1180px of pane space.
  // 412px fixed + two 24px gaps + 400px extra leaves exactly 320px.
  const cases = directions.flatMap((direction) => [
    { direction, frame: 1599, rail: 0, paneArea: 1551, detailWidth: 1115, fits: false },
    { direction, frame: 1600, rail: 372, paneArea: 1180, detailWidth: 320, fits: true },
    { direction, frame: 1600, rail: 373, paneArea: 1179, detailWidth: 743, fits: false },
  ]);
  const readings = [];
  for (const { direction, frame, rail } of cases) {
    const leading = rail === 0 ? "" : `<div slot="leading" style="width:${rail}px">Rail</div>`;
    const page = await open(browser, js, frame, direction,
      `<m-scaffold extra-open>${leading}${paneContent}${extraContent}</m-scaffold>`);
    const value = await measure(page);
    readings.push({
      frame, rail, direction: value.direction, dirAttribute: value.dirAttribute,
      paneArea: value.paneArea, visible: value.visible, detailWidth: value.detailWidth, extraWidth: value.extraWidth,
    });
    await page.close();
  }
  read(readings);
  assert.deepEqual(readings, cases.map(({ frame, rail, direction, paneArea, detailWidth, fits }) => ({
    frame, rail, direction, dirAttribute: null, paneArea,
    visible: fits ? threePanes : twoPanes, detailWidth, extraWidth: fits ? 400 : null,
  })), "extra starts at 1600px and drops out before the flexible pane would shrink below 320px");
};

const landmark = async (browser: Browser, js: string) => {
  const sheet = '<m-side-sheet slot="extra" variant="standard" open headline="Filters">Filter content</m-side-sheet>';
  const page = await open(browser, js, 1800, "ltr", `<m-scaffold extra-open>${paneContent}${sheet}</m-scaffold>`);
  const scaffold = page.locator("m-scaffold");
  const extra = scaffold.locator(".mtrl-scaffold__pane--extra");
  const sideSheet = scaffold.locator("m-side-sheet");
  const actual = {
    group: await extra.and(scaffold.getByRole("group", { name: "Side sheet", exact: true })).count(),
    assignedSheet: await extra.locator('slot[name="extra"]').evaluateAll((slots) =>
      slots.some((slot) => (slot as HTMLSlotElement).assignedElements().some((node) => node.localName === "m-side-sheet"))),
    sheetLandmarks: await sideSheet.getByRole("complementary").or(sideSheet.getByRole("dialog")).count(),
    totalLandmarks: await scaffold.getByRole("complementary").or(scaffold.getByRole("dialog")).count(),
  };
  read(actual);
  assert.deepEqual(actual, { group: 1, assignedSheet: true, sheetLandmarks: 1, totalLandmarks: 1 },
    "extra is a named group and the side sheet supplies the only landmark or dialog");
  await page.close();
};

const placement = async (browser: Browser, js: string) => {
  const page = await open(browser, js, 1800, "rtl",
    `<m-scaffold extra-open>${paneContent}${extraContent}</m-scaffold>`);
  const actual = await page.locator("m-scaffold").evaluate((host: ScaffoldElement) => {
    const root = host.shadowRoot!;
    const cells = [...root.querySelectorAll(".mtrl-scaffold__pane")].flatMap((cell) => {
      if (!cell.getClientRects().length) return [];
      const { left, right } = cell.getBoundingClientRect();
      return [{ pane: cell.querySelector("slot")?.name ?? null, left, right }];
    }).sort((a, b) => a.left - b.left);
    return {
      direction: getComputedStyle(host).direction,
      hasDirAttribute: host.closest("[dir]") !== null,
      areaLeft: root.querySelector(".mtrl-scaffold__panes")!.getBoundingClientRect().left,
      cells,
    };
  });
  read(actual);
  assert.deepEqual({
    direction: actual.direction,
    hasDirAttribute: actual.hasDirAttribute,
    leftToRight: actual.cells.map(({ pane }) => pane),
    flushLeft: actual.cells[0]?.left === actual.areaLeft,
    nonOverlapping: actual.cells.slice(1).every((cell, index) => actual.cells[index]!.right <= cell.left),
  }, {
    direction: "rtl",
    hasDirAttribute: false,
    leftToRight: ["extra", "detail", "list"],
    flushLeft: true,
    nonOverlapping: true,
  }, "CSS-inherited RTL places extra at the left edge, before detail and list");
  await page.close();
};

const firstPaint = async (browser: Browser, js: string) => {
  const css = compile("components/scaffold");
  const shadow = compile("components/scaffold-shadow");
  assert.match(css, /m-scaffold:not\(:defined\)/, "the page stylesheet contains the hand-written preview");
  assert.doesNotMatch(shadow, /m-scaffold:not\(:defined\)/, "the shadow stylesheet omits the hand-written preview");
  registerStyles({ scaffold: shadow });
  assert.doesNotMatch(renderScaffold(), /m-scaffold:not\(:defined\)/, "default SSR does not embed the page preview");
  const layouts = [
    { layout: "list-detail", panes: ["list", "detail"] },
    { layout: "supporting-pane", panes: ["main", "supporting"] },
    { layout: "split-pane", panes: ["primary", "secondary"] },
  ] as const;
  const readings = [];
  const scenarios = [
    { frame: 1800, width: 400, expected: 400 },
    { frame: 1600, width: 850, expected: 0 },
  ];
  for (const { layout, panes } of layouts) {
    for (const direction of ["ltr", "rtl", "dir-rtl"] as const) {
      const content = [...panes, "extra"].map((pane) => `<div slot="${pane}">${pane}</div>`).join("");
      const dir = direction === "dir-rtl" ? ' dir="rtl"' : "";
      const cssDirection = direction === "rtl" ? "direction:rtl" : "";
      for (const path of ["server", "hand-written"] as const) {
        for (const { frame, width, expected } of scenarios) {
          if (width > 400 && layout !== "list-detail") continue;
          const style = width === 400 ? "" : `--mtrl-scaffold-extra-width:${width}px`;
          const markup = path === "server" ? renderScaffold({ layout, "extra-open": true, style }, content)
            : `<m-scaffold layout="${layout}" extra-open style="${style}">${content}</m-scaffold>`;
          const page = await browser.newPage({ viewport: { width: 2000, height: 600 }, reducedMotion: "reduce" });
          await page.setContent(`<!doctype html><style>body{margin:0}.frame{width:${frame}px;height:400px;${cssDirection}}${css}</style><div class="frame"${dir}>${markup}</div>`);
          const boxes = () => page.locator("m-scaffold > div[slot]").evaluateAll((nodes) =>
            nodes.map((node) => {
              const { x, y, width, height } = node.getBoundingClientRect();
              if (getComputedStyle(node).visibility === "hidden" || !node.getClientRects().length) {
                return { x: 0, y: 0, width: 0, height: 0 };
              }
              return { x, y, width, height };
            }));
          const before = await boxes();
          await page.addScriptTag({ content: js });
          await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
          const after = await boxes();
          const drift = Math.max(...before.flatMap((box, index) => {
            const next = after[index]!;
            return [box.x - next.x, box.y - next.y, box.width - next.width, box.height - next.height].map(Math.abs);
          }));
          readings.push({ layout, direction, path, expected, before, after, drift });
          await page.close();
        }
      }
    }
  }
  read(readings);
  for (const { layout, direction, path, expected, before, drift } of readings) {
    assert.equal(before[2]?.width, expected, `${path} ${layout} ${direction}: extra has its expected width before define`);
    assert(drift <= 0.5, `${path} ${layout} ${direction}: a pane moved ${drift}px on upgrade`);
  }
};

const lifecycle = async (browser: Browser, js: string) => {
  const page = await open(browser, js, 1800, "ltr",
    '<m-scaffold measure-rulers><div slot="list">List</div><div slot="detail">Detail</div><button slot="extra">Filter</button></m-scaffold>');
  const host = page.locator("m-scaffold");
  await host.evaluate((element: ScaffoldElement) => {
    const changes: string[][] = [];
    element.addEventListener("panechange", (event) => {
      changes.push((event as CustomEvent<{ visible: string[] }>).detail.visible);
    });
    Object.assign(element, { changes });
    element.extraWidth = 460;
    element.extraOpen = true;
  });
  const button = page.getByRole("button", { name: "Filter" });
  await button.focus();
  await page.waitForFunction(() => {
    const element = document.querySelector("m-scaffold") as ScaffoldElement;
    return element.rulers.panes.extra?.width === 460;
  });
  const opened = await host.evaluate((element: ScaffoldElement) => ({
    visible: element.visible,
    rulers: ["list", "detail", "extra"].map((pane) => element.rulers.panes[pane as "list" | "detail" | "extra"]?.columns),
  }));
  await host.evaluate((element: ScaffoldElement) => { element.extraOpen = false; });
  await page.waitForFunction(() => {
    const element = document.querySelector("m-scaffold") as ScaffoldElement & { changes: string[][] };
    return element.changes.length === 2;
  });
  const closed = await host.evaluate((element: ScaffoldElement & { changes: string[][] }) => ({
    visible: element.visible,
    focus: element.shadowRoot!.activeElement?.getAttribute("aria-label"),
    changes: element.changes,
  }));
  read({ opened, closed });
  assert.deepEqual(opened, { visible: threePanes, rulers: [4, 4, 4] }, "the existing rulers sample the open pane");
  assert.deepEqual(closed, { visible: twoPanes, focus: "List", changes: [threePanes, twoPanes] },
    "closing reports both visibility transitions and restores focus to the selected pane");

  await host.evaluate((element: ScaffoldElement) => { element.extraOpen = true; });
  await button.focus();
  await page.waitForFunction(() => {
    const element = document.querySelector("m-scaffold") as ScaffoldElement & { changes: string[][] };
    return element.changes.length === 3;
  });
  await page.locator(".frame").evaluate((frame: HTMLElement) => { frame.style.width = "1599px"; });
  await page.waitForFunction(() => {
    const element = document.querySelector("m-scaffold") as ScaffoldElement & { changes: string[][] };
    return element.changes.length === 4;
  });
  const narrowed = await host.evaluate((element: ScaffoldElement) => ({
    visible: element.visible,
    focus: element.shadowRoot!.activeElement?.getAttribute("aria-label"),
  }));
  read({ narrowed });
  assert.deepEqual(narrowed, { visible: twoPanes, focus: "List" },
    "losing the extra pane on resize restores focus to the selected pane");
  await page.close();

  const factoryPage = await open(browser, js, 1800, "ltr", "");
  await factoryPage.addStyleTag({ content: compile("components/scaffold") });
  const factory = await factoryPage.evaluate(() => {
    const { createScaffold } = window as unknown as { createScaffold: (options: ScaffoldConfig) => ScaffoldComponent };
    const container = document.querySelector<HTMLElement>(".frame")!;
    const content = () => document.createElement("div");
    const plain = createScaffold({ container, extraOpen: true });
    const extraCellOnDefault = plain.element.querySelector(".mtrl-scaffold__pane--extra") !== null;
    plain.destroy();

    const configured = createScaffold({
      container, extraWidth: 460, extraLabel: "Filters",
      panes: { list: content(), detail: content(), extra: content() },
    });
    try {
      const closed = configured.getVisible();
      configured.setExtraOpen(true);
      const shown = configured.getVisible();
      const pane = configured.element.querySelector(".mtrl-scaffold__pane--extra")!;
      return {
        extraCellOnDefault, closed, shown,
        width: pane.getBoundingClientRect().width, label: pane.getAttribute("aria-label"),
      };
    } finally {
      configured.destroy();
    }
  });
  read({ factory });
  assert.deepEqual(factory, {
    extraCellOnDefault: false, closed: twoPanes, shown: threePanes, width: 460, label: "Filters",
  }, "factory lazily creates the configurable extra cell and exposes it on request");
  await factoryPage.close();
};

const defaultScaffold = async (browser: Browser, js: string) => {
  // Hold the sheet input fixed so the comparison locks the emitted SSR markup
  // bytes without pinning the optional stylesheet that implements new layouts.
  registerStyles({ scaffold: "/* fixed stylesheet input for the default markup check */" });
  const html = renderScaffold();
  const sha256 = createHash("sha256").update(html).digest("hex");
  const page = await open(browser, js, 1800, "ltr", `<m-scaffold>${paneContent}</m-scaffold>`);
  const live = await page.locator("m-scaffold").evaluate((host: ScaffoldElement) => ({
    visible: host.visible,
    cells: host.shadowRoot!.querySelectorAll(".mtrl-scaffold__pane").length,
    extraSlot: host.shadowRoot!.querySelector('slot[name="extra"]') !== null,
    extraState: host.shadowRoot!.querySelector("[data-extra-open], [data-extra-rail]") !== null,
  }));
  const actual = { bytes: Buffer.byteLength(html), sha256, live };
  read(actual);
  assert.deepEqual(actual, {
    bytes: 1379,
    sha256: "0cc6a3e013fe9ddb665fc8d97ee20a629897d77690b6c9ec53fce4470b680a71",
    live: { visible: twoPanes, cells: 2, extraSlot: false, extraState: false },
  }, "the default scaffold preserves its markup bytes and has only two live panes");
  await page.close();
};

const rows = { width, fit, landmark, placement, firstPaint, lifecycle, default: defaultScaffold };
const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const engine = option("engine");
const row = option("row");
assert(!engine || Object.hasOwn(engines, engine), `Unknown engine: ${engine}`);
if (!row || !engine) {
  assert(!row || Object.hasOwn(rows, row), `Unknown row: ${row}`);
  for (const name of row ? [row] : Object.keys(rows)) {
    for (const browser of engine ? [engine] : Object.keys(engines)) {
      const run = Bun.spawnSync(["bun", "run", import.meta.path, `--row=${name}`, `--engine=${browser}`], {
        cwd: root, stdio: ["ignore", "inherit", "inherit"],
      });
      if (run.exitCode !== 0) process.exit(run.exitCode ?? 1);
    }
  }
  console.log("Scaffold third pane checks passed.");
} else {
  assert(Object.hasOwn(rows, row), `Unknown row: ${row}`);
  const js = await browserEntry();
  const browser = await engines[engine as keyof typeof engines].launch({ headless: true });
  try {
    await rows[row as keyof typeof rows](browser, js);
    console.log(`Scaffold third pane ${row} check passed in ${engine}.`);
  } finally {
    await browser.close();
  }
}
