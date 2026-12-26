import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import type { MenuComponent, MenuConfig } from "../src/components/menu/types";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

type Mode = "body" | "top" | "container" | "submenu" | "point" | "width";
type Fixture = Window & {
  ready: boolean;
  mtrl: { createMenu(config: MenuConfig): MenuComponent };
  menu?: MenuComponent;
};

const scales = [
  { label: "neither", opener: 1, destination: 1 },
  { label: "opener only", opener: 0.7, destination: 1 },
  { label: "destination only", opener: 1, destination: 0.7 },
  { label: "both", opener: 0.7, destination: 0.7 },
];
const modes: Mode[] = ["body", "top", "container", "submenu", "point", "width"];

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const bundle = await Bun.build({
    entrypoints: [resolve("scripts/menu-zoom-entry.ts")],
    target: "browser",
  });
  assert.ok(bundle.success, String(bundle.logs));
  const js = await bundle.outputs[0]!.text();
  const css = compileString('@use "themes/baseline"; @use "components/menu";', {
    loadPaths: [resolve("src/styles")],
    logger: Logger.silent,
  }).css;
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      switch (new URL(request.url).pathname) {
        case "/fixture.js": return new Response(js, { headers: { "content-type": "text/javascript" } });
        case "/fixture.css": return new Response(css, { headers: { "content-type": "text/css" } });
        default: return new Response(`<!doctype html><html data-theme="baseline">
          <link rel="stylesheet" href="/fixture.css">
          <style>
            body { margin: 0; min-height: 2900px; }
            #anchor { position: absolute; top: 1580px; left: 250px; }
            #destination { position: absolute; top: 1480px; left: 185px; }
            #scroller { position: relative; overflow: auto; width: 650px; height: 590px; border: 5px solid; }
            #scroller::before { content: ''; display: block; height: 900px; }
            .mtrl-menu--submenu { zoom: var(--fixture-submenu-zoom, 1); }
          </style>
          <div id="anchor"></div><div id="destination"></div>
          <script type="module" src="/fixture.js"></script>`, {
          headers: { "content-type": "text/html" },
        });
      }
    },
  });
});

test.afterAll(() => server?.stop(true));

test("menu placement and width use the destination zoom", async ({ page }) => {
  await page.setViewportSize({ width: 1080, height: 760 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(server.url.toString());
  await page.waitForFunction(() => (window as unknown as Fixture).ready);
  const failures: string[] = [];
  for (const dir of ["ltr", "rtl"] as const) {
    for (const mode of modes) {
      for (const scale of scales) {
        await test.step(`${dir} ${mode} ${scale.label}`, async () => {
          await page.evaluate(({ dir, mode, scale }) => {
            const w = window as unknown as Fixture;
            w.menu?.destroy();
            document.documentElement.dir = dir;
            const anchor = document.querySelector("#anchor")!;
            const destination = document.querySelector("#destination")!;
            const button = document.createElement("button");
            button.id = "opener";
            button.textContent = "Open";
            // The width probe stays between the menu's 112px and 280px
            // local bounds even when just one side is zoomed.
            button.style.cssText = `width:${mode === "width" ? 180 : 40}px;height:40px;zoom:${mode === "submenu" ? 1 : scale.opener}`;
            anchor.replaceChildren(button);
            const scroller = document.createElement("div");
            scroller.id = "scroller";
            scroller.style.zoom = String(scale.destination);
            destination.replaceChildren(...(mode === "container" ? [scroller] : []));
            if (mode === "container") scroller.scrollTop = 90;
            document.body.style.setProperty("--fixture-submenu-zoom", String(scale.destination));
            window.scrollTo(0, 1426);
            const menu = w.mtrl.createMenu({
              opener: button,
              ...(mode === "top" ? { layer: "top" } : {}),
              ...(mode === "container" ? { container: scroller } : {}),
              ...(mode === "width" ? { width: "100%" } : {}),
              offset: 0,
              autoFlip: false,
              items: mode === "submenu"
                ? [{ id: "more", text: "More", hasSubmenu: true, submenu: [{ id: "child", text: "Child" }] }]
                : [{ id: "one", text: "One" }, { id: "two", text: "Two" }],
            });
            w.menu = menu;
            menu.element.id = "probe-menu";
            if (mode !== "container" && mode !== "submenu") menu.element.style.zoom = String(scale.destination);
            if (mode === "point") menu.openAt(385, 230);
            else menu.open();
          }, { dir, mode, scale });
          await page.locator("#probe-menu.mtrl-menu--visible").waitFor();
          if (mode === "submenu") {
            await page.evaluate(openerZoom => {
              const item = document.querySelector<HTMLElement>("#probe-menu [role=menuitem]")!;
              item.style.zoom = String(openerZoom);
              item.click();
            }, scale.opener);
            await page.locator(".mtrl-menu--submenu.mtrl-menu--visible").waitFor();
          }
          const result = await page.evaluate(mode => {
            const parent = document.querySelector<HTMLElement>("#probe-menu")!;
            const menu = mode === "submenu" ? document.querySelector<HTMLElement>(".mtrl-menu--submenu")! : parent;
            const reference = mode === "submenu" ? parent.querySelector("[role=menuitem]")! : document.querySelector("#opener")!;
            const anchor = reference.getBoundingClientRect();
            const placed = menu.getBoundingClientRect();
            const parentBox = parent.getBoundingClientRect();
            const rtl = document.documentElement.dir === "rtl";
            const rightAligned = rtl && placed.width > anchor.width + 0.5;
            const dx = mode === "point" ? (rtl ? placed.right : placed.left) - 385
              : mode === "submenu" ? placed.left - Math.max(parentBox.right, anchor.right)
              : rightAligned ? placed.right - anchor.right : placed.left - anchor.left;
            const dy = placed.top - (mode === "point" ? 230 : mode === "submenu" ? anchor.top : anchor.bottom);
            return {
              dx, dy, width: placed.width - anchor.width, scroll: window.scrollY,
              topLayer: menu.matches(":popover-open"),
              menuWidth: placed.width, anchorWidth: anchor.width,
              left: menu.style.left, top: menu.style.top,
            };
          }, mode);
          if (Math.abs(result.dx) > 1 || Math.abs(result.dy) > 1 ||
            (mode === "width" && Math.abs(result.width) > 1) ||
            (mode === "top" && !result.topLayer) || result.scroll !== 1426) {
            failures.push(`${dir} ${mode} ${scale.label}: ${JSON.stringify(result)}`);
          }
        });
      }
    }
  }
  assert.deepEqual(failures, [], "menu edges in viewport pixels");
});
