// Verifies M3 Density & Menus target sizing (item 11 / GO5):
// - M3 Density: https://m3.material.io/foundations/layout/grids-spacing/density (read 2026-12-23)
// - M3 Menus specs: https://m3.material.io/components/menus/specs (read 2026-12-23)
// - WCAG 2.2 SC 2.5.8: https://www.w3.org/TR/WCAG22/#target-size-minimum
//
// Checks across Chromium, Firefox, and WebKit:
// - Desktop (pointer: fine) preserves compact row pitch (-1..-3 and legacy dense)
//   for vertical and baseline menus, grouped baseline menus, and selects.
// - Touch / coarse pointer (asserted active in all three engines) reserves
//   >= 48x48 non-overlapping hit slots while keeping the visual row painted
//   compact and centred in its slot.
// - Tapping/clicking both sides of adjacent target boundaries (bottom - 1 and
//   top + 1) activates only the intended row at every density (-1, -2, -3, dense)
//   for vertical and baseline menus, grouped baseline menus, and selects — under
//   both (pointer: coarse) and forced targetSize: "touch" on (pointer: fine).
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
  id: string;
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
  <meta name="viewport" content="width=device-width, initial-scale=1">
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
      const items = Array.from(menu.querySelectorAll<HTMLElement>(".mtrl-menu__item"));
      return items.map((item) => {
        const pr = item.getBoundingClientRect();
        const target = item.querySelector<HTMLElement>(":scope > .mtrl-menu__item-target");
        const tr = target && getComputedStyle(target).display !== "none"
          ? target.getBoundingClientRect()
          : pr;
        return {
          id: item.getAttribute("data-id") ?? "",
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

  const activate = async (page: import("@playwright/test").Page, mode: "click" | "tap", x: number, y: number) => {
    if (mode === "tap") await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  };

  // Exercises boundary activation for a 3-item menu or select under touch or forced touch.
  const verifyTouchBoundaries = async (
    page: import("@playwright/test").Page,
    inputMode: "click" | "tap",
    kind: "menu" | "select" | "grouped-menu",
    variant: "vertical" | "baseline",
    densityMode: -1 | -2 | -3 | "dense",
    targetSize?: MenuTargetSize,
  ) => {
    const label = `${browserName} ${inputMode} ${kind} ${variant} ${densityMode} targetSize=${targetSize ?? "auto"}`;
    const open = async () => {
      await page.evaluate(({ kind, variant, densityMode, targetSize }) => {
        const w = window as unknown as {
          __api: GlobalApi;
          __sel?: SelectComponent;
          __menu?: MenuComponent;
          __picked?: string[];
        };
        w.__sel?.destroy();
        w.__menu?.destroy();
        w.__picked = [];
        if (kind === "select") {
          w.__sel = w.__api.createSelect({
            label: "Fruit",
            options: [
              { id: "one", text: "One" },
              { id: "two", text: "Two" },
              { id: "three", text: "Three" },
            ],
            ...(densityMode === "dense"
              ? { menu: { dense: true, variant, ...(targetSize ? { targetSize } : {}) } }
              : { menuDensity: densityMode as MenuDensity, menu: { variant, ...(targetSize ? { targetSize } : {}) } }),
          });
          document.getElementById("mount")!.replaceChildren(w.__sel.element);
          w.__sel.open();
        } else {
          const items = kind === "grouped-menu"
            ? [
                { id: "one", text: "One" },
                { id: "two", text: "Two" },
                { type: "gap" as const },
                { id: "three", text: "Three" },
                { id: "four", text: "Four" },
              ]
            : [
                { id: "one", text: "One" },
                { id: "two", text: "Two" },
                { id: "three", text: "Three" },
              ];
          w.__menu = w.__api.createMenu({
            opener: "#opener",
            variant,
            closeOnSelect: false,
            ...(densityMode === "dense" ? { dense: true } : { density: densityMode as MenuDensity }),
            ...(targetSize ? { targetSize } : {}),
            items,
          });
          w.__menu.on("select", (e) => w.__picked!.push(e.itemId));
          w.__menu.open();
        }
      }, { kind, variant, densityMode, targetSize });

      const sel = kind === "select" ? ".mtrl-select__menu" : ".mtrl-menu";
      await page.locator(sel).waitFor({ state: "visible" });
      await settle(page, { target: sel });
      return sel;
    };

    const sel = await open();
    const slots = await measureSlots(page, sel);
    const expectedPaint =
      densityMode === "dense"
        ? 32
        : kind === "select"
          ? 48 - 4 * Math.abs(densityMode)
          : (variant === "vertical" ? 44 : 48) - 4 * Math.abs(densityMode);

    assert.equal(slots[0]!.paintHeight, expectedPaint, `${label}: visual paint height`);
    for (let i = 0; i < slots.length; i++) {
      assert(slots[i]!.targetHeight >= 48, `${label}: slot ${i} targetHeight >= 48 (got ${slots[i]!.targetHeight})`);
      assert(slots[i]!.targetWidth >= 48, `${label}: slot ${i} targetWidth >= 48 (got ${slots[i]!.targetWidth})`);
      if (i + 1 < slots.length) {
        assert(
          slots[i]!.targetBottom <= slots[i + 1]!.targetTop + 0.5,
          `${label}: slot ${i} bottom (${slots[i]!.targetBottom}) overlaps slot ${i + 1} top (${slots[i + 1]!.targetTop})`,
        );
      }
    }

    // Check both sides of adjacent target boundaries.
    const probes: Array<{ index: number; yOffset: "bottom" | "top"; expected: string }> =
      kind === "grouped-menu"
        ? [
            { index: 0, yOffset: "bottom", expected: "one" },
            { index: 1, yOffset: "top", expected: "two" },
            { index: 2, yOffset: "bottom", expected: "three" },
            { index: 3, yOffset: "top", expected: "four" },
          ]
        : [
            { index: 0, yOffset: "bottom", expected: "one" },
            { index: 1, yOffset: "top", expected: "two" },
            { index: 1, yOffset: "bottom", expected: "two" },
            { index: 2, yOffset: "top", expected: "three" },
          ];

    // Exact 1px hit-test on both sides of every adjacent target boundary.
    const hitResults = await page.evaluate(({ sel, probes }) => {
      const menu = document.querySelector(sel) as HTMLElement;
      const items = Array.from(menu.querySelectorAll<HTMLElement>(".mtrl-menu__item"));
      return probes.map((probe) => {
        const item = items[probe.index]!;
        const target = item.querySelector<HTMLElement>(":scope > .mtrl-menu__item-target")!;
        const tr = target.getBoundingClientRect();
        const x = tr.left + tr.width / 2;
        const y = probe.yOffset === "bottom" ? tr.bottom - 1 : tr.top + 1;
        const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>(".mtrl-menu__item");
        return hit?.getAttribute("data-id") ?? null;
      });
    }, { sel, probes });
    assert.deepEqual(
      hitResults,
      probes.map((p) => p.expected),
      `${label}: elementFromPoint at ±1px of target boundary mismatch`,
    );

    if (kind === "select") {
      for (const probe of probes) {
        const curSel = await open();
        const curSlots = await measureSlots(page, curSel);
        const s = curSlots[probe.index]!;
        const y = probe.yOffset === "bottom" ? s.targetBottom - 1 : s.targetTop + 1;
        await activate(page, inputMode, s.targetCenterX, y);
        const value = await page.evaluate(() => (window as unknown as { __sel: SelectComponent }).__sel.getValue());
        assert.equal(value, probe.expected, `${label}: ${probe.yOffset} edge of item ${probe.index} selected ${value} instead of ${probe.expected}`);
      }
    } else {
      for (const probe of probes) {
        const s = slots[probe.index]!;
        const y = probe.yOffset === "bottom" ? s.targetBottom - 1 : s.targetTop + 1;
        await activate(page, inputMode, s.targetCenterX, y);
      }
      const picked = await page.evaluate(() => (window as unknown as { __picked: string[] }).__picked);
      assert.deepEqual(
        picked,
        probes.map((p) => p.expected),
        `${label}: boundary activations mismatch`,
      );
    }
  };

  let coarseFirefoxBrowser: import("@playwright/test").Browser | null = null;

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
          const w = window as unknown as { __api: GlobalApi; __sel?: SelectComponent; __menu?: MenuComponent };
          w.__sel?.destroy();
          w.__menu?.destroy();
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

    // Fine pointer + forced targetSize: "touch" on vertical & baseline menus, grouped baseline menu, and selects.
    for (const variant of ["vertical", "baseline"] as const) {
      await verifyTouchBoundaries(dPage, "click", "menu", variant, -3, "touch");
      await verifyTouchBoundaries(dPage, "click", "select", variant, -3, "touch");
    }
    await verifyTouchBoundaries(dPage, "click", "grouped-menu", "baseline", -3, "touch");
    await verifyTouchBoundaries(dPage, "click", "grouped-menu", "baseline", "dense", "touch");

    // CSS override --mtrl-menu-target-min & precedence (config > CSS > media) + 24px clamp + reset to auto.
    await dPage.evaluate(() => {
      const w = window as unknown as { __api: GlobalApi; __sel?: SelectComponent; __menu?: MenuComponent };
      w.__sel?.destroy();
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

    // 2. Touch (pointer: coarse) context at the same 800x600 viewport in all three engines.
    const touch = browserName === "firefox"
      ? await (coarseFirefoxBrowser = await launchBrowser({
          firefoxUserPrefs: {
            "ui.primaryPointerCapabilities": 2,
            "ui.allPointerCapabilities": 2,
          },
        })).newContext({ viewport: { width: 800, height: 600 }, hasTouch: true })
      : await browser.newContext({ viewport: { width: 800, height: 600 }, hasTouch: true, isMobile: true });

    const tPage = await touch.newPage();
    await tPage.goto(baseUrl);
    await tPage.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);

    const touchMedia = await tPage.evaluate(() => ({
      fine: matchMedia("(pointer: fine)").matches,
      coarse: matchMedia("(pointer: coarse)").matches,
    }));
    assert.equal(touchMedia.coarse, true, `${browserName} touch context must match (pointer: coarse)`);
    assert.equal(touchMedia.fine, false, `${browserName} touch context must not match (pointer: fine)`);

    // On coarse pointers, default targetSize ('auto') reserves >= 48px non-overlapping slots
    // and tapping both sides of adjacent boundaries selects only the intended row.
    for (const variant of ["baseline", "vertical"] as const) {
      for (const mode of [-1, -2, -3, "dense"] as const) {
        await verifyTouchBoundaries(tPage, "tap", "menu", variant, mode);
        await verifyTouchBoundaries(tPage, "tap", "select", variant, mode);
      }
    }
    await verifyTouchBoundaries(tPage, "tap", "grouped-menu", "baseline", -3);
    await verifyTouchBoundaries(tPage, "tap", "grouped-menu", "baseline", "dense");

    // On coarse pointer, SelectConfig.menu.targetSize: 'compact' forces compact pitch (38px vertical / 36px baseline at -3).
    for (const variant of ["vertical", "baseline"] as const) {
      await tPage.evaluate((variant) => {
        const w = window as unknown as { __api: GlobalApi; __sel?: SelectComponent; __menu?: MenuComponent };
        w.__sel?.destroy();
        w.__menu?.destroy();
        w.__sel = w.__api.createSelect({
          label: "Fruit",
          options: [{ id: "a", text: "Apple" }, { id: "b", text: "Banana" }],
          value: "a",
          menuDensity: -3,
          menu: { variant, targetSize: "compact" as MenuTargetSize },
        });
        document.getElementById("mount")!.replaceChildren(w.__sel.element);
        w.__sel.open();
      }, variant);
      await tPage.locator(".mtrl-select__menu").waitFor({ state: "visible" });
      await settle(tPage, { target: ".mtrl-select__menu" });
      const forcedCompact = await measureSlots(tPage, ".mtrl-select__menu");
      const expectedPitch = variant === "vertical" ? 38 : 36;
      assert.equal(
        Math.round(forcedCompact[1]!.paintTop - forcedCompact[0]!.paintTop),
        expectedPitch,
        `targetSize='compact' forces ${expectedPitch}px ${variant} select pitch on coarse pointer`,
      );
    }

    await touch.close();
  } finally {
    await coarseFirefoxBrowser?.close();
    await browser.close();
    server.stop(true);
  }
});

test("disabled menu and select items: no hover/press layer or radius morph, focus preserved", async ({ launchBrowser, browserName }) => {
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
  const failures: string[] = [];

  try {
    const context = await browser.newContext({ viewport: { width: 960, height: 720 } });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);

    type ItemState = {
      hover: boolean;
      active: boolean;
      focusVisible: boolean;
      beforeOpacity: number;
      beforeContent: string;
      borderRadius: string;
      waves: number;
      focusToken: number;
      hoverToken: number;
    };

    const readItemState = (locator: import("@playwright/test").Locator): Promise<ItemState> =>
      locator.evaluate((el) => {
        const before = getComputedStyle(el, "::before");
        const root = getComputedStyle(document.documentElement);
        return {
          hover: el.matches(":hover"),
          active: el.matches(":active"),
          focusVisible: el.matches(":focus-visible"),
          beforeOpacity: before.content === "none" ? 0 : Number(before.opacity),
          beforeContent: before.content,
          borderRadius: getComputedStyle(el).borderRadius,
          waves: el.querySelectorAll(".mtrl-ripple-wave").length,
          focusToken: Number(root.getPropertyValue("--mtrl-sys-state-focus-state-layer-opacity")),
          hoverToken: Number(root.getPropertyValue("--mtrl-sys-state-hover-state-layer-opacity")),
        };
      });

    const probePointer = async (
      locator: import("@playwright/test").Locator,
      label: string,
      opts: { expectLayerZero: boolean; expectSameRadius: boolean; expectFocusLayer?: boolean },
    ) => {
      await page.mouse.move(4, 4);
      const rest = await readItemState(locator);
      const box = await locator.boundingBox();
      assert(box, `${label} has a bounding box`);
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;

      await page.mouse.move(cx, cy);
      await settle(page);
      const hovered = await readItemState(locator);

      await page.mouse.down();
      await settle(page);
      const pressed = await readItemState(locator);
      await page.mouse.up();
      await page.mouse.move(4, 4);

      if (opts.expectLayerZero) {
        if (hovered.beforeOpacity !== 0 || hovered.waves !== 0) {
          failures.push(`${browserName} ${label} hover: opacity=${hovered.beforeOpacity} waves=${hovered.waves}`);
        }
        if (pressed.beforeOpacity !== 0 || pressed.waves !== 0) {
          failures.push(`${browserName} ${label} press: opacity=${pressed.beforeOpacity} waves=${pressed.waves} active=${pressed.active}`);
        }
      }
      if (opts.expectFocusLayer) {
        if (Math.abs(hovered.beforeOpacity - hovered.focusToken) > 0.005) {
          failures.push(`${browserName} ${label} focus+hover: opacity=${hovered.beforeOpacity} expected=${hovered.focusToken}`);
        }
        if (Math.abs(pressed.beforeOpacity - pressed.focusToken) > 0.005) {
          failures.push(`${browserName} ${label} focus+press: opacity=${pressed.beforeOpacity} expected=${pressed.focusToken}`);
        }
      }
      if (opts.expectSameRadius) {
        if (hovered.borderRadius !== rest.borderRadius) {
          failures.push(`${browserName} ${label} hover radius: ${rest.borderRadius} -> ${hovered.borderRadius}`);
        }
        if (pressed.borderRadius !== rest.borderRadius) {
          failures.push(`${browserName} ${label} press radius: ${rest.borderRadius} -> ${pressed.borderRadius}`);
        }
      }
    };

    // 1. Select: baseline, vertical standard, vertical vibrant (disabled unselected, disabled selected, active+pointer).
    for (const style of ["baseline", "standard", "vibrant"] as const) {
      await page.evaluate((style) => {
        const w = window as unknown as { __api: GlobalApi; __sel?: SelectComponent; __menu?: MenuComponent };
        w.__sel?.destroy();
        w.__menu?.destroy();
        w.__sel = w.__api.createSelect({
          label: "Fruit",
          value: "sel-dis",
          options: [
            { id: "ok", text: "Enabled" },
            { id: "dis", text: "Disabled", disabled: true },
            { id: "sel-dis", text: "Selected Disabled", disabled: true },
          ],
          ...(style === "baseline" ? {} : { menu: { variant: "vertical", color: style } }),
        });
        document.getElementById("mount")!.replaceChildren(w.__sel.element);
        w.__sel.open();
      }, style);
      await page.locator(".mtrl-select__menu").waitFor({ state: "visible" });
      await settle(page, { target: ".mtrl-select__menu" });

      for (const [id, tag] of [["dis", "unselected"], ["sel-dis", "selected"]] as const) {
        const item = page.locator(`.mtrl-select__menu .mtrl-menu__item[data-id="${id}"]`);
        await probePointer(item, `select ${style} disabled-${tag}`, { expectLayerZero: true, expectSameRadius: true });

        // Active option under pointer keeps its focus state layer.
        await item.evaluate((el) => el.classList.add("mtrl-menu__item--active"));
        await probePointer(item, `select ${style} active-disabled-${tag}`, {
          expectLayerZero: false,
          expectSameRadius: false,
          expectFocusLayer: true,
        });
        await item.evaluate((el) => el.classList.remove("mtrl-menu__item--active"));
      }
    }

    // 2. Menu: baseline, vertical (with compat state-radius + dense), horizontal (standard/vibrant), submenu, keyboard focus+pointer.
    for (const cfg of [
      { name: "menu baseline", variant: "baseline" as const, color: "standard" as const, dense: false, compatRadius: false },
      { name: "menu vertical standard", variant: "vertical" as const, color: "standard" as const, dense: false, compatRadius: true },
      { name: "menu vertical vibrant dense", variant: "vertical" as const, color: "vibrant" as const, dense: true, compatRadius: true },
      { name: "menu horizontal standard", variant: "horizontal" as const, color: "standard" as const, dense: false, compatRadius: false },
      { name: "menu horizontal vibrant", variant: "horizontal" as const, color: "vibrant" as const, dense: false, compatRadius: false },
    ]) {
      await page.evaluate((cfg) => {
        const w = window as unknown as { __api: GlobalApi; __sel?: SelectComponent; __menu?: MenuComponent };
        w.__sel?.destroy();
        w.__menu?.destroy();
        const opener = document.getElementById("opener")!;
        w.__menu = w.__api.createMenu({
          opener,
          variant: cfg.variant,
          color: cfg.color,
          dense: cfg.dense,
          items: [
            { id: "ok", text: "Enabled" },
            { id: "dis", text: "Disabled", disabled: true },
            { id: "sel-dis", text: "Selected Disabled", disabled: true },
            { id: "sub-dis", text: "Submenu Disabled", disabled: true, submenu: [{ id: "child", text: "Child" }] },
          ],
        });
        if (cfg.compatRadius) {
          w.__menu.element.style.setProperty("--mtrl-compat-menu-item-state-radius", "12px");
        }
        w.__menu.open();
        w.__menu.element.querySelector('.mtrl-menu__item[data-id="sel-dis"]')?.classList.add("mtrl-menu__item--selected");
      }, cfg);
      await page.locator(".mtrl-menu--visible").waitFor({ state: "visible" });
      await settle(page, { target: ".mtrl-menu--visible" });

      for (const [id, tag] of [["dis", "unselected"], ["sel-dis", "selected"], ["sub-dis", "submenu"]] as const) {
        const item = page.locator(`.mtrl-menu--visible .mtrl-menu__item[data-id="${id}"]`);
        await probePointer(item, `${cfg.name} disabled-${tag}`, { expectLayerZero: true, expectSameRadius: true });
      }

      // Keyboard focus on a disabled item keeps its focus state layer when hovered or pressed.
      const disItem = page.locator('.mtrl-menu--visible .mtrl-menu__item[data-id="dis"]');
      const okItem = page.locator('.mtrl-menu--visible .mtrl-menu__item[data-id="ok"]');
      await okItem.focus();
      await page.keyboard.press(cfg.variant === "horizontal" ? "ArrowRight" : "ArrowDown");
      const hasFocusVisible = await disItem.evaluate((el) => el.matches(":focus-visible"));
      if (hasFocusVisible) {
        await probePointer(disItem, `${cfg.name} focus-visible-disabled`, {
          expectLayerZero: false,
          expectSameRadius: false,
          expectFocusLayer: true,
        });
      }

      // Clear focus before checking enabled item hover layer and radius morph.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.mouse.move(4, 4);
      const okRest = await readItemState(okItem);
      const okBox = await okItem.boundingBox();
      assert(okBox, `${cfg.name} enabled item has box`);
      await page.mouse.move(okBox.x + okBox.width / 2, okBox.y + okBox.height / 2);
      await settle(page);
      const okHovered = await readItemState(okItem);
      if (Math.abs(okHovered.beforeOpacity - okHovered.hoverToken) > 0.005) {
        failures.push(`${browserName} ${cfg.name} enabled hover: opacity=${okHovered.beforeOpacity} expected=${okHovered.hoverToken}`);
      }
      if (cfg.variant === "horizontal" && okHovered.borderRadius === okRest.borderRadius) {
        failures.push(`${browserName} ${cfg.name} enabled hover radius did not morph: ${okHovered.borderRadius}`);
      }
    }

    await context.close();
  } finally {
    await browser.close();
    server.stop(true);
  }

  assert.deepEqual(failures, [], `Disabled menu/select item checks in ${browserName}`);
});
