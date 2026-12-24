import assert from "node:assert/strict";
import { engines, test, type Page } from "./fixtures";
import { renderScaffold } from "../src/components/scaffold/server";
import { registerStyles } from "../src/elements/styles";

engines("chromium", "firefox", "webkit");

const origin = "https://layout-grid.test/";
const sheet = () => Bun.file("dist/styles/layout-grid.css").text();
const items = `
  <div class="mtrl-col-span-12"></div>
  <div class="mtrl-col-span-1"></div>
  <div class="mtrl-col-span-3"></div>
  <div class="mtrl-col-span-full"></div>
`;

const measure = (page: Page) => page.locator("#grid").evaluate(grid => {
  const { gridTemplateColumns, paddingInlineStart, rowGap, direction } = getComputedStyle(grid);
  const tracks = gridTemplateColumns.split(" ").map(parseFloat);
  const box = grid.getBoundingClientRect();
  const [whole, first, second, full] = Array.from(grid.children, node => node.getBoundingClientRect());
  return {
    tracks,
    margin: parseFloat(paddingInlineStart),
    rowGap: parseFloat(rowGap),
    inlineGap: direction === "rtl" ? first!.left - second!.right : second!.left - first!.right,
    firstStart: direction === "rtl" ? box.right - first!.right : first!.left - box.left,
    width: box.width,
    whole: whole!.width,
    full: full!.width,
    first: first!.width,
    second: second!.width,
    overflow: grid.scrollWidth > grid.clientWidth,
  };
});

function assertGeometry(result: Awaited<ReturnType<typeof measure>>, columns: number, margin: number, gap = 24) {
  assert.equal(result.tracks.length, columns, "the computed grid has only its explicit columns");
  assert.equal(result.margin, margin);
  assert.equal(result.rowGap, gap);
  assert.equal(result.overflow, false);
  const close = (actual: number, expected: number) => assert(Math.abs(actual - expected) < 0.6, `${actual} ≈ ${expected}`);
  const track = (result.width - 2 * margin - (columns - 1) * gap) / columns;
  for (const width of result.tracks) close(width, track);
  close(result.inlineGap, gap);
  close(result.firstStart, margin);
  close(result.first, track);
  close(result.second, 3 * track + 2 * gap);
  close(result.whole, result.width - 2 * margin);
  close(result.full, result.whole);
}

test("the linked grid paints without script and follows the exact viewport bands", async ({ launchBrowser }) => {
  const css = await sheet();
  const browser = await launchBrowser();
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.route(`${origin}**`, async route => {
      if (route.request().url().endsWith("/layout-grid.css")) {
        await route.fulfill({ contentType: "text/css", body: css });
        return;
      }
      await route.fulfill({ contentType: "text/html", body: `
        <!doctype html><link rel="stylesheet" href="layout-grid.css">
        <style>body { margin: 0 } #grid > * { min-height: 10px }</style>
        <div id="grid" class="mtrl-layout-grid">${items}</div>
      ` });
    });
    await page.goto(origin);
    for (const [width, columns, margin] of [
      [599, 4, 16], [600, 8, 24], [839, 8, 24], [840, 8, 24],
      [1199, 8, 24], [1200, 12, 24], [1599, 12, 24], [1600, 12, 24],
    ] as const) {
      await page.setViewportSize({ width, height: 600 });
      assertGeometry(await measure(page), columns, margin);
    }
  } finally {
    await context.close();
  }
});

test("named containers control the grid in RTL even across a nested container", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 600 });
  await page.setContent(`<!doctype html><style>${await sheet()}</style>
    <div id="box" class="mtrl-layout-container" dir="rtl" style="width: 420px">
      <div style="container-type: inline-size; max-width: 420px">
        <div id="grid" class="mtrl-layout-grid mtrl-layout-grid--container">${items}</div>
      </div>
    </div>
  `);
  assertGeometry(await measure(page), 4, 16);
  const setWidth = (width: number) => page.locator("#box").evaluate((box, width) => {
    box.style.width = `${width}px`;
  }, width);
  await setWidth(600);
  assertGeometry(await measure(page), 8, 24);
  await page.locator("#box").evaluate(box => box.style.setProperty("--mtrl-space-300", "20px"));
  assertGeometry(await measure(page), 8, 20, 20);
  await setWidth(80);
  const narrow = await measure(page);
  assert.equal(narrow.tracks.length, 4);
  assert.equal(narrow.overflow, false);
});

test("a pane grid follows usable pane width without adding margins", async ({ page }) => {
  const [grid, scaffold] = await Promise.all([sheet(), Bun.file("dist/elements/css/scaffold.css").text()]);
  registerStyles({ scaffold });
  const markup = renderScaffold({ layout: "single-pane" }, `
    <div slot="main" id="grid" class="mtrl-layout-grid mtrl-layout-grid--pane">${items}</div>
  `);
  await page.setViewportSize({ width: 1600, height: 600 });
  await page.setContent(`<!doctype html><style>${grid}</style>
    <div id="frame" style="width: 540px; height: 260px">${markup}</div>
  `);
  assertGeometry(await measure(page), 4, 0);
  await page.locator("#frame").evaluate(frame => { frame.style.width = "840px"; });
  assertGeometry(await measure(page), 8, 0);
});
