#!/usr/bin/env bun
import assert from "node:assert/strict";
import { resolve, sep } from "node:path";

import { chromium, firefox, webkit, type Page } from "playwright";

const dist = resolve(process.env.FORCED_COLORS_DIST ?? "dist");
assert(await Bun.file(resolve(dist, "styles.css")).exists(), "run bun run build first");
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/") {
      return new Response(`<!doctype html><html data-theme="baseline"><meta charset="utf-8">
        <link rel="stylesheet" href="/dist/styles.css">
        <style>
          body { margin: 16px; background: Canvas; }
          main { display: grid; grid-template-columns: repeat(5, 210px); gap: 16px; }
          section { min-height: 72px; display: flex; align-items: center; }
          #palette { color: CanvasText; background: Canvas; forced-color-adjust: none; }
        </style>
        <button id="before">Before</button><span id="palette">Palette</span><main></main>`,
      { headers: { "Content-Type": "text/html" } });
    }
    const file = Bun.file(resolve(dist, pathname.slice("/dist/".length)));
    if (pathname.startsWith("/dist/") && file.name?.startsWith(dist + sep) && await file.exists()) {
      return new Response(file);
    }
    return new Response(null, { status: 404 });
  },
});

async function mount(page: Page) {
  await page.goto(server.url.href);
  return page.evaluate(async () => {
    const factories = "/dist/index.js";
    const elements = "/dist/elements/index.js";
    const styles = "/dist/elements/css/index.js";
    const mtrl = await import(factories) as typeof import("../src/index");
    await import(styles);
    const { defineAll } = await import(elements) as typeof import("../src/elements");
    defineAll();
    const stage = document.querySelector("main")!;
    const icon = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M2 11h20v2H2z"/></svg>';
    const buttonVariants = ["filled", "tonal", "elevated", "outlined", "text"] as const;
    const fabVariants = ["primary-container", "secondary-container", "tertiary-container", "primary", "secondary", "tertiary"];

    type Edge = "inset" | "border" | "none";
    function add(
      family: string,
      variant: string,
      element: boolean,
      edge: Edge,
      create: () => HTMLElement,
      attributes: Record<string, string> = {},
      children = "",
      suffix = "",
    ) {
      const cell = document.createElement("section");
      const key = [family, variant, suffix, element ? "element" : "factory"].filter(Boolean).join("/");
      const host = element ? document.createElement(`m-${family}`) : create();
      if (element) {
        for (const [name, value] of Object.entries({ variant, ...attributes })) host.setAttribute(name, value);
        host.innerHTML = children;
      }
      cell.append(host);
      stage.append(cell);
      const root = element ? host.shadowRoot! : cell;
      const buttons = [...root.querySelectorAll("button")].filter(button => !button.closest('[role="menu"]'));
      const surfaces = family === "split-button" || family === "button-group" ? 2 : 1;
      if (buttons.length !== surfaces) throw new Error(`${key}: expected ${surfaces} controls, found ${buttons.length}`);
      for (const [index, button] of buttons.entries()) {
        button.dataset.surface = `${key}/${index + 1}`;
        button.dataset.edge = edge;
      }
    }

    for (const element of [false, true]) {
      for (const variant of buttonVariants) {
        const edge = variant === "outlined" ? "border" : variant === "text" ? "none" : "inset";
        const label = { label: "Save" };
        add("button", variant, element, edge, () => mtrl.createButton({ variant, text: label.label }).element, label);
        if (variant !== "text") {
          add("split-button", variant, element, edge, () => mtrl.createSplitButton({
            variant, text: label.label, items: [{ id: "copy", text: "Save a copy" }],
          }).element, label, '<m-menu-item value="copy">Save a copy</m-menu-item>');
        }
        for (const kind of ["standard", "connected"] as const) {
          add("button-group", variant, element, edge, () => mtrl.createButtonGroup({
            variant, kind, selection: "single", buttons: [{ text: "One", value: "a", selected: true }, { text: "Two", value: "b" }],
          }).element, { kind, selection: "single" },
          '<m-button-group-item value="a" selected>One</m-button-group-item><m-button-group-item value="b">Two</m-button-group-item>', kind);
        }
      }
      for (const variant of ["standard", "filled", "tonal", "outlined"]) {
        for (const selected of [false, true]) {
          const edge = variant === "outlined" ? "border" : variant === "standard" ? "none" : "inset";
          const state: Record<string, string> = selected ? { toggle: "", selected: "" } : {};
          add("icon-button", variant, element, edge, () => mtrl.createIconButton({
            variant, icon, ariaLabel: "Save", toggle: selected, selected,
          }).element, { icon, "aria-label": "Save", ...state }, "", selected ? "selected" : "");
        }
      }
      for (const variant of fabVariants) {
        add("fab", variant, element, "inset", () => mtrl.createFab({ variant, icon, ariaLabel: "Save" }).element,
          { icon, "aria-label": "Save" });
        add("extended-fab", variant, element, "inset", () => mtrl.createExtendedFab({ variant, icon, text: "Save" }).element,
          { icon, label: "Save" });
      }
    }
    return stage.children.length;
  });
}

