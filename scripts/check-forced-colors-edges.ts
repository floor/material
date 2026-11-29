#!/usr/bin/env bun
import assert from "node:assert/strict";
import { resolve, sep } from "node:path";

import { chromium, firefox, type Page } from "playwright";

import { settle } from "./browser-settle";

const cases = [
  ["side-sheet/standard", ".mtrl-side-sheet__container", "border", "1px", "left"],
  ["side-sheet/page", ".mtrl-side-sheet__container", "focus"],
  ["side-sheet/top", ".mtrl-side-sheet__container", "focus"],
  ["side-sheet/element", "m-side-sheet .mtrl-side-sheet__container", "focus"],
  ["bottom-sheet/standard", ".mtrl-bottom-sheet__container", "none"],
  ["bottom-sheet/page", ".mtrl-bottom-sheet__container", "focus"],
  ["bottom-sheet/top", ".mtrl-bottom-sheet__container", "focus"],
  ["bottom-sheet/element", "m-bottom-sheet .mtrl-bottom-sheet__container", "focus"],
  ["dialog/page", ".mtrl-dialog", "border", "2px"],
  ["date-picker/docked", ".mtrl-datepicker__calendar"],
  ["date-picker/modal", ".mtrl-datepicker__calendar"],
  ["date-picker/modal-input", ".mtrl-datepicker__calendar"],
  ["date-picker/fullscreen", ".mtrl-datepicker__calendar", "none"],
  ["time-picker/dial", ".mtrl-time-picker__dialog"],
  ["time-picker/input", ".mtrl-time-picker__dialog"],
  ["search/contained", ".mtrl-search--view .mtrl-search__content"],
  ["search/divided", ".mtrl-search--view .mtrl-search__surface"],
  ["search/divided-results", ".mtrl-search--view .mtrl-search__content", "none"],
  ["search/compact", ".mtrl-search__surface", "none"],
  ["search/compact-results", ".mtrl-search__content", "none"],
  ["search/fullscreen", ".mtrl-search__surface", "none"],
  ["fab-menu/menu", ".mtrl-menu--visible", "border", "1px"],
  ["fab-menu/list-item", ".mtrl-fab-menu__item", "focus"],
  ["fab-menu/list-close", ".mtrl-fab-menu--open .mtrl-fab-menu__fab", "focus"],
  ["tooltip/plain", ".mtrl-tooltip"],
  ["tooltip/rich", ".mtrl-tooltip"],
  ["tooltip/top", ".mtrl-tooltip"],
  ["card/elevated", ".mtrl-card", "focus"],
  ["card/filled", ".mtrl-card", "focus"],
  ["card/outlined", ".mtrl-card", "border", "1px"],
] as const;

