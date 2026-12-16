#!/usr/bin/env bun
/** Browser check for the menu item trailing icon slot (#1136). Run after build. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const bundle = await Bun.build({
  entrypoints: [resolve("src/components/menu/index.ts")],
  target: "browser",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
assert(bundle.success, String(bundle.logs));
const menuJs = await bundle.outputs[0].text();

const TAG = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';
const OTHER_TAG = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2l10 10-10 10L2 12z"/></svg>';

const PLAIN_SVG = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';

/** One factory page: the same items, one menu against its own opener. */
const factoryPage = (dir: "ltr" | "rtl", config: string) => `<!doctype html>
<html data-theme="baseline" dir="${dir}"><head><link rel="stylesheet" href="/styles.css"></head>
  <body>
    <button id="opener" type="button">Actions</button>
    <script type="module">
      import createMenu from "/menu.js";
      const tag = ${JSON.stringify(TAG)};
      const plainSvg = ${JSON.stringify(PLAIN_SVG)};
      const items = [
        { id: "a", text: "First", icon: tag, trailingIcon: tag, shortcut: "⌘A" },
        { id: "b", text: "Second", icon: tag, trailingIcon: tag },
        { id: "chosen", text: "Chosen", trailingIcon: tag },
        { id: "locked", text: "Locked", trailingIcon: tag, disabled: true },
        { id: "more", text: "More", trailingIcon: tag, hasSubmenu: true, submenu: [{ id: "child", text: "Child" }] },
        { id: "plain", text: "Plain", icon: tag, shortcut: "⌘P" },
        { id: "plain-svg", text: "Plain SVG", trailingIcon: plainSvg },
        { id: "locked-plain-svg", text: "Locked plain SVG", trailingIcon: plainSvg, disabled: true },
        { id: "root-none", text: "Root none", trailingIcon: '<svg fill="none" viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>' },
        { id: "root-tinted", text: "Root tinted", trailingIcon: '<svg fill="#123456" viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>' },
        { id: "tinted", text: "Tinted", trailingIcon: '<svg viewBox="0 0 24 24"><path fill="#123456" d="M4 4h16v16H4z"/></svg>' },
        { id: "solo", text: "", trailingIcon: tag },
      ];
      const menu = createMenu({ opener: document.getElementById("opener"), items, ...(${config}) });
      menu.setSelected("chosen");
      menu.open();
      window.__menu = menu;
    </script>
  </body></html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/menu.js") return new Response(menuJs, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
    if (path.startsWith("/dist/")) return new Response(Bun.file(path.slice(1)), { headers: { "Content-Type": "text/javascript" } });
    if (path === "/standard") return new Response(factoryPage("ltr", '{ variant: "vertical", color: "standard" }'), { headers: { "Content-Type": "text/html" } });
    if (path === "/vibrant") return new Response(factoryPage("ltr", '{ variant: "vertical", color: "vibrant" }'), { headers: { "Content-Type": "text/html" } });
    if (path === "/baseline") return new Response(factoryPage("ltr", '{ variant: "baseline" }'), { headers: { "Content-Type": "text/html" } });
    if (path === "/rtl") return new Response(factoryPage("rtl", '{ variant: "vertical", color: "standard" }'), { headers: { "Content-Type": "text/html" } });
    if (path === "/element") {
      return new Response(`<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"></head>
        <body>
          <button id="ext-anchor" type="button">External</button>
          <m-menu id="el-menu" anchor="ext-anchor">
            <m-menu-item value="a" shortcut="⌘A">First</m-menu-item>
            <m-menu-item value="plain" shortcut="⌘B">Second</m-menu-item>
          </m-menu>
          <script type="module">
            import "/dist/elements/css/menu.js";
            import { defineMenu } from "/dist/elements/index.js";
            defineMenu();
            const first = document.querySelector("#el-menu m-menu-item");
            first.setAttribute("trailing-icon", ${JSON.stringify(TAG)});
            const el = document.getElementById("el-menu");
            el.show();
            window.__el = el;
          </script>
        </body></html>`, { headers: { "Content-Type": "text/html" } });
    }
    return new Response("Not found", { status: 404 });
  },
});

const base = `http://127.0.0.1:${server.port}`;

