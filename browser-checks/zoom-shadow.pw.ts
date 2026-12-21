/**
 * The effective zoom's fallback reaches across shadow roots.
 *
 * `effectiveZoom` reads the engine's `currentCSSZoom` where there is one and
 * otherwise walks computed styles. The walk crosses shadow boundaries through
 * the root's host: `parentElement` alone stops at a `ShadowRoot`, and
 * everything inside any shadow root read zoom 1 — so, under an ancestor CSS
 * zoom, a menu surface landed `openerLeft x (zoom - 1)` away (55.9 px at 0.64,
 * 42.5 at 1.25), a top-layer tooltip painted at the zoom times its own and sat
 * 65 px off centre, and a carousel drag moved the strip 43 px away from a
 * 120 px drag (2026-11-29; tables in the measurement brief,
 * briefs/zoom-helper-shadow.md).
 *
 * The check mounts a factory menu, tooltip and carousel and the `<m-menu>`,
 * `<m-tooltip>` and `<m-carousel>` elements inside a shadow root under a
 * zoomed light-DOM ancestor, at zoom 0.64 and 1.25, and asserts the menu
 * starts at its opener's left and opens below it, the tooltip keeps its
 * offset-scaled gap, centring and painted scale, and the strip follows the
 * pointer as the viewport sees it. A slotted target — the flat tree — must
 * carry its slot's zoom.
 * The check removes `currentCSSZoom` from the page when present in
 * Chromium, Firefox and WebKit, so all three exercise the fallback.
 *
 *   bun run scripts/check-zoom-shadow.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";

import * as sass from "sass";
import { engines, test, type Browser } from "./fixtures";

import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import { settle } from "../scripts/browser-settle";
import { DEFAULT_OFFSET } from "../src/components/tooltip/types";

type Kind = "factory" | "element";
type TooltipGeometry = { gap: number; centre: number; scale: number };

declare global {
  interface Window {
    R: ShadowRoot;
    Z: {
      root(zoom: number): void;
      mountMenu(root: ShadowRoot, kind: Kind): Promise<{ dx: number; gap: number }>;
      mountTooltip(root: ShadowRoot, kind: Kind): Promise<TooltipGeometry>;
      dragCarousel(root: ShadowRoot, kind: Kind): Promise<{ laidOut: boolean; transform: string; seen: number }>;
      slottedTooltip(zoom: number): Promise<TooltipGeometry & { painted: number }>;
    };
    effectiveZoom(element: Element): number;
  }
}

const entry = resolve("scripts/zoom-shadow-entry.ts");
let js: string;
let css: string;
let manifest: string;
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const bundle = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", minify: true });
  assert(bundle.success, String(bundle.logs));
  js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
  css = sass.compileString(directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()), sassOptions()).css;
  // The shadow roots the elements own adopt their component sheet and the
  // ripple base a shadow tree does not inherit (src/elements/define.ts).
  const sheets = {
    menu: sass.compileString(`@use "components/menu";`, sassOptions()).css,
    tooltip: sass.compileString(`@use "components/tooltip";`, sassOptions()).css,
    carousel: sass.compileString(`@use "components/carousel";`, sassOptions()).css,
    ripple: sass.compileString(`@use "utilities/ripple";`, sassOptions()).css,
  };
  manifest = JSON.stringify({ sheets });

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/components.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
      if (path === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
      if (path === "/manifest.json") return new Response(manifest, { headers: { "Content-Type": "application/json" } });
      return new Response(
      `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css">
/* Left padding keeps the opener clear of the 16 px viewport side margin, a viewport constant that clamps a menu placed at the edge. */
<style>body{margin:0;padding:24px 24px 24px 140px;font-family:sans-serif}.mtrl-tooltip{transition:none}</style></head>
<body><script type="module">
import "/components.js";
const m = await (await fetch("/manifest.json")).json();
const el = window.el;
el.registerStyles(m.sheets);
el.defineMenu(); el.defineTooltip(); el.defineCarousel();
window.cssText = await (await fetch("/styles.css")).text();
window.ready = true;
</script></body></html>`,
        { headers: { "Content-Type": "text/html" } },
      );
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

// Page-side mounting and measuring, installed as window.Z. Plain JavaScript:
// addScriptTag does not pass through a transpiler.
const helpers = `
const IMG = "data:image/gif;base64,R0lGODlhAQABAIAAAP8AAAAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
window.Z = {
  // A fresh zoomed wrapper with a shadow root; components mount inside it,
  // so the fallback walk has a boundary to cross before the zoomed ancestor.
  root(zoom) {
    document.querySelectorAll("#zoomwrap").forEach((n) => n.remove());
    document.querySelectorAll(".mtrl-tooltip").forEach((n) => n.remove());
    const wrap = document.createElement("div");
    wrap.id = "zoomwrap";
    wrap.style.zoom = String(zoom);
    wrap.style.padding = "24px";
    const shost = document.createElement("div");
    shost.id = "shost";
    wrap.append(shost);
    document.body.append(wrap);
    const shadow = shost.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = window.cssText;
    shadow.append(style);
    window.R = shadow;
  },
  cleanup() {
    const w = window;
    try { w.probe?.menu?.close(); } catch {}
    try { w.probe?.tip?.hide(true); } catch {}
    w.probe = {};
    document.querySelectorAll("m-menu").forEach((m) => { try { m.hide(); } catch {} });
    document.querySelectorAll("m-tooltip").forEach((t) => { try { t.hide(); } catch {} });
  },
  async mountMenu(root, kind) {
    this.cleanup();
    const w = window;
    if (kind === "factory") {
      const box = document.createElement("div");
      const spacer = document.createElement("div");
      spacer.style.height = "120px";
      const button = w.mtrl.createButton({ label: "Open" });
      button.element.id = "opener";
      button.element.append(Object.assign(document.createElement("span"), { textContent: "Open" }));
      w.probe.menu = w.mtrl.createMenu({ opener: button.element, items: [{ text: "One" }, { text: "Two" }] });
      box.append(spacer, button.element, w.probe.menu.element);
      root.append(box);
      await wait(250);
      const opener = button.element.getBoundingClientRect();
      w.probe.menu.open();
      await wait(450);
      const menu = w.probe.menu.element.getBoundingClientRect();
      w.probe.menu.close();
      await wait(150);
      return { dx: menu.left - opener.left, gap: menu.top - opener.bottom };
    }
    root.innerHTML = '<div><div style="height:120px"></div><button id="opener">Open</button>'
      + '<m-menu anchor="opener" style="display:block"><m-menu-item>One</m-menu-item><m-menu-item>Two</m-menu-item></m-menu></div>';
    await wait(250);
    const host = root.querySelector("m-menu");
    const opener = root.querySelector("#opener").getBoundingClientRect();
    host.show();
    await wait(450);
    const surface = host.shadowRoot.querySelector(".mtrl-menu");
    const menu = surface.getBoundingClientRect();
    host.hide();
    await wait(150);
    return { dx: menu.left - opener.left, gap: menu.top - opener.bottom };
  },
  async mountTooltip(root, kind) {
    this.cleanup();
    const w = window;
    let surface;
    if (kind === "factory") {
      const target = document.createElement("button");
      target.id = "tip-target";
      target.textContent = "Details";
      target.style.cssText = "width:80px;height:36px";
      root.append(target);
      w.probe.tip = w.mtrl.createTooltip({ target, text: "More details", position: "top" });
      await wait(150);
      w.probe.tip.show(true);
      await wait(250);
      surface = w.probe.tip.element;
    } else {
      root.innerHTML = '<button id="tip-target" style="width:80px;height:36px">Details</button>'
        + '<m-tooltip for="tip-target" position="top">More details</m-tooltip>';
      await wait(250);
      const host = root.querySelector("m-tooltip");
      try { host.show(true); } catch (e) { host.show(); }
      await wait(250);
      surface = (host.shadowRoot && host.shadowRoot.querySelector(".mtrl-tooltip"))
        || root.querySelector(".mtrl-tooltip");
    }
    const target = root.querySelector("#tip-target").getBoundingClientRect();
    const s = surface.getBoundingClientRect();
    return {
      gap: target.top - s.bottom,
      centre: (s.left + s.right - target.left - target.right) / 2,
      scale: s.width / parseFloat(getComputedStyle(surface).width),
    };
  },
  // One drag in page-side pointer events; the strip is read while the drag is
  // held, before any snap or glide, and scaled by the wrapper's zoom: what the
  // viewport saw it move. Uncontained: a slide keeps its size, so one slide
  // moves exactly as far as the strip.
  async dragCarousel(root, kind) {
    this.cleanup();
    const w = window;
    if (kind === "factory") {
      const carousel = w.mtrl.createCarousel({
        variant: "uncontained", snap: false, gap: 8, padding: 16,
        slides: Array.from({ length: 8 }, (_, i) => ({ title: "Slide " + i, image: IMG, width: 200, height: 160 })),
      });
      carousel.element.style.cssText = "width:760px;height:240px";
      root.append(carousel.element);
    } else {
      root.innerHTML = '<m-carousel variant="uncontained" gap="8" padding="16" style="display:block;height:240px;width:760px">'
        + Array.from({ length: 8 }, (_, i) => '<m-carousel-item title="Slide ' + i + '" image="' + IMG + '" width="200" height="160"></m-carousel-item>').join("")
        + "</m-carousel>";
    }
    // The carousel takes a press once its first layout has placed the slides:
    // wait for that frame, not for a fixed time a slow runner can outlast.
    const find = () => (kind === "factory" ? root : root.querySelector("m-carousel")?.shadowRoot)
      ?.querySelector(".mtrl-carousel__scroller");
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const second = (s) => s?.querySelector('.mtrl-carousel__item[data-index="2"]');
    const placed = (s) => /translate3d\\(/.test(second(s)?.style.transform ?? "");
    const deadline = performance.now() + 2000;
    let scroller = find();
    while (!placed(scroller) && performance.now() < deadline) {
      await frame();
      scroller = find();
    }
    const layout = { laidOut: placed(scroller), transform: second(scroller)?.style.transform ?? "" };
    if (!layout.laidOut) return { ...layout, seen: 0 };
    // Where the second slide is, in the strip's own pixels.
    const at = () => Number(/translate3d\\((-?[\\d.]+)px/.exec(second(scroller).style.transform)[1]);
    const box = scroller.getBoundingClientRect();
    const y = box.top + box.height / 2;
    const x0 = box.left + box.width * 0.7;
    const send = (type, x, buttons) => scroller.dispatchEvent(new PointerEvent(type, {
      clientX: x, clientY: y, bubbles: true, composed: true, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons,
    }));
    const before = at();
    send("pointerdown", x0, 1);
    const steps = 10;
    for (let i = 1; i <= steps; i++) {
      send("pointermove", x0 + (-120 * i) / steps, 1);
      await wait(16);
    }
    await new Promise((done) => requestAnimationFrame(done));
    const held = at();
    send("pointerup", x0 - 120, 0);
    await wait(100);
    // A drag to the left moves the slides left.
    return { ...layout, seen: (before - held) * Number(document.querySelector("#zoomwrap").style.zoom) };
  },
  // A tooltip whose target is slotted into a zoomed slot inside the shadow
  // root: the walk follows the flat tree (assignedSlot), not the light-DOM
  // parents, so the painted zoom is the wrapper's times the slot's.
  async slottedTooltip(zoom) {
    this.cleanup();
    const w = window;
    const wrap = document.querySelector("#zoomwrap");
    wrap.style.zoom = String(zoom);
    const host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "open" });
    const zoomed = document.createElement("div");
    zoomed.style.zoom = "1.5";
    const slot = document.createElement("slot");
    zoomed.append(slot);
    shadow.append(zoomed);
    const target = document.createElement("button");
    target.id = "tip-target";
    target.textContent = "Slotted";
    target.style.cssText = "width:80px;height:36px";
    host.append(target);
    wrap.replaceChildren(host);
    w.probe.tip = w.mtrl.createTooltip({ target, text: "Flat tree", position: "top" });
    await wait(150);
    w.probe.tip.show(true);
    await wait(250);
    const t = target.getBoundingClientRect();
    const s = w.probe.tip.element.getBoundingClientRect();
    const above = s.bottom <= t.top;
    return {
      gap: above ? t.top - s.bottom : s.top - t.bottom,
      centre: (s.left + s.right - t.left - t.right) / 2,
      scale: s.width / parseFloat(getComputedStyle(w.probe.tip.element).width),
      painted: zoom * 1.5,
    };
  },
};
`;

const run = async (browser: Browser, engine: string) => {
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    // Firefox rejects setPointerCapture for the synthetic pointer id this
    // check dispatches; a user's trusted pointer has one. The drag is read
    // before the capture call matters, so it is not a library defect.
    if (error.message.includes("setPointerCapture")) return;
    errors.push(error.message);
  });
  await page.goto(`http://127.0.0.1:${server.port}`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
  await page.addScriptTag({ content: helpers });
  // Remove the native getter if present so this engine exercises
  // the computed-style fallback.
  const present = await page.evaluate(() => "currentCSSZoom" in Element.prototype);
  if (present) {
    await page.evaluate(() => {
      Reflect.deleteProperty(Element.prototype, "currentCSSZoom");
    });
  }
  assert.equal(await page.evaluate(() => "currentCSSZoom" in Element.prototype), false, `${engine}: the fallback path is in force`);

  const rows: string[] = [];
  for (const zoom of [0.64, 1.25]) {
    for (const kind of ["factory", "element"] as const) {
      await page.evaluate((z) => {
        window.Z.root(z);
      }, zoom);
      await settle(page);
      const menu = await page.evaluate((k) => window.Z.mountMenu(window.R, k), kind);
      assert(
        Math.abs(menu.dx) <= 2,
        `${engine} ${kind} zoom ${zoom}: the menu starts at its opener's left (${menu.dx.toFixed(1)} px off)`,
      );
      assert(
        menu.gap >= -2 && menu.gap <= 12,
        `${engine} ${kind} zoom ${zoom}: the menu opens below its opener (gap ${menu.gap.toFixed(1)} px)`,
      );
      const tooltip = await page.evaluate((k) => window.Z.mountTooltip(window.R, k), kind);
      const offset = DEFAULT_OFFSET * zoom;
      assert(
        Math.abs(tooltip.gap - offset) <= 0.15,
        `${engine} ${kind} zoom ${zoom}: the tooltip keeps its ${offset.toFixed(2)} px gap (${tooltip.gap.toFixed(2)} px)`,
      );
      assert(
        Math.abs(tooltip.centre) <= 0.15,
        `${engine} ${kind} zoom ${zoom}: the tooltip stays centred on its target (${tooltip.centre.toFixed(2)} px off)`,
      );
      assert(
        Math.abs(tooltip.scale - zoom) <= 0.02,
        `${engine} ${kind} zoom ${zoom}: the tooltip paints at the target's zoom (${tooltip.scale.toFixed(2)} against ${zoom})`,
      );
      const drag = await page.evaluate((k) => window.Z.dragCarousel(window.R, k), kind);
      assert(
        drag.laidOut,
        `${engine} ${kind} zoom ${zoom}: the carousel places its slides within 2 s of joining the page, before the drag (second slide transform "${drag.transform}")`,
      );
      assert(
        Math.abs(drag.seen - 120) <= 12,
        `${engine} ${kind} zoom ${zoom}: a 120 px drag moves the strip 120 px as the viewport sees it (${drag.seen.toFixed(1)} px)`,
      );
      rows.push(`${zoom} ${kind}: menu dx ${menu.dx.toFixed(1)} gap ${menu.gap.toFixed(1)}; tooltip ${tooltip.gap.toFixed(2)}/${offset.toFixed(2)} centre ${tooltip.centre.toFixed(2)} scale ${tooltip.scale.toFixed(2)}; drag ${drag.seen.toFixed(1)}`);
    }

    // The flat tree: a target slotted into a 1.5x slot inside the zoomed
    // wrapper paints at zoom times 1.5, on whichever side fits.
    const slotted = await page.evaluate((z) => window.Z.slottedTooltip(z), zoom);
    const painted = DEFAULT_OFFSET * slotted.painted;
    assert(
      Math.abs(slotted.gap - painted) <= 0.15,
      `${engine} zoom ${zoom}: the slotted tooltip keeps its ${painted.toFixed(2)} px gap (${slotted.gap.toFixed(2)} px)`,
    );
    assert(
      Math.abs(slotted.centre) <= 0.15,
      `${engine} zoom ${zoom}: the slotted tooltip stays centred (${slotted.centre.toFixed(2)} px off)`,
    );
    assert(
      Math.abs(slotted.scale - slotted.painted) <= 0.02,
      `${engine} zoom ${zoom}: the slotted tooltip paints at ${slotted.painted}x (${slotted.scale.toFixed(3)})`,
    );
    rows.push(`${zoom} slotted: gap ${slotted.gap.toFixed(2)}/${painted.toFixed(2)} scale ${slotted.scale.toFixed(3)}`);
  }

  console.log(`${engine}: ${rows.join(" | ")}`);
  assert.deepEqual(errors, [], `${engine}: no uncaught page errors`);
  await page.close();
};

// The script ran Chromium, Firefox and WebKit, in that order.
engines("chromium", "firefox", "webkit");

test("zoom fallback across shadow roots", async ({ launchBrowser, browserName }) => {
  const browser = await launchBrowser();
  await run(browser, browserName);
  console.log("Zoom fallback across shadow roots check passed.");
});
