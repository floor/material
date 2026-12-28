// browser-checks/forced-colors-filled-states.pw.ts
//
// #1469: verifies filled buttons (filled, tonal, elevated), chips (selected &
// unselected), and filled + baseline text fields in forced-colors mode across:
// - fine pointer: rest, hover (2px Highlight inset border), press (3px Highlight
//   inset border) each visible and distinct without touching focus outline;
// - coarse-pointer mobile viewport (`isMobile: true, hasTouch: true`) in
//   Chromium and WebKit (Firefox does not support `isMobile`): proves
//   `!(hover: hover && pointer: fine)`, that hover stays off after release,
//   and that the 3px press border shows. A real touch tap (`touchStart`/
//   `touchEnd` via CDP) is covered in Chromium only, where the 3px press is
//   read in event listeners during tap activation (`mousedown`/`mouseup`/
//   `click`) — not as a painted frame while the finger is held — alongside a
//   check after the ripple has faded that `::before` has no opacity transition
//   and zero sticky hover border after `:active` clears. WebKit runs a mouse
//   press in a mobile viewport, so real touch press is not covered in WebKit
//   or Firefox;
// - keyboard: Tab focus ring stays visible and distinct in all three engines;
//   holding Space on button and standalone chips shows native `:active` 3px
//   press alongside the outer focus ring in Chromium and WebKit. Playwright
//   Firefox `keyboard.down("Space")` does not set native `:active` on
//   `<button>`, so Firefox verifies focus-ring survival on Space for button
//   and both chips, checks simultaneous 3px focus ring + 3px press on button
//   via `.mtrl-button--active`, and skips the Space press check on both chips
//   (logged explicitly; covered in Chromium and WebKit);
// - focused + hovered filled & baseline text fields: CanvasText bottom focus
//   underline stays fully visible on top of the hover inset border;
// - disabled controls (button, chip, text field) show no rest edge, hover, or press;
//   selected chips keep their 1px CanvasText rest edge.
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
            .row { display: flex; flex-wrap: wrap; gap: 16px; align-items: center; }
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
    const mtrl = await import("/dist/index.js") as typeof import("../src/index");
    const stage = document.querySelector("main")!;

    const row1 = document.createElement("div");
    row1.className = "row";
    const btnFilled = mtrl.createButton({ variant: "filled", text: "Save" });
    btnFilled.element.id = "btn-filled";
    const btnTonal = mtrl.createButton({ variant: "tonal", text: "Tonal" });
    btnTonal.element.id = "btn-tonal";
    const btnElevated = mtrl.createButton({ variant: "elevated", text: "Elevated" });
    btnElevated.element.id = "btn-elevated";
    const btnDisabled = mtrl.createButton({ variant: "filled", text: "Disabled", disabled: true });
    btnDisabled.element.id = "btn-disabled";
    const btnAriaDisabled = mtrl.createButton({ variant: "filled", text: "AriaDisabled" });
    btnAriaDisabled.element.id = "btn-aria-disabled";
    btnAriaDisabled.element.setAttribute("aria-disabled", "true");
    row1.append(btnFilled.element, btnTonal.element, btnElevated.element, btnDisabled.element, btnAriaDisabled.element);

    const row2 = document.createElement("div");
    row2.className = "row";
    const chipSelected = mtrl.createFilterChip({ text: "Selected", selected: true });
    chipSelected.element.id = "chip-selected";
    const chipUnselected = mtrl.createFilterChip({ text: "Unselected", selected: false });
    chipUnselected.element.id = "chip-unselected";
    const chipDisabled = mtrl.createFilterChip({ text: "Disabled", selected: true, disabled: true });
    chipDisabled.element.id = "chip-disabled";
    row2.append(chipSelected.element, chipUnselected.element, chipDisabled.element);

    const row3 = document.createElement("div");
    row3.className = "row";
    const tfFilled = mtrl.createTextField({ variant: "filled", label: "Name" });
    tfFilled.element.id = "tf-filled";
    const tfBaseline = mtrl.createTextField({ variant: "baseline", label: "Baseline" });
    tfBaseline.element.id = "tf-baseline";
    const tfDisabled = mtrl.createTextField({ variant: "filled", label: "Disabled", disabled: true });
    tfDisabled.element.id = "tf-disabled";
    row3.append(tfFilled.element, tfBaseline.element, tfDisabled.element);

    stage.append(row1, row2, row3);
  });
  assert(await page.evaluate(() => matchMedia("(forced-colors: active)").matches), "forced colours active");
  await settle(page);
}