type ItemMetrics = {
  hasSlot: boolean;
  ariaHidden: string | null;
  hasSvg: boolean;
  slotText: string | null;
  labelThenTrailing: boolean;
  trailingThenShortcut: boolean;
  glyphWidth: number | null;
  gapLabelToTrailing: number | null;
  gapTrailingToShortcut: number | null;
  trailingLeft: number | null;
  trailingRight: number | null;
  labelLeft: number;
  itemRight: number;
  afterContent: string;
  afterWidth: string;
  trailingColour: string | null;
  labelColour: string;
  leadingColour: string | null;
  shortcutMarginLeft: string | null;
  slotCount: number;
};

/** Everything the pages read off one item, in one evaluate. */
const readItem = (page: Page, id: string): Promise<ItemMetrics | null> => page.evaluate(`(() => {
  const item = document.querySelector('.mtrl-menu__item[data-id="${id}"]');
  if (!item) return null;
  const label = item.querySelector(".mtrl-menu__item-text");
  const trailing = item.querySelector(".mtrl-menu__item-trailing-icon");
  const shortcut = item.querySelector(".mtrl-menu__item-shortcut");
  const svg = trailing ? trailing.querySelector("svg") : null;
  const l = label.getBoundingClientRect();
  const t = trailing ? trailing.getBoundingClientRect() : null;
  const s = shortcut ? shortcut.getBoundingClientRect() : null;
  const after = getComputedStyle(item, "::after");
  return {
    hasSlot: !!trailing,
    ariaHidden: trailing ? trailing.getAttribute("aria-hidden") : null,
    hasSvg: !!svg,
    slotText: trailing ? trailing.textContent : null,
    labelThenTrailing: !!(trailing && !(label.compareDocumentPosition(trailing) & Node.DOCUMENT_POSITION_PRECEDING)),
    trailingThenShortcut: !!(trailing && shortcut && (trailing.compareDocumentPosition(shortcut) & Node.DOCUMENT_POSITION_FOLLOWING)),
    glyphWidth: svg ? svg.getBoundingClientRect().width : null,
    gapLabelToTrailing: t ? t.left - l.right : null,
    gapTrailingToShortcut: t && s ? s.left - t.right : null,
    trailingLeft: t ? t.left : null,
    trailingRight: t ? t.right : null,
    labelLeft: l.left,
    itemRight: item.getBoundingClientRect().right,
    afterContent: after.content,
    afterWidth: after.width,
    trailingColour: trailing ? getComputedStyle(trailing).color : null,
    labelColour: getComputedStyle(label).color,
    leadingColour: item.querySelector(".mtrl-menu__item-icon") ? getComputedStyle(item.querySelector(".mtrl-menu__item-icon")).color : null,
    shortcutMarginLeft: shortcut ? getComputedStyle(shortcut).marginLeft : null,
    slotCount: item.querySelectorAll(".mtrl-menu__item-trailing-icon").length,
  };
})()`) as Promise<ItemMetrics | null>;

const near = (value: number | null, expected: number, tolerance = 0.6): boolean =>
  value !== null && Math.abs(value - expected) < tolerance;

