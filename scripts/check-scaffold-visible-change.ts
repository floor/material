#!/usr/bin/env bun
/**
 * The scaffold change event's visible list matches getVisible() under reflow (#2114).
 *
 * With `reflow` on, narrowing a list-detail scaffold from expanded to medium
 * stacks both panes in two rows; the change event must report both panes, the
 * same list `getVisible()`/`visible` reads. The event's visible value is
 * compared before dispatch, so it fires only when the rendered set changed.
 *
 * Checks, in Chromium, Firefox and WebKit, LTR and RTL: reflow on at
 * expanded -> medium (both selections), collapse to compact and restore, and
 * reflow off (the list is the selected pane only and stays so). Red on next
 * (the event reports only the selected pane), green on the branch:
 *
 *   bun run scripts/check-scaffold-visible-change.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Browser, type Page } from "playwright";
import * as sass from "sass";

const root = resolve(import.meta.dir, "..");

const compile = (...entries: string[]): string => sass.compileString(
  entries.map((entry) => `@use "${entry}";`).join("\n"),
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;

import { componentStyles } from "./style-manifest";

const browserEntry = async (): Promise<string> => {
  const entry = resolve(root, "scaffold-visible-change-entry.ts");
  const build = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "scaffold-visible-change-check",
      setup(plugin) {
        plugin.onResolve({ filter: /scaffold-visible-change-entry\.ts$/ }, () => ({ path: entry }));
        plugin.onLoad({ filter: /scaffold-visible-change-entry\.ts$/ }, () => ({
          contents: `
import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
import { createScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/index.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
registerStyles({ scaffold: ${JSON.stringify(compile(componentStyles["scaffold"].source))} });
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

const paneContent = ["list", "detail"].map((name) =>
  `<div slot="${name}"><button id="${name}">${name}</button><div class="scroll-content"></div></div>`,
).join("");

const failures: string[] = [];
const check = (cond: boolean, msg: string): void => { if (!cond) failures.push(msg); };

interface ChangeRecord { pane: string; visible: string[] }

const runEngine = async (engine: string, browser: Browser, js: string): Promise<void> => {
  for (const dir of ["ltr", "rtl"] as const) {
    const tag = `${engine} ${dir}`;
    const page = await browser.newPage({ viewport: { width: 1400, height: 600 }, reducedMotion: "reduce" });
    try {
      const mount = async (width: number, attrs: string) => {
        await page.setContent(
          `<!doctype html><style>body{margin:0}.scroll-content{height:900px}.frame{width:${width}px;height:400px;direction:${dir}}</style>` +
          `<div class="frame"><m-scaffold layout="list-detail" ${attrs}>${paneContent}</m-scaffold></div>`,
        );
        await page.addScriptTag({ content: js });
        await settle(page);
        await page.evaluate(() => {
          const el = document.querySelector("m-scaffold") as HTMLElement & {
            visible: string[];
            addEventListener: (t: string, h: (e: Event) => void) => void;
          };
          (window as unknown as { __events: ChangeRecord[] }).__events = [];
          el.addEventListener("panechange", (e) => {
            const d = (e as CustomEvent<{ pane: string; visible: string[] }>).detail;
            (window as unknown as { __events: ChangeRecord[] }).__events.push({ pane: d.pane, visible: [...d.visible] });
          });
        });
        await settle(page);
      };
      const resize = async (width: number, expectSize: string) => {
        await page.locator(".frame").evaluate((frame: HTMLElement, value) => { frame.style.width = `${value}px`; }, width);
        // Wait until the scaffold's size class actually reflects the new width,
        // then let the controller's observer and dispatch settle.
        await page.waitForFunction((want) => {
          const el = document.querySelector("m-scaffold") as unknown as { size: string };
          return el.size === want;
        }, expectSize, { timeout: 5000 }).catch(() => {});
        await settle(page);
        await settle(page);
        await settle(page);
      };
      const events = (): Promise<ChangeRecord[]> => page.evaluate(() =>
        [...(window as unknown as { __events: ChangeRecord[] }).__events]);
      const visibleNow = (): Promise<string[]> => page.evaluate(() =>
        [...(document.querySelector("m-scaffold") as unknown as { visible: string[] }).visible]);

      // Reflow on, expanded -> medium: the event's visible list equals getVisible() (both panes).
      for (const initial of ["list", "detail"]) {
        await mount(1000, `reflow pane="${initial}"`);
        let ev = await events();
        const visInitial = await visibleNow();
        check(ev.length === 0 || ev.every((e) => JSON.stringify(e.visible) === JSON.stringify(visInitial)),
          `${tag}: initial mount (pane=${initial}) event visible matches getVisible(), got ${JSON.stringify(ev)}`);
        await resize(560, "medium"); // medium: reflow stacks both panes
        ev = await events();
        const vis = await visibleNow();
        check(vis.length === 2, `${tag}: reflow at medium renders both panes, getVisible()=${JSON.stringify(vis)} (pane=${initial})`);
        // With reflow on, both panes stay rendered, so no event may fire; if
        // one does (next reports [pane] here), its list must still match.
        check(ev.every((e) => JSON.stringify(e.visible) === JSON.stringify(vis)),
          `${tag}: change event visible equals getVisible() after narrowing (pane=${initial}), got ${JSON.stringify(ev)} vs ${JSON.stringify(vis)}`);
        // Restore to expanded: event again matches.
        await resize(1000, "expanded");
        ev = await events();
        const visRestore = await visibleNow();
        check(ev.every((e) => JSON.stringify(e.visible) === JSON.stringify(visRestore)),
          `${tag}: restore event visible matches getVisible() (pane=${initial}), got ${JSON.stringify(ev)} vs ${JSON.stringify(visRestore)}`);
      }

      // Collapse to compact and restore with reflow on.
      await mount(1000, "reflow");
      await resize(320, "compact"); // compact: only the selected pane rendered
      let ev = await events();
      let vis = await visibleNow();
      check(vis.length === 2 && ev.every((e) => JSON.stringify(e.visible) === JSON.stringify(vis)),
        `${tag}: collapse to compact keeps both panes with reflow, events match getVisible(), got ${JSON.stringify(ev)} vs ${JSON.stringify(vis)}`);
      await resize(1000, "expanded");
      ev = await events();
      vis = await visibleNow();
      check(vis.length === 2 && ev.every((e) => JSON.stringify(e.visible) === JSON.stringify(vis)),
        `${tag}: restore from compact, events match getVisible(), got ${JSON.stringify(ev)} vs ${JSON.stringify(vis)}`);

      // Reflow off: the list is the selected pane only and stays so across narrowing.
      await mount(1000, "");
      await resize(560);
      ev = await events();
      vis = await visibleNow();
      check(vis.length === 1 && vis[0] === "list", `${tag}: reflow off keeps only the selected pane, got ${JSON.stringify(vis)}`);
      check(ev.every((e) => JSON.stringify(e.visible) === JSON.stringify(vis)) || ev.length === 0,
        `${tag}: reflow off, every event visible list equals getVisible(), got ${JSON.stringify(ev)} vs ${JSON.stringify(vis)}`);
    } finally {
      await page.close();
    }
  }
};

await runEngine("chromium", await chromium.launch(), await browserEntry());
await runEngine("firefox", await firefox.launch(), await browserEntry());
await runEngine("webkit", await webkit.launch(), await browserEntry());

if (failures.length) {
  console.error(`FAIL: ${failures.join("\nFAIL: ")}`);
  process.exit(1);
}
console.log("scaffold-visible-change:check passed (chromium + firefox + webkit, LTR + RTL: the change event's visible list equals getVisible() under reflow, both selections, collapse/restore, reflow off)");
