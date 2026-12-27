// Bottom app bar height with and without a FAB. Material 3 Toolbars specs
// (https://m3.material.io/components/toolbars/specs, read 2026-12-27) show
// the baseline bottom app bar at a single 80dp height for every configuration;
// the 72dp md.comp.bottom-app-bar.with-fab.container.height token is
// deprecated with "use md.comp.bottom-app-bar.container.height instead".
// The upgraded factory, the opt-in toolbar facade and the element are
// measured, including the hand-written element before upgrade.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { baseStyles, componentStyles } from "../scripts/style-manifest";
import { bottomAppBarToolbarCss } from "../scripts/bottom-app-bar-toolbar-style";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
const compile = (...entries: string[]): string => sass.compileString(
  entries.map((entry) => `@use "${entry}";`).join("\n"),
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;

let baseCss: string;
let preupgradeCss: string;
let barCss: string;
let toolbarCss: string;
let toolbarCompatCss: string;
let js: string;

const action = '<button class="action" type="button" aria-label="More">…</button>';
const fab = '<button class="fab" slot="fab" type="button" aria-label="Add">+</button>';

test.beforeAll(async () => {
  baseCss = compile(...baseStyles);
  preupgradeCss = compile("preupgrade");
  barCss = compile(componentStyles["bottom-app-bar"].source);
  toolbarCss = compile(componentStyles["toolbar"].source);
  toolbarCompatCss = bottomAppBarToolbarCss(barCss);
  const sheets = { "bottom-app-bar": barCss };
  const built = await Bun.build({
    entrypoints: ["bottom-app-bar-fab-height-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "bottom-app-bar-fab-height",
      setup(plugin) {
        plugin.onResolve({ filter: /^bottom-app-bar-fab-height-entry\.ts$/ }, () => ({
          path: resolve(root, "bottom-app-bar-fab-height-entry.ts"),
        }));
        plugin.onLoad({ filter: /bottom-app-bar-fab-height-entry\.ts$/ }, () => ({
          loader: "ts",
          contents: `import { createBottomAppBar } from ${JSON.stringify(resolve(root, "src/components/bottom-app-bar/index.ts"))};
import { createBottomAppBarToolbar } from ${JSON.stringify(resolve(root, "src/components/bottom-app-bar-toolbar/index.ts"))};
import { defineBottomAppBar } from ${JSON.stringify(resolve(root, "src/elements/bottom-app-bar.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
registerStyles(${JSON.stringify(sheets)});
const makeFab = () => {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", "Add");
  button.textContent = "+";
  button.style.cssText = "width:56px;height:56px;padding:0;border:0;border-radius:16px";
  return button;
};
const makeAction = () => {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", "More");
  button.textContent = "…";
  return button;
};
window.bars = {
  upgrade: () => defineBottomAppBar(),
  mountFactories: () => {
    const mount = (id, factory, fabText) => {
      const stage = document.getElementById(id);
      const bar = factory();
      bar.addAction(makeAction());
      if (fabText) { const element = makeFab(); element.textContent = fabText; bar.addFab(element); }
      stage.append(bar.element);
    };
    for (const [id, bar, withFab] of [
      ["factory-plain", createBottomAppBar({}), false],
      ["factory-end", createBottomAppBar({ hasFab: true }), true],
      ["factory-center", createBottomAppBar({ hasFab: true, fabPosition: "center" }), true],
      ["factory-late", createBottomAppBar({}), true],
      ["toolbar-plain", createBottomAppBarToolbar({}), false],
      ["toolbar-end", createBottomAppBarToolbar({ hasFab: true }), true],
      ["toolbar-late", createBottomAppBarToolbar({}), true],
    ]) {
      bar.addAction(makeAction());
      if (withFab) bar.addFab(makeFab());
      document.getElementById(id).append(bar.element);
    }
  },
};
`,
        }));
      },
    }],
  });
  assert(built.success, String(built.logs));
  js = await built.outputs[0]!.text();
});

declare global {
  interface Window {
    bars: { upgrade: () => void; mountFactories: () => void };
  }
}

const stage = (id: string, markup = "") =>
  `<div class="stage" id="${id}">${markup}</div>`;

const fixtureHtml = `
${stage("factory-plain")}
${stage("factory-end")}
${stage("factory-center")}
${stage("factory-late")}
${stage("toolbar-plain")}
${stage("toolbar-end")}
${stage("toolbar-late")}
${stage("element-plain", `<m-bottom-app-bar>${action}</m-bottom-app-bar>`)}
${stage("element-end", `<m-bottom-app-bar>${action}${fab}</m-bottom-app-bar>`)}
${stage("element-center", `<m-bottom-app-bar fab-position="center">${action}${fab}</m-bottom-app-bar>`)}
`;

const pageCss = (): string => `
${baseCss}${preupgradeCss}
body{margin:0}
.stage{position:relative;width:360px;height:120px;margin-bottom:8px;background:#eee}
.action{width:40px;height:40px;padding:0;border:0}
.fab{width:56px;height:56px;padding:0;border:0;border-radius:16px}
`;