async function sampleBox(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  assert(box, `missing ${selector}`);
  const clip = {
    x: Math.max(0, Math.floor(box.x - 6)),
    y: Math.max(0, Math.floor(box.y - 6)),
    width: Math.ceil(box.width + 12),
    height: Math.ceil(box.height + 12),
  };
  return (await page.screenshot({ clip, animations: "disabled" })).toString("base64");
}

async function pseudoBorder(page: Page, selector: string, pseudo: "::before" | "::after") {
  return page.locator(selector).evaluate((el, p) => {
    const s = getComputedStyle(el, p);
    return { width: s.borderTopWidth, style: s.borderTopStyle, color: s.borderTopColor, opacity: s.opacity, zIndex: s.zIndex };
  }, pseudo);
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

test("filled button, chip, and text-field keep distinct hover, focus, and press in forced colours (pointer, keyboard, touch)", async ({ browser, browserName }) => {
  const failures: string[] = [];
  const check = (ok: boolean, msg: string) => { if (!ok) failures.push(msg); };
  const tabKey = browserName === "webkit" ? "Alt+Tab" : "Tab";

  // 1. Fine pointer + keyboard context
  const desktopCtx = await openContext(browser, false);
  try {
    const page = await desktopCtx.newPage();
    await mountControls(page);

    const colors = await page.evaluate(() => {
      const p = document.getElementById("palette")!;
      const s = getComputedStyle(p);
      return { ink: s.color, highlight: s.borderTopColor };
    });

    // --- Filled / tonal / elevated buttons: rest, pointer hover + press ---
    for (const id of ["#btn-filled", "#btn-tonal", "#btn-elevated"]) {
      const rest = await sampleBox(page, id);
      const restOutline = await elementOutline(page, id);
      check(restOutline.width === "1px" && restOutline.style === "solid" && restOutline.offset === "-1px", `${browserName} ${id}: rest edge changed (${JSON.stringify(restOutline)})`);

      await page.locator(id).hover();
      await settle(page);
      const hover = await sampleBox(page, id);
      const hoverBorder = await pseudoBorder(page, id, "::before");
      check(hover !== rest, `${browserName} ${id}: hover matches rest`);
      check(hoverBorder.width === "2px" && hoverBorder.style === "solid" && hoverBorder.opacity === "1", `${browserName} ${id}: hover ::before border (${JSON.stringify(hoverBorder)})`);

      const box = (await page.locator(id).boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await settle(page);
      const pressed = await sampleBox(page, id);
      const pressBorder = await pseudoBorder(page, id, "::before");
      await page.mouse.up();
      check(pressed !== hover && pressed !== rest, `${browserName} ${id}: press matches hover/rest`);
      check(pressBorder.width === "3px" && pressBorder.style === "solid" && pressBorder.opacity === "1", `${browserName} ${id}: press ::before border (${JSON.stringify(pressBorder)})`);
      await page.mouse.move(0, 0);
      await settle(page);
    }

    // Keyboard focus + Space press on filled button (focus ring stays while press shows)
    await page.locator("#before").focus();
    await page.keyboard.press(tabKey);
    await settle(page);
    const btnFocusOutline = await elementOutline(page, "#btn-filled");
    const btnFocusShot = await sampleBox(page, "#btn-filled");
    check(btnFocusOutline.width === "3px" && btnFocusOutline.offset === "2px", `${browserName}: button focus ring missing (${JSON.stringify(btnFocusOutline)})`);
    await page.keyboard.down("Space");
    await settle(page);
    const btnSpaceActive = await page.locator("#btn-filled").evaluate(el => el.matches(":active"));
    const btnSpaceOutline = await elementOutline(page, "#btn-filled");
    const btnSpaceBorder = await pseudoBorder(page, "#btn-filled", "::before");
    const btnSpaceShot = await sampleBox(page, "#btn-filled");
    await page.keyboard.up("Space");
    check(btnSpaceOutline.width === "3px" && btnSpaceOutline.offset === "2px", `${browserName}: button focus ring disappeared on Space (${JSON.stringify(btnSpaceOutline)})`);
    if (browserName === "firefox" && !btnSpaceActive) {
      console.log("firefox: Playwright keyboard.down('Space') does not set native :active on <button>; native Space :active is covered in chromium and webkit (verifying focus ring + --active press in firefox).");
      await page.locator("#btn-filled").evaluate(el => el.classList.add("mtrl-button--active"));
      await settle(page);
      const ffActiveOutline = await elementOutline(page, "#btn-filled");
      const ffActiveBorder = await pseudoBorder(page, "#btn-filled", "::before");
      const ffActiveShot = await sampleBox(page, "#btn-filled");
      await page.locator("#btn-filled").evaluate(el => el.classList.remove("mtrl-button--active"));
      await settle(page);
      check(ffActiveOutline.width === "3px" && ffActiveOutline.offset === "2px",
        `firefox: button focus ring disappeared with --active (${JSON.stringify(ffActiveOutline)})`);
      check(ffActiveBorder.width === "3px" && ffActiveBorder.opacity === "1",
        `firefox: focused button --active press ::before missing (${JSON.stringify(ffActiveBorder)})`);
      check(ffActiveShot !== btnFocusShot, "firefox: focused button --active press visually matches focus alone");
    } else {
      check(btnSpaceBorder.width === "3px" && btnSpaceBorder.opacity === "1", `${browserName}: button Space press ::before missing (${JSON.stringify(btnSpaceBorder)})`);
      check(btnSpaceShot !== btnFocusShot, `${browserName}: button Space press visually matches focus alone`);
    }

    // Disabled buttons (:disabled and aria-disabled="true"): no rest edge, hover, or press
    for (const id of ["#btn-disabled", "#btn-aria-disabled"]) {
      const disOutline = await elementOutline(page, id);
      check(disOutline.style === "none", `${browserName} ${id}: disabled button drew an outline (${JSON.stringify(disOutline)})`);
      await page.locator(id).hover({ force: true });
      await settle(page);
      const disHover = await pseudoBorder(page, id, "::before");
      check(disHover.style === "none" || disHover.width === "0px", `${browserName} ${id}: disabled button drew hover ::before (${JSON.stringify(disHover)})`);
      const box = (await page.locator(id).boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await settle(page);
      const disPress = await pseudoBorder(page, id, "::before");
      await page.mouse.up();
      check(disPress.style === "none" || disPress.width === "0px", `${browserName} ${id}: disabled button drew press ::before (${JSON.stringify(disPress)})`);
    }

    // --- Selected & unselected chips: rest edge, pointer hover + press, keyboard focus + Space press ---
    await page.mouse.move(0, 0);
    await page.locator("#btn-filled").evaluate(el => (el as HTMLElement).blur());
    await settle(page);

    for (const { id, prevFocus } of [
      { id: "#chip-selected", prevFocus: "#btn-aria-disabled" },
      { id: "#chip-unselected", prevFocus: "#chip-selected .mtrl-chip__action" },
    ]) {
      const chipRest = await sampleBox(page, id);
      const chipRestOutline = await elementOutline(page, id);
      check(chipRestOutline.width === "1px" && chipRestOutline.style === "solid" && chipRestOutline.offset === "-1px",
        `${browserName} ${id}: chip rest edge missing (${JSON.stringify(chipRestOutline)})`);

      await page.locator(id).hover();
      await settle(page);
      const chipHover = await sampleBox(page, id);
      const chipHoverBorder = await pseudoBorder(page, id, "::after");
      check(chipHover !== chipRest, `${browserName} ${id}: chip hover matches rest`);
      check(chipHoverBorder.width === "2px" && chipHoverBorder.style === "solid" && chipHoverBorder.opacity === "1",
        `${browserName} ${id}: chip hover ::after (${JSON.stringify(chipHoverBorder)})`);

      const chipBox = (await page.locator(id).boundingBox())!;
      await page.mouse.move(chipBox.x + chipBox.width / 2, chipBox.y + chipBox.height / 2);
      await page.mouse.down();
      await settle(page);
      const chipPressed = await sampleBox(page, id);
      const chipPressBorder = await pseudoBorder(page, id, "::after");
      await page.mouse.up();
      check(chipPressed !== chipHover && chipPressed !== chipRest, `${browserName} ${id}: chip press matches hover/rest`);
      check(chipPressBorder.width === "3px" && chipPressBorder.style === "solid" && chipPressBorder.opacity === "1",
        `${browserName} ${id}: chip press ::after (${JSON.stringify(chipPressBorder)})`);

      await page.mouse.move(0, 0);
      await page.locator(prevFocus).focus();
      await page.keyboard.press(tabKey);
      await settle(page);
      const actionSel = `${id} .mtrl-chip__action`;
      const chipFocusOutline = await elementOutline(page, actionSel);
      const chipFocusShot = await sampleBox(page, id);
      check(chipFocusOutline.width === "3px" && chipFocusOutline.offset === "2px",
        `${browserName} ${id}: chip focus ring missing (${JSON.stringify(chipFocusOutline)})`);
      check(chipFocusShot !== chipRest, `${browserName} ${id}: chip focus matches rest`);
      await page.keyboard.down("Space");
      await settle(page);
      const chipSpaceActive = await page.locator(actionSel).evaluate(el => el.matches(":active"));
      const chipSpaceOutline = await elementOutline(page, actionSel);
      const chipSpaceBorder = await pseudoBorder(page, id, "::after");
      const chipSpaceShot = await sampleBox(page, id);
      await page.keyboard.up("Space");
      check(chipSpaceOutline.width === "3px" && chipSpaceOutline.offset === "2px",
        `${browserName} ${id}: chip focus ring disappeared on Space (${JSON.stringify(chipSpaceOutline)})`);
      if (browserName === "firefox" && !chipSpaceActive) {
        console.log(`firefox ${id}: skipping chip Space press check because Playwright keyboard.down('Space') does not set native :active on <button> (covered in chromium and webkit).`);
      } else {
        check(chipSpaceBorder.width === "3px" && chipSpaceBorder.opacity === "1",
          `${browserName} ${id}: chip Space press ::after missing (${JSON.stringify(chipSpaceBorder)})`);
        check(chipSpaceShot !== chipFocusShot, `${browserName} ${id}: chip Space press visually matches focus alone`);
      }
    }

    // Disabled chip: no rest edge, hover, or press
    const disChipOutline = await elementOutline(page, "#chip-disabled");
    check(disChipOutline.style === "none" || disChipOutline.width === "0px", `${browserName}: disabled selected chip drew an outline (${JSON.stringify(disChipOutline)})`);
    await page.locator("#chip-disabled").hover({ force: true });
    await settle(page);
    const disChipHover = await pseudoBorder(page, "#chip-disabled", "::after");
    check(disChipHover.style === "none" || disChipHover.width === "0px", `${browserName}: disabled chip drew hover ::after (${JSON.stringify(disChipHover)})`);
    const disChipBox = (await page.locator("#chip-disabled").boundingBox())!;
    await page.mouse.move(disChipBox.x + disChipBox.width / 2, disChipBox.y + disChipBox.height / 2);
    await page.mouse.down();
    await settle(page);
    const disChipPress = await pseudoBorder(page, "#chip-disabled", "::after");
    await page.mouse.up();
    check(disChipPress.style === "none" || disChipPress.width === "0px", `${browserName}: disabled chip drew press ::after (${JSON.stringify(disChipPress)})`);

    // --- Filled & baseline text fields: rest, hover, press, focus, and focused + hovered underline visibility ---
    await page.mouse.move(0, 0);
    await page.locator("#chip-unselected .mtrl-chip__action").evaluate(el => (el as HTMLElement).blur());
    await settle(page);

    for (const { id, underlineWidth } of [
      { id: "#tf-filled", underlineWidth: "3px" },
      { id: "#tf-baseline", underlineWidth: "2px" },
    ]) {
      const tfField = `${id} .mtrl-text-field__field`;
      const tfRest = await sampleBox(page, id);

      await page.locator(tfField).hover();
      await settle(page);
      const tfHover = await sampleBox(page, id);
      const tfHoverBorder = await pseudoBorder(page, tfField, "::after");
      check(tfHover !== tfRest, `${browserName} ${id}: text-field hover matches rest`);
      check(tfHoverBorder.width === "2px" && tfHoverBorder.style === "solid", `${browserName} ${id}: text-field hover ::after (${JSON.stringify(tfHoverBorder)})`);

      const tfBox = (await page.locator(tfField).boundingBox())!;
      await page.mouse.move(tfBox.x + tfBox.width / 2, tfBox.y + tfBox.height / 2);
      await page.mouse.down();
      await settle(page);
      const tfPressed = await sampleBox(page, id);
      const tfPressBorder = await pseudoBorder(page, tfField, "::after");
      await page.mouse.up();
      check(tfPressed !== tfHover && tfPressed !== tfRest, `${browserName} ${id}: text-field press matches hover/rest`);
      check(tfPressBorder.width === "3px" && tfPressBorder.style === "solid", `${browserName} ${id}: text-field press ::after (${JSON.stringify(tfPressBorder)})`);

      await page.mouse.move(0, 0);
      await page.locator(`${id} input`).focus();
      await settle(page);
      const tfFocus = await sampleBox(page, id);
      const tfUnderline = await pseudoBorder(page, tfField, "::before");
      check(tfFocus !== tfRest, `${browserName} ${id}: text-field focus matches rest`);
      check(tfUnderline.width === underlineWidth && tfUnderline.style === "solid" && tfUnderline.color === colors.ink && tfUnderline.zIndex === "1",
        `${browserName} ${id}: focused text-field underline (${JSON.stringify(tfUnderline)})`);

      await page.locator(tfField).hover();
      await settle(page);
      const tfFocusedHover = await sampleBox(page, id);
      const tfUnderlineHovered = await pseudoBorder(page, tfField, "::before");
      const tfHoverBorderWhileFocused = await pseudoBorder(page, tfField, "::after");
      check(tfFocusedHover !== tfFocus && tfFocusedHover !== tfHover, `${browserName} ${id}: focused+hovered text-field must differ from focus-only and hover-only`);
      check(tfUnderlineHovered.width === underlineWidth && tfUnderlineHovered.color === colors.ink && tfUnderlineHovered.zIndex === "1",
        `${browserName} ${id}: focused+hovered text-field lost its CanvasText underline (${JSON.stringify(tfUnderlineHovered)})`);
      check(tfHoverBorderWhileFocused.width === "2px" && tfHoverBorderWhileFocused.color === colors.highlight,
        `${browserName} ${id}: focused+hovered text-field lost hover ::after (${JSON.stringify(tfHoverBorderWhileFocused)})`);
      await page.locator(`${id} input`).evaluate(el => (el as HTMLElement).blur());
      await page.mouse.move(0, 0);
      await settle(page);
    }

    // Disabled text field: hover AND press show nothing
    const disTfField = "#tf-disabled .mtrl-text-field__field";
    await page.locator(disTfField).hover({ force: true });
    await settle(page);
    const disTfHover = await pseudoBorder(page, disTfField, "::after");
    check(disTfHover.style === "none" || disTfHover.width === "0px", `${browserName}: disabled text-field drew hover ::after (${JSON.stringify(disTfHover)})`);
    const disTfBox = (await page.locator(disTfField).boundingBox())!;
    await page.mouse.move(disTfBox.x + disTfBox.width / 2, disTfBox.y + disTfBox.height / 2);
    await page.mouse.down();
    await settle(page);
    const disTfPress = await pseudoBorder(page, disTfField, "::after");
    await page.mouse.up();
    check(disTfPress.style === "none" || disTfPress.width === "0px", `${browserName}: disabled text-field drew press ::after (${JSON.stringify(disTfPress)})`);
  } finally {
    await desktopCtx.close();
  }

  // 2. Coarse-pointer mobile viewport (`isMobile: true, hasTouch: true`) in
  // Chromium and WebKit. Proves hover is off under a coarse pointer and that
  // the 3px press shows. A real touch press (`touchStart`/`touchEnd` via CDP)
  // is covered in Chromium only; WebKit uses a mouse press in a mobile
  // viewport (real touch press is not covered in WebKit or Firefox), and
  // Playwright Firefox does not support `isMobile`.
  if (browserName === "firefox") {
    console.log("firefox: coarse-pointer mobile viewport (isMobile) is not supported by Playwright Firefox; real touch press is covered in Chromium only (not covered in WebKit or Firefox).");
  } else {
    const mobileCtx = await openContext(browser, true);
    try {
      const page = await mobileCtx.newPage();
      await mountControls(page);
      const hasFineHover = await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches);
      check(!hasFineHover, `${browserName} mobile context unexpectedly matched (hover: hover) and (pointer: fine)`);

      const cdp = browserName === "chromium" ? await mobileCtx.newCDPSession(page) : null;
      if (!cdp) {
        console.log(`${browserName}: coarse-pointer mobile viewport proves hover-off and 3px press via mouse press; real touch press is covered in Chromium only (not covered in WebKit or Firefox).`);
      }
      const targets: ReadonlyArray<{ label: string; selector: string; pseudo: "::before" | "::after" }> = [
        { label: "button", selector: "#btn-filled", pseudo: "::before" },
        { label: "chip", selector: "#chip-selected", pseudo: "::after" },
        { label: "text-field", selector: "#tf-filled .mtrl-text-field__field", pseudo: "::after" },
      ];
      for (const { label, selector, pseudo } of targets) {
        const box = (await page.locator(selector).boundingBox())!;
        const x = Math.round(box.x + box.width / 2);
        const y = Math.round(box.y + box.height / 2);
        if (cdp) {
          // Real touch tap via CDP: press is read in event listeners
          // (`mousedown`/`mouseup`/`click`) during Blink's tap `:active`
          // activation window (not as a painted frame while the finger is
          // held), then after `:active` and any ripple wave clear we verify
          // zero sticky hover border and (for button) that `::before` carries
          // no opacity transition outside the ripple wave.
          await page.evaluate(({ selector, pseudo }) => {
            const el = document.querySelector(selector)!;
            const win = window as unknown as {
              __touchTap?: { sawPress: boolean; sample: { width: string; style: string; opacity: string; transition: string } | null };
            };
            win.__touchTap = { sawPress: false, sample: null };
            const capture = () => {
              const s = getComputedStyle(el, pseudo);
              const sample = {
                width: s.borderTopWidth,
                style: s.borderTopStyle,
                opacity: s.opacity,
                transition: `${s.transitionProperty} ${s.transitionDuration}`,
              };
              if (sample.width === "3px" && sample.style === "solid" && sample.opacity === "1") {
                win.__touchTap!.sawPress = true;
                win.__touchTap!.sample = sample;
              } else if (!win.__touchTap!.sawPress) {
                win.__touchTap!.sample = sample;
              }
            };
            el.addEventListener("mousedown", capture, { once: true });
            el.addEventListener("mouseup", capture, { once: true });
            el.addEventListener("click", capture, { once: true });
          }, { selector, pseudo });
          await cdp.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [{ x, y, id: 1, radiusX: 10, radiusY: 10, force: 1 }],
          });
          await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          await page.waitForFunction(
            (sel) => {
              const el = document.querySelector(sel);
              if (!el || el.matches(":active") || el.querySelector(":active")) return false;
              return !el.querySelector(".mtrl-ripple-wave.active:not(.fade-out)");
            },
            selector,
            { timeout: 2000 },
          );
          await settle(page);
          const tap = await page.evaluate(() => (window as unknown as {
            __touchTap: { sawPress: boolean; sample: { width: string; style: string; opacity: string; transition: string } | null };
          }).__touchTap);
          const afterUp = await pseudoBorder(page, selector, pseudo);
          check(tap.sawPress,
            `${browserName} real touch tap ${label}: expected 3px press during tap activation (${JSON.stringify(tap.sample)})`);
          check(afterUp.style === "none" || afterUp.width === "0px",
            `${browserName} real touch tap ${label}: kept sticky hover border after touch release (${JSON.stringify(afterUp)})`);
          if (label === "button") {
            const restTransition = await page.locator(selector).evaluate((el, p) => {
              const s = getComputedStyle(el, p);
              return { property: s.transitionProperty, duration: s.transitionDuration };
            }, pseudo);
            check(restTransition.property === "none" || restTransition.duration === "0s",
              `${browserName} real touch tap ${label}: ::before kept a transition after ripple faded (${JSON.stringify(restTransition)})`);
          }
        } else {
          await page.mouse.move(x, y);
          await page.mouse.down();
          await settle(page);
          const whileDown = await pseudoBorder(page, selector, pseudo);
          await page.mouse.up();
          await settle(page);
          const afterUp = await pseudoBorder(page, selector, pseudo);
          check(whileDown.width === "3px" && whileDown.style === "solid" && whileDown.opacity === "1",
            `${browserName} mobile-viewport mouse press ${label}: expected 3px press while mouse is down (${JSON.stringify(whileDown)})`);
          check(afterUp.style === "none" || afterUp.width === "0px",
            `${browserName} mobile-viewport mouse press ${label}: kept sticky hover border after mouse release (${JSON.stringify(afterUp)})`);
        }
      }
    } finally {
      await mobileCtx.close();
    }
  }

  assert.deepEqual(failures, [], failures.join("\n"));
  console.log(`${browserName}: forced-colors filled states passed.`);
});