async function read(page: Page) {
  const buttons = page.locator("[data-surface]");
  return buttons.evaluateAll((nodes) => nodes.map((node) => {
    const { surface, edge } = (node as HTMLElement).dataset;
    const { x, y, width, height } = node.getBoundingClientRect();
    const { outlineWidth, outlineStyle, outlineOffset, outlineColor, borderTopWidth, borderTopStyle } = getComputedStyle(node);
    return { surface, edge, x, y, width, height, outlineWidth, outlineStyle, outlineOffset, outlineColor, borderTopWidth, borderTopStyle };
  }));
}

async function paintedEdges(page: Page, centres: { x: number; y: number }[]) {
  const png = await page.screenshot({ fullPage: true, animations: "disabled" });
  return page.evaluate(async ({ png, centres }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    return centres.map(({ x, y }) => {
      const pixel = context.getImageData(Math.floor(x * 2), Math.floor(y * 2), 1, 1).data;
      return `rgb(${pixel[0]}, ${pixel[1]}, ${pixel[2]})`;
    });
  }, { png: png.toString("base64"), centres });
}

function closeColor(actual: string | undefined, expected: string) {
  const channels = (color: string) => color.match(/\d+/g)?.slice(0, 3).map(Number);
  const pixel = actual && channels(actual);
  const target = channels(expected);
  // A fractional seam can blend a little background into the sampled device pixel.
  return !!pixel && !!target && pixel.every((value, index) => Math.abs(value - target[index]!) <= 16);
}

const counts = { inset: 74, border: 18, none: 14 };

/**
 * Known browser fault: with a dark scheme and forced colours, Chromium 161
 * paints the system colours of a page whose body has a min-height in viewport
 * units (our reset's `min-height: 100vh`) from the light palette, while the
 * computed styles report the dark one. Chromium 153, Firefox and WebKit paint
 * it right. Only the paint readings of that one case are held to the light
 * palette, so a missing edge or gap still fails, and so does a right paint.
 * On a later Chromium nothing is excused, and this mark itself fails the check
 * until it is removed, or renewed for a version seen to have the fault.
 */
const PAINTS_LIGHT_PALETTE = 161;
const failures: string[] = [];
function check(condition: boolean, message: string) {
  if (!condition) failures.push(message);
}

