import assert from "node:assert/strict";
import { resolve, sep } from "node:path";

import type { Locator } from "@playwright/test";

import { settle } from "../scripts/browser-settle";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox");

type Paint = "inset" | "outer" | "overlay" | "divider" | "border" | "none";
type Focus = "inset" | "outer";
type Fixture = readonly [key: string, selector: string, paint?: Paint, focus?: Focus];
const cases: readonly Fixture[] = [
  ["side-sheet/standard", ".mtrl-side-sheet__container", "border"],
  ["side-sheet/page", ".mtrl-side-sheet__container", "inset", "inset"],
  ["side-sheet/top", ".mtrl-side-sheet__container", "inset", "inset"],
  ["side-sheet/element", "m-side-sheet .mtrl-side-sheet__container", "inset", "inset"],
  ["bottom-sheet/standard", ".mtrl-bottom-sheet__container", "none"],
  // M3 bottom sheet focus indicator uses a 2dp outer offset
  // (md.comp.sheet.bottom.focus.indicator.outline.offset, #1078).
  ["bottom-sheet/page", ".mtrl-bottom-sheet__container", "inset", "outer"],
  ["bottom-sheet/top", ".mtrl-bottom-sheet__container", "inset", "outer"],
  ["bottom-sheet/element", "m-bottom-sheet .mtrl-bottom-sheet__container", "inset", "outer"],
  ["dialog/page", ".mtrl-dialog", "border"],
  ["date-picker/docked", ".mtrl-datepicker__calendar"],
  ["date-picker/modal", ".mtrl-datepicker__calendar"],
  ["date-picker/modal-input", ".mtrl-datepicker__calendar"],
  ["date-picker/fullscreen", ".mtrl-datepicker__calendar", "none"],
  ["date-picker/docked-element", "m-datepicker .mtrl-datepicker__calendar"],
  ["date-picker/modal-element", "m-datepicker .mtrl-datepicker__calendar"],
  ["time-picker/dial", ".mtrl-time-picker__dialog"],
  ["time-picker/input", ".mtrl-time-picker__dialog"],
  ["time-picker/dial-element", "m-timepicker .mtrl-time-picker__dialog"],
  ["time-picker/input-element", "m-timepicker .mtrl-time-picker__dialog"],
  ["search/bar", ".mtrl-search__container"],
  ["search/contained", ".mtrl-search__content"],
  ["search/contained-focused", ".mtrl-search__content"],
  ["search/contained-pill", ".mtrl-search__container"],
  ["search/divided", ".mtrl-search__surface", "outer"],
  ["search/divided-divider", ".mtrl-search__divider", "divider"],
  ["search/divided-results", ".mtrl-search__content", "none"],
  ["search/contained-compact", ".mtrl-search__content", "none"],
  ["search/divided-compact", ".mtrl-search__surface", "none"],
  ["search/contained-fullscreen", ".mtrl-search__content", "none"],
  ["search/divided-fullscreen", ".mtrl-search__surface", "none"],
  ["search/bar-element", "m-search .mtrl-search__container"],
  ["search/contained-element", "m-search .mtrl-search__content"],
  ["search/contained-focused-element", "m-search .mtrl-search__content"],
  ["search/contained-pill-element", "m-search .mtrl-search__container"],
  ["search/divided-element", "m-search .mtrl-search__surface", "outer"],
  ["search/divided-divider-element", "m-search .mtrl-search__divider", "divider"],
  ["fab-menu/menu", ".mtrl-menu--visible", "border"],
  ["fab-menu/list-item", ".mtrl-fab-menu__item", "inset", "inset"],
  ["fab-menu/list-close", ".mtrl-fab-menu--open .mtrl-fab-menu__fab", "overlay", "outer"],
  ["fab-menu/list-item-element", "m-fab-menu .mtrl-fab-menu__item", "inset", "inset"],
  ["fab-menu/list-close-element", "m-fab-menu .mtrl-fab-menu--open .mtrl-fab-menu__fab", "overlay", "outer"],
  ["tooltip/plain", ".mtrl-tooltip"],
  ["tooltip/rich", ".mtrl-tooltip"],
  ["tooltip/top", ".mtrl-tooltip"],
  ["tooltip/plain-element", "m-tooltip .mtrl-tooltip"],
  ["tooltip/rich-element", "m-tooltip .mtrl-tooltip"],
  ["card/elevated", ".mtrl-card", "overlay", "outer"],
  ["card/filled", ".mtrl-card", "overlay", "outer"],
  ["card/elevated-element", "m-card .mtrl-card", "overlay", "outer"],
  ["card/filled-element", "m-card .mtrl-card", "overlay", "outer"],
  ["card/outlined", ".mtrl-card", "border", "outer"],
];

