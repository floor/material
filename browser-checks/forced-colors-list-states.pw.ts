// browser-checks/forced-colors-list-states.pw.ts
//
// #2359: verifies list row actions, single-select listbox options, and
// selected rows without a checkbox or radio keep distinct rest, selected,
// hover, focus, and press states in forced-colors mode across Chromium,
// Firefox, and WebKit (following the #1469 pattern).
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
            main { display: flex; flex-direction: column; gap: 24px; width: 320px; }
            #palette { color: HighlightText; background: Highlight; border-color: CanvasText; outline-color: GrayText; forced-color-adjust: none; }
            #canvas-probe { color: CanvasText; background: Canvas; forced-color-adjust: none; }
          </style>
          <button id="before">Before</button><span id="palette">Palette</span><span id="canvas-probe">Canvas</span><main></main>`,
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

    const icon = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M12 2l3 7h7l-5.5 4.5L18.5 21 12 17l-6.5 4 2-7.5L2 9h7z" fill="currentColor"/></svg>';
    const checkboxEntry = "/dist/elements/checkbox.js";
    const checkboxMod = await import(checkboxEntry) as typeof import("../src/elements/checkbox");
    checkboxMod.defineCheckbox();
    const trailingControl = mtrl.createIconButton({ icon, ariaLabel: "Row action" });
    const leadingControl = document.createElement("m-checkbox");
    leadingControl.setAttribute("checked", "");
    leadingControl.setAttribute("aria-label", "Row check");
    const plainSlot = document.createElement("span");
    plainSlot.className = "slotted-plain";
    plainSlot.textContent = "12";
    const svgWrap = document.createElement("span");
    svgWrap.className = "slotted-svg";
    svgWrap.innerHTML = icon;

    const standard = mtrl.createList({
      ariaLabel: "Standard list",
      multiSelect: true,
      items: [
        { id: "sel", headline: "Selected row", selected: true, leading: { type: "icon", content: icon }, trailing: { type: "text", content: "12" } },
        { id: "sel-ctrl", headline: "Selected with controls", selected: true, leading: { type: "control", content: leadingControl }, trailing: { type: "control", content: trailingControl.element } },
        { id: "sel-plain", headline: "Selected with slotted text and svg", selected: true, leading: { type: "control", content: svgWrap }, trailing: { type: "control", content: plainSlot } },
        { id: "unsel", headline: "Unselected row" },
        { id: "dis", headline: "Disabled row", disabled: true },
      ],
    });
    standard.element.id = "list-standard";

    const listbox = mtrl.withSingleSelectListbox(mtrl.createList({
      ariaLabel: "Option list",
      items: [
        { id: "opt-sel", headline: "Selected option", selected: true },
        { id: "opt-unsel", headline: "Unselected option" },
        { id: "opt-dis", headline: "Disabled option", disabled: true },
      ],
    }));
    listbox.element.id = "list-options";

    const disabledListbox = mtrl.withSingleSelectListbox(mtrl.createList({
      ariaLabel: "Disabled selected option list",
      items: [
        { id: "opt-dis-sel", headline: "Disabled selected option", selected: true, disabled: true },
      ],
    }));
    disabledListbox.element.id = "list-options-dis";

    stage.append(standard.element, listbox.element, disabledListbox.element);
  });
  assert(await page.evaluate(() => matchMedia("(forced-colors: active)").matches), "forced colours active");
  await settle(page);
}

async function beforeLayer(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const s = getComputedStyle(el, "::before");
    return {
      width: s.borderTopWidth,
      style: s.borderTopStyle,
      color: s.borderTopColor,
      opacity: s.opacity,
    };
  });
}

async function rowColors(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const row = getComputedStyle(el);
    const headline = el.querySelector(".mtrl-list__headline");
    return {
      bg: row.backgroundColor,
      headlineColor: headline ? getComputedStyle(headline).color : row.color,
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

test("list keeps distinct selected, hover, focus, and press in forced colours (pointer, keyboard, touch)", async ({ browser, browserName }) => {
  const failures: string[] = [];
  const check = (ok: boolean, msg: string) => { if (!ok) failures.push(msg); };
  const tabKey = browserName === "webkit" ? "Alt+Tab" : "Tab";

  const desktop = await openContext(browser, false);
  try {
    const page = await desktop.newPage();
    await mountControls(page);
    const palette = await page.evaluate(() => {
      const p = getComputedStyle(document.querySelector("#palette")!);
      const c = getComputedStyle(document.querySelector("#canvas-probe")!);
      return {
        highlight: p.backgroundColor,
        highlightText: p.color,
        canvasText: c.color,
        canvas: c.backgroundColor,
        grayText: p.outlineColor,
      };
    });

    // (1) Row's own radio (.mtrl-list__radio): HighlightText ring & dot on selected row,
    // GrayText ring & dot on disabled selected row.
    const selRadio = await page.locator('#list-options [data-id="opt-sel"] > .mtrl-list__radio').evaluate((el) => ({
      ring: getComputedStyle(el).borderTopColor,
      dot: getComputedStyle(el, "::after").backgroundColor,
    }));
    check(
      selRadio.ring === palette.highlightText && selRadio.dot === palette.highlightText,
      `selected row radio expected HighlightText ring & dot, got ${JSON.stringify(selRadio)} (highlightText=${palette.highlightText})`,
    );
    const disSelRadio = await page.locator('#list-options-dis [data-id="opt-dis-sel"] > .mtrl-list__radio').evaluate((el) => ({
      ring: getComputedStyle(el).borderTopColor,
      dot: getComputedStyle(el, "::after").backgroundColor,
    }));
    check(
      disSelRadio.ring === palette.grayText && disSelRadio.dot === palette.grayText,
      `disabled selected row radio expected GrayText ring & dot, got ${JSON.stringify(disSelRadio)} (grayText=${palette.grayText})`,
    );

    // (2) Slotted controls on a selected row get Canvas bg / CanvasText color at rest,
    // hovered, and keyboard-focused (plain text, currentColor SVG, and m-checkbox),
    // while icon/text slots stay HighlightText without Canvas fill.
    const controlSlotChecks = [
      { rowSel: '#list-standard [data-id="sel-ctrl"]', slotSel: '#list-standard [data-id="sel-ctrl"] > .mtrl-list__leading', childSel: '#list-standard [data-id="sel-ctrl"] m-checkbox', label: "m-checkbox" },
      { rowSel: '#list-standard [data-id="sel-ctrl"]', slotSel: '#list-standard [data-id="sel-ctrl"] > .mtrl-list__trailing', childSel: '#list-standard [data-id="sel-ctrl"] > .mtrl-list__trailing', label: "icon-button" },
      { rowSel: '#list-standard [data-id="sel-plain"]', slotSel: '#list-standard [data-id="sel-plain"] > .mtrl-list__leading', childSel: '#list-standard [data-id="sel-plain"] .slotted-svg svg', label: "currentColor SVG" },
      { rowSel: '#list-standard [data-id="sel-plain"]', slotSel: '#list-standard [data-id="sel-plain"] > .mtrl-list__trailing', childSel: '#list-standard [data-id="sel-plain"] .slotted-plain', label: "plain text" },
    ];
    for (const { rowSel, slotSel, childSel, label } of controlSlotChecks) {
      const readSlot = () => page.evaluate(({ s, c }) => {
        const slot = getComputedStyle(document.querySelector(s)!);
        const child = getComputedStyle(document.querySelector(c)!);
        return { bg: slot.backgroundColor, color: slot.color, childColor: child.color };
      }, { s: slotSel, c: childSel });

      const restStyle = await readSlot();
      check(
        restStyle.bg === palette.canvas && restStyle.color === palette.canvasText && restStyle.childColor === palette.canvasText,
        `${label} (${slotSel}) rest expected Canvas bg / CanvasText color, got ${JSON.stringify(restStyle)} (canvas=${palette.canvas}, canvasText=${palette.canvasText})`,
      );

      const actionSel = `${rowSel} > .mtrl-list__action`;
      const rowBox = await page.locator(actionSel).boundingBox();
      assert(rowBox, `missing box for ${actionSel}`);
      await page.mouse.move(rowBox.x + rowBox.width / 2, rowBox.y + rowBox.height / 2);
      await settle(page);
      const hoverStyle = await readSlot();
      check(
        hoverStyle.bg === palette.canvas && hoverStyle.color === palette.canvasText && hoverStyle.childColor === palette.canvasText,
        `${label} (${slotSel}) hovered expected Canvas bg / CanvasText color, got ${JSON.stringify(hoverStyle)}`,
      );
      await page.mouse.move(2, 2);

      await page.locator("#before").focus();
      await page.keyboard.press(tabKey);
      await page.locator(actionSel).focus();
      await settle(page);
      const focusStyle = await readSlot();
      check(
        focusStyle.bg === palette.canvas && focusStyle.color === palette.canvasText && focusStyle.childColor === palette.canvasText,
        `${label} (${slotSel}) keyboard-focused expected Canvas bg / CanvasText color, got ${JSON.stringify(focusStyle)}`,
      );
      await page.locator("#before").focus();
      await settle(page);
    }
    for (const slotSel of [
      '#list-standard [data-id="sel"] > .mtrl-list__leading',
      '#list-standard [data-id="sel"] > .mtrl-list__trailing',
    ]) {
      const slotStyle = await page.locator(slotSel).evaluate((el) => {
        const s = getComputedStyle(el);
        return { bg: s.backgroundColor, color: s.color };
      });
      check(
        slotStyle.color === palette.highlightText && slotStyle.bg !== palette.canvas,
        `${slotSel} icon/text slot on selected row expected HighlightText color & no Canvas bg, got ${JSON.stringify(slotStyle)}`,
      );
    }

    // Selected rows without checkbox/radio keep a clear Highlight / HighlightText marker.
    for (const sel of [
      '#list-standard [data-id="sel"]',
      '#list-options [data-id="opt-sel"]',
    ]) {
      const colors = await rowColors(page, sel);
      check(
        colors.bg === palette.highlight && colors.headlineColor === palette.highlightText,
        `${sel} selected row expected Highlight bg / HighlightText headline, got ${JSON.stringify(colors)} (palette=${JSON.stringify(palette)})`,
      );
    }

    // Unselected rows do not paint Highlight background.
    for (const sel of [
      '#list-standard [data-id="unsel"]',
      '#list-options [data-id="opt-unsel"]',
    ]) {
      const colors = await rowColors(page, sel);
      check(
        colors.bg !== palette.highlight,
        `${sel} unselected row should not have Highlight bg: ${JSON.stringify(colors)}`,
      );
    }

    const targets = [
      { sel: '#list-standard [data-id="unsel"] > .mtrl-list__action', ringColor: palette.highlight, label: "Highlight", isButton: true },
      { sel: '#list-standard [data-id="sel"] > .mtrl-list__action', ringColor: palette.highlightText, label: "HighlightText", isButton: true },
      { sel: '#list-options [data-id="opt-unsel"]', ringColor: palette.highlight, label: "Highlight", isButton: false },
      { sel: '#list-options [data-id="opt-sel"]', ringColor: palette.highlightText, label: "HighlightText", isButton: false },
    ];

    for (const { sel, ringColor, label, isButton } of targets) {
      const restBefore = await beforeLayer(page, sel);
      check(restBefore.width === "0px" || restBefore.opacity === "0", `${sel} rest ::before hidden: ${JSON.stringify(restBefore)}`);

      const box = await page.locator(sel).boundingBox();
      assert(box, `missing box for ${sel}`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await settle(page);
      const hoverBefore = await beforeLayer(page, sel);
      check(
        hoverBefore.width === "2px" && hoverBefore.style === "solid" && hoverBefore.opacity === "1" && hoverBefore.color === ringColor,
        `${sel} hover ::before expected 2px solid ${label} opacity 1, got ${JSON.stringify(hoverBefore)}`,
      );

      await page.mouse.down();
      await settle(page);
      const pressBefore = await beforeLayer(page, sel);
      check(
        pressBefore.width === "3px" && pressBefore.style === "solid" && pressBefore.opacity === "1" && pressBefore.color === ringColor,
        `${sel} pointer press ::before expected 3px solid ${label} opacity 1, got ${JSON.stringify(pressBefore)}`,
      );
      await page.mouse.up();
      await page.mouse.move(2, 2);
      await settle(page);

      await mountControls(page);
      await page.locator("#before").focus();
      await page.keyboard.press(tabKey);
      await page.locator(sel).focus();
      await settle(page);
      const focusOutline = await elementOutline(page, sel);
      check(
        focusOutline.width === "3px" && focusOutline.style === "solid" && focusOutline.offset === "-3px",
        `${sel} focus outline expected 3px solid offset -3px, got ${JSON.stringify(focusOutline)}`,
      );
      if (label === "HighlightText") {
        check(
          focusOutline.color === palette.highlightText,
          `${sel} focus outline on selected row expected HighlightText, got ${JSON.stringify(focusOutline)} (highlightText=${palette.highlightText})`,
        );
      }

      if (isButton) {
        await page.keyboard.down("Space");
        await settle(page);
        const spaceOutline = await elementOutline(page, sel);
        check(
          spaceOutline.width === "3px" && spaceOutline.style === "solid",
          `${sel} focus ring lost during Space press: ${JSON.stringify(spaceOutline)}`,
        );
        if (browserName !== "firefox") {
          const spaceBefore = await beforeLayer(page, sel);
          check(
            spaceBefore.width === "3px" && spaceBefore.style === "solid" && spaceBefore.opacity === "1" && spaceBefore.color === ringColor,
            `${sel} Space press ::before expected 3px solid ${label} opacity 1, got ${JSON.stringify(spaceBefore)}`,
          );
        }
        await page.keyboard.up("Space");
      }
      await mountControls(page);
    }

    // (3) Focus ring after arrow navigation in a single-select listbox:
    // ArrowDown moves focus to the unselected option, ArrowUp returns focus to the
    // selected option (HighlightText ring), and ArrowDown + Space selects the next
    // option (also HighlightText ring).
    await page.locator("#before").focus();
    await page.keyboard.press(tabKey);
    await page.locator('#list-options [data-id="opt-sel"]').focus();
    await settle(page);
    await page.keyboard.press("ArrowDown");
    await settle(page);
    await page.keyboard.press("ArrowUp");
    await settle(page);
    const arrowBackOutline = await elementOutline(page, '#list-options [data-id="opt-sel"]');
    check(
      arrowBackOutline.width === "3px" && arrowBackOutline.style === "solid" && arrowBackOutline.offset === "-3px" && arrowBackOutline.color === palette.highlightText,
      `selected listbox option after ArrowDown+ArrowUp expected 3px solid -3px HighlightText focus ring, got ${JSON.stringify(arrowBackOutline)} (highlightText=${palette.highlightText})`,
    );
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Space");
    await settle(page);
    const arrowSelectOutline = await elementOutline(page, '#list-options [data-id="opt-unsel"]');
    check(
      arrowSelectOutline.width === "3px" && arrowSelectOutline.style === "solid" && arrowSelectOutline.offset === "-3px" && arrowSelectOutline.color === palette.highlightText,
      `newly selected listbox option after ArrowDown+Space expected 3px solid -3px HighlightText focus ring, got ${JSON.stringify(arrowSelectOutline)} (highlightText=${palette.highlightText})`,
    );

    // Disabled rows must not paint hover borders.
    for (const sel of [
      '#list-standard [data-id="dis"] > .mtrl-list__action',
      '#list-options [data-id="opt-dis"]',
    ]) {
      const box = await page.locator(sel).boundingBox();
      assert(box, `missing box for ${sel}`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await settle(page);
      const disHover = await beforeLayer(page, sel);
      check(disHover.width === "0px" || disHover.opacity === "0", `${sel} disabled must have no hover border: ${JSON.stringify(disHover)}`);
    }
  } finally {
    await desktop.close();
  }

  if (browserName !== "firefox") {
    const mobile = await openContext(browser, true);
    try {
      const page = await mobile.newPage();
      await mountControls(page);
      const fineHover = await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches);
      check(!fineHover, "mobile viewport should not match (hover: hover) and (pointer: fine)");

      for (const sel of [
        '#list-standard [data-id="unsel"] > .mtrl-list__action',
        '#list-options [data-id="opt-unsel"]',
      ]) {
        const box = await page.locator(sel).boundingBox();
        assert(box, `missing mobile box for ${sel}`);
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        await settle(page, {
          until: () => page.locator(sel).evaluate((el) => !el.matches(":active")),
        });
        const afterTap = await beforeLayer(page, sel);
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
