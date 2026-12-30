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

test("menu with its own zoom uses menu effectiveZoom for container, host, width, inset, and max-height (#2307)", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 400 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(server.url.toString());
  await page.waitForFunction(() => (window as unknown as Fixture).ready);
  const failures: string[] = [];

  for (const dir of ["ltr", "rtl"] as const) {
    // 1. Container with border + scroll, host zoom 1 and 0.8, menu own zoom 0.7, width: "100%"
    for (const hostZoom of [1, 0.8]) {
      await page.evaluate(({ dir, hostZoom }) => {
        const w = window as unknown as Fixture;
        w.menu?.destroy();
        document.documentElement.dir = dir;
        window.scrollTo(0, 0);
        const anchor = document.querySelector<HTMLElement>("#anchor")!;
        const destination = document.querySelector<HTMLElement>("#destination")!;
        anchor.replaceChildren();
        destination.style.cssText = "position:absolute;top:20px;left:40px;";
        const scroller = document.createElement("div");
        scroller.id = "scroller";
        scroller.style.cssText = `position:relative;overflow:auto;width:620px;height:320px;border:5px solid;zoom:${hostZoom};`;
        const filler = document.createElement("div");
        filler.style.height = "600px";
        const button = document.createElement("button");
        button.id = "opener";
        button.textContent = "Open";
        // Opener width 140px at hostZoom=1 -> 140/0.7=200px local (<= 280px menu max-width).
        // At hostZoom=0.8 -> 112px viewport -> 112/0.56=200px local (<= 280px menu max-width).
        button.style.cssText = "position:absolute;top:140px;inset-inline-start:120px;width:140px;height:40px;";
        scroller.append(filler, button);
        destination.replaceChildren(scroller);
        scroller.scrollTop = 90;

        const menu = w.mtrl.createMenu({
          opener: button,
          container: scroller,
          width: "100%",
          offset: 0,
          autoFlip: false,
          items: [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }],
        });
        w.menu = menu;
        menu.element.id = "probe-menu";
        menu.element.style.zoom = "0.7";
        menu.open();
      }, { dir, hostZoom });

      await page.locator("#probe-menu.mtrl-menu--visible").waitFor();
      const res = await page.evaluate(() => {
        const menu = document.querySelector<HTMLElement>("#probe-menu")!;
        const opener = document.querySelector<HTMLElement>("#opener")!;
        const or = opener.getBoundingClientRect();
        const mr = menu.getBoundingClientRect();
        const rtl = document.documentElement.dir === "rtl";
        return {
          dx: (rtl ? mr.right - or.right : mr.left - or.left),
          dy: mr.top - or.bottom,
          wDiff: mr.width - or.width,
        };
      });
      if (Math.abs(res.dx) > 1 || Math.abs(res.dy) > 1 || Math.abs(res.wDiff) > 1) {
        failures.push(`${dir} container hostZoom=${hostZoom} menuZoom=0.7: ${JSON.stringify(res)}`);
      }
    }

    // 2. Positioned offsetParent host (no container option), host zoom 1, menu own zoom 0.7, width: "100%"
    await page.evaluate(({ dir }) => {
      const w = window as unknown as Fixture;
      w.menu?.destroy();
      document.documentElement.dir = dir;
      window.scrollTo(0, 0);
      const anchor = document.querySelector<HTMLElement>("#anchor")!;
      const destination = document.querySelector<HTMLElement>("#destination")!;
      anchor.replaceChildren();
      destination.style.cssText = "position:absolute;top:20px;left:40px;width:620px;height:320px;border:5px solid;";
      const button = document.createElement("button");
      button.id = "opener";
      button.textContent = "Open";
      button.style.cssText = "position:absolute;top:50px;inset-inline-start:120px;width:140px;height:40px;";
      destination.replaceChildren(button);

      const menu = w.mtrl.createMenu({
        opener: button,
        width: "100%",
        offset: 0,
        autoFlip: false,
        items: [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }],
      });
      w.menu = menu;
      menu.element.id = "probe-menu";
      menu.element.style.zoom = "0.7";
      destination.append(menu.element);
      menu.open();
    }, { dir });

    await page.locator("#probe-menu.mtrl-menu--visible").waitFor();
    const hostRes = await page.evaluate(() => {
      const menu = document.querySelector<HTMLElement>("#probe-menu")!;
      const opener = document.querySelector<HTMLElement>("#opener")!;
      const or = opener.getBoundingClientRect();
      const mr = menu.getBoundingClientRect();
      const rtl = document.documentElement.dir === "rtl";
      return {
        dx: (rtl ? mr.right - or.right : mr.left - or.left),
        dy: mr.top - or.bottom,
        wDiff: mr.width - or.width,
      };
    });
    if (Math.abs(hostRes.dx) > 1 || Math.abs(hostRes.dy) > 1 || Math.abs(hostRes.wDiff) > 1) {
      failures.push(`${dir} offsetParent hostZoom=1 menuZoom=0.7: ${JSON.stringify(hostRes)}`);
    }

    // 3. Right-edge (LTR) / left-edge (RTL) 16 px viewport inset with menu zoom 0.7
    await page.evaluate(({ dir }) => {
      const w = window as unknown as Fixture;
      w.menu?.destroy();
      document.documentElement.dir = dir;
      window.scrollTo(0, 0);
      const anchor = document.querySelector<HTMLElement>("#anchor")!;
      const destination = document.querySelector<HTMLElement>("#destination")!;
      destination.replaceChildren();
      anchor.style.cssText = `position:fixed;top:60px;${dir === "rtl" ? "left:4px;right:auto;" : "left:auto;right:4px;"}`;
      const button = document.createElement("button");
      button.id = "opener";
      button.textContent = "Edge";
      button.style.cssText = "width:60px;height:40px;";
      anchor.replaceChildren(button);

      const menu = w.mtrl.createMenu({
        opener: button,
        offset: 0,
        items: [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }],
      });
      w.menu = menu;
      menu.element.id = "probe-menu";
      menu.element.style.zoom = "0.7";
      menu.open();
    }, { dir });

    await page.locator("#probe-menu.mtrl-menu--visible").waitFor();
    const edgeRes = await page.evaluate(() => {
      const menu = document.querySelector<HTMLElement>("#probe-menu")!;
      const mr = menu.getBoundingClientRect();
      const rtl = document.documentElement.dir === "rtl";
      return { gap: rtl ? mr.left : window.innerWidth - mr.right };
    });
    if (Math.abs(edgeRes.gap - 16) > 1) {
      failures.push(`${dir} edge inset menuZoom=0.7: gap=${edgeRes.gap} (expected 16)`);
    }

    // 4. Max-height shortening on a tall menu with menu zoom 0.7 (400px viewport, opener top:40 height:40 -> 272px available)
    await page.evaluate(({ dir }) => {
      const w = window as unknown as Fixture;
      w.menu?.destroy();
      document.documentElement.dir = dir;
      window.scrollTo(0, 0);
      const anchor = document.querySelector<HTMLElement>("#anchor")!;
      const destination = document.querySelector<HTMLElement>("#destination")!;
      destination.replaceChildren();
      anchor.style.cssText = "position:fixed;top:40px;left:150px;";
      const button = document.createElement("button");
      button.id = "opener";
      button.textContent = "Tall";
      button.style.cssText = "width:160px;height:40px;";
      anchor.replaceChildren(button);

      const items = Array.from({ length: 20 }, (_, i) => ({ id: `i${i}`, text: `Item ${i + 1}` }));
      const menu = w.mtrl.createMenu({ opener: button, offset: 0, items });
      w.menu = menu;
      menu.element.id = "probe-menu";
      menu.element.style.zoom = "0.7";
      menu.open();
    }, { dir });

    await page.locator("#probe-menu.mtrl-menu--visible").waitFor();
    const tallRes = await page.evaluate(() => {
      const menu = document.querySelector<HTMLElement>("#probe-menu")!;
      const mr = menu.getBoundingClientRect();
      return { height: mr.height, expected: 400 - 80 - 48 };
    });
    if (Math.abs(tallRes.height - tallRes.expected) > 1) {
      failures.push(`${dir} max-height menuZoom=0.7: height=${tallRes.height} (expected ${tallRes.expected})`);
    }

    // 5. Positioned offsetParent extending past viewport right edge (host zoom 0.8, menu zoom 0.7, width 100%)
    await page.setViewportSize({ width: 800, height: 500 });
    await page.evaluate(({ dir }) => {
      const w = window as unknown as Fixture;
      w.menu?.destroy();
      document.documentElement.dir = dir;
      window.scrollTo(0, 0);
      const anchor = document.querySelector<HTMLElement>("#anchor")!;
      const destination = document.querySelector<HTMLElement>("#destination")!;
      anchor.replaceChildren();
      destination.style.cssText = "position:absolute;left:120px;top:10px;width:940px;height:420px;border:5px solid;zoom:0.8;overflow:visible;";
      const button = document.createElement("button");
      button.id = "opener";
      button.textContent = "EdgeHost";
      button.style.cssText = "position:absolute;left:690px;top:180px;width:180px;height:30px;";
      destination.replaceChildren(button);

      const menu = w.mtrl.createMenu({
        opener: button,
        width: "100%",
        offset: 0,
        autoFlip: false,
        items: [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }],
      });
      w.menu = menu;
      menu.element.id = "probe-menu";
      menu.element.style.zoom = "0.7";
      destination.append(menu.element);
      menu.open();
    }, { dir });

    await page.locator("#probe-menu.mtrl-menu--visible").waitFor();
    const hostEdgeRes = await page.evaluate(() => {
      const menu = document.querySelector<HTMLElement>("#probe-menu")!;
      const mr = menu.getBoundingClientRect();
      return { right: mr.right, expected: window.innerWidth - 16, rightStyle: menu.style.right };
    });
    if (Math.abs(hostEdgeRes.right - hostEdgeRes.expected) > 1 || hostEdgeRes.rightStyle !== "") {
      failures.push(`${dir} offsetParent right-edge clamp: ${JSON.stringify(hostEdgeRes)}`);
    }
    await page.setViewportSize({ width: 800, height: 400 });
  }

  assert.deepEqual(failures, [], `menu own zoom failures:\n${failures.join("\n")}`);
});