test("bottom app bar is 80px with and without a FAB", async ({ launch, browserName: engine }) => {
  const handle = engine === "chromium"
    ? await launch({ viewport: { width: 420, height: 1500 } })
    : await launch();
  const context: BrowserContext | null = engine === "chromium" ? handle as BrowserContext : null;
  const browser: Browser | null = engine === "chromium" ? null : handle as Browser;
  const failures: string[] = [];
  try {
    const open = async (withScript: boolean) => {
      const page = context
        ? await context.newPage()
        : await browser!.newPage({ viewport: { width: 420, height: 1500 } });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"><style>${pageCss()}</style></head><body>${fixtureHtml}</body></html>`);
      await page.evaluate(() => document.fonts.ready);
      if (withScript) {
        await page.addStyleTag({ content: barCss + "\n" + toolbarCompatCss + "\n" + toolbarCss });
        await page.addScriptTag({ content: js });
        await page.evaluate(() => window.bars.mountFactories());
      }
      return page;
    };

    // Hand-written element before upgrade, then after upgrade.
    const page = await open(false);
    try {
      const readBefore = await page.evaluate(() => {
        const anchored = CSS.supports("anchor-scope", "--bottom-app-bar");
        return Array.from(document.querySelectorAll<HTMLElement>("m-bottom-app-bar")).map((host) => {
          const style = getComputedStyle(host);
          const before = getComputedStyle(host, "::before");
          const rect = host.getBoundingClientRect();
          const height = parseFloat(style.height);
          // Under anchor positioning the surface is the ::before pseudo-element;
          // without it the host itself is the bar.
          const surfaceHeight = anchored ? parseFloat(before.height) : rect.height;
          return {
            id: host.parentElement!.id,
            withFab: host.querySelector('[slot="fab"]') !== null,
            anchored,
            hostHeight: height,
            rectHeight: rect.height,
            beforeHeight: before.height,
            height: surfaceHeight,
            paddingLeft: style.paddingLeft,
            paddingRight: style.paddingRight,
          };
        });
      });
      if (readBefore.length !== 3) failures.push(`${engine} pre-upgrade: found ${readBefore.length} bottom app bars, expected 3`);
      for (const row of readBefore) {
        const expected = 80;
        if (!Number.isFinite(row.height)) {
          failures.push(`${engine} ${row.id} pre-upgrade: unreadable surface height (host ${row.hostHeight}px, ::before ${row.beforeHeight}, rect ${row.rectHeight}, anchored=${row.anchored})`);
        } else if (Math.abs(row.height - expected) > 0.5) {
          failures.push(`${engine} ${row.id} pre-upgrade: height ${row.height}px, expected ${expected}px (host ${row.hostHeight}px, ::before ${row.beforeHeight}, rect ${row.rectHeight}, anchored=${row.anchored})`);
        }
      }
      await page.addScriptTag({ content: js });
      await page.evaluate(() => window.bars.upgrade());
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      const readElement = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>("m-bottom-app-bar")).map((host) => {
        const bar = host.shadowRoot!.querySelector<HTMLElement>(".mtrl-bottom-app-bar")!;
        const style = getComputedStyle(bar);
        return {
          id: host.parentElement!.id,
          withFab: bar.classList.contains("mtrl-bottom-app-bar--with-fab"),
          height: bar.getBoundingClientRect().height,
          paddingLeft: style.paddingLeft,
          paddingRight: style.paddingRight,
        };
      }));
      for (const row of readElement) {
        const expected = 80;
        if (!row.withFab && row.id.includes("fab")) failures.push(`${engine} ${row.id} upgraded: missing --with-fab class`);
        if (Math.abs(row.height - expected) > 0.5) {
          failures.push(`${engine} ${row.id} upgraded: height ${row.height}px, expected ${expected}px`);
        }
        const expectedEnd = row.withFab ? "16px" : "4px";
        if (row.paddingRight !== expectedEnd) {
          failures.push(`${engine} ${row.id} upgraded: end padding ${row.paddingRight}, expected ${expectedEnd}`);
        }
      }
    } finally {
      await page.close();
    }

    // Factory and opt-in toolbar facade in light DOM.
    const factoryPage = await open(true);
    try {
      const readFactories = await factoryPage.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>(".stage > div")).map((bar) => {
        const style = getComputedStyle(bar);
        const withFab = bar.classList.contains("mtrl-bottom-app-bar--with-fab");
        return {
          id: bar.parentElement!.id,
          withFab,
          height: bar.getBoundingClientRect().height,
          paddingLeft: style.paddingLeft,
          paddingRight: style.paddingRight,
        };
      }));
      for (const row of readFactories) {
        const expected = 80;
        const expectedKind = row.id.startsWith("toolbar") ? "toolbar" : "factory";
        if (!row.withFab && row.id.endsWith("-fab")) failures.push(`${engine} ${row.id}: missing --with-fab class`);
        if (Math.abs(row.height - expected) > 0.5) {
          failures.push(`${engine} ${row.id} (${expectedKind}): height ${row.height}px, expected ${expected}px`);
        }
        // The opt-in toolbar host keeps the 16px end inset whether or not a FAB is present.
        const expectedEnd = row.withFab || expectedKind === "toolbar" ? "16px" : "4px";
        if (row.paddingRight !== expectedEnd) {
          failures.push(`${engine} ${row.id} (${expectedKind}): end padding ${row.paddingRight}, expected ${expectedEnd}`);
        }
      }
    } finally {
      await factoryPage.close();
    }

    console.log(failures.length
      ? `${engine}: ${failures.length} failure(s):\n${failures.join("\n")}`
      : `${engine}: bottom app bar heights ok (80px plain and with FAB)`);
    assert.deepEqual(failures, [], failures.join("\n"));
  } finally {
    await context?.close();
    await browser?.close();
  }
});