const dist = resolve(process.env.FORCED_COLORS_DIST ?? "dist");
let server: ReturnType<typeof Bun.serve>;

const filter = process.env.FORCED_COLORS_CASES;
const pattern = filter ? new RegExp(filter) : undefined;
const requestedScheme = process.env.FORCED_COLORS_SCHEME;
const schemes = requestedScheme === "light" || requestedScheme === "dark"
  ? [requestedScheme] as const : ["light", "dark"] as const;
const selectedCases = pattern ? cases.filter(([key]) => pattern.test(key)) : cases;

test.beforeAll(async () => {
  assert(await Bun.file(resolve(dist, "styles.css")).exists(), "run bun run build first");
  assert(selectedCases.length, "no matching fixtures");
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/") {
        return new Response(`<!doctype html><html data-theme="baseline"><meta charset="utf-8">
          <link rel="stylesheet" href="/dist/styles.css">
          <style>body { margin: 0; background: Canvas; } #stage { margin: 130px 180px; width: 370px; }
          #palette { visibility: hidden; forced-color-adjust: none; color: CanvasText; background: Canvas; }</style>
          <main id="stage"><button id="opener">Open</button><span id="palette">Palette</span></main>`,
          { headers: { "Content-Type": "text/html" } });
      }
      const file = Bun.file(resolve(dist, pathname.slice("/dist/".length)));
      if (pathname.startsWith("/dist/") && file.name?.startsWith(dist + sep) && await file.exists()) {
        return new Response(file);
      }
      return new Response(null, { status: 404 });
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

async function open(page: Page, key: string) {
  await page.evaluate(async (key) => {
    const source = "/dist/index.js";
    const mtrl = await import(source) as typeof import("../src/index");
    const [kind, mode] = key.split("/") as [string, string];
    const stage = document.querySelector<HTMLElement>("#stage")!;
    const opener = document.querySelector<HTMLButtonElement>("#opener")!;
    const layer = mode === "top" ? "top" as const : undefined;
    const icon = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M2 11h20v2H2z"/></svg>';
    const media = document.createElement("div");
    media.style.cssText = "display:block;width:100%;height:120px;background:#be3535;forced-color-adjust:none";
    const title = "Filters";
    const content = '<button data-edge-control>Apply filters</button>';
    const searchVariant = mode.startsWith("divided") ? "divided" : "contained";
    const timeType = mode.startsWith("input") ? "input" : "dial";
    const mount = <T extends { element: HTMLElement }>(component: T): T => {
      if (!component.element.isConnected) stage.append(component.element);
      return component;
    };
    if (mode === "element" || mode.endsWith("-element")) {
      const name = kind === "date-picker" ? "datepicker" : kind === "time-picker" ? "timepicker" : kind;
      const styles = name === "fab-menu" ? ["button", "fab", "menu", "fab-menu"] : [name];
      await Promise.all(styles.map(style => import("/dist/elements/css/" + style + ".js")));
      const module = await import("/dist/elements/" + name + ".js");
      const define = name.split("-").map(part => part[0]!.toUpperCase() + part.slice(1)).join("");
      module["define" + define]();
      const element = document.createElement("m-" + name);
      const attribute = (key: string, value = "") => element.setAttribute(key, value);
      switch (kind) {
        case "side-sheet":
        case "bottom-sheet":
          attribute("modal");
          attribute("headline", title);
          element.innerHTML = content;
          break;
        case "date-picker":
          attribute("variant", mode.startsWith("modal") ? "modal" : "docked");
          attribute("value", "2026-11-29");
          attribute("label", "Departure");
          break;
        case "time-picker":
          attribute("type", timeType);
          attribute("value", "09:30");
          break;
        case "search":
          attribute("variant", searchVariant);
          attribute("no-collapse-on-blur");
          element.innerHTML = "<m-search-suggestion>Material design</m-search-suggestion>";
          break;
        case "fab-menu":
          attribute("presentation", "list");
          attribute("aria-label", "Create");
          attribute("icon", icon);
          element.innerHTML = "<m-fab-menu-item>New project</m-fab-menu-item>";
          break;
        case "tooltip":
          attribute("for", "opener");
          attribute("variant", mode.startsWith("rich") ? "rich" : "plain");
          attribute("text", "More filters");
          break;
        case "card":
          attribute("variant", mode.split("-")[0]!);
          attribute("clickable");
          element.style.width = "240px";
          media.slot = "media";
          element.append(media, "Project overview");
          break;
      }
      stage.append(element);
      if (kind !== "card" && !mode.startsWith("bar")) {
        (element as HTMLElement & { show(): void }).show();
      }
      return;
    }
    switch (kind) {
      case "side-sheet": mount(mtrl.createSideSheet({ title, content, layer, variant: mode === "standard" ? "standard" : "modal" })).open(); break;
      case "bottom-sheet": mount(mtrl.createBottomSheet({ title, content, layer, variant: mode === "standard" ? "standard" : "modal" })).expand(); break;
      case "dialog": mount(mtrl.createDialog({ title, content, layer })).open(); break;
      case "date-picker":
        mount(mtrl.createDatePicker({ label: "Departure", variant: mode as "docked" | "modal" | "modal-input" | "fullscreen",
          value: "2026-11-29" })).open();
        break;
      case "time-picker":
        mount(mtrl.createTimePicker({ type: timeType, value: "09:30" })).open();
        break;
      case "search": {
        const search = mount(mtrl.createSearch({ variant: searchVariant,
          viewMode: mode.endsWith("fullscreen") ? "fullscreen" : "docked", collapseOnBlur: false,
          suggestions: ["Material design", "Material themes"], leadingIcon: icon }));
        if (mode !== "bar") search.expand();
        break;
      }
      case "fab-menu": {
        const menu = mount(mtrl.createFabMenu({ ariaLabel: "Create", icon,
          presentation: mode.startsWith("list") ? "list" : "menu", placement: "end",
          items: [{ id: "new", text: "New project", icon }, { id: "add", text: "Add item", icon }] }));
        menu.element.querySelector<HTMLButtonElement>("button")!.click();
        break;
      }
      case "tooltip":
        mount(mtrl.createTooltip({ target: opener, text: "More filters",
          variant: mode === "rich" ? mode : "default", layer, position: "bottom" })).show(true);
        break;
      case "card":
        mount(mtrl.createCard({ variant: mode as "elevated" | "filled" | "outlined", clickable: true, media: { element: media, aspectRatio: "16:9" }, content: { text: "Project overview" } })).element.style.width = "240px";
        break;
      default: throw new Error("unknown surface");
    }
  }, key);
}

async function measure(surface: Locator) {
  return surface.evaluate(node => {
    const css = getComputedStyle(node);
    const { x, y, width, height } = node.getBoundingClientRect();
    const overlay = getComputedStyle(node, "::after");
    const palette = getComputedStyle(document.querySelector("#palette")!);
    const border = ["top", "right", "bottom", "left"].map(side => ({
      width: css.getPropertyValue(`border-${side}-width`),
      style: css.getPropertyValue(`border-${side}-style`),
      color: css.getPropertyValue(`border-${side}-color`),
    }));
    return {
      bounds: [x, y, width, height],
      border,
      edge: { width: css.outlineWidth, style: css.outlineStyle, color: css.outlineColor, offset: css.outlineOffset },
      overlay: { width: overlay.borderTopWidth, style: overlay.borderTopStyle, color: overlay.borderTopColor },
      shadow: css.boxShadow,
      background: css.backgroundColor,
      canvasText: palette.color,
      canvas: palette.backgroundColor,
      forced: matchMedia("(forced-colors: active)").matches,
      focused: node.matches(":focus-visible"),
    };
  });
}

async function readSettled(page: Page, surface: Locator) {
  const sample = await settle(page, { read: () => measure(surface) });
  assert(sample, "missing settled surface");
  return sample;
}


type Sample = Awaited<ReturnType<typeof readSettled>>;
type Point = readonly [number, number];
type Probe = { label: string; at: Point; along: "x" | "y" };

// Sample the straight sections at several positions, away from rounded corners.
// Positive inset values sample inside the box, negative values outside it.
function perimeter(bounds: number[], inset: number, curved = false): Probe[] {
  const [x, y, width, height] = bounds as [number, number, number, number];
  const fractions = curved ? [0.5] : [0.4, 0.5, 0.6];
  return fractions.flatMap(fraction => [
    { label: "top", at: [x + width * fraction, y + inset], along: "y" },
    { label: "bottom", at: [x + width * fraction, y + height - inset], along: "y" },
    { label: "left", at: [x + inset, y + height * fraction], along: "x" },
    { label: "right", at: [x + width - inset, y + height * fraction], along: "x" },
  ]);
}

function rgb(css: string, background = [0, 0, 0]): number[] {
  const [r, g, b, alpha = 1] = css.match(/[\d.]+/g)!.map(Number);
  return [r!, g!, b!].map((channel, i) => alpha * channel + (1 - alpha) * background[i]!);
}

async function assertPaint(page: Page, probes: Probe[], color: number[]) {
  const viewport = page.viewportSize()!;
  const xs = probes.map(({ at }) => at[0]);
  const ys = probes.map(({ at }) => at[1]);
  const x = Math.max(0, Math.floor(Math.min(...xs)) - 1);
  const y = Math.max(0, Math.floor(Math.min(...ys)) - 1);
  const right = Math.min(viewport.width, Math.ceil(Math.max(...xs)) + 1);
  const bottom = Math.min(viewport.height, Math.ceil(Math.max(...ys)) + 1);
  const clip = { x, y, width: right - x, height: bottom - y };
  const png = await page.screenshot({ animations: "disabled", scale: "device", clip });
  const misses = await page.evaluate(async ({ probes, color, clip, screenshot }) => {
    const png = Uint8Array.from(atob(screenshot), byte => byte.charCodeAt(0));
    const image = await createImageBitmap(new Blob([png], { type: "image/png" }));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(image, 0, 0);
    const dpr = devicePixelRatio;
    return probes.flatMap(({ label, at: [x, y], along }) => {
      // Distance from CanvasText across the two device pixels nearest the
      // stroke centre, allowing for fractional layout and antialiasing.
      const distance = Math.min(...[-0.24, 0, 0.24].map(nudge => {
        const px = Math.floor((x - clip.x + (along === "x" ? nudge : 0)) * dpr);
        const py = Math.floor((y - clip.y + (along === "y" ? nudge : 0)) * dpr);
        const pixel = context.getImageData(px, py, 1, 1).data;
        return color.reduce((sum, value, i) => sum + Math.abs(value - pixel[i]!), 0);
      }));
      return distance <= 140 ? [] : [`${label} at (${x.toFixed(1)}, ${y.toFixed(1)})`];
    });
  }, { probes, color, clip, screenshot: png.toString("base64") });
  assert.deepEqual(misses, [], "missing painted ink");
}

const isCurved = (key: string) => /^(fab-menu\/list|search\/(?:bar|contained-pill))/.test(key);

async function assertEdge(page: Page, surface: Locator, key: string, paint: Paint, sample: Sample) {
  if (paint === "none") {
    assert.equal(sample.edge.style, "none", "excluded surface has no outline");
    assert.equal(sample.overlay.style, "none", "excluded surface has no overlay edge");
    return;
  }
  const ink = rgb(sample.canvasText);
  if (paint === "divider") {
    const [x, y, width, height] = sample.bounds as [number, number, number, number];
    assert.equal(height, 1, "divider height");
    await assertPaint(page, [0.25, 0.5, 0.75].map(f => ({
      label: "divider", at: [x + width * f, y + height / 2], along: "y",
    })), ink);
    return;
  }

  const inset = paint === "outer" ? -parseFloat(sample.edge.offset) - 0.5 : 0.5;
  let probes = perimeter(sample.bounds, inset, isCurved(key));
  if (key.startsWith("side-sheet/standard")) probes = probes.filter(probe => probe.label === "left");
  if (key.startsWith("bottom-sheet/")) {
    // The handle can have its own focus ring crossing the top of the panel.
    const handle = await surface.locator(".mtrl-bottom-sheet__handle").boundingBox();
    if (handle) probes = probes.filter(({ label, at: [x] }) =>
      label !== "top" || x < handle.x - 5 || x > handle.x + handle.width + 5);
  }
  if (key.startsWith("search/divided") || key.startsWith("card/")) {
    const region = key.startsWith("search") ? ".mtrl-search__container" : ".mtrl-card__media";
    const box = await surface.locator(region).boundingBox();
    assert(box, "fixture has a header or media section");
    const [x, y, width] = sample.bounds as [number, number, number, number];
    const corner = key.startsWith("search") ? 28 : 12;
    assert.ok(box.height > corner + 2 && box.width >= width - 2, "fixture covers the upper edge");
    assert.ok(Math.abs(box.x - x) <= 1 && Math.abs(box.y - y) <= 1, "fixture starts at the upper edge");
    for (let column = x + corner + 2; column < x + width - corner - 2; column += 4) {
      probes.push({ label: "top", at: [column, y + inset], along: "y" });
    }
    for (let row = Math.max(y + corner + 2, box.y + 1); row < box.y + box.height - 1; row += 4) {
      probes.push(
        { label: "upper left", at: [x + inset, row], along: "x" },
        { label: "upper right", at: [x + width - inset, row], along: "x" },
      );
    }
  }
  await assertPaint(page, probes, ink);
}

test("forced-colors surface edges", async ({ launchBrowser, browserName }) => {
  const normal: unknown[] = [];
  const forced: unknown[] = [];
  let failed = 0;
  let checked = 0;

  const browser = await launchBrowser();
  try {
    for (const colorScheme of schemes) for (const forcedColors of ["none", "active"] as const) {
      const page = await browser.newPage({
        forcedColors, colorScheme, reducedMotion: "reduce", deviceScaleFactor: 2,
        viewport: { width: 1040, height: 840 },
      });
      page.setDefaultTimeout(4000);
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      try {
        for (const [key, selector, paint = "inset", focusCase] of selectedCases) {
          errors.length = 0;
          try {
            await page.setViewportSize({ width: key.includes("-compact") ? 390 : 1040, height: 840 });
            await page.goto(server.url.href);
            await open(page, key);
            const surface = page.locator(selector).first();
            await surface.waitFor({ state: "visible" });
            await surface.evaluate(node => {
              if (!node.matches(":focus")) return;
              const child = node.querySelector<HTMLElement>("button:not(:disabled), input:not([type=hidden]):not(:disabled)");
              if (child) child.focus({ preventScroll: true });
              else (node as HTMLElement).blur();
            });
            const contained = key.startsWith("search/contained");
            const focusedSearch = key.startsWith("search/contained-focused");
            const searchInput = page.locator(".mtrl-search--view .mtrl-search__input");
            if (contained) {
              await settle(page);
              if (focusedSearch) await searchInput.focus();
              else await searchInput.evaluate(node => (node as HTMLElement).blur());
              assert.equal(await searchInput.evaluate(node => node.matches(":focus")), focusedSearch,
                "fixture input focus");
            }
            const sample = await readSettled(page, surface);
            const active = forcedColors === "active";
            const row = { engine: browserName, colorScheme, key, sample, focus: null as Sample | null };
            (active ? forced : normal).push(row);
            assert.equal(sample.forced, active);
            assert.ok(sample.bounds[2]! > 1 && sample.bounds[3]! >= 1, "surface has a painted box");
            assert.equal(sample.focused, false, "resting sample must not use a focus outline");
            if (active) {
              await assertEdge(page, surface, key, paint, sample);
              assert.equal(sample.shadow, "none", "edge must survive suppressed shadows");
            } else {
              assert.equal(sample.edge.style, "none", "ordinary palette has no resting outline");
              assert.equal(sample.overlay.style, "none", "ordinary palette has no overlay edge");
            }

            if (focusedSearch) {
              const focus = row.focus = await readSettled(page, searchInput);
              assert.ok(focus.focused, "contained search input has keyboard focus");
              assert.equal(focus.edge.style, "none", "expanded input has no outline");
              const underline = await searchInput.evaluate(node => {
                const wrapper = node.parentElement!;
                const style = getComputedStyle(wrapper, "::after");
                const { x, bottom, width } = wrapper.getBoundingClientRect();
                return {
                  x, bottom, width, content: style.content,
                  borderWidth: style.borderBottomWidth,
                  borderStyle: style.borderBottomStyle,
                  color: style.borderBottomColor,
                };
              });
              if (active) {
                assert.notEqual(underline.content, "none");
                assert.equal(underline.borderWidth, "2px");
                assert.equal(underline.borderStyle, "solid");
                await assertPaint(page, [0.25, 0.5, 0.75].map(f => ({
                  label: "input underline",
                  at: [underline.x + underline.width * f, underline.bottom - 1],
                  along: "y",
                })), rgb(underline.color, rgb(focus.canvas)));
              } else {
                assert.equal(underline.content, "none", "ordinary palette uses the caret");
              }
            }
            if (focusCase) {
              await page.keyboard.press("Tab");
              await surface.focus();
              const focus = await readSettled(page, surface);
              row.focus = focus;
              assert.ok(focus.focused, "fixture must focus the surface through keyboard modality");
              assert.equal(focus.edge.width, "3px", "keyboard ring width");
              assert.equal(focus.edge.style, "solid", "keyboard ring style");
              assert.equal(focus.edge.offset, focusCase === "outer" ? "2px" : "-3px", "keyboard ring offset");
              assert.notEqual(focus.edge.color, focus.background, "keyboard ring contrasts with the surface");
              if (active) {
                const viewport = page.viewportSize()!;
                const ring = perimeter(focus.bounds, focusCase === "outer" ? -3.5 : 2.5, isCurved(key))
                  .filter(({ at: [px, py] }) => px >= 0 && px < viewport.width && py >= 0 && py < viewport.height);
                await assertPaint(page, ring, rgb(focus.edge.color, rgb(focus.canvas)));
                if (focusCase === "outer" && paint !== "inset") await assertEdge(page, surface, key, paint, focus);
              }
              if (active && /^(side|bottom)-sheet\//.test(key)) {
                const [x, y, width, height] = sample.bounds as [number, number, number, number];
                await surface.evaluate(node => (node as HTMLElement).blur());
                await page.mouse.click(x + width - 8, y + height - 8);
                await surface.focus();
                const pointer = await readSettled(page, surface);
                assert.ok(await surface.evaluate(node => node.matches(":focus")), "pointer fixture focuses the panel");
                assert.equal(pointer.focused, false, "pointer focus has no keyboard ring");
                await assertEdge(page, surface, key, paint, pointer);
              }
            }
            assert.deepEqual(errors, []);
            checked++;
          } catch (error) {
            failed++;
            console.error(`${browserName} ${colorScheme} ${forcedColors} ${key}: ${error instanceof Error ? error.message : error}`);
          }
        }
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }

  const output = process.env.FORCED_COLORS_RESULTS;
  if (output) await Bun.write(output, JSON.stringify({ normal, forced }, null, 2) + "\n");
  console.log(`forced-colors-edges: ${checked}/${selectedCases.length * schemes.length * 2} passed in ${browserName}`);
  if (failed > 0) throw new Error(`${failed} forced-colors-edges checks failed`);
});
