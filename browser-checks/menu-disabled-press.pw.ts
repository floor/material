/**
 * Disabled menu item and select option pressed/hover state layer check (#2344)
 * across Chromium, Firefox, and WebKit:
 * - Disabled items show opacity 0 on ::before at rest, hover, press, and release
 *   (and no ripple wave) for select and menu, unselected and selected+disabled,
 *   across standard, vibrant, and baseline surfaces.
 * - Keyboard focus on a disabled menu item keeps its focus state layer (0.10)
 *   and 3px focus ring unchanged.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import type createMenu from "../src/components/menu";
import type createSelect from "../src/components/select";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

let css = "";
let js = "";

test.beforeAll(async () => {
  css = sass.compileString(
    directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()),
    sassOptions(),
  ).css;

  const bundle = await Bun.build({
    entrypoints: ["menu-disabled-press-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [
      {
        name: "menu-disabled-press-entry",
        setup(builder) {
          builder.onResolve({ filter: /^menu-disabled-press-entry\.ts$/ }, () => ({
            path: resolve("menu-disabled-press-entry.ts"),
          }));
          builder.onLoad({ filter: /menu-disabled-press-entry\.ts$/ }, () => ({
            loader: "ts",
            contents: `
              import createMenu from "./src/components/menu";
              import createSelect from "./src/components/select";
              (window as unknown as Record<string, unknown>).__mtrl = { createMenu, createSelect };
            `,
          }));
        },
      },
    ],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

test("disabled menu items and select options show no hover or pressed layer while keeping keyboard focus", async ({ page, browserName }) => {
  await page.setContent(`<!doctype html><html data-theme="purple" data-theme-mode="dark"><head><style>${css}</style></head><body style="padding:24px"><div id="mount"></div></body></html>`);
  await page.addScriptTag({ content: js });

  const failures: string[] = [];

  const probeItem = async (label: string, selector: string) => {
    const loc = page.locator(selector).first();
    await loc.waitFor({ state: "visible" });
    const box = await loc.boundingBox();
    assert(box, `${label}: missing boundingBox`);

    const read = () => page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return { missing: true, opacity: -1, active: false, waves: 0 };
      const before = getComputedStyle(el, "::before");
      const painted = before.content !== "none" && before.content !== "normal";
      return {
        missing: false,
        opacity: painted ? Number(before.opacity || 0) : 0,
        active: el.matches(":active"),
        waves: el.querySelectorAll(".mtrl-ripple-wave").length,
      };
    }, selector);

    const rest = await read();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(80);
    const hover = await read();
    await page.mouse.down();
    await page.waitForTimeout(80);
    const press = await read();
    await page.mouse.up();
    await page.waitForTimeout(80);
    const after = await read();

    // Move mouse away before next case so hover doesn't bleed.
    await page.mouse.move(2, 2);

    if (
      rest.opacity !== 0 ||
      hover.opacity !== 0 ||
      press.opacity !== 0 ||
      after.opacity !== 0 ||
      press.waves !== 0
    ) {
      failures.push(
        `${browserName} ${label}: rest=${rest.opacity} hover=${hover.opacity} press=${press.opacity} (active=${press.active}, waves=${press.waves}) after=${after.opacity}`,
      );
    }
  };

  // 1. Select: standard, vibrant, baseline — disabled unselected & selected+disabled
  for (const surface of ["standard", "vibrant", "baseline"] as const) {
    await page.evaluate((s) => {
      const { createSelect: makeSelect } = (window as unknown as {
        __mtrl: { createSelect: typeof createSelect };
      }).__mtrl;
      const mount = document.getElementById("mount")!;
      mount.replaceChildren();
      const prev = (window as unknown as { __active?: { destroy(): void } }).__active;
      prev?.destroy();
      const sel = makeSelect({
        label: "Time",
        value: "sel-dis",
        variant: s === "baseline" ? "baseline" : "filled",
        options: [
          { id: "a", text: "6:30 PM" },
          { id: "dis", text: "8:00 PM", disabled: true },
          { id: "sel-dis", text: "9:00 PM", disabled: true },
        ],
        ...(s === "baseline" ? {} : { menu: { variant: "vertical", color: s } }),
      });
      mount.append(sel.element);
      (window as unknown as { __active?: { destroy(): void } }).__active = sel;
    }, surface);
    await page.locator("#mount .mtrl-text-field__field").click();
    await page.waitForTimeout(150);

    await probeItem(`select ${surface} disabled`, '.mtrl-select__menu [data-id="dis"]');
    await probeItem(`select ${surface} selected+disabled`, '.mtrl-select__menu [data-id="sel-dis"]');
  }

  // 2. Menu: standard, vibrant, baseline — disabled unselected & selected+disabled
  for (const surface of ["standard", "vibrant", "baseline"] as const) {
    await page.evaluate((s) => {
      const { createMenu: makeMenu } = (window as unknown as {
        __mtrl: { createMenu: typeof createMenu };
      }).__mtrl;
      const mount = document.getElementById("mount")!;
      mount.replaceChildren();
      const prev = (window as unknown as { __active?: { destroy(): void } }).__active;
      prev?.destroy();
      const btn = document.createElement("button");
      btn.id = "menu-opener";
      btn.textContent = "Open";
      mount.append(btn);
      const menu = makeMenu({
        opener: btn,
        variant: s === "baseline" ? "baseline" : "vertical",
        ...(s === "baseline" ? {} : { color: s }),
        items: [
          { id: "a", text: "Cut" },
          { id: "dis", text: "Copy", disabled: true },
          { id: "sel-dis", text: "Paste", disabled: true },
        ],
      });
      menu.setSelected("sel-dis");
      (window as unknown as { __active?: { destroy(): void } }).__active = menu;
    }, surface);
    await page.locator("#menu-opener").click();
    await page.waitForTimeout(150);

    await probeItem(`menu ${surface} disabled`, '.mtrl-menu--visible [data-id="dis"]');
    await probeItem(`menu ${surface} selected+disabled`, '.mtrl-menu--visible [data-id="sel-dis"]');
  }

  // 3. Keyboard focus look on a disabled menu item stays unchanged (opacity 0.10 + 3px outline).
  await page.evaluate(() => {
    const { createMenu: makeMenu } = (window as unknown as {
      __mtrl: { createMenu: typeof createMenu };
    }).__mtrl;
    const mount = document.getElementById("mount")!;
    mount.replaceChildren();
    const prev = (window as unknown as { __active?: { destroy(): void } }).__active;
    prev?.destroy();
    const btn = document.createElement("button");
    btn.id = "kb-opener";
    btn.textContent = "Open";
    mount.append(btn);
    const menu = makeMenu({
      opener: btn,
      variant: "vertical",
      color: "standard",
      items: [
        { id: "a", text: "Cut" },
        { id: "dis", text: "Copy", disabled: true },
        { id: "b", text: "Paste" },
      ],
    });
    (window as unknown as { __active?: { destroy(): void } }).__active = menu;
    btn.focus();
  });
  await page.keyboard.press("Enter");
  await page.locator('.mtrl-menu--visible [data-id="a"]').waitFor({ state: "visible" });
  await page.waitForTimeout(100);
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(50);
  const kbFocus = await page.locator('.mtrl-menu--visible [data-id="dis"]').evaluate((el) => {
    const style = getComputedStyle(el);
    const before = getComputedStyle(el, "::before");
    const painted = before.content !== "none" && before.content !== "normal";
    return {
      isActiveElement: document.activeElement === el,
      focusVisible: el.matches(":focus-visible"),
      beforeOpacity: painted ? Number(before.opacity || 0) : 0,
      outlineWidth: style.outlineWidth,
      outlineStyle: style.outlineStyle,
    };
  });
  if (
    !kbFocus.isActiveElement ||
    !kbFocus.focusVisible ||
    Math.abs(kbFocus.beforeOpacity - 0.1) > 0.01 ||
    kbFocus.outlineWidth !== "3px" ||
    kbFocus.outlineStyle !== "solid"
  ) {
    failures.push(`${browserName} menu keyboard focus on disabled item: ${JSON.stringify(kbFocus)}`);
  }

  assert.deepEqual(failures, [], `Disabled menu/select pressed layer failures:\n${failures.join("\n")}`);
});