async function verifyFactory(page: Page, engine: string, path: string, expect: {
  glyph: number;
  dir: "ltr" | "rtl";
  /** The selected item's own trailing mark: the baseline check, or none in the vertical menu. */
  selectedMark: { content: string; width: string } | null;
  /** The shortcut's own left margin, shared by every variant and direction. */
  plainShortcutMargin: string;
}): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}${path}`, { waitUntil: "load" });
  await page.waitForTimeout(150);

  // The dedicated slot exists, holds the glyph, and is decorative
  const a = await readItem(page, "a");
  assert.ok(a, `${engine}: item a exists`);
  assert.equal(a.hasSlot, true, `${engine}: the trailing icon slot exists`);
  assert.equal(a.hasSvg, true, `${engine}: the trailing icon slot holds the glyph`);
  assert.equal(a.ariaHidden, "true", `${engine}: the trailing icon is decorative beside the text`);
  assert.equal(a.slotText, "", `${engine}: the trailing icon adds no text to the item's name`);

  // DOM order: label, then trailing icon, then the shortcut (trailing text)
  assert.equal(a.labelThenTrailing, true, `${engine}: the label precedes the trailing icon`);
  assert.equal(a.trailingThenShortcut, true, `${engine}: the trailing icon precedes the shortcut`);

  // Geometry: the glyph size the tokens give, 12dp between elements
  assert.equal(a.glyphWidth, expect.glyph, `${engine}: the trailing glyph is ${expect.glyph}px`);
  if (expect.dir === "ltr") {
    assert.ok(near(a.gapLabelToTrailing, 12), `${engine}: 12px between the label and the trailing icon (got ${a.gapLabelToTrailing})`);
    assert.ok(near(a.gapTrailingToShortcut, 12), `${engine}: 12px between the trailing icon and the shortcut (got ${a.gapTrailingToShortcut})`);
  } else {
    // Mirrored: the trailing icon sits before the label, the shortcut before it
    assert.ok(a.trailingRight !== null && a.trailingRight <= a.labelLeft + 0.6, `${engine}: in RTL the trailing icon sits before the label`);
    const shortcut = await page.evaluate(`(() => {
      const shortcut = document.querySelector('.mtrl-menu__item[data-id="a"] .mtrl-menu__item-shortcut');
      return shortcut ? shortcut.getBoundingClientRect().right : null;
    })()`) as number | null;
    assert.ok(shortcut !== null && a.trailingLeft !== null && shortcut <= a.trailingLeft + 0.6, `${engine}: in RTL the shortcut sits before the trailing icon`);
  }

  // Colours follow the item's own state colours: rest beside the leading icon,
  // the selection's own on a selected item, dimmed with the disabled label
  const chosen = await readItem(page, "chosen");
  const locked = await readItem(page, "locked");
  assert.ok(chosen, `${engine}: item chosen exists`);
  assert.ok(locked, `${engine}: item locked exists`);
  assert.equal(a.trailingColour, a.leadingColour, `${engine}: the rest trailing icon matches the leading icon colour`);
  assert.equal(chosen.trailingColour, chosen.labelColour, `${engine}: the selected trailing icon matches the label colour`);
  assert.equal(locked.trailingColour, locked.labelColour, `${engine}: the disabled trailing icon dims with the label`);

  // The marks the item already carries stay: the selection check and the
  // submenu arrow keep their reserved band at the inline end, after the icon.
  // The vertical menu suppresses its trailing check by content, while the
  // shared width declaration still computes, so the content is what differs.
  if (expect.selectedMark) {
    assert.equal(chosen.afterContent, expect.selectedMark.content, `${engine}: the selected item keeps its own trailing mark`);
    assert.equal(chosen.afterWidth, expect.selectedMark.width, `${engine}: the selected trailing mark keeps its size`);
  } else {
    assert.equal(chosen.afterContent, "none", `${engine}: the vertical selected item paints no trailing check`);
  }
  const more = await readItem(page, "more");
  assert.ok(more, `${engine}: item more exists`);
  assert.equal(more.afterWidth, "24px", `${engine}: the submenu arrow keeps its 24px mark`);
  assert.ok(
    more.trailingRight !== null && more.itemRight - 36 >= more.trailingRight - 0.6,
    `${engine}: the submenu arrow sits after the trailing icon`,
  );

  // An item with no trailing icon keeps the pixels it had: no slot, and no
  // unconditional margin moved onto the shortcut
  const plain = await readItem(page, "plain");
  assert.ok(plain, `${engine}: item plain exists`);
  assert.equal(plain.slotCount, 0, `${engine}: an item with no trailing icon renders no slot`);
  assert.equal(plain.shortcutMarginLeft, expect.plainShortcutMargin, `${engine}: the shortcut keeps its own margin without a trailing icon`);

  // The glyph paints with the slot's colour through currentColor (even when the
  // SVG omits an explicit fill attribute, enabled or disabled), and a glyph
  // that carries its own fill keeps it
  const fills = await page.evaluate(`(() => {
    const current = document.querySelector('.mtrl-menu__item[data-id="a"] .mtrl-menu__item-trailing-icon path');
    const plainSvg = document.querySelector('.mtrl-menu__item[data-id="plain-svg"] .mtrl-menu__item-trailing-icon path');
    const plainSlot = document.querySelector('.mtrl-menu__item[data-id="plain-svg"] .mtrl-menu__item-trailing-icon');
    const lockedPlainSvg = document.querySelector('.mtrl-menu__item[data-id="locked-plain-svg"] .mtrl-menu__item-trailing-icon path');
    const lockedPlainSlot = document.querySelector('.mtrl-menu__item[data-id="locked-plain-svg"] .mtrl-menu__item-trailing-icon');
    const rootNone = document.querySelector('.mtrl-menu__item[data-id="root-none"] .mtrl-menu__item-trailing-icon path');
    const rootTinted = document.querySelector('.mtrl-menu__item[data-id="root-tinted"] .mtrl-menu__item-trailing-icon path');
    const tinted = document.querySelector('.mtrl-menu__item[data-id="tinted"] .mtrl-menu__item-trailing-icon path');
    const slot = document.querySelector('.mtrl-menu__item[data-id="a"] .mtrl-menu__item-trailing-icon');
    return {
      currentFill: current ? getComputedStyle(current).fill : null,
      plainSvgFill: plainSvg ? getComputedStyle(plainSvg).fill : null,
      plainSlotColour: plainSlot ? getComputedStyle(plainSlot).color : null,
      lockedPlainSvgFill: lockedPlainSvg ? getComputedStyle(lockedPlainSvg).fill : null,
      lockedPlainSlotColour: lockedPlainSlot ? getComputedStyle(lockedPlainSlot).color : null,
      rootNoneFill: rootNone ? getComputedStyle(rootNone).fill : null,
      rootTintedFill: rootTinted ? getComputedStyle(rootTinted).fill : null,
      tintedFill: tinted ? getComputedStyle(tinted).fill : null,
      slotColour: slot ? getComputedStyle(slot).color : null,
    };
  })()`) as {
    currentFill: string | null;
    plainSvgFill: string | null;
    plainSlotColour: string | null;
    lockedPlainSvgFill: string | null;
    lockedPlainSlotColour: string | null;
    rootNoneFill: string | null;
    rootTintedFill: string | null;
    tintedFill: string | null;
    slotColour: string | null;
  };
  assert.equal(fills.currentFill, fills.slotColour, `${engine}: the currentColor glyph paints with the slot's colour`);
  assert.equal(fills.plainSvgFill, fills.plainSlotColour, `${engine}: an SVG without explicit fill paints with the slot's colour`);
  assert.equal(fills.lockedPlainSvgFill, fills.lockedPlainSlotColour, `${engine}: a disabled SVG without explicit fill dims with the slot's colour`);
  assert.equal(fills.rootNoneFill, "none", `${engine}: root SVG fill='none' is preserved`);
  assert.equal(fills.rootTintedFill, "rgb(18, 52, 86)", `${engine}: root SVG explicit fill is preserved`);
  assert.equal(fills.tintedFill, "rgb(18, 52, 86)", `${engine}: a glyph's explicit fill is preserved`);

  // An item with no text keeps the icon exposed, so the svg can still name it
  const solo = await page.evaluate(`(() => {
    const span = document.querySelector('.mtrl-menu__item[data-id="solo"] .mtrl-menu__item-trailing-icon');
    return span ? span.getAttribute("aria-hidden") : "missing";
  })()`);
  assert.equal(solo, null, `${engine}: an icon-only item keeps its trailing icon exposed to the name`);

  assert.deepEqual(errors, [], `${engine}: no page errors`);
}