test("clipping positioned host keeps right-edge menu inside host client box in LTR and RTL (#2307)", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 400 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(server.url.toString());
  await page.waitForFunction(() => (window as unknown as Fixture).ready);
  const failures: string[] = [];

  for (const dir of ["ltr", "rtl"] as const) {
    await page.evaluate(({ dir }) => {
      const w = window as unknown as Fixture;
      w.menu?.destroy();
      document.documentElement.dir = dir;
      window.scrollTo(0, 0);
      const anchor = document.querySelector<HTMLElement>("#anchor")!;
      const destination = document.querySelector<HTMLElement>("#destination")!;
      anchor.replaceChildren();
      destination.style.cssText = "position:absolute;left:400px;top:40px;width:320px;height:300px;overflow:hidden;";
      const button = document.createElement("button");
      button.id = "opener";
      button.textContent = "Open";
      button.style.cssText = "position:absolute;left:240px;top:80px;width:60px;height:32px;";
      destination.replaceChildren(button);

      const menu = w.mtrl.createMenu({
        opener: button,
        position: "right-start",
        offset: 8,
        autoFlip: false,
        items: [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }],
      });
      w.menu = menu;
      menu.element.id = "probe-menu";
      menu.element.style.width = "200px";
      destination.append(menu.element);
      menu.open();
    }, { dir });

    await page.locator("#probe-menu.mtrl-menu--visible").waitFor();
    const res = await page.evaluate(() => {
      const menu = document.querySelector<HTMLElement>("#probe-menu")!;
      const mr = menu.getBoundingClientRect();
      return { left: mr.left, right: mr.right, width: mr.width };
    });
    if (Math.abs(res.left - 504) > 1 || Math.abs(res.right - 704) > 1) {
      failures.push(`${dir} clipping host x=400..720: ${JSON.stringify(res)} (expected left=504, right=704)`);
    }
  }

  assert.deepEqual(failures, [], `clipping host failures:\n${failures.join("\n")}`);
});

