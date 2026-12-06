import assert from "node:assert/strict";
import { basename } from "node:path";
import { webkit, type Page } from "playwright";
import * as sass from "sass";
import { launchChromium } from "./browser-profile";
import { renderElement } from "../src/ssr/render-element";
import { registerStyles } from "../src/elements/styles";
import type { MenuComponent, MenuConfig } from "../src/components/menu";
import type { DeferredMenuComponent } from "../src/components/menu/deferred";

type MenuModule = typeof import("../src/components/menu");
type DeferredMenuModule = typeof import("../src/components/menu/deferred");

declare global {
  interface Window {
    initialMenu: MenuComponent;
    previousMenu: MenuComponent;
    initialEvents: string[];
    initialOpener: HTMLButtonElement;
    initialContainer: HTMLElement;
    deferredStartup: DeferredMenuComponent;
  }
}

const assets = new Map<string, Blob>();
for (const entry of ["index", "deferred"]) {
  const result = await Bun.build({
    entrypoints: ["src/components/menu/" + entry + ".ts"],
    target: "browser",
    splitting: true,
    outdir: "analysis/menu-visible-startup/" + entry,
  });
  assert.ok(result.success, String(result.logs));
  for (const file of result.outputs) assets.set("/" + entry + "/" + basename(file.path), file);
}
const elementBundle = await Bun.build({
  entrypoints: ["src/elements/menu.ts", "src/elements/styles.ts"],
  target: "browser", splitting: true, outdir: "analysis/menu-visible-startup/element",
});
assert.ok(elementBundle.success, String(elementBundle.logs));
for (const file of elementBundle.outputs) assets.set("/element/" + basename(file.path), file);
const compile = (entry: string) => sass.compileString(`@use "${entry}";`, {
  loadPaths: ["src/styles"], logger: sass.Logger.silent,
}).css;
const css = compile("components/menu");
const sheets = { menu: css, ripple: compile("utilities/ripple") };
registerStyles(sheets);
const ssrCases = [
  { name: "RTL document start", direction: "rtl", anchor: true, position: "bottom-start" },
  { name: "RTL document end", direction: "rtl", anchor: true, position: "bottom-end" },
  { name: "RTL nested submenu", direction: "rtl", anchor: true, nested: true },
  { name: "RTL host in LTR document", hostDirection: "rtl", anchor: true, nested: true },
  { name: "RTL opener in LTR document", openerDirection: "rtl", anchor: true },
  { name: "RTL wide opener", direction: "rtl", anchor: true, wide: true },
  { name: "RTL no opener", direction: "rtl", nested: true },
  { name: "RTL top nested submenu", direction: "rtl", anchor: true, nested: true, position: "top-start", lower: true },
  { name: "25 open items", anchor: true, long: true },
  { name: "25 open items without an opener", long: true },
  { name: "RTL 25 open items", direction: "rtl", anchor: true, position: "bottom-start", long: true,
    viewport: { width: 800, height: 420 }, padding: "60px 80px" },
  // One item is under the cap's 100px floor. The opener sits on the bottom
  // edge, so the menu flips, and the menu is wider than the opener.
  { name: "RTL 1 flipped item", direction: "rtl", anchor: true, position: "bottom-start", single: true, flips: true,
    viewport: { width: 800, height: 420 }, padding: "360px 80px" },
  // The opener sits midway down the page with at least 16 px of slack below
  // (explicit 28 px opener height so font metrics cannot tip the boundary).
  // Above is still roomier, so the preview must stay below rather than flip.
  { name: "1 item at mid height", anchor: true, position: "bottom-start", count: 1,
    viewport: { width: 800, height: 360 }, padding: "200px 80px" },
  { name: "3 items at mid height", anchor: true, position: "bottom-start", count: 3,
    viewport: { width: 800, height: 468 }, padding: "228px 80px" },
  { name: "RTL 1 item at mid height", direction: "rtl", anchor: true, position: "bottom-start", count: 1,
    viewport: { width: 800, height: 360 }, padding: "200px 80px" },
  { name: "RTL 3 items at mid height", direction: "rtl", anchor: true, position: "bottom-start", count: 3,
    viewport: { width: 800, height: 468 }, padding: "228px 80px" },
  // Deliberate must-flip cases: cannot fit below in any engine, plenty of room
  // above. The 3-item cases leave 120 px below (above the 100 px cap floor,
  // below the 144 px natural height) so an RTL cap ranked before flip-block
  // stays below and jumps on upgrade.
  { name: "1 item must flip", anchor: true, position: "bottom-start", count: 1, flips: true,
    viewport: { width: 800, height: 420 }, padding: "320px 80px" },
  { name: "3 items must flip", anchor: true, position: "bottom-start", count: 3, flips: true,
    viewport: { width: 800, height: 420 }, padding: "224px 80px" },
  { name: "RTL 1 item must flip", direction: "rtl", anchor: true, position: "bottom-start", count: 1, flips: true,
    viewport: { width: 800, height: 420 }, padding: "320px 80px" },
  { name: "RTL 3 items must flip", direction: "rtl", anchor: true, position: "bottom-start", count: 3, flips: true,
    viewport: { width: 800, height: 420 }, padding: "224px 80px" },
  // A long list with the opener on the left edge has to clamp and cap. That
  // cap is past the five fallbacks Chromium tries.
  { name: "RTL 25 items clamped to the left", direction: "rtl", anchor: true, position: "bottom-start", long: true,
    leftEdge: true, viewport: { width: 800, height: 420 }, padding: "0" },
];
const ssrPage = (fixture: typeof ssrCases[number]): Response => {
  const short = ["Copy", "Paste", "Cut"];
  const items = fixture.long
    ? Array.from({ length: 25 }, (_, index) => `<m-menu-item>Action ${index + 1}</m-menu-item>`).join("")
    : fixture.count
      ? Array.from({ length: fixture.count }, (_, index) => `<m-menu-item>${short[index] ?? `Action ${index + 1}`}</m-menu-item>`).join("")
      : '<m-menu-item>Copy</m-menu-item>' + (fixture.single ? ""
      : '<m-menu-item>Paste</m-menu-item>' +
        (fixture.nested ? '<m-menu-item label="Share"><m-menu-item>Email</m-menu-item></m-menu-item>' : ""));
  const markup = renderElement("m-menu", { open: true, position: fixture.position,
    ...(fixture.anchor ? { anchor: "opener" } : {}), ...(fixture.hostDirection ? { dir: fixture.hostDirection } : {}),
  }, items);
  const padding = fixture.padding ?? `${fixture.lower ? 448 : 64}px 32px 0`;
  return new Response(`<!doctype html><html dir="${fixture.direction ?? "ltr"}"><meta charset="utf-8">
    <style>body{margin:0;padding:${padding}}#opener{width:${fixture.wide ? 240 : 56}px;height:28px;box-sizing:border-box${fixture.leftEdge ? ";position:absolute;left:24px;top:60px" : ""}}</style>
    <button id="outside">Outside</button>${fixture.anchor ? `<button id="opener" dir="${fixture.openerDirection ?? fixture.direction ?? "ltr"}">Open</button>` : ""}${markup}`,
  { headers: { "content-type": "text/html" } });
};
const html = '<!doctype html><style>' + css + '</style><button id="outside">Outside</button>';
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/ssr") return ssrPage(ssrCases[Number(url.searchParams.get("case"))]!);
    if (path === "/") return new Response(html, { headers: { "content-type": "text/html" } });
    const asset = assets.get(path);
    return asset ? new Response(asset, { headers: { "content-type": "text/javascript" } }) : new Response(null, { status: 404 });
  },
});

