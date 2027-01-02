// bun run scaffold-reflow:check (Chromium, Firefox and WebKit)
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { renderScaffold } from "../src/components/scaffold/server";
import { registerStyles } from "../src/elements/styles";
import type { ScaffoldElement } from "../src/components/scaffold/element";

import type { Browser, Page } from "./fixtures";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
const directions = ["ltr", "rtl"] as const;
type Direction = typeof directions[number];
const paneContent = ["main", "supporting"].map((name) =>
  `<div slot="${name}"><button id="${name}">${name}</button><div class="scroll-content"></div></div>`,
).join("");
const fixtureStyles = `
  body { margin: 0 }
  .scroll-content { height: 900px }
  :is(#main, #supporting) { position: sticky; top: 0 }
`;

const compile = (entry: string): string => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;

const browserEntry = async (): Promise<string> => {
  const entry = resolve(root, "scaffold-reflow-entry.ts");
  const build = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "scaffold-reflow-check",
      setup(plugin) {
        plugin.onResolve({ filter: /scaffold-reflow-entry\.ts$/ }, () => ({ path: entry }));
        plugin.onLoad({ filter: /scaffold-reflow-entry\.ts$/ }, () => ({
          contents: `
import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
import { createScaffold } from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/index.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
registerStyles({ scaffold: ${JSON.stringify(shadowCss)} });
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

const settle = (page: Page) =>
  page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const open = async (
  browser: Browser, js: string, width: number, direction: Direction, markup: string,
): Promise<Page> => {
  const page = await browser.newPage({ viewport: { width: 2000, height: 600 }, reducedMotion: "reduce" });
  await page.setContent(
    `<!doctype html><style>${fixtureStyles}.frame{width:${width}px;height:400px;direction:${direction}}</style>` +
    `<div class="frame">${markup}</div>`,
  );
  await page.addScriptTag({ content: js });
  await settle(page);
  return page;
};

const measure = (page: Page) => page.locator("m-scaffold").evaluate((element: ScaffoldElement) => {
  const box = (name: string) => {
    const pane = element.shadowRoot!.querySelector(`.mtrl-scaffold__pane--${name}`)!;
    return pane.getClientRects().length ? pane.getBoundingClientRect().toJSON() as DOMRect : null;
  };
  const main = box("main");
  const supporting = box("supporting");
  return {
    visible: element.visible,
    stacked: !!(main && supporting && supporting.top >= main.bottom && supporting.left === main.left),
  };
});

const resize = async (page: Page, width: number) => {
  await page.locator(".frame").evaluate((frame: HTMLElement, value) => { frame.style.width = `${value}px`; }, width);
  await settle(page);
};

const paneState = (page: Page, scroll?: [number, number]) =>
  page.locator("m-scaffold").evaluate((host: ScaffoldElement, offsets) => {
    const offsetsNow = ["main", "supporting"].map((name, index) => {
      const pane = host.shadowRoot!.querySelector<HTMLElement>(`.mtrl-scaffold__pane--${name}`)!;
      if (offsets) pane.scrollTop = offsets[index]!;
      return pane.scrollTop;
    });
    return { offsets: offsetsNow, focused: document.activeElement?.id };
  }, scroll);

const firstPaint = async (browser: Browser, js: string, direction: Direction) => {
  for (const width of [560, 1000]) {
    const server = renderScaffold({ layout: "supporting-pane", reflow: true }, paneContent);
    const authored = `<m-scaffold layout="supporting-pane" reflow>${paneContent}</m-scaffold>`;
    for (const markup of [server, authored]) {
      const page = await browser.newPage({ viewport: { width: 1200, height: 600 }, reducedMotion: "reduce" });
      try {
        await page.setContent(
          `<!doctype html><style>${css}${fixtureStyles}.frame{width:${width}px;height:400px;direction:${direction}}</style>` +
          `<div class="frame">${markup}</div>`,
        );
        const boxes = () => page.locator("m-scaffold > div[slot]").evaluateAll((nodes) => nodes.map((node) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return { x, y, width, height };
        }));
        const before = await boxes();
        await page.addScriptTag({ content: js });
        await settle(page);
        assert.equal(await page.locator("[dir]").count(), 0, "direction is CSS-only");
        // Compare the painted content position and width. A handwritten preview owns
        // its scrollports until upgrade, when the shadow pane cells take over.
        const position = ({ x, y, width }: typeof before[number]) => ({ x, y, width });
        assert.deepEqual((await boxes()).map(position), before.map(position),
          `${markup === server ? "SSR" : "authored"} ${width}px: same pane positions and widths on upgrade`);
        assert.equal((await measure(page)).stacked, width === 560);
      } finally {
        await page.close();
      }
    }
  }
};

const customFirstPaint = async (browser: Browser, js: string, direction: Direction) => {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  try {
    const markup = renderScaffold({
      layout: "supporting-pane", reflow: true, "supporting-position": "leading",
      "fixed-pane-width": 216, "two-pane-min-width": 560,
      "pane-bars": "main-top supporting-bottom",
    }, paneContent + '<div slot="main-top">Main bar</div><div slot="supporting-bottom">Supporting bar</div>');
    await page.setContent(`<!doctype html><style>${fixtureStyles}.frame{width:600px;height:400px;direction:${direction}}</style><div class="frame">${markup}</div>`);
    const rows = () => page.locator("m-scaffold").evaluate((host) => {
      const blocks = host.shadowRoot!.querySelectorAll(".mtrl-scaffold__pane, .mtrl-scaffold__pane-bar");
      return Array.from(blocks, (node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x, y, width, height };
      });
    });
    const before = await rows();
    assert.equal(before.length, 4);
    for (let index = 1; index < before.length; index++) {
      const previous = before[index - 1]!;
      const current = before[index]!;
      assert(current.y >= previous.y + previous.height, "leading pane and its bar precede the second pane and its bar");
    }
    await page.addScriptTag({ content: js });
    await settle(page);
    assert.deepEqual(await rows(), before, "custom fit and pane bars match SSR after upgrade");
    await resize(page, 620);
    const wide = await rows();
    assert.equal(wide[0]!.width, 216);
    assert(direction === "rtl" ? wide[0]!.x > wide[3]!.x : wide[0]!.x < wide[3]!.x);
  } finally {
    await page.close();
  }
};

const factory = async (browser: Browser, js: string, direction: Direction) => {
  const page = await open(browser, js, 560, direction, "");
  try {
    await page.addStyleTag({ content: css });
    const result = await page.evaluate(() => {
      const create = (window as unknown as { createScaffold: typeof import("../src/components/scaffold").createScaffold }).createScaffold;
      const frame = document.querySelector<HTMLElement>(".frame")!;
      const visible = (reflow: boolean) => {
        const scaffold = create({ layout: "supporting-pane", reflow, container: frame });
        const panes = scaffold.getVisible();
        scaffold.destroy();
        return panes;
      };
      return { default: visible(false), reflow: visible(true) };
    });
    assert.deepEqual(result, { default: ["main"], reflow: ["main", "supporting"] });
  } finally {
    await page.close();
  }
};

let css: string;
let shadowCss: string;
let js: string;
test.beforeAll(async () => {
css = compile("components/scaffold");
shadowCss = compile("components/scaffold-shadow");
registerStyles({ scaffold: shadowCss });
js = await browserEntry();
});

test("scaffold reflow", async ({ launchBrowser, browserName: engine }) => {
let failures = 0;
  const browser = await launchBrowser();
  try {
    for (const direction of directions) {
      const page = await open(browser, js, 1000, direction,
        `<m-scaffold layout="supporting-pane" reflow>${paneContent}</m-scaffold>`);
      try {
        assert.deepEqual((await measure(page)).visible, ["main", "supporting"]);
        await page.locator("#supporting").focus();
        const expected = { offsets: [44, 78], focused: "supporting" };
        assert.deepEqual(await paneState(page, [44, 78]), expected);
        await resize(page, 560);
        const actual = await measure(page);
        console.log(`${engine} ${direction}: narrow ${JSON.stringify(actual)}`);
        assert.deepEqual(actual, { visible: ["main", "supporting"], stacked: true });
        assert.deepEqual(await paneState(page), expected, "keeps focus and both scroll offsets when stacking");
        await resize(page, 1000);
        assert.deepEqual(await paneState(page), expected, "keeps focus and both scroll offsets when unstacking");
        assert.equal((await measure(page)).stacked, false);
        await resize(page, 560);
        await page.locator("#main").focus();
        await page.keyboard.press("Tab");
        assert.equal((await paneState(page)).focused, "supporting", "Tab follows the stacked pane order");
        await page.keyboard.press("Shift+Tab");
        assert.equal((await paneState(page)).focused, "main", "Shift+Tab reverses the stacked pane order");
        await firstPaint(browser, js, direction);
        await customFirstPaint(browser, js, direction);
        await factory(browser, js, direction);
        console.log(`${engine} ${direction}: PASS resize, focus order, scroll retention, first paint, factory`);
      } catch (error) {
        failures++;
        console.error(`${engine} ${direction}: ${error}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
assert.equal(failures, 0, "scaffold reflow failures");
});

const listDetailContent = ["list", "detail"].map(name => `<button slot="${name}">${name}</button>`).join("");
const readVisible = (page: Page) => page.locator("m-scaffold").evaluate((element: ScaffoldElement) => element.visible);
const observeChanges = (page: Page, clearPayload = false) =>
  page.locator("m-scaffold").evaluateHandle((element, clear) => {
    const changes: { pane: string; visible: string[] }[] = [];
    element.addEventListener("panechange", event => {
      const { pane, visible } = (event as CustomEvent<{ pane: string; visible: string[] }>).detail;
      changes.push({ pane, visible: [...visible] });
      if (clear) visible.length = 0;
    });
    return changes;
  }, clearPayload);

test("scaffold panechange reports each real visibility change under reflow", async ({ launchBrowser }) => {
  const browser = await launchBrowser();
  for (const direction of directions) {
    for (const pane of ["list", "detail"]) {
      for (const reflow of [true, false]) {
        const page = await open(browser, js, 1000, direction, renderScaffold({ layout: "list-detail", pane, reflow }, listDetailContent));
        try {
          const events = await observeChanges(page);
          const both = ["list", "detail"];
          assert.deepEqual(await readVisible(page), both);
          for (const [width, size] of [[700, "medium"], [500, "compact"], [1000, "expanded"]] as const) {
            await resize(page, width);
            await page.waitForFunction(expected => document.querySelector("m-scaffold")?.getAttribute("size") === expected, size, { timeout: 5000 });
            const visible = reflow || size === "expanded" ? both : [pane];
            assert.deepEqual(await readVisible(page), visible, `${direction}, ${pane}, reflow=${reflow} at ${width}px`);
            const expected = reflow ? [] : [{ pane, visible: [pane] }];
            if (!reflow && size === "expanded") expected.push({ pane, visible: both });
            assert.deepEqual(await events.jsonValue(), expected, `${direction}, ${pane}, reflow=${reflow} events at ${width}px`);
          }
        } finally {
          await page.close();
        }
      }
    }
  }
});

test("scaffold panechange follows reporting and silent selection writes", async ({ launchBrowser }) => {
  const browser = await launchBrowser();
  for (const width of [500, 700]) {
    for (const write of ["show", "property"]) {
      const page = await open(browser, js, width, "ltr", renderScaffold({ layout: "list-detail" }, listDetailContent));
      try {
        const events = await observeChanges(page);
        await page.locator("m-scaffold").evaluate((element: ScaffoldElement, kind) => {
          if (kind === "show") element.show("detail");
          else element.pane = "detail";
        }, write);
        await resize(page, width + 10);
        assert.deepEqual(await readVisible(page), ["detail"]);
        const expected = write === "show" ? [{ pane: "detail", visible: ["detail"] }] : [];
        assert.deepEqual(await events.jsonValue(), expected, `${write} at ${width}px`);
      } finally {
        await page.close();
      }
    }
  }
});

test("scaffold panechange keeps a private comparison snapshot", async ({ launchBrowser }) => {
  const browser = await launchBrowser();
  const page = await open(browser, js, 1000, "ltr", renderScaffold({ layout: "list-detail" }, listDetailContent));
  try {
    const events = await observeChanges(page, true);
    await resize(page, 700);
    assert.deepEqual(await events.jsonValue(), [{ pane: "list", visible: ["list"] }]);
    await resize(page, 710);
    assert.deepEqual(await readVisible(page), ["list"]);
    assert.deepEqual(await events.jsonValue(), [{ pane: "list", visible: ["list"] }]);
  } finally {
    await page.close();
  }
});
