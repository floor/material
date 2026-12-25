// The 1px lines of tabs, the drawer and search: painted thickness and
// customisation at fractional zoom in Chromium, Firefox and WebKit.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { engines, test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
let css: string;

test.beforeAll(() => {
  css = compileString(
    '@use "themes/baseline"; @use "components/tabs"; @use "components/drawer"; @use "components/search";',
    { loadPaths: [resolve(root, "src/styles")], logger: Logger.silent },
  ).css;
});

engines("chromium", "firefox", "webkit");

type Line = { name: string; selector: string; classSelector: string; rgb: readonly number[]; baseTop: number; markup: string };

const lines: Line[] = [
  {
    name: "tabs", selector: "#tabs-line", classSelector: ".mtrl-tabs__divider", rgb: [30, 140, 40], baseTop: 80,
    markup: '<div class="mtrl-tabs mtrl-tabs--primary" style="position:relative;width:320px;height:48px"><div class="mtrl-tabs__divider" id="tabs-line"></div></div>',
  },
  {
    name: "drawer", selector: "#drawer-line", classSelector: ".mtrl-drawer__divider", rgb: [191, 0, 50], baseTop: 180,
    markup: '<div class="mtrl-drawer" style="width:320px"><div class="mtrl-drawer__divider" id="drawer-line"></div></div>',
  },
  {
    name: "search", selector: "#search-line", classSelector: ".mtrl-search__divider", rgb: [191, 0, 50], baseTop: 280,
    markup: '<div class="mtrl-search" style="width:320px"><div class="mtrl-search__divider" id="search-line"></div></div>',
  },
  {
    name: "search-suggestion", selector: "#suggestion-line", classSelector: ".mtrl-search__suggestion-divider", rgb: [0, 100, 120], baseTop: 380,
    markup: '<div class="mtrl-search" style="width:320px"><div class="mtrl-search__suggestion-divider" id="suggestion-line"></div></div>',
  },
];

const pageHtml = () => `<!doctype html><html><head><meta charset="utf-8"><style>
html, body { margin: 0; background: white; }
${css}
:root {
  --mtrl-sys-color-outline: rgb(191, 0, 50);
  --mtrl-sys-color-outline-variant: rgb(0, 100, 120);
  --mtrl-sys-color-surface-variant: rgb(30, 140, 40);
}
</style></head><body>
${lines.map(line => `<div id="host-${line.name}" style="position:absolute;left:40px;top:${line.baseTop}px;width:320px">${line.markup}</div>`).join("\n")}
</body></html>`;

const frames = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

async function thickness(page: Page, rgb: readonly number[], selector: string) {
  const shot = (await page.screenshot({ scale: "device" })).toString("base64");
  return page.evaluate(async ({ shot, rgb, selector }) => {
    const img = new Image();
    img.src = "data:image/png;base64," + shot;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(img, 0, 0);
    const line = document.querySelector(selector)!;
    const rect = line.getBoundingClientRect();
    const scale = window.devicePixelRatio;
    const start = Math.floor(rect.top * scale) - 2;
    const length = Math.ceil(rect.height * scale) + 4;
    const at = (fraction: number) => {
      const x = Math.floor((rect.left + rect.width * fraction) * scale);
      const pixels = context.getImageData(x, start, 1, length).data;
      return Array.from({ length }, (_, row) => row)
        .filter(row => rgb.every((channel, i) => Math.abs(pixels[row * 4 + i]! - channel) <= 3))
        .length;
    };
    const style = getComputedStyle(line);
    return {
      rect: { top: Math.round(rect.top * 100) / 100, height: Math.round(rect.height * 100) / 100 },
      css: { height: style.height, borderTop: style.borderTopWidth, boxSizing: style.boxSizing, background: style.backgroundColor },
      thickness: [at(0.25), at(0.5), at(0.75)],
    };
  }, { shot, rgb, selector });
}

const heights = (page: Page): Promise<number[]> => page.evaluate((selectors) =>
  selectors.map(selector => document.querySelector(selector)!.getBoundingClientRect().height),
  lines.map(line => line.selector));

const rgbOf = (value: string): number[] | null => {
  const match = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
};

