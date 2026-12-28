// browser-checks/forced-colors-filled-states.pw.ts
//
// #1469: verifies filled buttons (filled, tonal, elevated), chips (selected &
// unselected), and filled text fields in forced-colors mode across:
// - fine pointer: rest, hover (2px Highlight inset border), press (3px Highlight
//   inset border) each visible and distinct without touching focus outline;
// - touch (coarse pointer / no hover): tap leaves no sticky hover border, while
//   press stays visible during contact;
// - keyboard: Tab focus ring stays visible and distinct; holding Space on
//   button and standalone chip shows press border alongside the outer focus ring;
// - focused + hovered text field: CanvasText bottom focus underline stays fully
//   visible on top of the hover inset border;
// - disabled controls show no hover/press/rest edge; selected chips keep their
//   1px CanvasText rest edge.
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
            .row { display: flex; gap: 20px; align-items: center; }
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
    row1.append(btnFilled.element, btnTonal.element, btnElevated.element, btnDisabled.element);

    const row2 = document.createElement("div");
    row2.className = "row";
    const chipSelected = mtrl.createFilterChip({ text: "Selected", selected: true });
    chipSelected.element.id = "chip-selected";
    const chipDisabled = mtrl.createFilterChip({ text: "Disabled", selected: true, disabled: true });
    chipDisabled.element.id = "chip-disabled";
    row2.append(chipSelected.element, chipDisabled.element);

    const row3 = document.createElement("div");
    row3.className = "row";
    const tf = mtrl.createTextField({ variant: "filled", label: "Name" });
    tf.element.id = "tf-filled";
    const tfDisabled = mtrl.createTextField({ variant: "filled", label: "Disabled", disabled: true });
    tfDisabled.element.id = "tf-disabled";
    row3.append(tf.element, tfDisabled.element);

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

