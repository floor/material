// browser-checks/forced-colors-fab-states.pw.ts
//
// #2359: verifies FAB and extended FAB keep distinct rest, hover, focus, and
// press states in forced-colors mode across Chromium, Firefox, and WebKit
// (following the #1469 pattern: 1px CanvasText rest outline, 2px Highlight
// inset ::before border on fine-pointer hover, 3px Highlight inset ::before
// border on press, outer focus ring preserved, no sticky hover on touch, and
// no state edges on disabled controls).
import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
import { settle } from "../scripts/browser-settle";
import { engines, test, type Browser, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

const dist = resolve(process.env.FORCED_COLORS_DIST ?? resolve(import.meta.dir, "../dist"));
let server: ReturnType<typeof Bun.serve> | undefined;

test.beforeAll(async () => {
  assert(await Bun.file(resolve(dist, "styles.css")).exists(), "run bun run build first");
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/") {
        return new Response(`<!doctype html><html data-theme="baseline"><meta charset="utf-8">
          <link rel="stylesheet" href="/dist/styles.css">
          <style>
            body { margin: 24px; background: Canvas; }
            main { display: flex; flex-direction: column; gap: 24px; align-items: flex-start; }
            .row { display: flex; flex-wrap: wrap; gap: 20px; align-items: center; }
            #palette { color: CanvasText; background: Canvas; border-color: Highlight; forced-color-adjust: none; }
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
});

test.afterAll(() => {
  server?.stop(true);
});

async function mountControls(page: Page) {
  await page.goto(server!.url.href);
  await page.evaluate(async () => {
    const entry = "/dist/index.js";
    const mtrl = await import(entry) as typeof import("../src/index");
    const stage = document.querySelector("main")!;
    const icon = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2"/></svg>';

    const row1 = document.createElement("div");
    row1.className = "row";
    const fab = mtrl.createFab({ icon, ariaLabel: "Add" });
    fab.element.id = "fab-default";
    const fabLowered = mtrl.createFab({ icon, ariaLabel: "Lowered", lowered: true });
    fabLowered.element.id = "fab-lowered";
    const fabDisabled = mtrl.createFab({ icon, ariaLabel: "Disabled", disabled: true });
    fabDisabled.element.id = "fab-disabled";
    const fabAriaDisabled = mtrl.createFab({ icon, ariaLabel: "AriaDisabled" });
    fabAriaDisabled.element.id = "fab-aria-disabled";
    fabAriaDisabled.element.setAttribute("aria-disabled", "true");
    row1.append(fab.element, fabLowered.element, fabDisabled.element, fabAriaDisabled.element);

    const row2 = document.createElement("div");
    row2.className = "row";
    const ext = mtrl.createExtendedFab({ icon, text: "Compose" });
    ext.element.id = "ext-default";
    const extLowered = mtrl.createExtendedFab({ icon, text: "Lowered", lowered: true });
    extLowered.element.id = "ext-lowered";
    const extDisabled = mtrl.createExtendedFab({ icon, text: "Disabled", disabled: true });
    extDisabled.element.id = "ext-disabled";
    const extAriaDisabled = mtrl.createExtendedFab({ icon, text: "AriaDisabled" });
    extAriaDisabled.element.id = "ext-aria-disabled";
    extAriaDisabled.element.setAttribute("aria-disabled", "true");
    row2.append(ext.element, extLowered.element, extDisabled.element, extAriaDisabled.element);

    stage.append(row1, row2);
  });
  assert(await page.evaluate(() => matchMedia("(forced-colors: active)").matches), "forced colours active");
  await settle(page);
}

async function pseudoBorder(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const s = getComputedStyle(el, "::before");
    return {
      content: s.content,
      width: s.borderTopWidth,
      style: s.borderTopStyle,
      color: s.borderTopColor,
      opacity: s.opacity,
      transition: s.transitionProperty,
    };
  });
}

async function elementOutline(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const s = getComputedStyle(el);
    return { width: s.outlineWidth, style: s.outlineStyle, offset: s.outlineOffset, color: s.outlineColor };
  });
}

async function openContext(browser: Browser, mobile: boolean) {
  return browser.newContext({
    forcedColors: "active",
    colorScheme: "light",
    reducedMotion: "reduce",
    viewport: mobile ? { width: 390, height: 844 } : { width: 960, height: 640 },
    hasTouch: mobile,
    ...(mobile ? { isMobile: true } : {}),
  });
}

test("FAB and extended FAB keep distinct rest, hover, focus, and press in forced colours (pointer, keyboard, touch)", async ({ browser, browserName }) => {
  const failures: string[] = [];
  const check = (ok: boolean, msg: string) => { if (!ok) failures.push(msg); };
  const tabKey = browserName === "webkit" ? "Alt+Tab" : "Tab";

  // 1. Fine pointer: rest, hover (2px Highlight), press (3px Highlight), focus, Space press, disabled
  const desktop = await openContext(browser, false);
  try {
    const page = await desktop.newPage();
    await mountControls(page);
    const palette = await page.locator("#palette").evaluate((el) => {
      const s = getComputedStyle(el);
      return { text: s.color, highlight: s.borderTopColor };
    });

    for (const sel of ["#fab-default", "#fab-lowered", "#ext-default", "#ext-lowered"]) {
      // Rest
      const restOutline = await elementOutline(page, sel);
      const restBefore = await pseudoBorder(page, sel);
      check(restOutline.width === "1px" && restOutline.style === "solid", `${sel} rest outline: ${JSON.stringify(restOutline)}`);
      check(restBefore.width === "0px" || restBefore.opacity === "0", `${sel} rest ::before should be hidden: ${JSON.stringify(restBefore)}`);

      // Hover (fine pointer)
      const box = await page.locator(sel).boundingBox();
      assert(box, `missing box for ${sel}`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await settle(page);
      const hoverBefore = await pseudoBorder(page, sel);
      check(
        hoverBefore.width === "2px" && hoverBefore.style === "solid" && hoverBefore.opacity === "1" && hoverBefore.color === palette.highlight,
        `${sel} hover ::before expected 2px solid Highlight opacity 1, got ${JSON.stringify(hoverBefore)} (highlight=${palette.highlight})`,
      );

      // Pointer press
      await page.mouse.down();
      await settle(page);
      const pressBefore = await pseudoBorder(page, sel);
      check(
        pressBefore.width === "3px" && pressBefore.style === "solid" && pressBefore.opacity === "1" && pressBefore.color === palette.highlight,
        `${sel} pointer press ::before expected 3px solid Highlight opacity 1, got ${JSON.stringify(pressBefore)}`,
      );
      await page.mouse.up();
      await page.mouse.move(2, 2);
      await settle(page);

      // Keyboard focus + Space press
      await page.locator("#before").focus();
      await page.keyboard.press(tabKey);
      await page.locator(sel).focus();
      await settle(page);
      const focusOutline = await elementOutline(page, sel);
      check(
        focusOutline.width === "3px" && focusOutline.style === "solid" && focusOutline.offset === "2px",
        `${sel} focus outline expected 3px solid offset 2px, got ${JSON.stringify(focusOutline)}`,
      );

      await page.keyboard.down("Space");
      await settle(page);
      const spaceOutline = await elementOutline(page, sel);
      check(
        spaceOutline.width === "3px" && spaceOutline.style === "solid",
        `${sel} focus ring lost during Space press: ${JSON.stringify(spaceOutline)}`,
      );
      if (browserName !== "firefox") {
        // Playwright Firefox keyboard.down("Space") does not set native :active on <button>.
        const spaceBefore = await pseudoBorder(page, sel);
        check(
          spaceBefore.width === "3px" && spaceBefore.style === "solid" && spaceBefore.opacity === "1" && spaceBefore.color === palette.highlight,
          `${sel} Space press ::before expected 3px solid Highlight opacity 1, got ${JSON.stringify(spaceBefore)}`,
        );
      }
      await page.keyboard.up("Space");
      await page.locator("#before").focus();
      await settle(page);
    }

    // Disabled controls: no rest edge, no hover, no press
    for (const sel of ["#fab-disabled", "#fab-aria-disabled", "#ext-disabled", "#ext-aria-disabled"]) {
      const box = await page.locator(sel).boundingBox();
      assert(box, `missing box for ${sel}`);
      const outline = await elementOutline(page, sel);
      check(outline.style === "none" || outline.width === "0px", `${sel} disabled must have no rest outline: ${JSON.stringify(outline)}`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await settle(page);
      const hoverBefore = await pseudoBorder(page, sel);
      check(hoverBefore.width === "0px" || hoverBefore.opacity === "0", `${sel} disabled must have no hover border: ${JSON.stringify(hoverBefore)}`);
    }
  } finally {
    await desktop.close();
  }

  // 2. Coarse pointer / touch (Chromium & WebKit; Firefox does not support isMobile)
  if (browserName !== "firefox") {
    const mobile = await openContext(browser, true);
    try {
      const page = await mobile.newPage();
      await mountControls(page);
      const fineHover = await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches);
      check(!fineHover, `mobile viewport should not match (hover: hover) and (pointer: fine)`);

      for (const sel of ["#fab-default", "#ext-default"]) {
        const box = await page.locator(sel).boundingBox();
        assert(box, `missing mobile box for ${sel}`);
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        await settle(page, {
          until: () => page.locator(sel).evaluate((el) => !el.matches(":active")),
        });
        const afterTap = await pseudoBorder(page, sel);
        check(
          afterTap.width === "0px" || afterTap.opacity === "0",
          `${sel} touch tap left sticky hover border behind: ${JSON.stringify(afterTap)}`,
        );
      }
    } finally {
      await mobile.close();
    }
  }

  assert.equal(failures.length, 0, `[${browserName}] ${failures.length} failure(s):\n${failures.join("\n")}`);
});