test("placing the same auto-width menu twice at the right edge preserves its width (#2307)", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 400 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(server.url.toString());
  await page.waitForFunction(() => (window as unknown as Fixture).ready);

  await page.evaluate(() => {
    const w = window as unknown as Fixture;
    w.menu?.destroy();
    document.documentElement.dir = "ltr";
    window.scrollTo(0, 0);
    const anchor = document.querySelector<HTMLElement>("#anchor")!;
    const destination = document.querySelector<HTMLElement>("#destination")!;
    destination.replaceChildren();
    anchor.style.cssText = "position:fixed;top:80px;left:720px;";
    const button = document.createElement("button");
    button.id = "opener";
    button.textContent = "Edge";
    button.style.cssText = "width:60px;height:32px;";
    anchor.replaceChildren(button);

    const menu = w.mtrl.createMenu({
      opener: button,
      position: "bottom-start",
      offset: 0,
      autoFlip: false,
      items: [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }],
    });
    w.menu = menu;
    menu.element.id = "probe-menu";
    menu.open();
  });

  await page.locator("#probe-menu.mtrl-menu--visible").waitFor();
  const first = await page.evaluate(() => {
    const menu = document.querySelector<HTMLElement>("#probe-menu")!;
    const mr = menu.getBoundingClientRect();
    return { width: mr.width, right: mr.right };
  });

  await page.evaluate(() => {
    const w = window as unknown as Fixture;
    const anchor = document.querySelector<HTMLElement>("#anchor")!;
    anchor.style.left = "580px";
    w.menu?.setPosition("bottom-start");
  });

  const second = await page.evaluate(() => {
    const menu = document.querySelector<HTMLElement>("#probe-menu")!;
    const opener = document.querySelector<HTMLElement>("#opener")!;
    const mr = menu.getBoundingClientRect();
    const or = opener.getBoundingClientRect();
    return { width: mr.width, left: mr.left, right: mr.right, openerLeft: or.left, rightStyle: menu.style.right };
  });

  assert.ok(
    Math.abs(second.width - first.width) <= 1,
    `second placement width changed: first=${JSON.stringify(first)}, second=${JSON.stringify(second)}`,
  );
  assert.ok(
    Math.abs(second.left - second.openerLeft) <= 1 && second.rightStyle === "",
    `second placement measured stretched width: first=${JSON.stringify(first)}, second=${JSON.stringify(second)}`,
  );
});