async function openContext(browser: Browser, hasTouch: boolean) {
  return browser.newContext({
    forcedColors: "active",
    colorScheme: "light",
    reducedMotion: "reduce",
    viewport: { width: 720, height: 520 },
    hasTouch,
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

    // --- Filled / tonal / elevated buttons: pointer hover + press, keyboard focus + Space press ---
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

    // Keyboard focus + Space press on filled button (focus ring must stay while press shows)
    await page.locator("#before").focus();
    await page.keyboard.press(tabKey);
    await settle(page);
    const btnFocusOutline = await elementOutline(page, "#btn-filled");
    const btnFocusShot = await sampleBox(page, "#btn-filled");
    check(btnFocusOutline.width === "3px" && btnFocusOutline.offset === "2px", `${browserName}: button focus ring missing (${JSON.stringify(btnFocusOutline)})`);
    await page.keyboard.down("Space");
    await settle(page);
    const btnSpaceOutline = await elementOutline(page, "#btn-filled");
    const btnSpaceBorder = await pseudoBorder(page, "#btn-filled", "::before");
    const btnSpaceShot = await sampleBox(page, "#btn-filled");
    await page.keyboard.up("Space");
    check(btnSpaceOutline.width === "3px" && btnSpaceOutline.offset === "2px", `${browserName}: button focus ring disappeared on Space (${JSON.stringify(btnSpaceOutline)})`);
    check(btnSpaceBorder.width === "3px" && btnSpaceBorder.opacity === "1", `${browserName}: button Space press ::before missing (${JSON.stringify(btnSpaceBorder)})`);
    check(btnSpaceShot !== btnFocusShot, `${browserName}: button Space press visually matches focus alone`);

    // Disabled button shows no edge/hover/press
    const disBtnOutline = await elementOutline(page, "#btn-disabled");
    check(disBtnOutline.style === "none", `${browserName}: disabled button drew an outline`);

    // --- Selected chip: rest edge, pointer hover + press, keyboard focus + Space press, disabled ---
    await page.mouse.move(0, 0);
    await page.locator("#btn-filled").evaluate(el => (el as HTMLElement).blur());
    await settle(page);

    const chipRest = await sampleBox(page, "#chip-selected");
    const chipRestOutline = await elementOutline(page, "#chip-selected");
    check(chipRestOutline.width === "1px" && chipRestOutline.style === "solid" && chipRestOutline.offset === "-1px", `${browserName}: selected chip lost rest edge (${JSON.stringify(chipRestOutline)})`);

    await page.locator("#chip-selected").hover();
    await settle(page);
    const chipHover = await sampleBox(page, "#chip-selected");
    const chipHoverBorder = await pseudoBorder(page, "#chip-selected", "::after");
    check(chipHover !== chipRest, `${browserName}: chip hover matches rest`);
    check(chipHoverBorder.width === "2px" && chipHoverBorder.style === "solid" && chipHoverBorder.opacity === "1", `${browserName}: chip hover ::after (${JSON.stringify(chipHoverBorder)})`);

    const chipBox = (await page.locator("#chip-selected").boundingBox())!;
    await page.mouse.move(chipBox.x + chipBox.width / 2, chipBox.y + chipBox.height / 2);
    await page.mouse.down();
    await settle(page);
    const chipPressed = await sampleBox(page, "#chip-selected");
    const chipPressBorder = await pseudoBorder(page, "#chip-selected", "::after");
    await page.mouse.up();
    check(chipPressed !== chipHover && chipPressed !== chipRest, `${browserName}: chip press matches hover/rest`);
    check(chipPressBorder.width === "3px" && chipPressBorder.style === "solid" && chipPressBorder.opacity === "1", `${browserName}: chip press ::after (${JSON.stringify(chipPressBorder)})`);

    // Keyboard Tab to standalone chip action + Space press (focus ring stays while press border shows)
    await page.mouse.move(0, 0);
    await page.locator("#btn-elevated").focus();
    await page.keyboard.press(tabKey);
    await settle(page);
    const chipFocusOutline = await elementOutline(page, "#chip-selected .mtrl-chip__action");
    const chipFocusShot = await sampleBox(page, "#chip-selected");
    check(chipFocusOutline.width === "3px" && chipFocusOutline.offset === "2px", `${browserName}: chip focus ring missing (${JSON.stringify(chipFocusOutline)})`);
    check(chipFocusShot !== chipRest, `${browserName}: chip focus matches rest`);
    await page.keyboard.down("Space");
    await settle(page);
    const chipSpaceOutline = await elementOutline(page, "#chip-selected .mtrl-chip__action");
    const chipSpaceBorder = await pseudoBorder(page, "#chip-selected", "::after");
    const chipSpaceShot = await sampleBox(page, "#chip-selected");
    await page.keyboard.up("Space");
    check(chipSpaceOutline.width === "3px" && chipSpaceOutline.offset === "2px", `${browserName}: chip focus ring disappeared on Space (${JSON.stringify(chipSpaceOutline)})`);
    check(chipSpaceBorder.width === "3px" && chipSpaceBorder.opacity === "1", `${browserName}: chip Space press ::after missing (${JSON.stringify(chipSpaceBorder)})`);
    check(chipSpaceShot !== chipFocusShot, `${browserName}: chip Space press visually matches focus alone`);

    const disChipOutline = await elementOutline(page, "#chip-disabled");
    check(disChipOutline.style === "none" || disChipOutline.width === "0px", `${browserName}: disabled selected chip drew an outline (${JSON.stringify(disChipOutline)})`);

    // --- Filled text field: rest, hover, press, focus, and focused + hovered underline visibility ---
    await page.mouse.move(0, 0);
    await page.locator("#chip-selected .mtrl-chip__action").evaluate(el => (el as HTMLElement).blur());
    await settle(page);

    const tfField = "#tf-filled .mtrl-text-field__field";
    const tfRest = await sampleBox(page, "#tf-filled");

    await page.locator(tfField).hover();
    await settle(page);
    const tfHover = await sampleBox(page, "#tf-filled");
    const tfHoverBorder = await pseudoBorder(page, tfField, "::after");
    check(tfHover !== tfRest, `${browserName}: text-field hover matches rest`);
    check(tfHoverBorder.width === "2px" && tfHoverBorder.style === "solid", `${browserName}: text-field hover ::after (${JSON.stringify(tfHoverBorder)})`);

    const tfBox = (await page.locator(tfField).boundingBox())!;
    await page.mouse.move(tfBox.x + tfBox.width / 2, tfBox.y + tfBox.height / 2);
    await page.mouse.down();
    await settle(page);
    const tfPressed = await sampleBox(page, "#tf-filled");
    const tfPressBorder = await pseudoBorder(page, tfField, "::after");
    await page.mouse.up();
    check(tfPressed !== tfHover && tfPressed !== tfRest, `${browserName}: text-field press matches hover/rest`);
    check(tfPressBorder.width === "3px" && tfPressBorder.style === "solid", `${browserName}: text-field press ::after (${JSON.stringify(tfPressBorder)})`);

    // Focused text field alone, then focused + hovered: underline stays fully visible on top (z-index: 1, CanvasText)
    await page.mouse.move(0, 0);
    await page.locator("#tf-filled input").focus();
    await settle(page);
    const tfFocus = await sampleBox(page, "#tf-filled");
    const tfUnderline = await pseudoBorder(page, tfField, "::before");
    check(tfFocus !== tfRest, `${browserName}: text-field focus matches rest`);
    check(tfUnderline.width === "3px" && tfUnderline.style === "solid" && tfUnderline.color === colors.ink && tfUnderline.zIndex === "1",
      `${browserName}: focused text-field underline (${JSON.stringify(tfUnderline)})`);

    await page.locator(tfField).hover();
    await settle(page);
    const tfFocusedHover = await sampleBox(page, "#tf-filled");
    const tfUnderlineHovered = await pseudoBorder(page, tfField, "::before");
    const tfHoverBorderWhileFocused = await pseudoBorder(page, tfField, "::after");
    check(tfFocusedHover !== tfFocus && tfFocusedHover !== tfHover, `${browserName}: focused+hovered text-field must differ from focus-only and hover-only`);
    check(tfUnderlineHovered.width === "3px" && tfUnderlineHovered.color === colors.ink && tfUnderlineHovered.zIndex === "1",
      `${browserName}: focused+hovered text-field lost its CanvasText underline (${JSON.stringify(tfUnderlineHovered)})`);
    check(tfHoverBorderWhileFocused.width === "2px" && tfHoverBorderWhileFocused.color === colors.highlight,
      `${browserName}: focused+hovered text-field lost hover ::after (${JSON.stringify(tfHoverBorderWhileFocused)})`);

    // Disabled text field shows no hover border
    await page.locator("#tf-disabled .mtrl-text-field__field").hover({ force: true });
    await settle(page);
    const disTfHover = await pseudoBorder(page, "#tf-disabled .mtrl-text-field__field", "::after");
    check(disTfHover.style === "none" || disTfHover.width === "0px", `${browserName}: disabled text-field drew hover ::after (${JSON.stringify(disTfHover)})`);
  } finally {
    await desktopCtx.close();
  }

  // 2. Touch context (coarse pointer / no hover): tap must not leave a sticky hover border
  const touchCtx = await openContext(browser, true);
  try {
    const page = await touchCtx.newPage();
    await mountControls(page);
    const hasFineHover = await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches);
    if (!hasFineHover) {
      await page.locator("#btn-filled").tap();
      await settle(page);
      const afterTapBtn = await pseudoBorder(page, "#btn-filled", "::before");
      check(afterTapBtn.style === "none" || afterTapBtn.width === "0px", `${browserName} touch: button kept sticky hover border (${JSON.stringify(afterTapBtn)})`);

      await page.locator("#chip-selected").tap();
      await settle(page);
      const afterTapChip = await pseudoBorder(page, "#chip-selected", "::after");
      check(afterTapChip.style === "none" || afterTapChip.width === "0px", `${browserName} touch: chip kept sticky hover border (${JSON.stringify(afterTapChip)})`);

      await page.locator("#tf-filled .mtrl-text-field__field").tap();
      await settle(page);
      const afterTapTf = await pseudoBorder(page, "#tf-filled .mtrl-text-field__field", "::after");
      check(afterTapTf.style === "none" || afterTapTf.width === "0px", `${browserName} touch: text-field kept sticky hover border (${JSON.stringify(afterTapTf)})`);
    }
  } finally {
    await touchCtx.close();
  }

  assert.deepEqual(failures, [], failures.join("\n"));
  console.log(`${browserName}: forced-colors filled states passed.`);
});
