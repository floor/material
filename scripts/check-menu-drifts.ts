#!/usr/bin/env bun
/**
 * Menu geometry and interaction regressions. The first two use M3 menu specs
 * read 2026-11-27:
 *
 * 1. The vibrant menu's leading icon is Tertiary as the item is hovered,
 *    focused or pressed (owner decision; the vibrant mapping is
 *    tertiary-based, m3.material.io/components/menus/specs).
 * 2. A baseline menu item's end padding is 12dp on every item; a trailing
 *    mark (the selected check, the submenu arrow) sits in that padding and the
 *    label reserves its room plus the 12dp between elements
 *    (m3.material.io/components/menus/specs, "Baseline menu padding and size
 *    measurements": left/right padding 12dp, with-icon too, padding between
 *    elements 12dp).
 * 3. Dense supporting text is smaller than the label, with size and line
 *    height overrides and the 3.16 appearance as controls.
 * 4. The baseline cascading submenu chevron uses on-surface-variant in light
 *    and dark themes (md.comp.menu.cascading-menu-indicator.icon.color on
 *    m3.material.io/components/menus/specs; Compose ListTokens.kt:250 at
 *    08ec699d), while a disabled submenu item dims with its label.
 *
 * Run from a checkout whose src/ is the version under test:
 *   bun run scripts/check-menu-drifts.ts [repoRoot]
 * Without an argument the working tree is used. Chromium and WebKit.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright";
import * as sass from "sass";

const repoRoot = resolve(process.argv[2] ?? resolve(import.meta.dir, ".."));
const compile = (source: string): string => sass.compileString(`@use "${source}" as sheet;`, {
  loadPaths: [resolve(repoRoot, "src/styles"), repoRoot],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
const entrySource = `import * as mtrl from ${JSON.stringify(resolve(repoRoot, "src/index.ts"))}; window.mtrl = mtrl;`;
const bundle = await Bun.build({
  entrypoints: ["menu-drifts-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^menu-drifts-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "menu-drifts-entry.ts") }));
      build.onLoad({ filter: /menu-drifts-entry\.ts$/ }, () => ({ contents: entrySource, loader: "ts" }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const bundleJs = await bundle.outputs[0]!.text();
const stylesheet = compile("main");
const icon = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>';

interface Lab {
  mtrl: { createMenu: (config: Record<string, unknown>) => { element: HTMLElement; open: () => void; close: () => void; destroy: () => void; setSelected: (id: string | null) => void } };
  vibrant?: { element: HTMLElement; open: () => void; close: () => void };
  baseline?: { element: HTMLElement; open: () => void; close: () => void; setSelected: (id: string | null) => void };
  vertical?: { element: HTMLElement; open: () => void; close: () => void; setSelected: (id: string | null) => void };
  disabled?: { element: HTMLElement; open: () => void; close: () => void };
  extra?: { element: HTMLElement; open: () => void; close: () => void; setSelected: (id: string | null) => void };
  direction?: string;
}

type Engine = "chromium" | "webkit";
const failures: string[] = [];
const passed: string[] = [];

const run = async (name: Engine, launcher: typeof chromium | typeof webkit): Promise<void> => {
  const browser = await launcher.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setContent(`<!doctype html><html lang="en" data-theme="baseline" data-theme-mode="light"><head><meta charset="utf-8"></head><body><main id="stage"><button id="opener" type="button">Open</button></main></body></html>`);
    await page.addStyleTag({ content: stylesheet });
    await page.addScriptTag({ content: bundleJs });
    await page.evaluate((icon) => {
      const lab = window as unknown as Lab;
      const probe = (id: string, token: string) => {
        const span = document.createElement("span");
        span.id = id;
        span.style.cssText = `position:absolute;left:-9999px;color:var(${token})`;
        span.textContent = "t";
        document.body.append(span);
      };
      probe("tertiary", "--mtrl-sys-color-tertiary");
      probe("on-tertiary-container", "--mtrl-sys-color-on-tertiary-container");
      probe("on-surface", "--mtrl-sys-color-on-surface");
      probe("on-surface-variant", "--mtrl-sys-color-on-surface-variant");
      lab.vibrant = lab.mtrl.createMenu({
        opener: document.getElementById("opener")!,
        variant: "vertical",
        color: "vibrant",
        items: [
          { id: "a", text: "Alpha", icon },
          { id: "b", text: "Beta", icon },
          { id: "c", text: "Gamma", icon },
          { id: "v-more", text: "More", hasSubmenu: true, submenu: [{ id: "v-child", text: "Child" }] },
        ],
      });
      lab.baseline = lab.mtrl.createMenu({
        opener: document.getElementById("opener")!,
        variant: "baseline",
        items: [
          { id: "x", text: "Cut", icon },
          { id: "y", text: "Save changes and exit", icon, supportingText: "Selected line" },
          { id: "z", text: "Save changes and exit", icon, hasSubmenu: true, submenu: [{ id: "z1", text: "Deep" }] },
        ],
      });
      lab.extra = lab.mtrl.createMenu({
        opener: document.getElementById("opener")!,
        variant: "baseline",
        items: [
          { id: "es", text: "Save changes and exit", icon, shortcut: "Ctrl+S", supportingText: "Selected shortcut" },
          { id: "em", text: "Save changes and exit", icon, shortcut: "Ctrl+M", hasSubmenu: true, submenu: [{ id: "e1", text: "Deep" }] },
        ],
      });
      lab.extra.setSelected("es");
      (lab.baseline as unknown as { setSelected: (id: string | null) => void }).setSelected("y");
      lab.vertical = lab.mtrl.createMenu({
        opener: document.getElementById("opener")!,
        variant: "vertical",
        items: [
          { id: "vs", text: "Vertical selected", icon },
          { id: "vm", text: "Vertical more", icon, hasSubmenu: true, submenu: [{ id: "v1", text: "Deep" }] },
        ],
      });
      (lab.vertical as unknown as { setSelected: (id: string | null) => void }).setSelected("vs");
      lab.disabled = lab.mtrl.createMenu({
        opener: document.getElementById("opener")!,
        variant: "vertical",
        color: "vibrant",
        items: [{ id: "d", text: "Disabled", icon, disabled: true }],
      });
    }, icon);
    const tokens = await page.evaluate(() => ({
      tertiary: getComputedStyle(document.getElementById("tertiary")!).color,
      onTertiaryContainer: getComputedStyle(document.getElementById("on-tertiary-container")!).color,
    }));
    const iconReading = () => page.evaluate(() => {
      const lab = window as unknown as Lab;
      const item = lab.vibrant!.element.querySelector(".mtrl-menu__item") as HTMLElement;
      const icon = item.querySelector(".mtrl-menu__item-icon") as HTMLElement;
      return { color: getComputedStyle(icon).color, box: item.getBoundingClientRect().toJSON() };
    });
    const check = async (label: string, action: () => Promise<void>, expected: string) => {
      try {
        await action();
        const reading = await iconReading();
        assert.equal(reading.color, expected, `${label}: icon is ${reading.color}, expected ${expected}`);
        passed.push(`${name} ${label}`);
      } catch (error) {
        failures.push(`${name} ${label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    };

    const checkVibrantLayer = async (label: string, id = "a", pressed = false) => {
      const reading = await page.locator(`.mtrl-menu--vibrant [data-id="${id}"]`).evaluate((item, held) => {
        const wave = held ? item.querySelector(".mtrl-ripple-wave") : null;
        return wave ? getComputedStyle(wave).backgroundColor : getComputedStyle(item, "::before").backgroundColor;
      }, pressed);
      const description = `${name} vibrant ${label} state layer`;
      if (reading === tokens.onTertiaryContainer) passed.push(description);
      else failures.push(`${description}: got ${reading}, expected ${tokens.onTertiaryContainer}`);
    };

    // Rest: the vibrant item's own supporting colour (on-tertiary-container).
    await page.evaluate(() => (window as unknown as Lab).vibrant!.open());
    await page.waitForTimeout(400);
    await check("vibrant leading icon at rest", async () => {}, tokens.onTertiaryContainer);
    const box = (await iconReading()).box;

    await check("vibrant leading icon on hover", async () => {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(200);
    }, tokens.tertiary);
    await checkVibrantLayer("hover");

    await check("vibrant leading icon on press", async () => {
      await page.mouse.down();
      await page.waitForTimeout(150);
    }, tokens.tertiary);
    await checkVibrantLayer("pressed", "a", true);
    await page.mouse.up();
    await page.mouse.move(1, 1);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    await check("vibrant leading icon on keyboard focus", async () => {
      await page.evaluate(() => (window as unknown as Lab).vibrant!.open());
      await page.waitForTimeout(350);
      await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(200);
    }, tokens.tertiary);
    await checkVibrantLayer("focus");
    const submenuOpener = page.locator('.mtrl-menu--vibrant [data-id="v-more"]');
    await submenuOpener.focus();
    await page.keyboard.press("ArrowRight");
    await page.locator('.mtrl-menu--submenu.mtrl-menu--visible [data-id="v-child"]').waitFor();
    assert.equal(await submenuOpener.getAttribute("aria-expanded"), "true");
    await checkVibrantLayer("active submenu", "v-more");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    // Baseline: every item's end padding is 12dp, the content row reserves the
    // mark's room once, and a shortcut stays clear of the check or the arrow --
    // in both directions. The spec's gaps are the reference (m3.material.io/
    // components/menus/specs, "Baseline menu padding and size measurements":
    // padding between elements 12dp): at 240px with an icon and a supporting
    // line, the label is 150px beside the 18dp check and 144px beside the
    // 24dp arrow, and a shortcut clears them by 12px in LTR (24px in RTL).
    const geometryOf = (menuName: "baseline" | "extra") => page.evaluate((menuName) => {
      const lab = window as unknown as Lab;
      const menu = (lab[menuName]!.element);
      menu.style.width = "240px";
      const rtl = getComputedStyle(menu).direction === "rtl";
      const items = [...menu.querySelectorAll<HTMLElement>(".mtrl-menu__item")];
      const row = (item: HTMLElement) => {
        const itemBox = item.getBoundingClientRect();
        const label = (item.querySelector(".mtrl-menu__item-label") ?? item.querySelector(".mtrl-menu__item-text")) as HTMLElement;
        const labelBox = label.getBoundingClientRect();
        const shortcut = item.querySelector<HTMLElement>(".mtrl-menu__item-shortcut");
        const shortcutBox = shortcut?.getBoundingClientRect();
        const markWidth = item.classList.contains("mtrl-menu__item--submenu") ? 36 : 30;
        // The mark box: the last markWidth px of the item, ending in the 12dp
        // end padding.
        const markInner = rtl ? itemBox.left + markWidth : itemBox.right - markWidth;
        const shortcutClearance = shortcutBox
          ? Math.round(rtl ? shortcutBox.left - markInner : markInner - shortcutBox.right)
          : null;
        const boxToEnd = rtl ? labelBox.left - itemBox.left : itemBox.right - labelBox.right;
        return {
          padding: getComputedStyle(item).paddingInlineEnd,
          contentPadding: getComputedStyle(item.querySelector<HTMLElement>(".mtrl-menu__item-content")!).paddingInlineEnd,
          labelWidth: Math.round(labelBox.width),
          shortcutClearance,
          boxToEnd: Math.round(boxToEnd * 10) / 10,
        };
      };
      return { direction: rtl ? "rtl" : "ltr", rows: items.map(row) };
    }, menuName);
    for (const direction of ["ltr", "rtl"]) {
      await page.evaluate((direction) => {
        document.documentElement.dir = direction;
        (window as unknown as Lab).baseline!.open();
      }, direction);
      await page.waitForTimeout(400);
      const geometry = await geometryOf("baseline");
      try {
        assert.equal(geometry.direction, direction);
        const [plain, selected, submenu] = geometry.rows;
        for (const [key, row] of [["plain", plain], ["selected", selected], ["submenu", submenu]] as const) {
          assert.equal(row!.padding, "12px", `${direction} ${key}: item end padding is ${row!.padding}`);
        }
        // The label sits inside the content row: its end is the item's 12dp
        // padding plus the content's reservation (no shortcut shifts it).
        for (const [key, row] of [["plain", plain], ["selected", selected], ["submenu", submenu]] as const) {
          const expected = 12 + parseFloat(row!.contentPadding);
          assert.equal(row!.boxToEnd, expected, `${direction} ${key}: label box ends ${row!.boxToEnd} from the item end, expected ${expected}`);
        }
        assert.equal(plain!.contentPadding, "0px", `plain content reserves ${plain!.contentPadding}`);
        assert.equal(selected!.contentPadding, "30px", `selected content reserves ${selected!.contentPadding} (18dp check + 12dp)`);
        assert.equal(submenu!.contentPadding, "36px", `submenu content reserves ${submenu!.contentPadding} (24dp arrow + 12dp)`);
        // The spec's sizes at 240px (main reserved the check's gap at 10dp,
        // 2px short of the 12dp between elements): no double reservation.
        assert.equal(selected!.labelWidth, 150, `selected label is ${selected!.labelWidth}px, the spec's 150px`);
        assert.equal(submenu!.labelWidth, 144, `submenu label is ${submenu!.labelWidth}px, the spec's 144px`);
        passed.push(`${name} baseline geometry ${direction}`);
      } catch (error) {
        failures.push(`${name} baseline geometry ${direction}: ${error instanceof Error ? error.message : String(error)}`);
      }
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      // Shortcut clearance, main's 10 and 12px, and main's label sizes.
      await page.evaluate(() => (window as unknown as Lab).extra!.open());
      await page.waitForTimeout(400);
      const extra = await geometryOf("extra");
      const [extraSelected, extraSubmenu] = extra.rows;
      try {
        assert.equal(extraSelected!.contentPadding, "30px", `${direction} selected+shortcut reserves ${extraSelected!.contentPadding}`);
        assert.equal(extraSubmenu!.contentPadding, "36px", `${direction} submenu+shortcut reserves ${extraSubmenu!.contentPadding}`);
        // The spec's 12dp gap: 12 and 12 in LTR, 24 and 24 in RTL (the check
        // mirrors to the inline start and the shortcut's start margin grows).
        const expected = direction === "ltr" ? [12, 12] : [24, 24];
        assert.equal(extraSelected!.shortcutClearance, expected[0], `${direction} selected+shortcut clearance is ${extraSelected!.shortcutClearance}, main's ${expected[0]}`);
        assert.equal(extraSubmenu!.shortcutClearance, expected[1], `${direction} submenu+shortcut clearance is ${extraSubmenu!.shortcutClearance}, main's ${expected[1]}`);
        passed.push(`${name} shortcut clearance ${direction}`);
      } catch (error) {
        failures.push(`${name} shortcut clearance ${direction}: ${error instanceof Error ? error.message : String(error)}`);
      }
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
    }

    // The vertical menu keeps its own padding and marks: the reservation is
    // the baseline menu's only.
    await page.evaluate(() => (window as unknown as Lab).vertical!.open());
    await page.waitForTimeout(400);
    const vertical = await page.evaluate(() => {
      const lab = window as unknown as Lab;
      const items = [...lab.vertical!.element.querySelectorAll<HTMLElement>(".mtrl-menu__item")];
      // The vertical item's own padding and no content reservation. Its label
      // is content-sized, so its pixel width follows the platform's font and
      // is not asserted here.
      return items.map((item) => ({
        padding: getComputedStyle(item).paddingInlineEnd,
        contentPadding: getComputedStyle(item.querySelector<HTMLElement>(".mtrl-menu__item-content")!).paddingInlineEnd,
      }));
    });
    try {
      assert.deepEqual(vertical, [
        { padding: "16px", contentPadding: "0px" },
        { padding: "48px", contentPadding: "0px" },
      ], `vertical items changed: ${JSON.stringify(vertical)}`);
      passed.push(`${name} vertical variants unchanged`);
    } catch (error) {
      failures.push(`${name} vertical variants unchanged: ${error instanceof Error ? error.message : String(error)}`);
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    // A disabled vibrant item takes no hover colour.
    await page.evaluate(() => (window as unknown as Lab).disabled!.open());
    await page.waitForTimeout(400);
    const disabledReading = () => page.evaluate(() => {
      const lab = window as unknown as Lab;
      const item = lab.disabled!.element.querySelector<HTMLElement>(".mtrl-menu__item")!;
      const icon = item.querySelector<HTMLElement>(".mtrl-menu__item-icon")!;
      return { color: getComputedStyle(icon).color, box: item.getBoundingClientRect().toJSON() };
    });
    try {
      const before = await disabledReading();
      await page.mouse.move(before.box.x + before.box.width / 2, before.box.y + before.box.height / 2);
      await page.waitForTimeout(200);
      const after = await disabledReading();
      assert.equal(after.color, before.color, `disabled vibrant icon on hover is ${after.color}, at rest ${before.color}`);
      assert.notEqual(after.color, tokens.tertiary, "the disabled icon must not take the hover colour");
      passed.push(`${name} disabled vibrant unchanged on hover`);
    } catch (error) {
      failures.push(`${name} disabled vibrant unchanged on hover: ${error instanceof Error ? error.message : String(error)}`);
    }
    await page.mouse.move(1, 1);
    const supportingType = (variant: string, dense: boolean, compat: boolean, custom: boolean) =>
      page.evaluate(({ variant, dense, compat, custom }) => {
        const fixture = document.createElement("section");
        if (compat) fixture.dataset.materialCompat = "3.16";
        if (custom) {
          fixture.style.setProperty("--mtrl-menu-supporting-text-size", "13px");
          fixture.style.setProperty("--mtrl-menu-supporting-text-line-height", "18px");
        }
        const opener = document.createElement("button");
        fixture.append(opener);
        document.body.append(fixture);
        const menu = (window as unknown as Lab).mtrl.createMenu({
          opener, variant, dense, items: [{ id: "type", text: "Label", supportingText: "Supporting text" }],
        });
        fixture.append(menu.element);
        const metrics = (selector: string) => {
          const style = getComputedStyle(menu.element.querySelector(selector)!);
          return [style.fontSize, style.lineHeight].join("/");
        };
        const reading = {
          label: metrics(".mtrl-menu__item-text"),
          supporting: metrics(".mtrl-menu__item-supporting"),
        };
        menu.destroy();
        fixture.remove();
        return reading;
      }, { variant, dense, compat, custom });
    for (const withCompatSheet of [false, true]) {
      if (withCompatSheet) await page.addStyleTag({ content: compile("compat/3.16") });
      for (const variant of ["baseline", "vertical"]) {
        const cases = [
          { label: "regular", dense: false, compat: false, custom: false, expected: variant === "vertical" ? "12px/16px" : "14px/20px" },
          { label: "dense", dense: true, compat: false, custom: false, expected: "12px/16px" },
          { label: "dense custom", dense: true, compat: false, custom: true, expected: "13px/18px" },
          ...(withCompatSheet ? [
            { label: "dense 3.16", dense: true, compat: true, custom: false, expected: "14px/20px" },
            { label: "dense 3.16 custom", dense: true, compat: true, custom: true, expected: "13px/18px" },
          ] : []),
        ];
        for (const { label, dense, compat, custom, expected } of cases) {
          const reading = await supportingType(variant, dense, compat, custom);
          const description = `${name} ${variant} ${label} (compat sheet ${withCompatSheet ? "on" : "off"})`;
          console.log(`${description}: label ${reading.label}, supporting ${reading.supporting}`);
          if (reading.supporting === expected && (!dense || reading.label === "14px/20px")) {
            passed.push(description);
          } else {
            failures.push(`${description}: label ${reading.label}, supporting ${reading.supporting} (expected ${expected})`);
          }
        }
      }
    }
    // 4. Baseline submenu chevron colour in light and dark themes
    // (md.comp.menu.cascading-menu-indicator.icon.color = OnSurfaceVariant;
    // Compose ListTokens.kt:250 at 08ec699d). Disabled submenu items dim with
    // the item's disabled label colour; leading icon and selection check are
    // untouched.
    for (const mode of ["light", "dark"] as const) {
      const reading = await page.evaluate((themeMode) => {
        const html = document.documentElement;
        html.dataset.themeMode = themeMode;
        const opener = document.createElement("button");
        document.body.append(opener);
        const menu = (window as unknown as Lab).mtrl.createMenu({
          opener,
          variant: "baseline",
          items: [
            { id: "sub", text: "Submenu", hasSubmenu: true, submenu: [{ id: "c", text: "Child" }] },
            { id: "sub-dis", text: "Disabled submenu", hasSubmenu: true, disabled: true, submenu: [{ id: "c2", text: "Child" }] },
          ],
        });
        menu.open();
        const enabledItem = menu.element.querySelector<HTMLElement>('.mtrl-menu__item[data-id="sub"]')!;
        const disabledItem = menu.element.querySelector<HTMLElement>('.mtrl-menu__item[data-id="sub-dis"]')!;
        const result = {
          chevron: getComputedStyle(enabledItem, "::after").backgroundColor,
          disabledChevron: getComputedStyle(disabledItem, "::after").backgroundColor,
          disabledColor: getComputedStyle(disabledItem).color,
          onSurface: getComputedStyle(document.getElementById("on-surface")!).color,
          onSurfaceVariant: getComputedStyle(document.getElementById("on-surface-variant")!).color,
        };
        menu.destroy();
        opener.remove();
        return result;
      }, mode);
      const label = `${name} baseline submenu chevron (${mode})`;
      console.log(`${label}: chevron ${reading.chevron}, on-surface-variant ${reading.onSurfaceVariant}, on-surface ${reading.onSurface}, disabled ${reading.disabledChevron}`);
      try {
        assert.equal(reading.chevron, reading.onSurfaceVariant, `chevron is ${reading.chevron}, expected on-surface-variant ${reading.onSurfaceVariant}`);
        assert.notEqual(reading.chevron, reading.onSurface, `chevron must not be on-surface ${reading.onSurface}`);
        assert.equal(reading.disabledChevron, reading.disabledColor, `disabled chevron is ${reading.disabledChevron}, expected ${reading.disabledColor}`);
        passed.push(label);
      } catch (error) {
        failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    await page.evaluate(() => { document.documentElement.dataset.themeMode = "light"; });
    assert.deepEqual(errors, [], `${name}: no page errors`);
  } finally {
    await browser.close();
  }
};

await run("chromium", chromium);
await run("webkit", webkit);
for (const line of passed) console.log(`ok ${line}`);
assert.deepEqual(failures, [], `menu drifts:\n  ${failures.join("\n  ")}`);
console.log(`Passed menu drifts: ${passed.length} readings in Chromium and WebKit.`);