const dist = resolve("dist");
assert(await Bun.file(resolve(dist, "styles.css")).exists(), "run bun run build first");
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/") {
      return new Response(`<!doctype html><html data-theme="baseline"><meta charset="utf-8">
        <link rel="stylesheet" href="/dist/styles.css">
        <style>body { margin: 0; background: Canvas; } #stage { margin: 130px 180px; width: 370px; }
        #palette { forced-color-adjust: none; color: CanvasText; background: Canvas; }</style>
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

async function open(page: Page, key: string) {
  await page.evaluate(async (key) => {
    const source = "/dist/index.js";
    const mtrl = await import(source) as typeof import("../src/index");
    const [kind, mode] = key.split("/");
    const stage = document.querySelector<HTMLElement>("#stage")!;
    const opener = document.querySelector<HTMLButtonElement>("#opener")!;
    const layer = mode === "top" ? "top" as const : undefined;
    const icon = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M2 11h20v2H2z"/></svg>';
    const title = "Filters";
    const content = '<button data-edge-control>Apply filters</button>';
    const mount = <T extends { element: HTMLElement }>(component: T): T => {
      if (!component.element.isConnected) stage.append(component.element);
      return component;
    };
    if (mode === "element") {
      const path = "/dist/elements/" + kind + ".js";
      await import("/dist/elements/css/" + kind + ".js");
      const elementModule = await import(path);
      const name = kind.split("-").map(part => part[0].toUpperCase() + part.slice(1)).join("");
      elementModule["define" + name]();
      const element = document.createElement("m-" + kind);
      element.setAttribute("modal", "");
      element.setAttribute("headline", title);
      element.innerHTML = content;
      stage.append(element);
      (element as HTMLElement & { show(): void }).show();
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
        mount(mtrl.createTimePicker({ type: mode === "input" ? "input" : "dial" })).open();
        break;
      case "search":
        mount(mtrl.createSearch({ variant: mode.startsWith("divided") ? "divided" : "contained",
          viewMode: mode === "fullscreen" ? mode : "docked", collapseOnBlur: false,
          suggestions: ["Material design", "Material themes"], leadingIcon: icon })).expand();
        break;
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
        mount(mtrl.createCard({ variant: mode as "elevated" | "filled" | "outlined", clickable: true, content: { text: "Project overview" } })).element.style.width = "240px";
        break;
      default: throw new Error("unknown surface");
    }
  }, key);
}

async function measure(page: Page, selector: string) {
  return page.locator(selector).first().evaluate(node => {
    const css = getComputedStyle(node);
    const { x, y, width, height } = node.getBoundingClientRect();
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
      shadow: css.boxShadow,
      background: css.backgroundColor,
      canvasText: palette.color,
      forced: matchMedia("(forced-colors: active)").matches,
      focused: node.matches(":focus-visible"),
    };
  });
}

async function readSettled(page: Page, selector: string) {
  const sample = await settle(page, { read: () => measure(page, selector) });
  assert(sample, "missing settled surface");
  return sample;
}

const normal: unknown[] = [];
const forced: unknown[] = [];
const failures: string[] = [];
let checked = 0;
try {
  for (const engine of [chromium, firefox]) {
    const browser = await engine.launch({ headless: true });
    try {
      for (const forcedColors of ["none", "active"] as const) {
        const page = await browser.newPage({
          forcedColors, colorScheme: "light", reducedMotion: "reduce",
          viewport: { width: 1040, height: 840 },
        });
        const errors: string[] = [];
        page.on("pageerror", error => errors.push(error.message));
        try {
          for (const [key, selector, expectation, borderWidth, side] of cases) {
            errors.length = 0;
            try {
              await page.setViewportSize({ width: key.startsWith("search/compact") ? 390 : 1040, height: 840 });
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
              const sample = await readSettled(page, selector);
              assert.equal(sample.forced, forcedColors === "active");
              assert.ok(sample.bounds[2]! > 1 && sample.bounds[3]! > 1, "surface has a painted box");
              assert.equal(sample.focused, false, "resting sample must not use a focus outline");
              let focus = null;
              if (expectation === "focus") {
                await page.keyboard.press("Tab");
                await surface.focus();
                focus = await readSettled(page, selector);
                assert.ok(focus.focused, "fixture must focus the surface through keyboard modality");
              }
              assert.deepEqual(errors, []);
              const row = { engine: engine.name(), key, sample, focus };
              if (forcedColors === "none") {
                normal.push(row);
                assert.notEqual(sample.edge.offset, "-1px", "ordinary palette must not gain a forced-colours outline");
              } else {
                forced.push(row);
                if (focus) {
                  assert.equal(focus.edge.width, "3px", "keyboard ring width");
                  assert.equal(focus.edge.style, "solid", "keyboard ring style");
                  const offset = key.startsWith("card/") || key === "fab-menu/list-close" ? "2px" : "-3px";
                  assert.equal(focus.edge.offset, offset, "keyboard ring offset");
                  assert.notEqual(focus.edge.color, focus.background, "keyboard ring contrasts with the surface");
                }
                if (expectation === "border") {
                  const borders = side === "left" ? sample.border.slice(3) : sample.border;
                  for (const border of borders) {
                    assert.deepEqual(border, { width: borderWidth, style: "solid", color: sample.canvasText });
                  }
                  assert.equal(sample.edge.style, "none", "existing border needs no extra outline");
                } else if (expectation === "none") {
                  assert.equal(sample.edge.style, "none", "surface has no exposed new edge");
                } else {
                  assert.deepEqual(sample.edge, {
                    width: "1px", style: "solid", color: sample.canvasText, offset: "-1px",
                  }, "surface needs a visible inset system-colour edge");
                  assert.equal(sample.shadow, "none", "edge must survive suppressed shadows");
                }
              }
              checked++;
            } catch (error) {
              failures.push(`${engine.name()} ${forcedColors} ${key}: ${error instanceof Error ? error.message : error}`);
            }
          }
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

const output = process.env.FORCED_COLORS_RESULTS;
if (output) await Bun.write(output, JSON.stringify({ normal, forced }, null, 2) + "\n");
for (const failure of failures) console.error(failure);
console.log(`forced-colors-edges: ${checked}/${cases.length * 4} passed in Chromium and Firefox`);
if (failures.length) process.exitCode = 1;
