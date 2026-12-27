// Docked toolbar with arrangement="center" shrinks its 32 px gap down to the
// 4 px floor when items do not fit, without changing geometry where 32 px fits.
// Issue #2351; M3 Toolbars guidelines (read 2026-12-27): minimum 16 dp leading
// and trailing padding, 32 dp default gap; Compose DockedToolbarTokens
// ContainerMinSpacing = 4 dp.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import { registerStyles } from "../src/elements/styles";
import { renderElement } from "../src/ssr/index";
import { engines, test } from "./fixtures";

const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>';

let js: string;
let pageCss: string;
let sheets: { "icon-button": string; toolbar: string; ripple: string };

engines("chromium", "firefox", "webkit");

test.beforeAll(async () => {
  const entry = resolve("toolbar-center-narrow-gap.entry.ts");
  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "esm",
    minify: true,
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /toolbar-center-narrow-gap\.entry\.ts$/ }, () => ({ path: entry }));
        build.onLoad({ filter: /toolbar-center-narrow-gap\.entry\.ts$/ }, () => ({
          contents: `
            import createToolbar from "./src/components/toolbar";
            import createIconButton from "./src/components/icon-button";
            import { defineToolbar, defineIconButton, registerStyles } from "./src/elements";
            window.createToolbar = createToolbar;
            window.createIconButton = createIconButton;
            window.defineToolbar = defineToolbar;
            window.defineIconButton = defineIconButton;
            window.registerStyles = registerStyles;
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
  pageCss = sass.compileString(
    directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()),
    sassOptions(),
  ).css;
  sheets = {
    "icon-button": sass.compileString(`@use "components/icon-button";`, sassOptions()).css,
    toolbar: sass.compileString(`@use "components/toolbar";`, sassOptions()).css,
    ripple: sass.compileString(`@use "utilities/ripple";`, sassOptions()).css,
  };
  registerStyles(sheets);
});

type Reading = {
  barLeft: number;
  barRight: number;
  barWidth: number;
  items: Array<{ left: number; right: number; width: number }>;
  gaps: number[];
  firstClippedLeft: number;
  lastClippedRight: number;
};

test("docked centered toolbar shrinks gap to 4px floor on narrow widths and keeps 32px where it fits", async ({ launchBrowser, browserName }) => {
  const browser = await launchBrowser();
  const page = await browser.newPage();
  const failures: string[] = [];

  const near = (actual: number, expected: number, label: string, tol = 0.5) => {
    if (Math.abs(actual - expected) > tol) {
      failures.push(`${browserName} ${label}: got ${actual}, expected ${expected}`);
    }
  };

  try {
    await page.setContent(`<!doctype html><html data-theme="baseline"><head><style>${pageCss}</style><style>body{margin:0}</style></head><body><div id="mount"></div></body></html>`);
    await page.addScriptTag({ type: "module", content: js });

    const measureFactory = async (width: number, count: number, rtl = false): Promise<Reading> => {
      await page.setViewportSize({ width, height: 400 });
      return page.evaluate(({ count, icon, rtl }) => {
        document.documentElement.dir = rtl ? "rtl" : "ltr";
        const mount = document.querySelector("#mount")!;
        mount.replaceChildren();
        const w = window as unknown as {
          createToolbar: (config: Record<string, unknown>) => { element: HTMLElement };
          createIconButton: (config: Record<string, unknown>) => { element: HTMLElement };
        };
        const items = Array.from({ length: count }, (_, i) =>
          w.createIconButton({ icon, ariaLabel: `Action ${i + 1}` }).element,
        );
        const tb = w.createToolbar({ variant: "docked", arrangement: "center", items });
        mount.append(tb.element);
        const bar = tb.element.querySelector(".mtrl-toolbar__bar") as HTMLElement;
        const barRect = bar.getBoundingClientRect();
        const rects = items
          .map((el) => el.getBoundingClientRect())
          .sort((a, b) => a.left - b.left)
          .map((r) => ({
            left: Math.round(r.left * 100) / 100,
            right: Math.round(r.right * 100) / 100,
            width: Math.round(r.width * 100) / 100,
          }));
        const gaps = rects.slice(1).map((r, i) => Math.round((r.left - rects[i]!.right) * 100) / 100);
        return {
          barLeft: Math.round(barRect.left * 100) / 100,
          barRight: Math.round(barRect.right * 100) / 100,
          barWidth: Math.round(barRect.width * 100) / 100,
          items: rects,
          gaps,
          firstClippedLeft: Math.max(0, Math.round(-rects[0]!.left * 100) / 100),
          lastClippedRight: Math.max(0, Math.round((rects[rects.length - 1]!.right - window.innerWidth) * 100) / 100),
        };
      }, { count, icon: ICON, rtl });
    };

    // 1. 320px with 5 items: no clipping, 16px leading/trailing padding, 22px shrunk gaps
    for (const rtl of [false, true]) {
      const label = rtl ? "320px 5 items RTL" : "320px 5 items";
      const r = await measureFactory(320, 5, rtl);
      near(r.firstClippedLeft, 0, `${label} left clip`);
      near(r.lastClippedRight, 0, `${label} right clip`);
      near(r.barLeft, 16, `${label} bar left`);
      near(r.barRight, 304, `${label} bar right`);
      near(r.items[0]!.left, 16, `${label} first item left`);
      near(r.items[4]!.right, 304, `${label} last item right`);
      for (let i = 0; i < r.gaps.length; i++) {
        near(r.gaps[i]!, 22, `${label} gap[${i}]`);
      }
    }

    // 2. 248px with 5 items: hits exact 4px gap floor (216px = 5*40 + 4*4), 0 clipping
    const floorHit = await measureFactory(248, 5);
    near(floorHit.firstClippedLeft, 0, "248px 5 items left clip");
    near(floorHit.lastClippedRight, 0, "248px 5 items right clip");
    for (let i = 0; i < floorHit.gaps.length; i++) {
      near(floorHit.gaps[i]!, 4, `248px 5 items gap[${i}]`);
    }

    // 3. 220px with 5 items: gap stays floored at 4px (never collapses below 4px)
    const belowFloor = await measureFactory(220, 5);
    for (let i = 0; i < belowFloor.gaps.length; i++) {
      near(belowFloor.gaps[i]!, 4, `220px 5 items gap[${i}]`);
    }

    // 4. Unchanged geometry where 32px fits: 360px (3 items), 400px (5 items), 600px (5 items)
    const r360 = await measureFactory(360, 3);
    near(r360.barLeft, 16, "360px 3 items bar left");
    near(r360.barRight, 344, "360px 3 items bar right");
    near(r360.items[0]!.left, 88, "360px 3 items first left");
    near(r360.items[2]!.right, 272, "360px 3 items last right");
    for (let i = 0; i < r360.gaps.length; i++) near(r360.gaps[i]!, 32, `360px 3 items gap[${i}]`);

    const r400 = await measureFactory(400, 5);
    near(r400.barLeft, 16, "400px 5 items bar left");
    near(r400.barRight, 384, "400px 5 items bar right");
    near(r400.items[0]!.left, 36, "400px 5 items first left");
    near(r400.items[4]!.right, 364, "400px 5 items last right");
    for (let i = 0; i < r400.gaps.length; i++) near(r400.gaps[i]!, 32, `400px 5 items gap[${i}]`);

    const r600 = await measureFactory(600, 5);
    near(r600.barLeft, 16, "600px 5 items bar left");
    near(r600.barRight, 584, "600px 5 items bar right");
    near(r600.items[0]!.left, 136, "600px 5 items first left");
    near(r600.items[4]!.right, 464, "600px 5 items last right");
    for (let i = 0; i < r600.gaps.length; i++) near(r600.gaps[i]!, 32, `600px 5 items gap[${i}]`);

    // 5. <m-toolbar arrangement="center"> (SSR + upgraded) at 320px and 400px
    const escapedIcon = ICON.replaceAll('"', "&quot;");
    const ssrHtml = renderElement(
      "m-toolbar",
      { variant: "docked", arrangement: "center" },
      Array.from({ length: 5 }, (_, i) =>
        `<m-icon-button aria-label="Action ${i + 1}" icon="${escapedIcon}"></m-icon-button>`,
      ).join(""),
    );
    await page.setViewportSize({ width: 320, height: 400 });
    await page.setContent(`<!doctype html><html data-theme="baseline"><head><style>${pageCss}</style><style>body{margin:0}</style></head><body>${ssrHtml}</body></html>`);
    await page.addScriptTag({ type: "module", content: js });
    await page.evaluate((s) => {
      const w = window as unknown as {
        registerStyles: (css: Record<string, string>) => void;
        defineIconButton: () => void;
        defineToolbar: () => void;
      };
      w.registerStyles(s);
      w.defineIconButton();
      w.defineToolbar();
    }, sheets);
    await page.waitForFunction(() => customElements.get("m-toolbar") && customElements.get("m-icon-button"));

    const measureElement = async (width: number) => {
      await page.setViewportSize({ width, height: 400 });
      return page.evaluate(() => {
        const host = document.querySelector("m-toolbar")!;
        const rects = Array.from(host.querySelectorAll("m-icon-button"))
          .map((el) => el.getBoundingClientRect())
          .sort((a, b) => a.left - b.left)
          .map((r) => ({ left: Math.round(r.left * 100) / 100, right: Math.round(r.right * 100) / 100 }));
        const gaps = rects.slice(1).map((r, i) => Math.round((r.left - rects[i]!.right) * 100) / 100);
        return {
          firstLeft: rects[0]!.left,
          lastRight: rects[rects.length - 1]!.right,
          gaps,
          lastClippedRight: Math.max(0, Math.round((rects[rects.length - 1]!.right - window.innerWidth) * 100) / 100),
        };
      });
    };

    const el320 = await measureElement(320);
    near(el320.lastClippedRight, 0, "<m-toolbar> 320px right clip");
    near(el320.firstLeft, 16, "<m-toolbar> 320px first left");
    near(el320.lastRight, 304, "<m-toolbar> 320px last right");
    for (let i = 0; i < el320.gaps.length; i++) near(el320.gaps[i]!, 22, `<m-toolbar> 320px gap[${i}]`);

    const el400 = await measureElement(400);
    near(el400.firstLeft, 36, "<m-toolbar> 400px first left");
    near(el400.lastRight, 364, "<m-toolbar> 400px last right");
    for (let i = 0; i < el400.gaps.length; i++) near(el400.gaps[i]!, 32, `<m-toolbar> 400px gap[${i}]`);
  } finally {
    await page.close();
    await browser.close();
  }

  assert.equal(failures.length, 0, failures.join("\n"));
});
