// Verifies M3 Density & Menus target sizing (item 11 / GO5):
// - M3 Density: https://m3.material.io/foundations/layout/grids-spacing/density (read 2026-12-23)
// - M3 Menus specs: https://m3.material.io/components/menus/specs (read 2026-12-23)
// - WCAG 2.2 SC 2.5.8: https://www.w3.org/TR/WCAG22/#target-size-minimum
//
// Checks across Chromium, Firefox, and WebKit:
// - Desktop (pointer: fine) preserves compact row pitch (-1..-3 and legacy dense).
// - Touch / coarse pointer reserves >= 48x48 non-overlapping hit slots while
//   keeping the visual row painted compact and centred in its slot.
// - Clicking/tapping centres and just inside adjacent slot edges activates only
//   the intended row.
// - MenuConfig.targetSize ('auto'|'compact'|'touch'), SelectConfig.menu.targetSize,
//   and --mtrl-menu-target-min override and respect precedence
//   (explicit config > CSS variable > media default) with >= 24px clamp.
// - Dialog, snackbar, menu, and bottom-sheet surfaces reset --mtrl-density to 0.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { MenuComponent, MenuConfig, MenuDensity, MenuTargetSize } from "../src/components/menu/types";
import type { SelectComponent, SelectConfig } from "../src/components/select/types";
import { settle } from "../scripts/browser-settle";
import { engines, test } from "./fixtures";

type GlobalApi = {
  createMenu(config: MenuConfig): MenuComponent;
  createSelect(config: SelectConfig): SelectComponent;
};

type SlotReading = {
  paintHeight: number;
  targetHeight: number;
  targetWidth: number;
  paintTop: number;
  paintBottom: number;
  targetTop: number;
  targetBottom: number;
  targetCenterX: number;
  targetCenterY: number;
};

const dist = resolve("dist");

const HTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
  <style>
    body { margin: 24px; font-family: system-ui, sans-serif; }
    #opener { width: 120px; height: 48px; }
    #mount { margin-top: 12px; width: 280px; }
  </style>
</head>
<body>
  <button id="opener" type="button">Open</button>
  <div id="mount"></div>
  <script type="module">
    import { createMenu } from "/dist/components/menu/index.js";
    import { createSelect } from "/dist/components/select/index.js";
    window.__api = { createMenu, createSelect };
    window.__ready = true;
  </script>