async function verifyVibrantHover(page: Page, engine: string): Promise<void> {
  await page.goto(`${base}/vibrant`, { waitUntil: "load" });
  await page.waitForTimeout(150);
  const rest = await readItem(page, "b");
  await page.hover('.mtrl-menu__item[data-id="b"]');
  await page.waitForTimeout(120);
  const hovered = await readItem(page, "b");
  assert.ok(rest, `${engine}: item b rest exists`);
  assert.ok(hovered, `${engine}: item b hovered exists`);
  assert.equal(rest.trailingColour, rest.leadingColour, `${engine}: the vibrant rest trailing icon matches the leading icon`);
  assert.equal(hovered.trailingColour, hovered.leadingColour, `${engine}: the vibrant hovered trailing icon matches the leading icon`);
  assert.notEqual(hovered.trailingColour, rest.trailingColour, `${engine}: the vibrant hovered trailing icon changes colour`);
}

async function verifyElement(page: Page, engine: string): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/element`, { waitUntil: "load" });
  await page.waitForTimeout(200);

  const readSlot = (): Promise<{
    exists: boolean;
    ariaHidden: string | null;
    path: string | null;
    beforeShortcut: boolean;
    plainSlots: number;
  }> => page.evaluate(`(() => {
    const menu = document.getElementById("el-menu");
    const item = menu.shadowRoot.querySelector('.mtrl-menu__item[data-id="a"]');
    const trailing = item.querySelector(".mtrl-menu__item-trailing-icon");
    const shortcut = item.querySelector(".mtrl-menu__item-shortcut");
    const plain = menu.shadowRoot.querySelector('.mtrl-menu__item[data-id="plain"]');
    return {
      exists: !!trailing,
      ariaHidden: trailing ? trailing.getAttribute("aria-hidden") : null,
      path: trailing ? (trailing.querySelector("path") ? trailing.querySelector("path").getAttribute("d") : null) : null,
      beforeShortcut: !!trailing && !!(trailing.compareDocumentPosition(shortcut) & Node.DOCUMENT_POSITION_FOLLOWING),
      plainSlots: plain.querySelectorAll(".mtrl-menu__item-trailing-icon").length,
    };
  })()`) as Promise<{
    exists: boolean;
    ariaHidden: string | null;
    path: string | null;
    beforeShortcut: boolean;
    plainSlots: number;
  }>;
  const slot = await readSlot();
  assert.equal(slot.exists, true, `${engine}: the element item renders the trailing icon`);
  assert.equal(slot.ariaHidden, "true", `${engine}: the element trailing icon is decorative`);
  assert.equal(slot.path, "M4 4h16v16H4z", `${engine}: the element trailing icon holds the glyph`);
  assert.equal(slot.beforeShortcut, true, `${engine}: the element trailing icon precedes the shortcut`);
  assert.equal(slot.plainSlots, 0, `${engine}: an element item without the attribute renders no slot`);

  // The attribute updates the slot in place, and removing it removes the slot
  await page.evaluate(`document.querySelector("#el-menu m-menu-item").setAttribute("trailing-icon", ${JSON.stringify(OTHER_TAG)})`);
  await page.waitForTimeout(120);
  const updated = await readSlot();
  assert.equal(updated.path, "M12 2l10 10-10 10L2 12z", `${engine}: changing the attribute swaps the glyph`);
  await page.evaluate(`document.querySelector("#el-menu m-menu-item").removeAttribute("trailing-icon")`);
  await page.waitForTimeout(120);
  const removed = await readSlot();
  assert.equal(removed.exists, false, `${engine}: removing the attribute removes the slot`);

  assert.deepEqual(errors, [], `${engine}: no element page errors`);
}

async function verifyPage(page: Page, engine: string): Promise<void> {
  // The vertical menu keeps its own selected marks (no trailing check), the
  // baseline one the 18dp check in the end padding
  await verifyFactory(page, engine, "/standard", { glyph: 20, dir: "ltr", selectedMark: null, plainShortcutMargin: "12px" });
  await verifyFactory(page, engine, "/baseline", { glyph: 24, dir: "ltr", selectedMark: { content: '""', width: "18px" }, plainShortcutMargin: "12px" });
  await verifyFactory(page, engine, "/rtl", { glyph: 20, dir: "rtl", selectedMark: null, plainShortcutMargin: "12px" });
  await verifyVibrantHover(page, engine);
  await verifyElement(page, engine);
  console.log(`${engine}: menu trailing icon slot passed`);
}

try {
  const failures: unknown[] = [];
  const chromium = await launchChromium();
  try {
    const page = await chromium.newPage();
    await verifyPage(page, "chromium");
  } catch (error) {
    failures.push(error);
  } finally {
    await chromium.close();
  }
  const wk = await webkit.launch({ headless: true });
  try {
    const page = await wk.newPage();
    await verifyPage(page, "webkit");
  } catch (error) {
    failures.push(error);
  } finally {
    await wk.close();
  }
  if (failures.length) {
    for (const err of failures) console.error(err);
    process.exit(1);
  }
  console.log("Menu trailing icon check passed.");
} finally {
  server.stop();
}