test("lines paint evenly at fractional zoom and keep user overrides", async ({ browserName, launchBrowser }) => {
  const chromium = browserName === "chromium";
  const browser = await launchBrowser(chromium
    ? { args: ["--force-device-scale-factor=2", "--window-size=760,700"] }
    : {});
  const context = await browser.newContext({
    reducedMotion: "reduce",
    ...(chromium ? { viewport: null } : { viewport: { width: 760, height: 700 }, deviceScaleFactor: 2 }),
  });
  const page = await context.newPage();
  try {
    assert.equal(await page.evaluate(() => devicePixelRatio), 2);
    await page.setContent(pageHtml());
    assert.ok(css.length > 0);
    const first = new Map<string, number>();
    const readings: Array<{ line: string; zoom: number; offset: number; thickness: number[] }> = [];
    const failures: string[] = [];
    for (const zoom of [1, 0.7, 0.9, 1.1]) {
      for (const offset of [0, 0.25, 0.5, 0.75]) {
        await page.evaluate(({ zoom, offset, lines }) => {
          document.documentElement.style.zoom = String(zoom);
          for (const line of lines) {
            (document.getElementById(`host-${line.name}`) as HTMLElement).style.top = `${line.baseTop + offset}px`;
          }
          document.body.getBoundingClientRect();
        }, { zoom, offset, lines });
        await frames(page);
        for (const line of lines) {
          const measured = await thickness(page, line.rgb, line.selector);
          readings.push({ line: line.name, zoom, offset, thickness: measured.thickness });
          if (!measured.thickness.every(count => count === measured.thickness[0])) {
            failures.push(`${browserName} ${line.name} at zoom ${zoom} offset ${offset}: uneven across width ${JSON.stringify(measured.thickness)}`);
          }
          if (!(measured.thickness[0]! > 0)) {
            failures.push(`${browserName} ${line.name} at zoom ${zoom} offset ${offset}: line not painted`);
          }
          const key = `${line.name}/${zoom}`;
          if (!first.has(key)) first.set(key, measured.thickness[0]!);
          if (measured.thickness[0] !== first.get(key)) {
            failures.push(`${browserName} ${line.name} at zoom ${zoom} offset ${offset}: thickness ${measured.thickness[0]} changed from ${first.get(key)} with the fractional position`);
          }
        }
      }
    }
    console.log(`${browserName} fractional readings: ${JSON.stringify(readings)}`);
    assert.deepEqual(failures, [], failures.join("\n"));
  } finally {
    await context.close();
  }

  const normalBrowser = chromium
    ? await launchBrowser({ args: ["--force-device-scale-factor=1", "--window-size=760,700"] })
    : browser;
  const normalOptions = chromium ? { viewport: null } : { viewport: { width: 760, height: 700 }, deviceScaleFactor: 1 };
  const normalContext = await normalBrowser.newContext({ ...normalOptions, reducedMotion: "reduce" });
  const normalPage = await normalContext.newPage();
  try {
    assert.equal(await normalPage.evaluate(() => devicePixelRatio), 1);
    const userSelectors = lines.map(line => line.classSelector).join(", ");
    const customColor = [0, 130, 30] as const;

    await normalPage.setContent(pageHtml());
    assert.deepEqual(await heights(normalPage), [1, 1, 1, 1], "100% zoom keeps the 1px boxes");
    await normalPage.addStyleTag({ content: `${userSelectors} { background-color: rgb(${customColor.join(",")}); }` });
    for (const line of lines) {
      assert.deepEqual((await thickness(normalPage, customColor, line.selector)).thickness, [1, 1, 1],
        `${browserName} ${line.name}: a user can recolour the line with the same specificity`);
    }
    await normalPage.addStyleTag({ content: `${userSelectors} { height: 2px; }` });
    assert.deepEqual(await heights(normalPage), [2, 2, 2, 2], "a custom height includes the border");
    for (const line of lines) {
      assert.deepEqual((await thickness(normalPage, customColor, line.selector)).thickness, [2, 2, 2],
        `${browserName} ${line.name}: the custom background fills the taller box`);
    }

    await normalPage.setContent(pageHtml());
    await normalPage.addStyleTag({ content: `${userSelectors} { border-top-color: rgb(${customColor.join(",")}); }` });
    for (const line of lines) {
      assert.deepEqual((await thickness(normalPage, customColor, line.selector)).thickness, [1, 1, 1],
        `${browserName} ${line.name}: a user can colour the border`);
    }
  } finally {
    await normalContext.close();
  }

  const forcedContext = await normalBrowser.newContext({
    ...normalOptions, reducedMotion: "reduce", forcedColors: "active",
  });
  const forcedPage = await forcedContext.newPage();
  try {
    await forcedPage.setContent(pageHtml());
    assert(await forcedPage.evaluate(() => matchMedia("(forced-colors: active)").matches));
    for (const line of lines) {
      const forced = await forcedPage.locator(line.selector).evaluate(element => {
        const style = getComputedStyle(element);
        return { background: style.backgroundColor, border: style.borderTopColor, color: style.color };
      });
      const ink = rgbOf(forced.background) ?? rgbOf(forced.border) ?? rgbOf(forced.color);
      assert(ink, `${browserName} ${line.name}: no forced-colors ink in ${JSON.stringify(forced)}`);
      const measured = await thickness(forcedPage, ink, line.selector);
      assert.deepEqual(measured.thickness, [1, 1, 1],
        `${browserName} ${line.name}: forced-colors line ${JSON.stringify(forced)} thickness ${JSON.stringify(measured.thickness)}`);
    }
  } finally {
    await forcedContext.close();
    await normalBrowser.close();
  }
});
