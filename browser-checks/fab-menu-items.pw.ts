/**
 * Converted from scripts/check-fab-menu-items.ts: the script ran in Chromium
 * and WebKit, each with its own context; each project now runs the body once
 * on its own context. The --brief flag is not a package.json command line, so
 * briefPath stays empty.
 */
/**
 * A FAB menu list item is a button. A press draws the ripple at that point,
 * and the list's own behaviour stays: the item class, role="menuitem", the
 * keys, focus returning to the FAB, the width reveal anchored at the end,
 * the colour sets, the 56dp height, both directions, and forced colours.
 * destroy() takes the button, its ripple and the press listener with it.
 * A public button default does not reach an item. createButton still takes it.
 *
 * The pressed state is a ripple at the point of input
 * (https://m3.material.io/foundations/interaction/states/applying-states,
 * Pressed, read 2026-11-23). List items are 56dp pills
 * (https://m3.material.io/components/fab-menu/specs, read 2026-11-23).
 *
 * Pass --brief <path> to also write the owner's self-contained page.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { engines, test, type BrowserContext, type Page } from "./fixtures";
import * as sass from "sass";
import { registerStyles } from "../src/elements/styles";
import { renderElement } from "../src/ssr";

const repoRoot = resolve(import.meta.dir, "..");
const compile = (source: string): string => sass.compileString(`@use "${source}";`, {
  loadPaths: [resolve(repoRoot, "src/styles"), repoRoot],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;

const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.25V21h3.75L17.8 9.95l-3.75-3.75zM20.7 7.05a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75z"/></svg>';

const briefPath = "";

type Route = "factory" | "element";
type Dir = "ltr" | "rtl";
type Color = "primary" | "secondary" | "tertiary";
type Box = { x: number; y: number; width: number; height: number };


let themeCss: string;
let rippleCss: string;
let buttonCss: string;
let fabCss: string;
let menuCss: string;
let fabMenuCss: string;

let shadowStyles: Record<string, string>;



let bundle: string;
let pageCss: string;

test.beforeAll(async () => {
  themeCss = sass.compileString(`@use "base/tokens";\n@use "themes/index";`, {
    loadPaths: [resolve(repoRoot, "src/styles"), repoRoot],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;
  rippleCss = compile("utilities/ripple");
  buttonCss = compile("components/button");
  fabCss = compile("components/fab");
  menuCss = compile("components/menu");
  fabMenuCss = compile("components/fab-menu");
  shadowStyles = { ripple: rippleCss, button: buttonCss, fab: fabCss, menu: menuCss, "fab-menu": fabMenuCss };
  registerStyles(shadowStyles);
const entrySource = `
import * as mtrl from ${JSON.stringify(resolve(repoRoot, "src/index.ts"))};
import { defineFabMenu } from ${JSON.stringify(resolve(repoRoot, "src/elements/fab-menu.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))};
registerStyles(${JSON.stringify(shadowStyles)});
defineFabMenu();
window.mtrl = mtrl;
`;
const bundleBuild = await Bun.build({
  entrypoints: ["fab-menu-items-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^fab-menu-items-entry\.ts$/ }, () => ({
        path: resolve(repoRoot, "fab-menu-items-entry.ts"),
      }));
      build.onLoad({ filter: /fab-menu-items-entry\.ts$/ }, () => ({ contents: entrySource, loader: "ts" }));
    },
  }],
});
assert(bundleBuild.success, String(bundleBuild.logs));
bundle = await bundleBuild.outputs[0]!.text();

pageCss = `${themeCss}\n${rippleCss}\n${buttonCss}\n${fabCss}\n${menuCss}\n${fabMenuCss}`;

});

const failures: string[] = [];
const fail = (message: string) => {
  failures.push(message);
  console.log(`FAIL ${message}`);
};

type OpenListFrame = { widths: number[]; opacity: number[]; transitions: number };

const checkAuthoredOpen = async (engine: string, browserContext: BrowserContext) => {
  for (const [presentation, dir] of [["list", "ltr"], ["menu", "ltr"], ["menu", "rtl"]] as const) {
    const page = await browserContext.newPage();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const html = renderElement("m-fab-menu", { open: true, presentation, "aria-label": "Compose", icon },
      "<m-fab-menu-item>Reply</m-fab-menu-item><m-fab-menu-item>Forward</m-fab-menu-item>");
    const stage = dir === "rtl" ? "position:absolute;left:720px;top:300px" : "padding:280px 80px 64px";
    await page.setContent(`<!doctype html><html dir="${dir}" data-theme="baseline"><head><style>${pageCss}</style></head>
      <body><button id="outside">Outside</button><main style="${stage}">${html}</main></body></html>`);
    await page.locator("#outside").focus();
    if (presentation === "list") {
      const before = await page.evaluate(() => Array.from(
        document.querySelector("m-fab-menu")!.shadowRoot!.querySelectorAll(".mtrl-fab-menu__item"),
        item => item.getBoundingClientRect().width,
      ));
      await page.addScriptTag({ content: `${bundle}
        window.liveFrames = (async () => {
          const root = document.querySelector("m-fab-menu").shadowRoot;
          const items = Array.from(root.querySelectorAll(".mtrl-fab-menu__item"));
          const read = () => ({
            widths: items.map(item => item.getBoundingClientRect().width),
            opacity: items.map(item => +getComputedStyle(item).opacity),
            transitions: root.getAnimations().length,
          });
          const frames = [read()];
          for (let i = 0; i < 5; i++) {
            await new Promise(resolve => requestAnimationFrame(resolve));
            frames.push(read());
          }
          return frames;
        })();` });
      const frames = await page.evaluate(() => (window as unknown as { liveFrames: Promise<OpenListFrame[]> }).liveFrames);
      console.log(`MEASURE ${engine} authored-open list ${JSON.stringify({ before, ...frames[0], frames: frames.length })}`);
      if (before.length !== 2 || before.some(width => width <= 0) || frames.some(frame =>
        frame.widths.length !== before.length || frame.transitions !== 0 ||
        before.some((width, i) => Math.abs(width - frame.widths[i]!) > 0.5 || frame.opacity[i] !== 1)
      )) fail(`${engine} authored-open list replayed its entrance`);
    } else {
      const rendered = page.locator("m-fab-menu .mtrl-menu--visible[data-mtrl-fab-menu-ssr]");
      const live = page.locator("m-fab-menu .mtrl-menu--visible:not([data-mtrl-fab-menu-ssr])");
      if (await rendered.getAttribute("inert") === null) fail(`${engine} menu preview is tabbable`);
      const before = dir === "rtl" ? await rendered.boundingBox() : null;
      await page.addScriptTag({ content: bundle });
      await live.waitFor({ state: "visible" });
      if (dir === "rtl") {
        await rendered.waitFor({ state: "detached" });
        const after = await live.boundingBox();
        assert(before && after, `${engine} RTL menu must have a box before and after upgrade`);
        const delta = Math.abs(before.x - after.x);
        console.log(`MEASURE ${engine} authored-open RTL menu x=${before.x} -> ${after.x}, delta=${delta.toFixed(2)}px`);
        if (delta > 0.5) fail(`${engine} authored-open RTL menu shifted horizontally`);
      }
      // The interactive menu defers moving focus; sample after that timer could run.
      await page.waitForTimeout(200);
      const focus = await page.evaluate(() => document.activeElement?.shadowRoot?.activeElement?.className ??
        document.activeElement?.id);
      console.log(`MEASURE ${engine} authored-open ${dir} menu focus=${focus}`);
      if (focus !== "outside") fail(`${engine} authored-open ${dir} menu moved focus to ${focus}`);
    }
    await page.close();
  }
};

const checkOpenGeometry = async (engine: string, browserContext: BrowserContext) => {
  const cases = [
    { name: "RTL bottom-end", dir: "rtl", presentation: "menu", placement: "bottom-end", width: 800, height: 420, items: 2 },
    { name: "RTL in flow", dir: "rtl", presentation: "menu", placement: "none", width: 1100, height: 800, items: 2 },
    { name: "short menu", dir: "ltr", presentation: "menu", placement: "bottom-end", width: 800, height: 320, items: 5 },
    { name: "short list", dir: "ltr", presentation: "list", placement: "bottom-end", width: 800, height: 420, items: 6 },
    { name: "short menu 210", dir: "ltr", presentation: "menu", placement: "bottom-end", width: 800, height: 210, items: 5 },
    { name: "short list 180", dir: "ltr", presentation: "list", placement: "bottom-end", width: 400, height: 180, items: 6 },
    { name: "auto 360 LTR", dir: "ltr", presentation: "auto", placement: "bottom-end", width: 360, height: 600, items: 3 },
    { name: "auto 360 RTL", dir: "rtl", presentation: "auto", placement: "bottom-end", width: 360, height: 600, items: 3 },
    { name: "auto 599 LTR", dir: "ltr", presentation: "auto", placement: "bottom-end", width: 599, height: 600, items: 3 },
    { name: "auto 599 RTL", dir: "rtl", presentation: "auto", placement: "bottom-end", width: 599, height: 600, items: 3 },
    { name: "auto 600 LTR", dir: "ltr", presentation: "auto", placement: "bottom-end", width: 600, height: 600, items: 3 },
    { name: "auto 600 RTL", dir: "rtl", presentation: "auto", placement: "bottom-end", width: 600, height: 600, items: 3 },
    { name: "auto 1024 LTR", dir: "ltr", presentation: "auto", placement: "bottom-end", width: 1024, height: 768, items: 3 },
    { name: "auto 1024 RTL", dir: "rtl", presentation: "auto", placement: "bottom-end", width: 1024, height: 768, items: 3 },
  ] as const;
  const page = await browserContext.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const { name, dir, presentation, placement, width, height, items } of cases) {
    await page.setViewportSize({ width, height });
    // A navigation resets the custom-element registry between cases.
    await page.goto("about:blank");
    const attrs: Record<string, string | boolean> = { open: true, placement, "aria-label": "Compose", icon };
    if (presentation !== "auto") attrs.presentation = presentation;
    const html = renderElement("m-fab-menu", attrs, "<m-fab-menu-item>Forward</m-fab-menu-item>".repeat(items));
    const stage = placement === "bottom-end"
      ? `position:fixed;inset:${name.startsWith("short") ? 8 : 0}px`
      : "padding:280px 80px 64px";
    await page.setContent(`<!doctype html><html dir="${dir}" data-theme="baseline"><head><style>${pageCss}</style></head>
      <body><main style="${stage}">${html}</main></body></html>`);
    const resolved = presentation === "auto" ? (width >= 600 ? "menu" : "list") : presentation;
    const selector = resolved === "menu" ? ".mtrl-menu--visible" : ".mtrl-fab-menu__list";
    const read = () => page.locator(`m-fab-menu ${selector}`).evaluate(element => {
      const r = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const paddingLeft = parseFloat(style.paddingLeft) || 0;
      const paddingRight = parseFloat(style.paddingRight) || 0;
      const paddingTop = parseFloat(style.paddingTop) || 0;
      const paddingBottom = parseFloat(style.paddingBottom) || 0;
      const items = Array.from(element.querySelectorAll(".mtrl-fab-menu__item, .mtrl-menu__item"), item => {
        const { x, y, width, height } = item.getBoundingClientRect();
        return [x, y, width, height];
      });
      return {
        box: [r.x + paddingLeft, r.y + paddingTop, r.width - paddingLeft - paddingRight, r.height - paddingTop - paddingBottom],
        items,
        maxHeight: style.maxHeight,
      };
    });
    const before = await read();
    if (before.items.length !== items) fail(`${engine} ${name} read ${before.items.length} items before upgrade, expected ${items}`);
    await page.addScriptTag({ content: bundle });
    await page.locator("m-fab-menu .mtrl-menu[data-mtrl-fab-menu-ssr]").waitFor({ state: "detached" });
    await page.locator(`m-fab-menu ${selector}`).waitFor({ state: "visible" });
    const after = await read();
    const delta = Math.max(...before.box.map((value, i) => Math.abs(value - after.box[i]!)));
    const sameItems = before.items.length === after.items.length;
    const itemsDelta = sameItems
      ? Math.max(0, ...before.items.flatMap((box, i) => box.map((value, j) => Math.abs(value - after.items[i]![j]!))))
      : Infinity;
    console.log(`MEASURE ${engine} ${name} ${JSON.stringify(before)} -> ${JSON.stringify(after)}, delta=${delta.toFixed(2)}px itemsDelta=${itemsDelta.toFixed(2)}px`);
    if (delta > 0.5) fail(`${engine} ${name} changed its content box on upgrade`);
    if (!sameItems) fail(`${engine} ${name} changed its item count on upgrade (${before.items.length} -> ${after.items.length})`);
    else if (itemsDelta > 0.5) fail(`${engine} ${name} moved an item on upgrade (${itemsDelta.toFixed(2)}px)`);
  }
  await page.close();
};


engines("chromium", "webkit");

test("fab menu items", async ({ launch, launchBrowser, browserName }) => {
  // The script ran everything in Chromium, and in WebKit only the authored
  // open state and the open geometry, on a context with the viewport alone.
  if (browserName === "webkit") {
    const webkitContext = await (await launchBrowser()).newContext({ viewport: { width: 1100, height: 800 } });
    await checkAuthoredOpen("webkit", webkitContext);
    await checkOpenGeometry("webkit", webkitContext);
    assert.equal(failures.length, 0, failures.join("\n"));
    return;
  }
  const context = await launch({ viewport: { width: 1100, height: 800 }, reducedMotion: "reduce" }) as BrowserContext;
  const page = context.pages()[0] ?? await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent('<!DOCTYPE html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body><main id="stage" style="padding:280px 80px 64px"></main></body></html>');
  await page.addStyleTag({ content: pageCss });
  await page.addScriptTag({ content: bundle });
  await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "none" });

  const settle = () => page.evaluate(() => new Promise<void>((done) => {
    requestAnimationFrame(() => requestAnimationFrame(() => done()));
  }));

  const mount = (route: Route, dir: Dir, color: Color) => page.evaluate(({ route, dir, color, icon }) => {
    document.documentElement.dir = dir;
    const stage = document.getElementById("stage")!;
    stage.replaceChildren();
    const items = [
      { id: "reply", text: "Reply", icon },
      { id: "forward", text: "Forward", icon },
      { id: "archive", text: "Archive", icon },
    ];
    const w = window as unknown as {
      mtrl: { createFabMenu: (config: Record<string, unknown>) => { element: HTMLElement; open: () => void; destroy: () => void } };
    };
    if (route === "factory") {
      const menu = w.mtrl.createFabMenu({
        icon, ariaLabel: "Compose", color, presentation: "list", placement: "none", items,
      });
      (window as unknown as { menu: { destroy: () => void } }).menu = menu;
      stage.append(menu.element);
      return;
    }
    const host = document.createElement("m-fab-menu");
    host.setAttribute("presentation", "list");
    host.setAttribute("color", color);
    host.setAttribute("aria-label", "Compose");
    host.setAttribute("icon", icon);
    for (const item of items) {
      const declared = document.createElement("m-fab-menu-item");
      declared.setAttribute("value", item.id);
      declared.setAttribute("icon", item.icon);
      declared.textContent = item.text;
      host.append(declared);
    }
    stage.append(host);
    (window as unknown as { menu?: { destroy: () => void } }).menu = undefined;
  }, { route, dir, color, icon });

  const open = async () => {
    const box = await page.evaluate(() => {
      const rect = (window as unknown as { fab: () => HTMLElement }).fab().getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    await page.mouse.click(box.x, box.y);
    await page.waitForFunction(() => (window as unknown as { root: () => HTMLElement }).root().classList.contains("mtrl-fab-menu--open"));
    await settle();
  };

  await page.evaluate(() => {
    const rootOf = (): HTMLElement => {
      const host = document.getElementById("stage")!.firstElementChild as HTMLElement;
      return host.classList.contains("mtrl-fab-menu")
        ? host
        : host.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement;
    };
    (window as unknown as { root: () => HTMLElement; fab: () => HTMLElement; itemEls: () => HTMLElement[] }).root = rootOf;
    (window as unknown as { fab: () => HTMLElement }).fab = () => rootOf().querySelector(".mtrl-fab") as HTMLElement;
    (window as unknown as { itemEls: () => HTMLElement[] }).itemEls = () =>
      Array.from(rootOf().querySelectorAll<HTMLElement>("[role=menuitem]"));
  });

  for (const route of ["factory", "element"] as const) {
    for (const dir of ["ltr", "rtl"] as const) {
      for (const color of ["primary", "secondary", "tertiary"] as const) {
        await mount(route, dir, color);
        await settle();
        await open();
        const report = await page.evaluate(({ dir }) => {
          const box = (element: HTMLElement): Box => {
            const rect = element.getBoundingClientRect();
            return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
          };
          const root = (window as unknown as { root: () => HTMLElement }).root();
          const items = (window as unknown as { itemEls: () => HTMLElement[] }).itemEls();
          const probe = document.createElement("div");
          probe.style.backgroundColor = getComputedStyle(root).getPropertyValue("--mtrl-fab-menu-item");
          root.append(probe);
          const expected = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return items.map((item) => {
            const content = item.querySelector(".mtrl-fab-menu__item-content") as HTMLElement;
            const narrow = item.style.width;
            item.style.width = "40px";
            const itemBox = box(item);
            const contentBox = box(content);
            item.style.width = narrow;
            const itemEnd = dir === "rtl" ? itemBox.x : itemBox.x + itemBox.width;
            const contentEnd = dir === "rtl" ? contentBox.x : contentBox.x + contentBox.width;
            const style = getComputedStyle(item);
            return {
              classes: item.className,
              role: item.getAttribute("role"),
              tag: item.tagName,
              height: style.height,
              justify: style.justifyContent,
              delay: item.style.getPropertyValue("--mtrl-fab-menu-delay"),
              width: style.width,
              contentWidth: content.getBoundingClientRect().width,
              itemWidth: item.getBoundingClientRect().width,
              endDelta: itemEnd - contentEnd,
              background: style.backgroundColor,
              expected,
              hasRipple: item.querySelector(".mtrl-ripple") !== null,
              hasIcon: item.querySelector(".mtrl-fab-menu__item-icon") !== null,
              hasText: item.querySelector(".mtrl-fab-menu__item-text") !== null,
            };
          });
        }, { dir, color });

        report.forEach((item, index) => {
          const where = `${route} ${dir} ${color} item ${index}`;
          console.log(`MEASURE ${where} height=${item.height} justify=${item.justify} delay=${item.delay} width=${item.itemWidth.toFixed(2)} content=${item.contentWidth.toFixed(2)} end=${item.endDelta.toFixed(2)} bg=${item.background}`);
          if (!item.classes.split(" ").includes("mtrl-fab-menu__item")) fail(`${where}: missing the item class`);
          if (!item.classes.split(" ").includes("mtrl-button")) fail(`${where}: missing the button class`);
          if (item.role !== "menuitem" || item.tag !== "BUTTON") fail(`${where}: ${item.tag} role=${item.role}`);
          if (item.height !== "56px") fail(`${where}: height ${item.height}`);
          // Chromium 161 reads `flex-end` back as `flow-end`; the boxes are the same under both names.
          if (item.justify !== "flex-end" && item.justify !== "flow-end") fail(`${where}: justify-content ${item.justify}`);
          if (item.delay !== "0ms") fail(`${where}: reduced-motion delay ${item.delay}`);
          if (Math.abs(item.itemWidth - item.contentWidth) > 1) fail(`${where}: item width ${item.itemWidth} is not the content width ${item.contentWidth}`);
          if (Math.abs(item.endDelta) > 1) fail(`${where}: content end is ${item.endDelta.toFixed(2)}px off the item end`);
          if (item.background !== item.expected) fail(`${where}: background ${item.background} is not the colour set ${item.expected}`);
          if (!item.hasRipple || !item.hasText) fail(`${where}: ripple or label missing`);
          if (index === 0 && !item.hasIcon) fail(`${where}: icon missing`);
        });

        const target = await page.evaluate(() => {
          const item = (window as unknown as { itemEls: () => HTMLElement[] }).itemEls()[1]!;
          const rect = item.getBoundingClientRect();
          return { x: rect.x + 18, y: rect.y + rect.height / 2 };
        });
        await page.mouse.move(target.x, target.y);
        await page.mouse.down();
        await settle();
        const press = await page.evaluate(() => {
          const item = (window as unknown as { itemEls: () => HTMLElement[] }).itemEls()[1]!;
          const box = (element: HTMLElement): Box => {
            const rect = element.getBoundingClientRect();
            return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
          };
          const wave = item.querySelector(".mtrl-ripple-wave") as HTMLElement;
          const container = item.querySelector(".mtrl-ripple") as HTMLElement;
          return { item: box(item), wave: box(wave), container: box(container) };
        });
        const waveCentre = { x: press.wave.x + press.wave.width / 2, y: press.wave.y + press.wave.height / 2 };
        const dx = waveCentre.x - target.x;
        const dy = waveCentre.y - target.y;
        console.log(`MEASURE ${route} ${dir} ${color} press pointer=${target.x.toFixed(2)},${target.y.toFixed(2)} wave=${waveCentre.x.toFixed(2)},${waveCentre.y.toFixed(2)} dx=${dx.toFixed(2)} dy=${dy.toFixed(2)}`);
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) fail(`${route} ${dir} ${color}: wave is ${dx.toFixed(2)}px, ${dy.toFixed(2)}px from the pointer`);
        if (Math.abs(press.container.x - press.item.x) > 1 || Math.abs(press.container.y - press.item.y) > 1
          || Math.abs(press.container.width - press.item.width) > 1 || Math.abs(press.container.height - press.item.height) > 1) {
          fail(`${route} ${dir} ${color}: ripple container is not the item`);
        }
        await page.mouse.up();
        await settle();
      }

      if (!await page.evaluate(() => (window as unknown as { root: () => HTMLElement }).root().classList.contains("mtrl-fab-menu--open"))) await open();
      await page.evaluate(() => (window as unknown as { fab: () => HTMLElement }).fab().focus());
      await page.keyboard.press("ArrowDown");
      const first = await focusedText(page);
      await page.keyboard.press("ArrowDown");
      const second = await focusedText(page);
      await page.keyboard.press("End");
      const last = await focusedText(page);
      await page.keyboard.press("Home");
      const home = await focusedText(page);
      await page.keyboard.press("Escape");
      await settle();
      const returned = await page.evaluate(() => {
        const root = (window as unknown as { root: () => HTMLElement }).root();
        const fab = (window as unknown as { fab: () => HTMLElement }).fab();
        const active = root.getRootNode() instanceof ShadowRoot
          ? (root.getRootNode() as ShadowRoot).activeElement
          : document.activeElement;
        return {
          open: root.classList.contains("mtrl-fab-menu--open"),
          onFab: active === fab,
        };
      });
      console.log(`MEASURE ${route} ${dir} keys first=${first} second=${second} end=${last} home=${home} open=${returned.open} onFab=${returned.onFab}`);
      if (first !== "Reply" || second !== "Forward" || last !== "Archive" || home !== "Reply") {
        fail(`${route} ${dir}: keys focused ${first}, ${second}, ${last}, ${home}`);
      }
      if (returned.open || !returned.onFab) fail(`${route} ${dir}: Escape left open=${returned.open} focus on the FAB=${returned.onFab}`);
    }

    await page.emulateMedia({ reducedMotion: "no-preference", forcedColors: "none" });
    await mount(route, "ltr", "primary");
    await settle();
    await open();
    const delays = await page.evaluate(() =>
      (window as unknown as { itemEls: () => HTMLElement[] }).itemEls().map((item) => item.style.getPropertyValue("--mtrl-fab-menu-delay")));
    console.log(`MEASURE ${route} stagger ${delays.join(" ")}`);
    if (delays.length !== 3 || new Set(delays).size < 2) fail(`${route}: stagger delays ${delays.join(" ")}`);
    if (!delays.every((delay) => delay.endsWith("ms") && delay !== "0ms")) fail(`${route}: stagger delays ${delays.join(" ")}`);

    await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" });
    await mount(route, "ltr", "primary");
    await settle();
    await open();
    await page.evaluate(() => (window as unknown as { itemEls: () => HTMLElement[] }).itemEls()[0]!.focus());
    const forced = await page.evaluate(() => {
      const item = (window as unknown as { itemEls: () => HTMLElement[] }).itemEls()[0]!;
      const style = getComputedStyle(item);
      const channels = style.outlineColor.match(/[\d.]+/g) ?? [];
      const alpha = style.outlineColor.startsWith("rgba") ? Number(channels[3]) : style.outlineColor === "transparent" ? 0 : 1;
      return { height: style.height, role: item.getAttribute("role"), outline: style.outlineWidth, alpha };
    });
    console.log(`MEASURE ${route} forced-colors height=${forced.height} outline=${forced.outline} alpha=${forced.alpha}`);
    if (forced.height !== "56px" || forced.role !== "menuitem") fail(`${route}: forced-colours item ${forced.height} role=${forced.role}`);
    if (forced.outline === "0px" || forced.alpha <= 0) fail(`${route}: forced-colours outline ${forced.outline} ${forced.alpha}`);
    await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "none" });

    const gone = await page.evaluate(async () => {
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      const pressEvents = new Set(["pointerup", "pointercancel", "pointerdown", "mouseleave", "blur", "visibilitychange"]);
      const listeners: { target: EventTarget; name: string; listener: EventListenerOrEventListenerObject; capture: boolean }[] = [];
      const capture = (options?: boolean | EventListenerOptions) =>
        typeof options === "boolean" ? options : !!options?.capture;
      const targets: EventTarget[] = [window, document];
      const restore = targets.map(target => {
        const { addEventListener: add, removeEventListener: remove } = target;
        target.addEventListener = (name, listener, options) => {
          if (!listener) return;
          add.call(target, name, listener, options);
          if (pressEvents.has(name)) listeners.push({ target, name, listener, capture: capture(options) });
        };
        target.removeEventListener = (name, listener, options) => {
          if (!listener) return;
          remove.call(target, name, listener, options);
          const index = listeners.findIndex(entry => entry.target === target && entry.name === name &&
            entry.listener === listener && entry.capture === capture(options));
          if (index >= 0) listeners.splice(index, 1);
        };
        return () => {
          target.addEventListener = add;
          target.removeEventListener = remove;
        };
      });
      const host = document.getElementById("stage")!.firstElementChild as HTMLElement;
      let during: number;
      try {
        const item = (window as unknown as { itemEls: () => HTMLElement[] }).itemEls()[0]!;
        item.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 8, clientY: 8 }));
        during = listeners.length;
        const menu = (window as unknown as { menu?: { destroy: () => void } }).menu;
        if (menu) menu.destroy();
        else {
          host.remove();
          await new Promise<void>((done) => queueMicrotask(() => done()));
        }
      } finally {
        for (const reset of restore) reset();
      }
      const left = document.querySelectorAll(".mtrl-ripple").length
        + (host.shadowRoot?.querySelectorAll(".mtrl-ripple").length ?? 0);
      return { during, presses: listeners.length, left };
    });
    console.log(`MEASURE ${route} destroy presses=${gone.during}->${gone.presses} ripples=${gone.left}`);
    if (gone.during <= 0 || gone.presses !== 0 || gone.left !== 0) {
      fail(`${route}: destroy left presses ${gone.during}->${gone.presses}, ripples ${gone.left}`);
    }
  }

  const selected = await page.evaluate((icon) => {
    const w = window as unknown as {
      mtrl: { createFabMenu: (config: Record<string, unknown>) => { element: HTMLElement; on: (name: string, handler: (event: { id: string }) => void) => void } };
    };
    const stage = document.getElementById("stage")!;
    stage.replaceChildren();
    let id = "";
    const menu = w.mtrl.createFabMenu({
      icon, ariaLabel: "Compose", presentation: "list", placement: "none",
      items: [{ id: "reply", text: "Reply", icon }, { id: "forward", text: "Forward", icon }],
    });
    menu.on("select", (event) => { id = event.id; });
    stage.append(menu.element);
    return new Promise<string>((done) => {
      menu.element.querySelector<HTMLElement>(".mtrl-fab")!.click();
      requestAnimationFrame(() => {
        menu.element.querySelectorAll<HTMLElement>("[role=menuitem]")[1]!.click();
        done(id);
      });
    });
  }, icon);
  console.log(`MEASURE select ${selected}`);
  if (selected !== "forward") fail(`select emitted ${selected}`);

  // Public button defaults stay on createButton. An item is built from the
  // button's own defaults, in both the factory and the element.
  const defaults = await page.evaluate(async (icon) => {
    const mtrl = (window as unknown as {
      mtrl: {
        setComponentDefaults: (name: string, config: Record<string, unknown>) => void;
        clearGlobalDefaults: () => void;
        createButton: (config?: Record<string, unknown>) => { element: HTMLButtonElement; destroy: () => void };
        createFabMenu: (config: Record<string, unknown>) => {
          element: HTMLElement;
          destroy: () => void;
          on: (name: string, handler: () => void) => void;
        };
      };
    }).mtrl;
    const stage = document.getElementById("stage")!;
    const read = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLButtonElement>("[role=menuitem]"));
    const mount = () => {
      stage.replaceChildren();
      const factoryForm = document.createElement("form");
      const elementForm = document.createElement("form");
      const counts = { factorySelects: 0, elementSelects: 0, factorySubmits: 0, elementSubmits: 0 };
      factoryForm.addEventListener("submit", (event) => {
        event.preventDefault();
        counts.factorySubmits += 1;
      });
      elementForm.addEventListener("submit", (event) => {
        event.preventDefault();
        counts.elementSubmits += 1;
      });
      const menu = mtrl.createFabMenu({
        icon, ariaLabel: "Compose", presentation: "list", placement: "none",
        items: [{ id: "reply", text: "Reply", icon }, { id: "forward", text: "Forward", icon }],
      });
      menu.on("select", () => { counts.factorySelects += 1; });
      factoryForm.append(menu.element);
      const host = document.createElement("m-fab-menu");
      host.setAttribute("presentation", "list");
      host.setAttribute("aria-label", "Compose");
      host.setAttribute("icon", icon);
      host.addEventListener("select", () => { counts.elementSelects += 1; });
      for (const item of [{ id: "reply", text: "Reply" }, { id: "forward", text: "Forward" }]) {
        const declared = document.createElement("m-fab-menu-item");
        declared.setAttribute("value", item.id);
        declared.textContent = item.text;
        host.append(declared);
      }
      elementForm.append(host);
      stage.append(factoryForm, elementForm);
      const open = (fab: HTMLElement | null) => fab?.click();
      open(menu.element.querySelector(".mtrl-fab"));
      open(host.shadowRoot?.querySelector(".mtrl-fab") ?? null);
      return {
        menu,
        host,
        factory: read(menu.element),
        element: read(host.shadowRoot!),
        counts,
      };
    };
    // A disabled button refuses focus. The element renders in a shadow root,
    // and its list stays hidden until the open frame, so the focus is read
    // from that root after the list is visible.
    const focusable = (item: HTMLButtonElement) => {
      const root = item.getRootNode() as Document | ShadowRoot;
      item.focus();
      return root.activeElement === item;
    };

    mtrl.setComponentDefaults("button", { disabled: true });
    const disabledMount = mount();
    const items = [...disabledMount.factory, ...disabledMount.element];
    const deadline = performance.now() + 1000;
    while (items.some(item => getComputedStyle(item).visibility !== "visible") && performance.now() < deadline) {
      await new Promise<void>(done => requestAnimationFrame(() => done()));
    }
    const publicDisabled = mtrl.createButton();
    const disabled = {
      factoryDisabled: disabledMount.factory.map((item) => item.disabled),
      elementDisabled: disabledMount.element.map((item) => item.disabled),
      factoryFocused: focusable(disabledMount.factory[0]!),
      elementFocused: focusable(disabledMount.element[0]!),
      publicDisabled: publicDisabled.element.disabled,
    };
    disabledMount.factory[1]!.click();
    disabledMount.element[1]!.click();
    const disabledCounts = { ...disabledMount.counts };
    publicDisabled.destroy();
    disabledMount.menu.destroy();

    mtrl.setComponentDefaults("button", { type: "submit" });
    const typeMount = mount();
    const publicType = mtrl.createButton();
    typeMount.factory[1]!.click();
    typeMount.element[1]!.click();
    const typed = {
      factoryType: typeMount.factory.map((item) => item.getAttribute("type")),
      elementType: typeMount.element.map((item) => item.getAttribute("type")),
      publicType: publicType.element.getAttribute("type"),
      ...typeMount.counts,
    };
    publicType.destroy();
    typeMount.menu.destroy();

    mtrl.setComponentDefaults("button", { ariaLabel: "Global button" });
    const labelMount = mount();
    const publicLabel = mtrl.createButton();
    const labelled = {
      factoryLabel: labelMount.factory.map((item) => item.getAttribute("aria-label")),
      elementLabel: labelMount.element.map((item) => item.getAttribute("aria-label")),
      publicLabel: publicLabel.element.getAttribute("aria-label"),
    };
    publicLabel.destroy();
    labelMount.menu.destroy();
    mtrl.clearGlobalDefaults();
    stage.replaceChildren();

    // The first item's button element is the second button the menu creates
    // (the FAB is the first). A button created there still sees the app's
    // defaults, and a defaults write there is still there afterwards.
    const reenter = (route: "factory" | "element") => {
      mtrl.setComponentDefaults("button", { disabled: true, ariaLabel: "Global button" });
      const orig = document.createElement.bind(document);
      const previous = document.createElement;
      let buttons = 0;
      const during = { saw: false, disabled: false, label: null as string | null };
      document.createElement = ((tag: string, options?: ElementCreationOptions) => {
        const el = orig(tag, options);
        if (tag === "button" && ++buttons === 2) {
          const made = mtrl.createButton();
          during.saw = true;
          during.disabled = made.element.disabled;
          during.label = made.element.getAttribute("aria-label");
          made.destroy();
          mtrl.setComponentDefaults("button", { ariaLabel: "Updated" });
        }
        return el;
      }) as typeof document.createElement;
      let items: HTMLButtonElement[] = [];
      try {
        stage.replaceChildren();
        if (route === "factory") {
          const menu = mtrl.createFabMenu({
            icon, ariaLabel: "Compose", presentation: "list", placement: "none",
            items: [{ id: "reply", text: "Reply", icon }, { id: "forward", text: "Forward", icon }],
          });
          stage.append(menu.element);
          items = read(menu.element);
          menu.destroy();
        } else {
          const host = document.createElement("m-fab-menu");
          host.setAttribute("presentation", "list");
          host.setAttribute("aria-label", "Compose");
          host.setAttribute("icon", icon);
          for (const item of [{ id: "reply", text: "Reply" }, { id: "forward", text: "Forward" }]) {
            const declared = document.createElement("m-fab-menu-item");
            declared.setAttribute("value", item.id);
            declared.textContent = item.text;
            host.append(declared);
          }
          stage.append(host);
          items = read(host.shadowRoot!);
          host.remove();
        }
      } finally {
        document.createElement = previous;
      }
      const after = mtrl.createButton();
      const report = {
        during,
        afterDisabled: after.element.disabled,
        afterLabel: after.element.getAttribute("aria-label"),
        itemDisabled: items.map((item) => item.disabled),
        itemLabel: items.map((item) => item.getAttribute("aria-label")),
      };
      after.destroy();
      mtrl.clearGlobalDefaults();
      stage.replaceChildren();
      return report;
    };
    const reentered = { factory: reenter("factory"), element: reenter("element") };
    return { disabled, disabledCounts, typed, labelled, reentered };
  }, icon);
  console.log(`MEASURE defaults ${JSON.stringify(defaults)}`);
  const itemUntouched = (values: boolean[]) => values.length === 2 && values.every((value) => value === false);
  if (!itemUntouched(defaults.disabled.factoryDisabled) || !itemUntouched(defaults.disabled.elementDisabled)) {
    fail(`button disabled reached an item: ${JSON.stringify(defaults.disabled)}`);
  }
  if (!defaults.disabled.factoryFocused || !defaults.disabled.elementFocused || !defaults.disabled.publicDisabled) {
    fail(`disabled focus: ${JSON.stringify(defaults.disabled)}`);
  }
  if (defaults.disabledCounts.factorySelects !== 1 || defaults.disabledCounts.elementSelects !== 1) {
    fail(`disabled select: ${JSON.stringify(defaults.disabledCounts)}`);
  }
  const typeButton = (values: Array<string | null>) => values.length === 2 && values.every((value) => value === "button");
  if (!typeButton(defaults.typed.factoryType) || !typeButton(defaults.typed.elementType) || defaults.typed.publicType !== "submit") {
    fail(`button type: ${JSON.stringify(defaults.typed)}`);
  }
  if (defaults.typed.factorySelects !== 1 || defaults.typed.elementSelects !== 1
    || defaults.typed.factorySubmits !== 0 || defaults.typed.elementSubmits !== 0) {
    fail(`submit: ${JSON.stringify(defaults.typed)}`);
  }
  const noLabel = (values: Array<string | null>) => values.length === 2 && values.every((value) => value === null);
  if (!noLabel(defaults.labelled.factoryLabel) || !noLabel(defaults.labelled.elementLabel) || defaults.labelled.publicLabel !== "Global button") {
    fail(`button name: ${JSON.stringify(defaults.labelled)}`);
  }
  for (const route of ["factory", "element"] as const) {
    const again = defaults.reentered[route];
    if (!again.during.saw || !again.during.disabled || again.during.label !== "Global button") {
      fail(`${route} re-entrant button: ${JSON.stringify(again.during)}`);
    }
    if (again.afterDisabled || again.afterLabel !== "Updated") {
      fail(`${route} re-entrant write: ${JSON.stringify(again)}`);
    }
    if (!itemUntouched(again.itemDisabled) || !noLabel(again.itemLabel)) {
      fail(`${route} re-entrant items: ${JSON.stringify(again)}`);
    }
  }

  await checkAuthoredOpen("chromium", context);
  await checkOpenGeometry("chromium", context);
  assert.equal(errors.length, 0, errors.join("\n"));
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log("fab menu items: ripple on the press, pill and keys unchanged, both directions, factory and element");

  if (briefPath) {
    const html = ownerPage(pageCss, bundle);
    mkdirSync(dirname(briefPath), { recursive: true });
    writeFileSync(briefPath, html);
    errors.length = 0;
    const network: string[] = [];
    const onRequest = (request: { url: () => string }) => {
      const url = request.url();
      if (url.startsWith("http:") || url.startsWith("https:")) network.push(url);
    };
    page.on("request", onRequest);
    await page.goto(pathToFileURL(briefPath).href);
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light", forcedColors: "none" });
    const brief = await page.evaluate(() => {
      const menus = Array.from(document.querySelectorAll<HTMLElement>(".mtrl-fab-menu"));
      const items = Array.from(document.querySelectorAll<HTMLElement>("[role=menuitem]"));
      return {
        menus: menus.length,
        open: menus.filter((menu) => menu.classList.contains("mtrl-fab-menu--open")).length,
        items: items.length,
        buttons: items.filter((item) => item.classList.contains("mtrl-button") && item.querySelector(".mtrl-ripple")).length,
        height: items[0] ? getComputedStyle(items[0]).height : "",
      };
    });
    console.log(`MEASURE brief menus=${brief.menus} open=${brief.open} items=${brief.items} buttons=${brief.buttons} height=${brief.height}`);
    if (brief.menus !== 9 || brief.open !== 0 || brief.items !== 18 || brief.buttons !== 18 || brief.height !== "56px") {
      throw new Error(`owner page: ${JSON.stringify(brief)}`);
    }
    await page.evaluate(async () => {
      for (const fab of document.querySelectorAll<HTMLElement>(".mtrl-fab")) fab.click();
      await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    });
    const clip = () => page.evaluate(() => {
      const width = window.innerWidth;
      const labels = Array.from(document.querySelectorAll<HTMLElement>(".mtrl-fab-menu__item-text"));
      const outside = labels.flatMap((label) => {
        const box = label.getBoundingClientRect();
        const problems: string[] = [];
        if (box.width < 1) problems.push("empty");
        if (box.left < -0.5) problems.push(`left ${box.left.toFixed(1)}`);
        if (box.right > width + 0.5) problems.push(`right ${box.right.toFixed(1)}`);
        return problems.length ? [`${label.textContent ?? ""} ${problems.join(" ")}`] : [];
      });
      return {
        open: document.querySelectorAll(".mtrl-fab-menu--open").length,
        outside,
      };
    });
    const ltr = await clip();
    console.log(`MEASURE brief ltr open=${ltr.open} outside=${ltr.outside.length}`);
    if (ltr.open !== 9 || ltr.outside.length) throw new Error(`owner page ltr: ${JSON.stringify(ltr)}`);
    // The direction control is a press outside the menus, so they close.
    await page.click("#dir");
    await page.evaluate(async () => {
      for (const fab of document.querySelectorAll<HTMLElement>(".mtrl-fab")) {
        const menu = fab.closest(".mtrl-fab-menu");
        if (menu && !menu.classList.contains("mtrl-fab-menu--open")) fab.click();
      }
      await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    });
    const rtl = await clip();
    console.log(`MEASURE brief rtl open=${rtl.open} outside=${rtl.outside.length}`);
    if (rtl.open !== 9 || rtl.outside.length) throw new Error(`owner page rtl: ${JSON.stringify(rtl)}`);
    await page.click("#theme");
    const dark = await page.evaluate(() => document.documentElement.getAttribute("data-theme-mode"));
    const dir = await page.evaluate(() => document.documentElement.dir);
    if (dark !== "dark" || dir !== "rtl") throw new Error(`owner controls: theme=${dark} dir=${dir}`);
    page.off("request", onRequest);
    if (errors.length) throw new Error(`owner page errors: ${errors.join("\n")}`);
    if (network.length) throw new Error(`owner page network: ${network.join("\n")}`);
    console.log(`owner page: ${briefPath} errors=0 network=0`);
  }
  await context.close();
});

function focusedText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const root = (window as unknown as { root: () => HTMLElement }).root();
    const node = root.getRootNode();
    const active = node instanceof ShadowRoot ? node.activeElement : document.activeElement;
    return (active as HTMLElement | null)?.querySelector(".mtrl-fab-menu__item-text")?.textContent ?? "";
  });
}

function ownerPage(css: string, script: string): string {
  const sizes = ["default", "medium", "large"];
  const colors = ["primary", "secondary", "tertiary"];
  const menus = sizes.flatMap((size) => colors.map((color) => `
    <section class="case">
      <h2>${size} · ${color}</h2>
      <div class="slot" data-size="${size}" data-color="${color}"></div>
    </section>`)).join("");
  // The bundle carries a NUL inside a character class. An HTML parser drops
  // that byte, so the class becomes an out-of-order range and the page never
  // defines mtrl. Base64 is only ASCII, and the script is decoded in the page.
  const payload = Buffer.from(script, "utf8").toString("base64");
  return `<!DOCTYPE html>
<html lang="en" data-theme="baseline">
<head>
<meta charset="utf-8">
<title>FAB menu list items</title>
<style>
${css}
body { margin: 0; font: 14px/1.4 sans-serif; background: var(--mtrl-sys-color-surface); color: var(--mtrl-sys-color-on-surface); }
header { display: flex; gap: 12px; align-items: center; padding: 16px 24px; position: sticky; top: 0; background: var(--mtrl-sys-color-surface); }
button.control { font: inherit; padding: 8px 12px; }
main { display: flex; flex-wrap: wrap; gap: 32px; padding: 24px; }
.case { width: 320px; position: relative; }
.case h2 { margin: 0 0 12px; font-size: 14px; font-weight: 500; }
.slot { position: relative; height: 280px; display: flex; align-items: flex-end; justify-content: flex-end; }
</style>
</head>
<body>
<header>
  <button class="control" id="theme" type="button">Dark</button>
  <button class="control" id="dir" type="button">RTL</button>
</header>
<main>${menus}</main>
<script>
const code = new TextDecoder().decode(Uint8Array.from(atob(${JSON.stringify(payload)}), (c) => c.charCodeAt(0)));
const bundle = document.createElement("script");
bundle.text = code;
document.body.append(bundle);
</script>
<script>
const icon = ${JSON.stringify(icon)};
const items = [
  { id: "reply", text: "Reply", icon },
  { id: "forward", text: "Forward", icon },
];
for (const slot of document.querySelectorAll(".slot")) {
  const menu = mtrl.createFabMenu({
    icon, ariaLabel: "Compose",
    size: slot.getAttribute("data-size"),
    color: slot.getAttribute("data-color"),
    presentation: "list",
    placement: "none",
    items,
  });
  slot.append(menu.element);
}
document.getElementById("theme").addEventListener("click", () => {
  const root = document.documentElement;
  const dark = root.getAttribute("data-theme-mode") === "dark";
  root.toggleAttribute("data-theme-mode", !dark);
  if (!dark) root.setAttribute("data-theme-mode", "dark");
  else root.removeAttribute("data-theme-mode");
  document.getElementById("theme").textContent = dark ? "Dark" : "Light";
});
document.getElementById("dir").addEventListener("click", () => {
  const root = document.documentElement;
  const rtl = root.dir === "rtl";
  root.dir = rtl ? "ltr" : "rtl";
  document.getElementById("dir").textContent = rtl ? "RTL" : "LTR";
});
</script>
</body>
</html>
`;
}