try {
  for (const engine of [chromium, firefox, webkit]) {
    const browser = await engine.launch();
    try {
      const chromiumVersion = engine === chromium ? Number.parseInt(browser.version(), 10) : 0;
      check(chromiumVersion <= PAINTS_LIGHT_PALETTE,
        `Chromium ${chromiumVersion}: the known paint fault is recorded for ${PAINTS_LIGHT_PALETTE}; remove PAINTS_LIGHT_PALETTE, or renew it if this version still has the fault`);
      let light: { ink: string; canvas: string } | undefined;
      for (const colorScheme of ["light", "dark"] as const) {
        const page = await browser.newPage({
          viewport: { width: 1200, height: 1500 }, deviceScaleFactor: 2, colorScheme, reducedMotion: "reduce",
        });
        try {
          assert.equal(await mount(page), 78, "fixture count");
          const ordinary = await read(page);
          assert.equal(ordinary.length, 106, "control count");
          for (const [edge, count] of Object.entries(counts)) {
            assert.equal(ordinary.filter(row => row.edge === edge).length, count, edge);
          }
          await page.emulateMedia({ forcedColors: "active" });
          assert(await page.evaluate(() => matchMedia("(forced-colors: active)").matches));
          const palette = await page.locator("#palette").evaluate(node => {
            const { color, backgroundColor } = getComputedStyle(node);
            return { ink: color, canvas: backgroundColor };
          });
          light ??= palette;
          const knownFault = chromiumVersion === PAINTS_LIGHT_PALETTE && colorScheme === "dark";
          if (knownFault) assert.notDeepEqual(light, palette, "the two palettes must differ to tell the fault");
          const painted = knownFault ? light : palette;
          const note = knownFault ? " (the light palette: Chromium 161's known fault; if the paint is right now, remove PAINTS_LIGHT_PALETTE)" : "";
          const forced = await read(page);
          const inset = forced.filter(row => row.edge === "inset");
          const seams = ["factory", "element"].flatMap(mode =>
            ["split-button/filled", "button-group/tonal/connected"].map(family => {
              const [left, right] = forced.filter(row => row.surface?.startsWith(`${family}/${mode}/`));
              assert(left && right);
              const edge = left.x + left.width;
              const gap = right.x - edge;
              const y = left.y + left.height / 2;
              return { family, mode, gap, points: [{ x: edge - 0.5, y }, { x: edge + gap / 2, y }, { x: right.x + 0.5, y }] };
            }));
          const pixels = await paintedEdges(page, [
            ...inset.map(row => ({ x: row.x + row.width / 2, y: row.y + 0.5 })),
            ...seams.flatMap(seam => seam.points),
          ]);
          const label = `${engine.name()} / ${colorScheme}`;
          const start = failures.length;
          for (const [index, row] of forced.entries()) {
            const before = ordinary[index]!;
            assert.equal(row.surface, before.surface);
            const name = `${label} / ${row.surface}`;
            check(row.x === before.x && row.y === before.y && row.width === before.width && row.height === before.height,
              `${name}: changed control geometry`);
            check(before.outlineStyle === "none", `${name}: ordinary mode gained an outline`);
            if (row.edge === "inset") {
              check(row.outlineWidth === "1px" && row.outlineStyle === "solid" && row.outlineOffset === "-1px" && row.outlineColor === palette.ink,
                `${name}: expected a 1 px inset CanvasText edge, got ${row.outlineWidth} ${row.outlineStyle} ${row.outlineOffset} ${row.outlineColor}`);
            } else {
              check(row.outlineStyle === "none" && row.borderTopWidth === before.borderTopWidth && row.borderTopStyle === before.borderTopStyle,
                `${name}: existing border changed or an outline was added`);
            }
          }
          for (const [index, row] of inset.entries()) {
            check(pixels[index] === painted.ink, `${label} / ${row.surface}: top edge painted ${pixels[index]}, expected ${painted.ink}${note}`);
          }
          for (const [index, { family, mode, gap }] of seams.entries()) {
            const offset = inset.length + index * 3;
            const seam = pixels.slice(offset, offset + 3);
            check(Math.abs(gap - 2) < 0.02 && closeColor(seam[0], painted.ink) &&
              closeColor(seam[1], painted.canvas) && closeColor(seam[2], painted.ink),
              `${label} / ${family}/${mode}: expected two edges and a 2 px gap, got ${gap}px and ${seam.join(" / ")}${note}`);
          }
          const first = page.locator('[data-surface="button/filled/factory/1"]');
          await page.locator("#before").focus();
          await page.keyboard.press(engine === webkit ? "Alt+Tab" : "Tab");
          const keyboard = await first.evaluate(node => ({ focus: node.matches(":focus-visible"), width: getComputedStyle(node).outlineWidth,
            offset: getComputedStyle(node).outlineOffset }));
          check(keyboard.focus && keyboard.width === "3px" && keyboard.offset === "2px", `${label}: keyboard ring ${JSON.stringify(keyboard)}`);
          await first.evaluate(node => (node as HTMLElement).blur());
          await first.click();
          const pointer = await first.evaluate(node => ({ focus: node.matches(":focus-visible"), width: getComputedStyle(node).outlineWidth }));
          check(!pointer.focus && pointer.width === "1px", `${label}: pointer press edge ${JSON.stringify(pointer)}`);
          await first.evaluate(node => (node as HTMLElement).blur());
          for (const kind of ["disabled", "aria-disabled"]) {
            const disabled = await page.locator('[data-edge="inset"]').evaluateAll((nodes, kind) => nodes.map(node => {
              node.setAttribute(kind, kind === "disabled" ? "" : "true");
              const style = getComputedStyle(node).outlineStyle;
              node.removeAttribute(kind);
              return { style, surface: (node as HTMLElement).dataset.surface };
            }), kind);
            for (const row of disabled) {
              check(row.style === "none", `${label} / ${row.surface}: ${kind} drew an edge`);
            }
          }
          console.log(`${label}: 106 controls (74 inset, 18 outlined, 14 transparent), ${failures.length - start} failed readings`);
        } finally {
          await page.close();
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}

if (failures.length) {
  for (const message of failures) console.error(message);
  process.exitCode = 1;
} else {
  console.log("Forced-colours button edges check passed.");
}
