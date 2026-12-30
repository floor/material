// browser-checks/forced-colors-card-states.pw.ts
//
// #2359: verifies interactive cards (elevated, filled, outlined, link,
// disabled) keep distinct rest, hover, focus, and press states in
// forced-colors mode across Chromium, Firefox, and WebKit (following the
// #1469 pattern).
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
            main { display: flex; flex-direction: column; gap: 20px; align-items: flex-start; }
            .row { display: flex; flex-wrap: wrap; gap: 20px; align-items: stretch; }
            .mtrl-card { width: 180px; min-height: 72px; }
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

    const row1 = document.createElement("div");
    row1.className = "row";
    const elevated = mtrl.createCard({ variant: "elevated", clickable: true, content: { text: "Elevated" } });
    elevated.element.id = "card-elevated";
    const filled = mtrl.createCard({ variant: "filled", clickable: true, content: { text: "Filled" } });
    filled.element.id = "card-filled";
    const outlined = mtrl.createCard({ variant: "outlined", clickable: true, content: { text: "Outlined" } });
    outlined.element.id = "card-outlined";
    const linkCard = mtrl.createCard({ variant: "elevated", href: "#card-target", content: { text: "Link card" } });
    linkCard.element.id = "card-link";
    row1.append(elevated.element, filled.element, outlined.element, linkCard.element);

    const row2 = document.createElement("div");
    row2.className = "row";
    const disabled = mtrl.createCard({ variant: "filled", clickable: true, content: { text: "Disabled" } });
    disabled.element.id = "card-disabled";
    disabled.element.classList.add("mtrl-card--state-disabled");
    disabled.element.setAttribute("aria-disabled", "true");
    row2.append(disabled.element);

    stage.append(row1, row2);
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

async function afterEdge(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const s = getComputedStyle(el, "::after");
    return { width: s.borderTopWidth, style: s.borderTopStyle };
  });
}

async function elementOutline(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const s = getComputedStyle(el);
    return { width: s.outlineWidth, style: s.outlineStyle, offset: s.outlineOffset };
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

test("interactive card keeps distinct rest, hover, focus, and press in forced colours (pointer, keyboard, touch)", async ({ browser, browserName }) => {
  const failures: string[] = [];
  const check = (ok: boolean, msg: string) => { if (!ok) failures.push(msg); };
  const tabKey = browserName === "webkit" ? "Alt+Tab" : "Tab";

  const desktop = await openContext(browser, false);
  try {
    const page = await desktop.newPage();
    await mountControls(page);
    const palette = await page.locator("#palette").evaluate((el) => {
      const s = getComputedStyle(el);
      return { highlight: s.borderTopColor };
    });

    for (const sel of ["#card-elevated", "#card-filled", "#card-outlined", "#card-link"]) {
      if (sel === "#card-elevated" || sel === "#card-filled" || sel === "#card-link") {
        const edge = await afterEdge(page, sel);
        check(edge.width === "1px" && edge.style === "solid", `${sel} rest ::after edge: ${JSON.stringify(edge)}`);
      }
      const restBefore = await beforeLayer(page, sel);
      check(restBefore.width === "0px" || restBefore.opacity === "0", `${sel} rest ::before hidden: ${JSON.stringify(restBefore)}`);

      const box = await page.locator(sel).boundingBox();
      assert(box, `missing box for ${sel}`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await settle(page);
      const hoverBefore = await beforeLayer(page, sel);
      check(
        hoverBefore.width === "2px" && hoverBefore.style === "solid" && hoverBefore.opacity === "1" && hoverBefore.color === palette.highlight,
        `${sel} hover ::before expected 2px solid Highlight opacity 1, got ${JSON.stringify(hoverBefore)} (highlight=${palette.highlight})`,
      );

      await page.mouse.down();
      await settle(page);
      const pressBefore = await beforeLayer(page, sel);
      check(
        pressBefore.width === "3px" && pressBefore.style === "solid" && pressBefore.opacity === "1" && pressBefore.color === palette.highlight,
        `${sel} pointer press ::before expected 3px solid Highlight opacity 1, got ${JSON.stringify(pressBefore)}`,
      );
      await page.mouse.up();
      await page.mouse.move(2, 2);
      await settle(page);

      const focusTarget = sel === "#card-link" ? `${sel} > .mtrl-card__link` : sel;
      await page.locator("#before").focus();
      await page.keyboard.press(tabKey);
      await page.locator(focusTarget).focus();
      await settle(page);
      const focusOutline = await elementOutline(page, focusTarget);
      const expectedOffset = sel === "#card-link" ? "-3px" : "2px";
      check(
        focusOutline.width === "3px" && focusOutline.style === "solid" && focusOutline.offset === expectedOffset,
        `${sel} focus outline expected 3px solid offset ${expectedOffset}, got ${JSON.stringify(focusOutline)}`,
      );
      if (sel !== "#card-link") {
        await page.keyboard.down("Space");
        await settle(page);
        const spaceOutline = await elementOutline(page, sel);
        check(
          spaceOutline.width === "3px" && spaceOutline.style === "solid" && spaceOutline.offset === "2px",
          `${sel} focus ring lost during held Space: ${JSON.stringify(spaceOutline)}`,
        );
        const spaceBefore = await beforeLayer(page, sel);
        check(
          spaceBefore.width === "3px" && spaceBefore.style === "solid" && spaceBefore.opacity === "1" && spaceBefore.color === palette.highlight,
          `${sel} held Space press ::before expected 3px solid Highlight opacity 1, got ${JSON.stringify(spaceBefore)}`,
        );
        await page.keyboard.up("Space");
        await settle(page);
        const afterSpace = await beforeLayer(page, sel);
        check(
          afterSpace.width === "0px" || afterSpace.opacity === "0",
          `${sel} Space release left pressed border behind: ${JSON.stringify(afterSpace)}`,
        );
      }
      await page.locator("#before").focus();
      await settle(page);
    }

    const disBox = await page.locator("#card-disabled").boundingBox();
    assert(disBox, "missing box for #card-disabled");
    await page.mouse.move(disBox.x + disBox.width / 2, disBox.y + disBox.height / 2);
    await settle(page);
    const disHover = await beforeLayer(page, "#card-disabled");
    check(disHover.width === "0px" || disHover.opacity === "0", `#card-disabled must have no hover border: ${JSON.stringify(disHover)}`);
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

      for (const sel of ["#card-elevated", "#card-filled"]) {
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
