// browser-checks/forced-colors-segmented-button-states.pw.ts
//
// #2359: verifies segmented button segments (unselected, selected text,
// selected icon-only, disabled) keep distinct rest, selected, hover, focus,
// and press states in forced-colors mode across Chromium, Firefox, and WebKit
// (following the #1469 pattern).
import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
import { compileString, Logger } from "sass";
import { settle } from "../scripts/browser-settle";
import { engines, test, type Browser, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

const dist = resolve(process.env.FORCED_COLORS_DIST ?? resolve(import.meta.dir, "../dist"));
let server: ReturnType<typeof Bun.serve> | undefined;
let segmentedCss = "";

test.beforeAll(async () => {
  assert(await Bun.file(resolve(dist, "styles.css")).exists(), "run bun run build first");
  segmentedCss = compileString('@use "components/segmented-button";', {
    loadPaths: [resolve(import.meta.dir, "../src/styles")],
    style: "compressed",
    logger: Logger.silent,
  }).css;
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/") {
        return new Response(`<!doctype html><html data-theme="baseline"><meta charset="utf-8">
          <link rel="stylesheet" href="/dist/styles.css">
          <style>${segmentedCss}</style>
          <style>
            body { margin: 24px; background: Canvas; }
            main { display: flex; flex-direction: column; gap: 24px; align-items: flex-start; }
            #palette { color: HighlightText; background: Highlight; border-color: CanvasText; outline-color: GrayText; forced-color-adjust: none; }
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
    const entry = "/dist/components/segmented-button/index.js";
    const mod = await import(entry) as typeof import("../src/components/segmented-button/index");
    const stage = document.querySelector("main")!;
    const star = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 2l3 7h7l-5.5 4.5L18.5 21 12 17l-6.5 4 2-7.5L2 9h7z" fill="currentColor"/></svg>';
    const heart = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 21s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z" fill="currentColor"/></svg>';

    const textGroup = mod.createSegmentedButton({
      segments: [
        { value: "day", text: "Day", selected: true },
        { value: "week", text: "Week" },
        { value: "month", text: "Month", disabled: true },
      ],
    });
    textGroup.element.id = "seg-text";
    textGroup.element.querySelector('button[value="day"]')!.id = "seg-selected";
    textGroup.element.querySelector('button[value="week"]')!.id = "seg-unselected";
    textGroup.element.querySelector('button[value="month"]')!.id = "seg-disabled";

    const iconGroup = mod.createSegmentedButton({
      segments: [
        { value: "star", icon: star, ariaLabel: "Star", selected: true },
        { value: "heart", icon: heart, ariaLabel: "Heart" },
      ],
    });
    iconGroup.element.id = "seg-icon";
    iconGroup.element.querySelector('button[value="star"]')!.id = "seg-icon-selected";
    iconGroup.element.querySelector('button[value="heart"]')!.id = "seg-icon-unselected";

    stage.append(textGroup.element, iconGroup.element);
  });
  assert(await page.evaluate(() => matchMedia("(forced-colors: active)").matches), "forced colours active");
  await settle(page);
}

async function afterLayer(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const s = getComputedStyle(el, "::after");
    return {
      width: s.borderTopWidth,
      style: s.borderTopStyle,
      color: s.borderTopColor,
      opacity: s.opacity,
    };
  });
}

async function beforeContainer(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const b = getComputedStyle(el, "::before");
    const e = getComputedStyle(el);
    return {
      bg: b.backgroundColor,
      borderWidth: b.borderTopWidth,
      borderColor: b.borderTopColor,
      color: e.color,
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

test("segmented button keeps distinct selected, hover, focus, and press in forced colours (pointer, keyboard, touch)", async ({ browser, browserName }) => {
  const failures: string[] = [];
  const check = (ok: boolean, msg: string) => { if (!ok) failures.push(msg); };
  const tabKey = browserName === "webkit" ? "Alt+Tab" : "Tab";

  const desktop = await openContext(browser, false);
  try {
    const page = await desktop.newPage();
    await mountControls(page);
    const palette = await page.locator("#palette").evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        highlight: s.backgroundColor,
        highlightText: s.color,
        canvasText: s.borderTopColor,
        grayText: s.outlineColor,
      };
    });

    // Selected segments (both text and icon-only) stay recognisable via Highlight/HighlightText.
    for (const sel of ["#seg-selected", "#seg-icon-selected"]) {
      const rest = await beforeContainer(page, sel);
      check(
        rest.bg === palette.highlight && rest.color === palette.highlightText,
        `${sel} selected marker expected Highlight bg / HighlightText color, got ${JSON.stringify(rest)} (palette=${JSON.stringify(palette)})`,
      );
    }

    // Unselected segments keep CanvasText outline and non-Highlight background.
    for (const sel of ["#seg-unselected", "#seg-icon-unselected"]) {
      const rest = await beforeContainer(page, sel);
      check(
        rest.bg !== palette.highlight && rest.borderWidth === "1px" && rest.borderColor === palette.canvasText,
        `${sel} unselected rest expected 1px CanvasText outline & non-Highlight bg, got ${JSON.stringify(rest)} (palette=${JSON.stringify(palette)})`,
      );
    }

    // Hover, pointer press, keyboard focus, and Space press on unselected & selected segments.
    const targets = [
      { sel: "#seg-unselected", ringColor: palette.highlight, label: "Highlight" },
      { sel: "#seg-selected", ringColor: palette.highlightText, label: "HighlightText" },
      { sel: "#seg-icon-unselected", ringColor: palette.highlight, label: "Highlight" },
      { sel: "#seg-icon-selected", ringColor: palette.highlightText, label: "HighlightText" },
    ];

    for (const { sel, ringColor, label } of targets) {
      const restAfter = await afterLayer(page, sel);
      check(restAfter.width === "0px" || restAfter.opacity === "0", `${sel} rest ::after hidden: ${JSON.stringify(restAfter)}`);

      const box = await page.locator(sel).boundingBox();
      assert(box, `missing box for ${sel}`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await settle(page);
      const hoverAfter = await afterLayer(page, sel);
      check(
        hoverAfter.width === "2px" && hoverAfter.style === "solid" && hoverAfter.opacity === "1" && hoverAfter.color === ringColor,
        `${sel} hover ::after expected 2px solid ${label} opacity 1, got ${JSON.stringify(hoverAfter)}`,
      );

      await page.mouse.down();
      await settle(page);
      const pressAfter = await afterLayer(page, sel);
      check(
        pressAfter.width === "3px" && pressAfter.style === "solid" && pressAfter.opacity === "1" && pressAfter.color === ringColor,
        `${sel} pointer press ::after expected 3px solid ${label} opacity 1, got ${JSON.stringify(pressAfter)}`,
      );
      await page.mouse.up();
      await page.mouse.move(2, 2);
      await settle(page);

      // Re-mount clean selection state before focus/Space check so clicking didn't toggle selection.
      await mountControls(page);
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
        const spaceAfter = await afterLayer(page, sel);
        check(
          spaceAfter.width === "3px" && spaceAfter.style === "solid" && spaceAfter.opacity === "1" && spaceAfter.color === ringColor,
          `${sel} Space press ::after expected 3px solid ${label} opacity 1, got ${JSON.stringify(spaceAfter)}`,
        );
      }
      await page.keyboard.up("Space");
      await mountControls(page);
    }

    // Disabled segment: GrayText border & text, no hover border.
    const disRest = await beforeContainer(page, "#seg-disabled");
    check(
      disRest.color === palette.grayText && disRest.borderColor === palette.grayText,
      `#seg-disabled expected GrayText color and border, got ${JSON.stringify(disRest)}`,
    );
    const disBox = await page.locator("#seg-disabled").boundingBox();
    assert(disBox, "missing box for #seg-disabled");
    await page.mouse.move(disBox.x + disBox.width / 2, disBox.y + disBox.height / 2);
    await settle(page);
    const disHover = await afterLayer(page, "#seg-disabled");
    check(disHover.width === "0px" || disHover.opacity === "0", `#seg-disabled must have no hover border: ${JSON.stringify(disHover)}`);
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

      for (const sel of ["#seg-unselected", "#seg-selected"]) {
        const box = await page.locator(sel).boundingBox();
        assert(box, `missing mobile box for ${sel}`);
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        await settle(page, {
          until: () => page.locator(sel).evaluate((el) => !el.matches(":active")),
        });
        const afterTap = await afterLayer(page, sel);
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