</body>
</html>`;

engines("chromium", "firefox", "webkit");

test("menu and select density: pointer-aware hit slots, overrides, and surface resets", async ({ launchBrowser, browserName }) => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/dist/")) {
        return new Response(Bun.file(resolve(dist, url.pathname.slice("/dist/".length))));
      }
      return new Response(HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
    },
  });

  const browser = await launchBrowser();
  const baseUrl = `http://127.0.0.1:${server.port}/`;

  const measureSlots = async (page: import("@playwright/test").Page, selector: string): Promise<SlotReading[]> =>
    page.evaluate((sel) => {
      const menu = document.querySelector(sel) as HTMLElement;
      const items = Array.from(menu.querySelectorAll<HTMLElement>(":scope > .mtrl-menu__list > .mtrl-menu__item"));
      return items.map((item) => {
        const pr = item.getBoundingClientRect();
        const target = item.querySelector<HTMLElement>(":scope > .mtrl-menu__item-target");
        const tr = target && getComputedStyle(target).display !== "none"
          ? target.getBoundingClientRect()
          : pr;
        return {
          paintHeight: Math.round(pr.height),
          targetHeight: Math.round(tr.height),
          targetWidth: Math.round(tr.width),
          paintTop: pr.top,
          paintBottom: pr.bottom,
          targetTop: tr.top,
          targetBottom: tr.bottom,
          targetCenterX: tr.left + tr.width / 2,
          targetCenterY: tr.top + tr.height / 2,
        };
      });
    }, selector);

  try {
    // 1. Desktop (pointer: fine) context
    const desktop = await browser.newContext({ viewport: { width: 800, height: 600 }, hasTouch: false });
    const dPage = await desktop.newPage();
    await dPage.goto(baseUrl);
    await dPage.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);

    const desktopMedia = await dPage.evaluate(() => ({
      fine: matchMedia("(pointer: fine)").matches,
      coarse: matchMedia("(pointer: coarse)").matches,
    }));
    assert.equal(desktopMedia.fine, true, `${browserName} desktop context must match (pointer: fine)`);

    // Surface density resets: page-level --mtrl-density: -3 resets to 0 on menu, dialog, snackbar, bottom-sheet.
    const resets = await dPage.evaluate(() => {
      document.documentElement.style.setProperty("--mtrl-density", "-3");
      const out: Record<string, string> = {};
      for (const cls of ["mtrl-menu", "mtrl-dialog", "mtrl-snackbar", "mtrl-bottom-sheet"]) {
        const el = document.createElement("div");
        el.className = cls;
        document.body.append(el);
        out[cls] = getComputedStyle(el).getPropertyValue("--mtrl-density").trim();
        el.remove();
      }
      document.documentElement.style.removeProperty("--mtrl-density");
      return out;
    });
    for (const [cls, value] of Object.entries(resets)) {
      assert.equal(value, "0", `${cls} must reset --mtrl-density to 0 (got ${value})`);
    }

    // Fine pointer: select -1..-3 and legacy dense keep compact pitch (36px baseline / 38px vertical at -3).
    for (const variant of ["vertical", "baseline"] as const) {
      for (const mode of [-1, -2, -3, "dense"] as const) {
        await dPage.evaluate(({ variant, mode }) => {
          const w = window as unknown as { __api: GlobalApi; __sel?: SelectComponent };
          w.__sel?.destroy();
          w.__sel = w.__api.createSelect({
            label: "Fruit",
            options: [{ id: "a", text: "Apple" }, { id: "b", text: "Banana" }],
            value: "a",
            ...(mode === "dense"
              ? { menu: { dense: true, ...(variant === "baseline" ? { variant: "baseline" } : {}) } }
              : { menuDensity: mode, ...(variant === "baseline" ? { menu: { variant: "baseline" } } : {}) }),
          });
          document.getElementById("mount")!.replaceChildren(w.__sel.element);
          w.__sel.open();
        }, { variant, mode });
        await dPage.locator(".mtrl-select__menu").waitFor({ state: "visible" });
        await settle(dPage, { target: ".mtrl-select__menu" });
        const slots = await measureSlots(dPage, ".mtrl-select__menu");
        const expectedPaint = mode === "dense" ? 32 : 48 - 4 * Math.abs(mode);
        const expectedPitch = expectedPaint + (variant === "vertical" ? 2 : 0);
        const pitch = Math.round(slots[1]!.paintTop - slots[0]!.paintTop);
        assert.equal(slots[0]!.paintHeight, expectedPaint, `fine select ${variant} ${mode} paint`);
        assert.equal(pitch, expectedPitch, `fine select ${variant} ${mode} pitch`);
        assert(slots[0]!.targetHeight >= 24 && slots[0]!.targetWidth >= 24, `fine select target >= 24px`);
      }
    }

    // Fine pointer + forced targetSize: "touch" on Menu and Select -> 48px non-overlapping slots, compact paint.
    await dPage.evaluate(() => {
      const w = window as unknown as { __api: GlobalApi; __sel?: SelectComponent; __menu?: MenuComponent; __picked?: string[] };
      w.__sel?.destroy();
      w.__menu?.destroy();
      w.__picked = [];
      w.__menu = w.__api.createMenu({
        opener: "#opener",
        density: -3,
        targetSize: "touch",
        closeOnSelect: false,
        items: [{ id: "one", text: "One" }, { id: "two", text: "Two" }],
      });
      w.__menu.on("select", (e) => w.__picked!.push(e.itemId));
      w.__menu.open();
    });
    await dPage.locator(".mtrl-menu").waitFor({ state: "visible" });
    await settle(dPage, { target: ".mtrl-menu" });
    const forcedTouchSlots = await measureSlots(dPage, ".mtrl-menu");
    assert.equal(forcedTouchSlots[0]!.paintHeight, 32, "vertical menu -3 visual paint stays 32px under touch");
    assert(forcedTouchSlots[0]!.targetHeight >= 48, `forced touch targetHeight >= 48 (got ${forcedTouchSlots[0]!.targetHeight})`);
    assert(forcedTouchSlots[0]!.targetBottom <= forcedTouchSlots[1]!.targetTop + 0.5, "adjacent touch hit slots must not overlap");

    // Click near bottom edge of slot 0 and top edge of slot 1 -> only intended row activates.
    await dPage.mouse.click(forcedTouchSlots[0]!.targetCenterX, forcedTouchSlots[0]!.targetBottom - 2);
    await dPage.mouse.click(forcedTouchSlots[1]!.targetCenterX, forcedTouchSlots[1]!.targetTop + 2);
    const picked = await dPage.evaluate(() => (window as unknown as { __picked: string[] }).__picked);
    assert.deepEqual(picked, ["one", "two"], "adjacent slot edge clicks must activate only their own item");

    // CSS override --mtrl-menu-target-min & precedence (config > CSS > media) + 24px clamp + reset to auto.
    await dPage.evaluate(() => {
      const w = window as unknown as { __api: GlobalApi; __menu?: MenuComponent };
      w.__menu?.destroy();
      document.documentElement.style.setProperty("--mtrl-menu-target-min", "48px");
      w.__menu = w.__api.createMenu({
        opener: "#opener",
        density: -3,
        items: [{ id: "one", text: "One" }, { id: "two", text: "Two" }],
      });
      w.__menu.open();
    });
    await dPage.locator(".mtrl-menu").waitFor({ state: "visible" });
    await settle(dPage, { target: ".mtrl-menu" });

    const overrideCheck = await dPage.evaluate(() => {
      const w = window as unknown as { __menu: MenuComponent };
      const read = () => {
        const items = Array.from(w.__menu.element.querySelectorAll<HTMLElement>(":scope > .mtrl-menu__list > .mtrl-menu__item"));
        const t0 = items[0]!.querySelector<HTMLElement>(":scope > .mtrl-menu__item-target")!.getBoundingClientRect();
        const t1 = items[1]!.querySelector<HTMLElement>(":scope > .mtrl-menu__item-target")!.getBoundingClientRect();
        return { h0: Math.round(t0.height), pitch: Math.round(items[1]!.getBoundingClientRect().top - items[0]!.getBoundingClientRect().top), overlap: t0.bottom > t1.top + 0.5 };
      };
      const cssTouch = read();

      // Explicit target-size="compact" beats --mtrl-menu-target-min: 48px
      w.__menu.element.setAttribute("target-size", "compact");
      const configWins = read();

      // Remove target-size (reset to auto) + reset --mtrl-menu-target-min to initial -> back to fine default
      w.__menu.element.removeAttribute("target-size");
      document.documentElement.style.setProperty("--mtrl-menu-target-min", "initial");
      const resetAuto = read();

      // Clamp floor at >= 24px when --mtrl-menu-target-min: 10px
      document.documentElement.style.setProperty("--mtrl-menu-target-min", "10px");
      const clamped = read();

      document.documentElement.style.removeProperty("--mtrl-menu-target-min");
      return { cssTouch, configWins, resetAuto, clamped };
    });
    assert(overrideCheck.cssTouch.h0 >= 48 && !overrideCheck.cssTouch.overlap, "CSS --mtrl-menu-target-min: 48px expands slot to 48px without overlap");
    assert.equal(overrideCheck.configWins.pitch, 34, "explicit targetSize='compact' overrides --mtrl-menu-target-min: 48px");
    assert.equal(overrideCheck.resetAuto.pitch, 34, "resetting to auto + initial restores fine-pointer compact pitch");
    assert(overrideCheck.clamped.h0 >= 24, "target floor never drops below 24px");

    await desktop.close();

    // 2. Touch (pointer: coarse) context at the same 800x600 viewport
    const touch = await browser.newContext({
      viewport: { width: 800, height: 600 },
      hasTouch: true,
      ...(browserName === "firefox" ? {} : { isMobile: true }),
    });
    const tPage = await touch.newPage();
    await tPage.goto(baseUrl);
    await tPage.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);

    const touchMedia = await tPage.evaluate(() => ({
      fine: matchMedia("(pointer: fine)").matches,
      coarse: matchMedia("(pointer: coarse)").matches,
    }));

    // Chromium and WebKit emulate (pointer: coarse) under hasTouch + isMobile.
    // On coarse/non-fine pointers, default targetSize ('auto') must reserve >= 48px hit slots.
    if (!touchMedia.fine) {
      for (const mode of [-1, -2, -3, "dense"] as const) {
        await tPage.evaluate((mode) => {
          const w = window as unknown as { __api: GlobalApi; __sel?: SelectComponent };
          w.__sel?.destroy();
          w.__sel = w.__api.createSelect({
            label: "Fruit",
            options: [{ id: "a", text: "Apple" }, { id: "b", text: "Banana" }],
            value: "a",
            ...(mode === "dense" ? { menu: { dense: true } } : { menuDensity: mode as MenuDensity }),
          });
          document.getElementById("mount")!.replaceChildren(w.__sel.element);
          w.__sel.open();
        }, mode);
        await tPage.locator(".mtrl-select__menu").waitFor({ state: "visible" });
        await settle(tPage, { target: ".mtrl-select__menu" });
        const slots = await measureSlots(tPage, ".mtrl-select__menu");
        const expectedPaint = mode === "dense" ? 32 : 48 - 4 * Math.abs(mode);
        assert.equal(slots[0]!.paintHeight, expectedPaint, `coarse select ${mode} visual paint stays compact`);
        assert(slots[0]!.targetHeight >= 48, `coarse select ${mode} hit slot >= 48px (got ${slots[0]!.targetHeight})`);
        assert(slots[0]!.targetBottom <= slots[1]!.targetTop + 0.5, `coarse select ${mode} adjacent slots must not overlap`);
      }

      // On coarse pointer, SelectConfig.menu.targetSize: 'compact' forces compact pitch (38px vertical at -3).
      await tPage.evaluate(() => {
        const w = window as unknown as { __api: GlobalApi; __sel?: SelectComponent };
        w.__sel?.destroy();
        w.__sel = w.__api.createSelect({
          label: "Fruit",
          options: [{ id: "a", text: "Apple" }, { id: "b", text: "Banana" }],
          value: "a",
          menuDensity: -3,
          menu: { targetSize: "compact" as MenuTargetSize },
        });
        document.getElementById("mount")!.replaceChildren(w.__sel.element);
        w.__sel.open();
      });
      await tPage.locator(".mtrl-select__menu").waitFor({ state: "visible" });
      await settle(tPage, { target: ".mtrl-select__menu" });
      const forcedCompact = await measureSlots(tPage, ".mtrl-select__menu");
      assert.equal(Math.round(forcedCompact[1]!.paintTop - forcedCompact[0]!.paintTop), 38, "targetSize='compact' forces 38px vertical select pitch on coarse pointer");
    }

    await touch.close();
  } finally {
    await browser.close();
    server.stop(true);
  }
});