test("clipping positioned host clamps left limit for wide menus and respects host zoom and border (#2307)", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 400 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(server.url.toString());
  await page.waitForFunction(() => (window as unknown as Fixture).ready);

  // Narrow clipping host (x=400..560, client box 400..560), 200px menu must clamp left at 416.
  await page.evaluate(() => {
    const w = window as unknown as Fixture;
    w.menu?.destroy();
    document.documentElement.dir = "ltr";
    window.scrollTo(0, 0);
    const anchor = document.querySelector<HTMLElement>("#anchor")!;
    const destination = document.querySelector<HTMLElement>("#destination")!;
    anchor.replaceChildren();
    destination.style.cssText = "position:absolute;left:400px;top:40px;width:160px;height:300px;overflow:hidden;";
    const button = document.createElement("button");
    button.id = "opener";
    button.textContent = "Open";
    button.style.cssText = "position:absolute;left:90px;top:80px;width:60px;height:32px;";
    destination.replaceChildren(button);

    const menu = w.mtrl.createMenu({
      opener: button,
      position: "right-start",
      offset: 8,
      autoFlip: false,
      items: [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }],
    });
    w.menu = menu;
    menu.element.id = "probe-menu";
    menu.element.style.width = "200px";
    destination.append(menu.element);
    menu.open();
  });

  await page.locator("#probe-menu.mtrl-menu--visible").waitFor();
  const narrow = await page.evaluate(() => {
    const mr = document.querySelector<HTMLElement>("#probe-menu")!.getBoundingClientRect();
    return { left: mr.left };
  });
  assert.ok(Math.abs(narrow.left - 416) <= 1, `narrow host left limit: ${JSON.stringify(narrow)} (expected 416)`);

  // Zoomed + bordered clipping host: left=400, border=5px, width=320px, zoom=0.8 -> client box = [400*0.8 + 5*0.8, 400*0.8 + 325*0.8] = [324, 580] (box-sizing content-box).
  await page.evaluate(() => {
    const w = window as unknown as Fixture;
    w.menu?.destroy();
    const destination = document.querySelector<HTMLElement>("#destination")!;
    destination.style.cssText = "position:absolute;left:400px;top:40px;width:320px;height:300px;border:5px solid;box-sizing:content-box;zoom:0.8;overflow:hidden;";
    const button = document.createElement("button");
    button.id = "opener";
    button.textContent = "Open";
    button.style.cssText = "position:absolute;left:240px;top:80px;width:60px;height:32px;";
    destination.replaceChildren(button);

    const menu = w.mtrl.createMenu({
      opener: button,
      position: "right-start",
      offset: 8,
      autoFlip: false,
      items: [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }],
    });
    w.menu = menu;
    menu.element.id = "probe-menu";
    menu.element.style.width = "160px";
    destination.append(menu.element);
    menu.open();
  });

  await page.locator("#probe-menu.mtrl-menu--visible").waitFor();
  const zoomed = await page.evaluate(() => {
    const dest = document.querySelector<HTMLElement>("#destination")!;
    const dr = dest.getBoundingClientRect();
    const mr = document.querySelector<HTMLElement>("#probe-menu")!.getBoundingClientRect();
    const expectedRight = dr.left + (dest.clientLeft + dest.clientWidth) * 0.8 - 16;
    return { right: mr.right, expectedRight };
  });
  assert.ok(
    Math.abs(zoomed.right - zoomed.expectedRight) <= 1,
    `zoomed bordered host right limit: ${JSON.stringify(zoomed)}`,
  );
});