async function rendered(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function snapshot(page: Page) {
  return await page.evaluate(() => {
    const menu = window.initialMenu;
    const element = menu.element;
    const opener = window.initialOpener;
    const box = element.getBoundingClientRect();
    const css = getComputedStyle(element);
    return {
      open: menu.isOpen(),
      painted: element.isConnected && box.width > 0 && box.height > 0 && css.visibility !== "hidden" && Number(css.opacity) > 0,
      placed: element.style.top !== "" && element.style.left !== "",
      mount: !element.parentNode ? "detached" : element.parentNode === window.initialContainer ? "container"
        : element.parentNode === opener.parentNode && opener.parentNode !== document.body ? "beside-opener"
        : element.parentNode === document.body ? "body" : "detached",
      top: element.matches(":popover-open"),
      expanded: opener.getAttribute("aria-expanded"),
      hidden: element.getAttribute("aria-hidden"),
      focus: document.activeElement?.id,
      events: [...window.initialEvents],
    };
  });
}

async function setup(page: Page, mode: "body" | "container" | "top" | "manual" | "detached" | "cancel"): Promise<void> {
  await page.goto(server.url.href);
  await page.evaluate(async mode => {
    const { createMenu } = await import(new URL("/index/index.js", location.href).href) as MenuModule;
    const outside = document.querySelector<HTMLButtonElement>("#outside")!;
    const frame = document.createElement("div");
    frame.style.cssText = "position:relative; margin:32px; width:400px; height:220px";
    const opener = document.createElement("button");
    opener.id = "startup-opener";
    opener.textContent = "Actions";
    const container = document.createElement("div");
    container.style.cssText = "position:relative; width:320px; height:160px";
    frame.append(container);
    document.body.append(frame);
    if (mode !== "detached" && mode !== "cancel") frame.prepend(opener);
    outside.focus();
    const events: string[] = [];
    const items = [{ id: "copy", text: "Copy" }];
    const options: MenuConfig = { opener, items, position: "bottom-start", visible: true,
      on: { open: () => events.push("open"), close: () => events.push("close") } };
    if (mode === "container") options.container = container;
    if (mode === "top") options.layer = "top";
    window.initialMenu = createMenu(options);
    window.initialEvents = events;
    window.initialOpener = opener;
    window.initialContainer = container;
    if (mode === "manual") container.append(window.initialMenu.element);
  }, mode);
}

const ssrSnapshot = (page: Page) => page.evaluate(() => {
  const menu = document.querySelector("m-menu")!.shadowRoot!.querySelector(".mtrl-menu")!;
  const rect = menu.getBoundingClientRect();
  const submenu = menu.querySelector(".mtrl-menu__item--submenu");
  const arrow = submenu && getComputedStyle(submenu, "::after");
  const style = getComputedStyle(menu);
  const opener = document.querySelector("#opener")?.getBoundingClientRect();
  return {
    box: [rect.x, rect.y, rect.width, rect.height], opacity: style.opacity, origin: style.transformOrigin,
    openerTop: opener?.top ?? null,
    arrow: arrow ? [arrow.left, arrow.right, arrow.transform] : null,
    focus: document.activeElement?.id, running: menu.getAnimations().length,
  };
});

const failures: string[] = [];
try {
  for (const engine of ["chromium", "webkit"] as const) {
    const browser = engine === "webkit" ? await webkit.launch() : undefined;
    const context = browser ? await browser.newContext({ reducedMotion: "reduce" }) :
      await launchChromium({ headless: true, reducedMotion: "reduce" });
    try {
      const page = await context.newPage();
      const check = async (name: string, run: () => Promise<void>): Promise<void> => {
        try { await run(); console.log(engine + " " + name + " passed"); }
        catch (error) { failures.push(engine + " " + name + ": " + String(error)); }
      };
      await page.emulateMedia({ reducedMotion: "no-preference" });
      for (const [index, fixture] of ssrCases.entries()) {
        await check(fixture.name, async () => {
          if (fixture.viewport) await page.setViewportSize(fixture.viewport);
          await page.goto(new URL(`/ssr?case=${index}`, server.url).href);
          await page.locator("#outside").focus();
          // A nested menu opts out, so there is no preview box to hold still.
          if (fixture.nested) {
            assert.equal(await page.evaluate(() => document.querySelector("m-menu")!.shadowRoot), null,
              "a nested menu is not server rendered");
            await page.evaluate(async css => {
              const { registerStyles } = await import(new URL("/element/styles.js", location.href).href) as typeof import("../src/elements/styles");
              const { defineMenu } = await import(new URL("/element/menu.js", location.href).href) as typeof import("../src/elements/menu");
              registerStyles(css);
              defineMenu();
            }, sheets);
            await page.waitForFunction(() => document.querySelector("m-menu")!.shadowRoot !== null, undefined, { timeout: 2000 });
            return;
          }
          const before = await ssrSnapshot(page);
          assert.equal(before.opacity, "1");
          assert.equal(before.focus, "outside");
          assert.equal(before.running, 0);
          if (fixture.flips) {
            assert(before.openerTop !== null && before.box[1]! + before.box[3]! <= before.openerTop + 0.5,
              `before upgrade: expected preview above opener (bottom=${before.box[1]! + before.box[3]!}, openerTop=${before.openerTop})`);
          }
          await page.evaluate(async css => {
            const { registerStyles } = await import(new URL("/element/styles.js", location.href).href) as typeof import("../src/elements/styles");
            const { defineMenu } = await import(new URL("/element/menu.js", location.href).href) as typeof import("../src/elements/menu");
            registerStyles(css);
            defineMenu();
          }, sheets);
          for (const phase of ["at upgrade", "after the first frame"]) {
            const { box, origin, openerTop, ...appearance } = await ssrSnapshot(page);
            const { box: expected, origin: beforeOrigin, openerTop: _beforeOpenerTop, ...beforeAppearance } = before;
            const delta = Math.max(...box.map((value, dimension) => Math.abs(value - expected[dimension]!)));
            assert(delta <= 0.5, `${phase}: shifted ${delta.toFixed(2)} px (${expected.join(", ")} -> ${box.join(", ")})`);
            if (fixture.flips) {
              assert(openerTop !== null && box[1]! + box[3]! <= openerTop + 0.5,
                `${phase}: expected client above opener (bottom=${box[1]! + box[3]!}, openerTop=${openerTop})`);
            }
            // A CSS @position-try fallback cannot carry transform-origin. When
            // the preview flips above its opener, the client adds the top-side
            // class and updates transform-origin while the box stays put.
            if (!fixture.flips) assert.equal(origin, beforeOrigin, phase);
            assert.deepEqual(appearance, beforeAppearance, phase);
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
          }
        });
      }
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const mode of ["body", "container", "top", "manual", "detached"] as const) {
        await check(mode, async () => {
          await setup(page, mode);
          if (mode === "detached") {
            await rendered(page);
            const waiting = await snapshot(page);
            assert.equal(waiting.open, true);
            assert.equal(waiting.painted, false);
            assert.equal(waiting.placed, false, "do not place against a detached anchor");
            assert.equal(waiting.expanded, "false");
            await page.evaluate(() => window.initialContainer.before(window.initialOpener));
          }
          await rendered(page);
          const mount = mode === "top" ? "beside-opener" : mode === "container" || mode === "manual" ? "container" : "body";
          assert.deepEqual(await snapshot(page), {
            open: true, painted: true, placed: true, mount, top: mode === "top",
            expanded: "true", hidden: "false", focus: "outside", events: [],
          });
          await page.locator("#outside").click();
          assert.equal((await snapshot(page)).open, false, "startup menu can dismiss on outside click");
          assert.deepEqual((await snapshot(page)).events, ["close"]);
          assert.notEqual((await snapshot(page)).focus, "startup-opener", "outside dismissal does not redirect focus");
        });
      }
      await check("cancel or destroy before connection", async () => {
        for (const operation of ["close", "destroy"] as const) {
          await setup(page, "cancel");
          await rendered(page);
          await page.evaluate(operation => {
            if (operation === "close") window.initialMenu.close(undefined, false);
            else window.initialMenu.destroy();
            window.initialContainer.before(window.initialOpener);
          }, operation);
          await rendered(page);
          const closed = await snapshot(page);
          assert.equal(closed.open, false);
          assert.equal(closed.painted, false);
          assert.equal(closed.focus, "outside");
          assert.deepEqual(closed.events, operation === "close" ? ["close"] : []);
        }
      });
      await check("registry and explicit keyboard open", async () => {
        await setup(page, "body");
        await rendered(page);
        await page.evaluate(async () => {
          const { createMenu } = await import(new URL("/index/index.js", location.href).href) as MenuModule;
          const other = document.createElement("button");
          other.id = "other-opener";
          other.textContent = "More";
          document.body.append(other);
          window.previousMenu = createMenu({ opener: other, items: [{ id: "other", text: "Other action" }] });
        });
        await page.locator("#other-opener").press("ArrowDown");
        await page.waitForFunction(() => document.activeElement?.textContent === "Other action", undefined, { timeout: 2000 });
        assert.equal((await snapshot(page)).open, false, "explicit opening supersedes initial menu");
        assert.deepEqual((await snapshot(page)).events, ["close"]);
        await page.locator("#startup-opener").press("ArrowDown");
        await page.waitForFunction(() => document.activeElement?.textContent === "Copy", undefined, { timeout: 2000 });
        assert.equal(await page.evaluate(() => window.previousMenu.isOpen()), false);
        assert.deepEqual((await snapshot(page)).events, ["close", "open"]);
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => document.activeElement?.id === "startup-opener", undefined, { timeout: 2000 });
        assert.deepEqual((await snapshot(page)).events, ["close", "open", "close"]);
      });
      await check("deferred startup events and delivery", async () => {
        await page.goto(server.url.href);
        const path = "**/deferred/*.js";
        // Load the facade and its static dependencies before holding the implementation.
        await page.evaluate(async () => {
          const { createDeferredMenu } = await import(new URL("/deferred/deferred.js", location.href).href) as DeferredMenuModule;
          Object.assign(window, { createDeferredMenu });
        });
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        await page.route(path, async route => { await gate; await route.continue(); });
        const chunk = page.waitForRequest(path, { timeout: 2000 });
        try {
          const pending = await page.evaluate(() => {
            const opener = document.querySelector<HTMLButtonElement>("#outside")!;
            const events: string[] = [];
            const create = (window as unknown as { createDeferredMenu: DeferredMenuModule["createDeferredMenu"] }).createDeferredMenu;
            window.initialEvents = events;
            window.deferredStartup = create({ opener, visible: true, items: [{ id: "copy", text: "Copy" }],
              on: { open: () => events.push("open"), close: () => events.push("close") } });
            return [window.deferredStartup.isOpen(), window.deferredStartup.element, opener.getAttribute("aria-busy"), [...events]];
          });
          await chunk;
          assert.deepEqual(pending, [true, null, "true", ["open"]]);
          release();
          await page.waitForFunction(() => window.deferredStartup.element?.getAttribute("aria-hidden") === "false", undefined, { timeout: 2000 });
          assert.deepEqual(await page.evaluate(() => [...window.initialEvents]), ["open"], "delivery does not emit open twice");
          await page.evaluate(() => window.deferredStartup.destroy());
        } finally {
          release();
          await page.unroute(path);
        }
      });
    } finally {
      await context.close();
      await browser?.close();
    }
  }
} finally { server.stop(true); }

assert.equal(failures.length, 0, failures.join("\n"));
console.log("Menu visible startup check passed.");
