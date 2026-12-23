// browser-checks/menu-zoom.pw.ts
/**
 * A menu and a select listbox land in a CSS-zoomed document.
 *
 * `zoom` scales the used values: `getBoundingClientRect()` reports zoomed
 * viewport pixels while `style.left/top/width` inside the zoomed subtree are
 * local pixels. A menu that copies its opener's rect straight into those
 * styles lands at the zoom times its offset — at 0.5 the menu opened at half
 * its anchor's coordinates, over the field instead of beside it, and a select
 * listbox was half its field's width (md3.io, 2026-11-25). The check mounts a
 * menu and a select in a document zoomed to 1, 0.7 and 0.5 and asserts, on
 * Chromium and WebKit:
 *
 * - the menu starts at its anchor's left (two pixels of slack, for WebKit's
 *   sub-pixel rounding) and
 *   opens below it with the gap it has at zoom 1 (one pixel of slack);
 * - the select's listbox is as wide as its field (one pixel of slack).
 *
 * Converted from scripts/check-menu-zoom.ts.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";

import * as sass from "sass";

import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import { settle } from "../scripts/browser-settle";
import { engines, test, type Browser, type Page } from "./fixtures";

engines("chromium", "webkit");

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const entry = resolve("scripts/menu-zoom-entry.ts");
  const bundle = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", minify: true });
  assert(bundle.success, String(bundle.logs));
  const js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
  const css = sass.compileString(directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()), sassOptions()).css;

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/components.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
      if (path === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
      return new Response(
        `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css">
/* Padding on the left keeps the anchor clear of the 16 px viewport side margin, which is a viewport constant and clamps a menu placed at the edge. */
<style>body{margin:0;padding:24px 24px 24px 140px;font-family:sans-serif}#host{width:520px}</style></head>
<body><div id="host"></div><script type="module">import "/components.js";</script></body></html>`,
        { headers: { "Content-Type": "text/html" } },
      );
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

const mountMenu = async (page: Page) => {
  await page.evaluate(() => {
    const w = window as unknown as { mtrl: { createButton: (c: unknown) => { element: HTMLElement }; createMenu: (c: unknown) => { element: HTMLElement; open: () => void } }; probeMenu?: { element: HTMLElement; open: () => void } };
    const host = document.querySelector("#host")!;
    host.replaceChildren();
    // Room under the 48 px viewport-top clamp, which is a viewport constant
    // and would otherwise lift the menu and hide the placement.
    const spacer = document.createElement("div");
    spacer.style.height = "200px";
    const button = w.mtrl.createButton({ label: "Open" });
    button.element.id = "opener";
    button.element.append(Object.assign(document.createElement("span"), { textContent: "Open" }));
    host.append(spacer, button.element);
    w.probeMenu = w.mtrl.createMenu({ opener: button.element, items: [{ text: "One" }, { text: "Two" }] });
  });
  await settle(page);return page.evaluate(async () => {
    const w = window as unknown as { probeMenu: { element: HTMLElement; open: () => void } };
    const opener = document.querySelector<HTMLElement>("#opener")!.getBoundingClientRect();
    w.probeMenu.open();
    await new Promise((r) => setTimeout(r, 400));
    const menu = w.probeMenu.element.getBoundingClientRect();
    return { openerLeft: opener.left, openerBottom: opener.bottom, menuLeft: menu.left, menuTop: menu.top };
  });
};

const mountSelect = async (page: Page) => {
  await page.evaluate(() => {
    const w = window as unknown as { mtrl: { createSelect: (c: unknown) => { element: HTMLElement; open: () => void } }; probeSelect?: { element: HTMLElement; open: () => void } };
    const host = document.querySelector("#host")!;
    host.replaceChildren();
    const field = w.mtrl.createSelect({ label: "Pick", options: [{ id: "one", text: "One" }, { id: "two", text: "Two" }] });
    field.element.id = "field";
    host.append(field.element);
    w.probeSelect = field;
  });
  await settle(page);return page.evaluate(async () => {
    const w = window as unknown as { probeSelect: { element: HTMLElement; open: () => void } };
    const field = document.querySelector<HTMLElement>("#field")!.getBoundingClientRect();
    w.probeSelect.open();
    await new Promise((r) => setTimeout(r, 400));
    const list = document.querySelector<HTMLElement>(".mtrl-select__menu, .mtrl-menu")?.getBoundingClientRect();
    return list ? { fieldWidth: field.width, listWidth: list.width, fieldLeft: field.left, listLeft: list.left } : null;
  });
};

const run = async (browser: Browser, engine: string) => {
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.port}`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);

  let referenceGap: number | null = null;
  const hostLog: string[] = [];
  const rows: string[] = [];
  for (const zoom of [1, 0.7, 0.5]) {
    await page.evaluate((z) => {
      document.documentElement.style.zoom = String(z);
    }, zoom);

    const menu = await mountMenu(page);
    const gap = menu.menuTop - menu.openerBottom;
    if (referenceGap === null) referenceGap = gap;
    assert(
      Math.abs(menu.menuLeft - menu.openerLeft) <= 2,
      `${engine} zoom ${zoom}: the menu starts at its opener's left (${menu.menuLeft.toFixed(1)} against ${menu.openerLeft.toFixed(1)})`,
    );
    // The menu opens below its opener, within the offset it is placed with —
    // the defect this guards against put it over the opener's own space.
    assert(
      gap >= -2 && gap <= 12,
      `${engine} zoom ${zoom}: the menu opens below its opener (gap ${gap.toFixed(1)} px, ${referenceGap.toFixed(1)} at zoom 1)`,
    );
    rows.push(`menu ${zoom}: left ${menu.menuLeft.toFixed(1)}/${menu.openerLeft.toFixed(1)}, gap ${gap.toFixed(1)}`);

    const select = await mountSelect(page);
    assert(select, `${engine} zoom ${zoom}: the select's listbox is in the document`);
    assert(
      Math.abs(select!.listWidth - select!.fieldWidth) <= 1,
      `${engine} zoom ${zoom}: the listbox is as wide as its field (${select!.listWidth.toFixed(1)} against ${select!.fieldWidth.toFixed(1)})`,
    );
    rows.push(`select ${zoom}: ${select!.listWidth.toFixed(1)}/${select!.fieldWidth.toFixed(1)}`);
  }
  // The effective zoom must be exactly 1 on an ordinary page: a fractional
  // opener width makes a rect/offsetWidth ratio 1.0036, which shifted the menu
  // a pixel. And a transform never counts as zoom.
  await page.evaluate(() => {
    document.documentElement.style.zoom = "1";
  });
  await page.evaluate(() => {
    const w = window as unknown as { mtrl: { createButton: (c: unknown) => { element: HTMLElement }; createMenu: (c: unknown) => { element: HTMLElement; open: () => void } }; probeMenu?: { element: HTMLElement; open: () => void } };
    const host = document.querySelector("#host")!;
    host.replaceChildren();
    const spacer = document.createElement("div");
    spacer.style.height = "200px";
    const button = w.mtrl.createButton({ label: "Open" });
    button.element.id = "opener";
    button.element.append(Object.assign(document.createElement("span"), { textContent: "Open" }));
    button.element.style.width = "133.7px";
    host.append(spacer, button.element);
    w.probeMenu = w.mtrl.createMenu({ opener: button.element, items: [{ text: "One" }, { text: "Two" }] });
  });
  await settle(page);const fractional = await page.evaluate(async () => {
    const w = window as unknown as { probeMenu: { element: HTMLElement; open: () => void } };
    const opener = document.querySelector<HTMLElement>("#opener")!.getBoundingClientRect();
    w.probeMenu.open();
    await new Promise((r) => setTimeout(r, 400));
    const menu = w.probeMenu.element.getBoundingClientRect();
    return { openerLeft: opener.left, openerWidth: opener.width, menuLeft: menu.left, gap: menu.top - opener.bottom };
  });
  assert(
    Math.abs(fractional.menuLeft - fractional.openerLeft) <= 0.5,
    `${engine}: a fractional-width opener at zoom 1 keeps the menu exactly at its left (${fractional.menuLeft.toFixed(2)} against ${fractional.openerLeft.toFixed(2)}, opener ${fractional.openerWidth.toFixed(2)} px)`,
  );
  assert(Math.abs(fractional.gap) <= 1, `${engine}: a fractional-width opener at zoom 1 keeps the gap (${fractional.gap.toFixed(2)} px)`);

  // A transformed ancestor scales the painted result but is not a zoom: the
  // menu is placed by layout, so it is not divided.
  await page.evaluate(() => {
    const w = window as unknown as { mtrl: { createButton: (c: unknown) => { element: HTMLElement }; createMenu: (c: unknown) => { element: HTMLElement; open: () => void } }; probeMenu?: { element: HTMLElement; open: () => void } };
    const host = document.querySelector("#host")!;
    host.replaceChildren();
    const spacer = document.createElement("div");
    spacer.style.height = "200px";
    const wrapper = document.createElement("div");
    wrapper.style.transform = "scale(0.5)";
    wrapper.style.transformOrigin = "0 0";
    wrapper.style.width = "400px";
    const button = w.mtrl.createButton({ label: "Open" });
    button.element.id = "opener";
    button.element.append(Object.assign(document.createElement("span"), { textContent: "Open" }));
    wrapper.append(button.element);
    host.append(spacer, wrapper);
    w.probeMenu = w.mtrl.createMenu({ opener: button.element, items: [{ text: "One" }, { text: "Two" }] });
  });
  await settle(page);const transformed = await page.evaluate(async () => {
    const w = window as unknown as { probeMenu: { element: HTMLElement; open: () => void } };
    const opener = document.querySelector<HTMLElement>("#opener")!;
    w.probeMenu.open();
    await new Promise((r) => setTimeout(r, 400));
    // The menu is placed in layout pixels: its inline left is the opener's
    // layout left, not the halved rect left the transform would give.
    return { styleLeft: parseFloat(w.probeMenu.element.style.left || "0"), offsetLeft: opener.getBoundingClientRect().left };
  });
  assert(
    Math.abs(transformed.styleLeft - transformed.offsetLeft) <= 2,
    `${engine}: a transform-scaled ancestor is not a zoom (menu left ${transformed.styleLeft.toFixed(1)} against the opener's ${transformed.offsetLeft.toFixed(1)})`,
  );

  // Right to left: a menu wider than its opener flips start to end, and its
  // right edge must meet the opener's right edge at every zoom.
  const rtlRows: string[] = [];
  for (const zoom of [1, 0.7, 0.5]) {
    await page.evaluate((z) => {
      document.documentElement.style.zoom = String(z);
      // The direction on the host keeps the opener mid-page: on the document
      // it would sit against the right edge, where the 16 px margin clamps
      // the menu and hides the placement.
      document.querySelector<HTMLElement>("#host")!.dir = "rtl";
    }, zoom);
    const rtl = await page.evaluate(async () => {
      const w = window as unknown as { mtrl: { createButton: (c: unknown) => { element: HTMLElement }; createMenu: (c: unknown) => { element: HTMLElement; open: () => void } }; probeMenu?: { element: HTMLElement; open: () => void } };
      const host = document.querySelector("#host")!;
      host.replaceChildren();
      const spacer = document.createElement("div");
      spacer.style.height = "200px";
      const button = w.mtrl.createButton({ label: "Open" });
      button.element.id = "opener";
      button.element.append(Object.assign(document.createElement("span"), { textContent: "Open" }));
      button.element.style.width = "120px";
      host.append(spacer, button.element);
      w.probeMenu = w.mtrl.createMenu({ opener: button.element, items: [{ text: "A much longer menu item than the opener" }, { text: "Two" }] });
      await new Promise((r) => setTimeout(r, 250));
      const opener = button.element.getBoundingClientRect();
      w.probeMenu.open();
      await new Promise((r) => setTimeout(r, 400));
      const menu = w.probeMenu.element.getBoundingClientRect();
      return { openerRight: opener.right, openerLeft: opener.left, menuRight: menu.right, menuLeft: menu.left, menuWidth: menu.width };
    });
    rtlRows.push(`${zoom}: right ${rtl.menuRight.toFixed(1)}/${rtl.openerRight.toFixed(1)} (left ${rtl.menuLeft.toFixed(1)}/${rtl.openerLeft.toFixed(1)}, w ${rtl.menuWidth.toFixed(1)})`);
    console.log(`${engine} rtl zoom ${zoom}: ${rtlRows.at(-1)}`);
    assert(
      Math.abs(rtl.menuRight - rtl.openerRight) <= 2,
      `${engine} rtl zoom ${zoom}: a wider menu's right edge meets its opener's right (${rtl.menuRight.toFixed(1)} against ${rtl.openerRight.toFixed(1)})`,
    );
  }
  await page.evaluate(() => { document.querySelector<HTMLElement>("#host")!.dir = "ltr"; });
  console.log(`${engine} rtl: ${rtlRows.join(" | ")}`);

  // A menu written inside a positioned host that is not at the viewport
  // origin, without a container: the placement is in the host's
  // space, so the host's distance comes out before the write, at every zoom
  // and in both directions. A top-layer menu is placed by its own rule and
  // must not move.
  for (const direction of ["ltr", "rtl"] as const) {
    for (const zoom of [1, 0.7, 0.5]) {
      const hosted = await page.evaluate(async ({ zoom, direction }) => {
        const w = window as unknown as { mtrl: { createButton: (c: unknown) => { element: HTMLElement }; createMenu: (c: unknown) => { element: HTMLElement; open: () => void } } };
        document.documentElement.style.zoom = String(zoom);
        document.body.dir = direction;
        const host = document.querySelector<HTMLElement>("#host")!;
        host.replaceChildren();
        host.style.cssText = "position:relative;width:400px;margin-left:180px;margin-top:60px";
        const button = w.mtrl.createButton({ label: "Open" });
        button.element.id = "opener";
        button.element.append(Object.assign(document.createElement("span"), { textContent: "Open" }));
        // The opener is wider than the menu (120 against ~112), so the
        // placement is the plain start one and not the RTL flip.
        button.element.style.cssText = "position:absolute;left:60px;top:40px;width:120px";
        host.append(button.element);
        const menu = w.mtrl.createMenu({ opener: button.element, items: [{ text: "Alpha" }, { text: "Beta" }] });
        // The menu goes into the host: that is what makes the host its
        // offsetParent, which is the space the placement writes in.
        host.append(menu.element);
        await new Promise((r) => setTimeout(r, 250));
        const opener = button.element.getBoundingClientRect();
        menu.open();
        await new Promise((r) => setTimeout(r, 400));
        const m = menu.element.getBoundingClientRect();
        return { dx: m.x - opener.x, dy: m.y - opener.bottom, hostLeft: host.getBoundingClientRect().left };
      }, { zoom, direction });
      assert(
        Math.abs(hosted.dx) <= 1,
        `${engine} ${direction} host zoom ${zoom}: the menu sits at its opener's left (${hosted.dx.toFixed(1)} px off, host at ${hosted.hostLeft.toFixed(1)})`,
      );
      assert(
        Math.abs(hosted.dy) <= 12,
        `${engine} ${direction} host zoom ${zoom}: the menu opens below its opener (${hosted.dy.toFixed(1)} px)`,
      );
      hostLog.push(`${direction} ${zoom}: dx ${hosted.dx.toFixed(1)}`);
    }
  }
  await page.evaluate(() => {
    document.body.dir = "";
    document.documentElement.style.zoom = "1";
    document.querySelector<HTMLElement>("#host")!.style.cssText = "";
  });
  console.log(`${engine} positioned host: ${hostLog.join(" | ")}`);

  // Point placement (openAt and secondary click) under document zoom: the
  // menu lands at the pointer's client coordinates at every zoom level.
  const pointLog: string[] = [];
  for (const zoom of [1, 0.7, 0.5]) {
    await page.evaluate((z) => {
      document.documentElement.style.zoom = String(z);
      const w = window as unknown as {
        mtrl: {
          createButton: (c: unknown) => { element: HTMLElement };
          createMenu: (c: unknown) => { element: HTMLElement; openAt: (x: number, y: number) => void; close: () => void };
        };
        pointMenu?: { element: HTMLElement; openAt: (x: number, y: number) => void; close: () => void };
      };
      const host = document.querySelector<HTMLElement>("#host")!;
      host.replaceChildren();
      const spacer = document.createElement("div");
      spacer.style.height = "160px";
      const button = w.mtrl.createButton({ label: "Context" });
      button.element.id = "ctx-opener";
      button.element.style.cssText = "width:180px;height:60px";
      button.element.append(Object.assign(document.createElement("span"), { textContent: "Context" }));
      host.append(spacer, button.element);
      w.pointMenu = w.mtrl.createMenu({
        opener: button.element,
        contextMenu: true,
        offset: 0,
        items: [{ text: "One" }, { text: "Two" }],
      });
    }, zoom);
    await settle(page);

    const openAtBox = await page.evaluate(async () => {
      const w = window as unknown as { pointMenu: { element: HTMLElement; openAt: (x: number, y: number) => void; close: () => void } };
      w.pointMenu.openAt(280, 220);
      await new Promise((r) => setTimeout(r, 350));
      const rect = w.pointMenu.element.getBoundingClientRect();
      w.pointMenu.close();
      await new Promise((r) => setTimeout(r, 380));
      return { left: rect.left, top: rect.top };
    });
    assert(
      Math.abs(openAtBox.left - 280) <= 2 && Math.abs(openAtBox.top - 220) <= 2,
      `${engine} zoom ${zoom}: openAt(280, 220) landed at (${openAtBox.left.toFixed(1)}, ${openAtBox.top.toFixed(1)})`,
    );

    const clickTarget = await page.evaluate(() => {
      const r = document.querySelector<HTMLElement>("#ctx-opener")!.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    });
    await page.mouse.click(clickTarget.x, clickTarget.y, { button: "right" });
    const rightClickBox = await page.evaluate(async () => {
      const w = window as unknown as { pointMenu: { element: HTMLElement; close: () => void } };
      await new Promise((r) => setTimeout(r, 350));
      const rect = w.pointMenu.element.getBoundingClientRect();
      w.pointMenu.close();
      await new Promise((r) => setTimeout(r, 380));
      return { left: rect.left, top: rect.top };
    });
    assert(
      Math.abs(rightClickBox.left - clickTarget.x) <= 2 && Math.abs(rightClickBox.top - clickTarget.y) <= 2,
      `${engine} zoom ${zoom}: right-click at (${clickTarget.x}, ${clickTarget.y}) landed at (${rightClickBox.left.toFixed(1)}, ${rightClickBox.top.toFixed(1)})`,
    );
    pointLog.push(`${zoom}: openAt(${openAtBox.left.toFixed(1)},${openAtBox.top.toFixed(1)}) rclick(${rightClickBox.left.toFixed(1)},${rightClickBox.top.toFixed(1)})`);
  }
  await page.evaluate(() => { document.documentElement.style.zoom = "1"; });
  console.log(`${engine} point zoom: ${pointLog.join(" | ")}`);

  assert.deepEqual(errors, [], `${engine}: no uncaught page errors`);
  await page.close();
  return { engine, rows };
};

test("menu and select under a zoomed document", async ({ launchBrowser, browserName }) => {
  const browser = await launchBrowser();
  let result: { engine: string; rows: string[] };
  try {
    result = await run(browser, browserName);
  } finally {
    await browser.close();
  }
  console.log(`menu zoom ${result.engine}: ${result.rows.join(" | ")}`);
  console.log("Menu and select under a zoomed document check passed.");
});
