#!/usr/bin/env bun
/**
 * Three-engine keyboard focus ring check for filled and outlined selects (3.22.0).
 *
 * Verifies every case from briefs/select-focus-ring.md across Chromium, Firefox,
 * and WebKit, for both filled and outlined variants, empty and with a value,
 * in both factory (createSelect) and custom-element (<m-select>) forms:
 * - Tab in -> 3px Secondary focus ring, 2px offset, 16px corners, nothing moves,
 *   supporting text outside the ring.
 * - Click / tap -> no ring (open or closed).
 * - Menu open (by key or pointer) -> no field ring; key-opened menu marks an
 *   option with --keyboard-active and its own ring.
 * - Escape or choice by key -> field ring returns.
 * - Choice by pointer (even from a key-opened menu) -> no field ring until a
 *   key is pressed.
 * - Error -> field ring shown, stays Secondary.
 * - Disabled -> no ring.
 * - Baseline -> no ring, unchanged.
 * - Forced colours -> ring shown with 3px solid outline.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";

const dist = resolve(process.env.SELECT_TEST_DIST ?? "dist");
const css = readFileSync(resolve(dist, "styles.css"), "utf8");
const options = [
  { id: "a", text: "Apple" },
  { id: "b", text: "Banana" },
  { id: "c", text: "Cherry" },
];

type Kind = "factory" | "element";
type Variant = "filled" | "outlined" | "baseline";

interface RingMetrics {
  outlineStyle: string;
  outlineWidth: string;
  outlineOffset: string;
  outlineColor: string;
  radius: string;
  rect: { x: number; y: number; width: number; height: number };
  supportingBelow: boolean;
  expanded: boolean;
  activeOptionKeyboard: boolean;
  activeOptionOutlineStyle: string;
  value: string | null;
}

const submenuOptions = [
  { id: "a", text: "Apple", hasSubmenu: true, submenu: [{ id: "a1", text: "Fuji" }] },
  { id: "b", text: "Banana" },
  { id: "c", text: "Cherry" },
];

const pageHtml = (kind: Kind, variant: Variant, opts: { value?: string; error?: boolean; disabled?: boolean; submenu?: boolean }): string => `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
  <style>
    body { margin: 24px; font-family: system-ui, sans-serif; }
    #secondary-probe { color: var(--mtrl-sys-color-secondary); }
    #error-probe { color: var(--mtrl-sys-color-error); }
  </style>
</head>
<body>
  <button id="before" type="button">Before</button>
  <div id="mount" style="margin: 24px 0;"></div>
  <button id="after" type="button">After</button>
  <button id="focus-btn" type="button">Focus select</button>
  <span id="secondary-probe">s</span>
  <span id="error-probe">e</span>
  <script type="module">
    import createSelect from "/dist/components/select/index.js";
    import "/dist/elements/css/select.js";
    import { defineSelect } from "/dist/elements/select.js";

    const options = ${JSON.stringify(options)};
    const submenuOptions = ${JSON.stringify(submenuOptions)};
    const kind = ${JSON.stringify(kind)};
    const variant = ${JSON.stringify(variant)};
    const value = ${JSON.stringify(opts.value ?? null)};
    const hasError = ${JSON.stringify(Boolean(opts.error))};
    const isDisabled = ${JSON.stringify(Boolean(opts.disabled))};
    const hasSubmenu = ${JSON.stringify(Boolean(opts.submenu))};
    const mount = document.getElementById("mount");

    let el, select;
    if (kind === "element") {
      defineSelect();
      el = document.createElement("m-select");
      el.setAttribute("label", "Fruit");
      el.setAttribute("variant", variant);
      el.setAttribute("supporting-text", "Pick one");
      if (value) el.setAttribute("value", value);
      if (hasError) {
        el.setAttribute("error", "");
        el.setAttribute("error-text", "Required");
      }
      if (isDisabled) el.setAttribute("disabled", "");
      for (const opt of options) {
        const child = document.createElement("m-select-option");
        child.setAttribute("value", opt.id);
        child.textContent = opt.text;
        el.append(child);
      }
      mount.append(el);
    } else {
      select = createSelect({
        label: "Fruit",
        variant,
        options: hasSubmenu ? submenuOptions : options,
        value: value ?? undefined,
        supportingText: hasError ? "Required" : "Pick one",
        error: hasError,
        disabled: isDisabled,
      });
      el = select.element;
      mount.append(el);
    }

    const root = () => el.shadowRoot ?? document;
    const selectRoot = () => (el.shadowRoot ? el.shadowRoot.querySelector(".mtrl-select") : el);

    window.__measure = () => {
      const s = selectRoot();
      const field = s.querySelector(".mtrl-text-field__field");
      const input = s.querySelector(".mtrl-text-field__input");
      const supporting = s.querySelector(".mtrl-text-field__supporting");
      const cs = getComputedStyle(field);
      const r = field.getBoundingClientRect();
      const supRect = supporting ? supporting.getBoundingClientRect() : null;
      const activeId = input.getAttribute("aria-activedescendant");
      const activeOpt = activeId ? root().getElementById(activeId) : null;
      const activeCs = activeOpt ? getComputedStyle(activeOpt) : null;
      return {
        outlineStyle: cs.outlineStyle,
        outlineWidth: cs.outlineWidth,
        outlineOffset: cs.outlineOffset,
        outlineColor: cs.outlineColor,
        radius: cs.borderTopLeftRadius,
        rect: {
          x: Math.round(r.x + window.scrollX),
          y: Math.round(r.y + window.scrollY),
          width: Math.round(r.width),
          height: Math.round(r.height),
        },
        supportingBelow: supRect ? supRect.top >= r.bottom - 1 : true,
        expanded: input.getAttribute("aria-expanded") === "true",
        activeOptionKeyboard: Boolean(activeOpt && activeOpt.classList.contains("mtrl-menu__item--keyboard-active")),
        activeOptionOutlineStyle: activeCs ? activeCs.outlineStyle : "none",
        value: kind === "element" ? (el.value || null) : select.getValue(),
      };
    };

    window.__tokens = () => ({
      secondary: getComputedStyle(document.getElementById("secondary-probe")).color,
      error: getComputedStyle(document.getElementById("error-probe")).color,
    });

    document.getElementById("focus-btn").addEventListener("click", () => {
      const s = selectRoot();
      s.querySelector(".mtrl-text-field__input").focus();
    });

    window.__windowSwitch = () => {
      const i = selectRoot().querySelector(".mtrl-text-field__input");
      i.dispatchEvent(new FocusEvent("blur"));
      i.dispatchEvent(new FocusEvent("focus"));
    };

    window.__ready = true;
  </script>
</body>
</html>`;

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/dist/styles.css") {
      return new Response(css, { headers: { "content-type": "text/css" } });
    }
    if (url.pathname.startsWith("/dist/")) {
      const file = Bun.file(resolve(dist, url.pathname.slice("/dist/".length)));
      if (!(await file.exists())) return new Response("not found", { status: 404 });
      return new Response(file, { headers: { "content-type": "application/javascript" } });
    }
    const kind = (url.searchParams.get("kind") ?? "factory") as Kind;
    const variant = (url.searchParams.get("variant") ?? "filled") as Variant;
    const value = url.searchParams.get("value") ?? undefined;
    const error = url.searchParams.get("error") === "1";
    const disabled = url.searchParams.get("disabled") === "1";
    const submenu = url.searchParams.get("submenu") === "1";
    return new Response(pageHtml(kind, variant, { value, error, disabled, submenu }), {
      headers: { "content-type": "text/html" },
    });
  },
});

const measure = (page: Page) => page.evaluate(() => (window as unknown as { __measure(): RingMetrics }).__measure());
const tokens = (page: Page) =>
  page.evaluate(() => (window as unknown as { __tokens(): { secondary: string; error: string } }).__tokens());

const assertRingShown = (
  m: RingMetrics,
  expectedColor: string | null,
  restRect: RingMetrics["rect"],
  label: string,
) => {
  assert.equal(m.outlineStyle, "solid", `${label}: outlineStyle`);
  assert.equal(m.outlineWidth, "3px", `${label}: outlineWidth`);
  assert.equal(m.outlineOffset, "2px", `${label}: outlineOffset`);
  if (expectedColor) assert.equal(m.outlineColor, expectedColor, `${label}: outlineColor`);
  else assert.notEqual(m.outlineColor, "rgba(0, 0, 0, 0)", `${label}: forced-colors outlineColor`);
  assert.equal(m.radius, "16px", `${label}: 16dp corner radius`);
  assert.deepEqual(m.rect, restRect, `${label}: nothing moves`);
  assert.equal(m.supportingBelow, true, `${label}: supporting text outside ring`);
};

const assertRingHidden = (m: RingMetrics, label: string) => {
  assert.equal(m.outlineStyle, "none", `${label}: expected no ring`);
};

const waitExpanded = async (page: Page, expected: boolean, label: string) => {
  try {
    await page.waitForFunction(
      (exp) => (window as unknown as { __measure(): RingMetrics }).__measure().expanded === exp,
      expected,
      { timeout: 5000 },
    );
  } catch (err) {
    const cur = await measure(page);
    throw new Error(`${label}: timed out waiting for expanded=${expected} (got ${JSON.stringify(cur)})`, { cause: err });
  }
};

let passed = 0;

try {
  for (const [engine, browserType] of [
    ["chromium", chromium],
    ["firefox", firefox],
    ["webkit", webkit],
  ] as const) {
    const browser = await browserType.launch({ headless: true });
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      page.on("pageerror", (err) => { throw err; });

      // 1. Core matrix: filled & outlined x empty & with value x factory & element
      for (const kind of ["factory", "element"] as const) {
        for (const variant of ["filled", "outlined"] as const) {
          for (const value of [undefined, "a"] as const) {
            const tag = `${engine}/${kind}/${variant}/${value ? "valued" : "empty"}`;
            const q = new URLSearchParams({ kind, variant, ...(value ? { value } : {}) });
            await page.goto(`http://127.0.0.1:${server.port}/?${q}`);
            await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready);
            const { secondary } = await tokens(page);

            // Rest: no ring
            const rest = await measure(page);
            assertRingHidden(rest, `${tag} rest`);

            // Tab in: ring shown, nothing moves, supporting text outside
            await page.locator("#before").focus();
            await page.keyboard.press("Tab");
            const tabbed = await measure(page);
            assertRingShown(tabbed, secondary, rest.rect, `${tag} tab-in`);

            // Open menu by key (ArrowDown): field ring hidden, active option has keyboard ring
            await page.keyboard.press("ArrowDown");
            await waitExpanded(page, true, `${tag} key-open`);
            await page.waitForFunction(
              () => (window as unknown as { __measure(): RingMetrics }).__measure().activeOptionKeyboard,
              undefined,
              { timeout: 5000 },
            );
            const keyOpen = await measure(page);
            assertRingHidden(keyOpen, `${tag} key-open field`);
            assert.equal(keyOpen.activeOptionKeyboard, true, `${tag} key-open option marked`);
            assert.equal(keyOpen.activeOptionOutlineStyle, "solid", `${tag} key-open option ring`);

            // Escape: field ring shown again
            await page.keyboard.press("Escape");
            await waitExpanded(page, false, `${tag} escape`);
            assertRingShown(await measure(page), secondary, rest.rect, `${tag} escape`);

            // Choice by key (ArrowDown -> ArrowDown -> Enter): field ring shown again
            await page.keyboard.press("ArrowDown");
            await waitExpanded(page, true, `${tag} key-choice-open`);
            await page.keyboard.press("ArrowDown");
            await page.keyboard.press("Enter");
            await waitExpanded(page, false, `${tag} key-choice-close`);
            assertRingShown(await measure(page), secondary, rest.rect, `${tag} key-choice`);

            // Open by key, then choose by pointer: field ring hidden until a key is pressed
            await page.keyboard.press("ArrowDown");
            await waitExpanded(page, true, `${tag} pointer-from-key-open`);
            await page.locator('[role="option"]').nth(2).click();
            await waitExpanded(page, false, `${tag} pointer-from-key-close`);
            const afterPtr = await measure(page);
            assert.equal(afterPtr.value, "c", `${tag} pointer-choice selected c`);
            assertRingHidden(afterPtr, `${tag} pointer-choice-from-key-open`);

            // Pressing a key after pointer choice restores the keyboard ring
            await page.keyboard.press("ArrowDown");
            await waitExpanded(page, true, `${tag} key-after-pointer-open`);
            await page.keyboard.press("Escape");
            await waitExpanded(page, false, `${tag} key-after-pointer-close`);
            assertRingShown(await measure(page), secondary, rest.rect, `${tag} key-after-pointer-choice`);

            // Click on field: no ring while open or after clicking again to close
            await page.locator("#before").focus();
            const fieldLoc = page.locator(".mtrl-text-field__field");
            await fieldLoc.click();
            await waitExpanded(page, true, `${tag} click-open`);
            assertRingHidden(await measure(page), `${tag} click-open`);
            await fieldLoc.click();
            await waitExpanded(page, false, `${tag} click-close`);
            assertRingHidden(await measure(page), `${tag} click-close`);

            // Click to open, click option to choose: no ring
            await fieldLoc.click();
            await waitExpanded(page, true, `${tag} click-choice-open`);
            await page.locator('[role="option"]').nth(0).click();
            await waitExpanded(page, false, `${tag} click-choice-close`);
            const afterClickChoice = await measure(page);
            assert.equal(afterClickChoice.value, "a", `${tag} click-choice selected a`);
            assertRingHidden(afterClickChoice, `${tag} click-choice`);

            passed++;
          }
        }
      }

      // 2. Error: ring shown on Tab in, stays Secondary (not error)
      for (const variant of ["filled", "outlined"] as const) {
        const q = new URLSearchParams({ kind: "factory", variant, value: "a", error: "1" });
        await page.goto(`http://127.0.0.1:${server.port}/?${q}`);
        await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready);
        const { secondary, error } = await tokens(page);
        const rest = await measure(page);
        await page.locator("#before").focus();
        await page.keyboard.press("Tab");
        const m = await measure(page);
        assertRingShown(m, secondary, rest.rect, `${engine}/${variant}/error`);
        assert.notEqual(m.outlineColor, error, `${engine}/${variant}/error: must stay Secondary`);
        passed++;
      }

      // 3. Disabled: no ring
      for (const variant of ["filled", "outlined"] as const) {
        const q = new URLSearchParams({ kind: "factory", variant, value: "a", disabled: "1" });
        await page.goto(`http://127.0.0.1:${server.port}/?${q}`);
        await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready);
        await page.locator("#before").focus();
        await page.keyboard.press("Tab");
        assertRingHidden(await measure(page), `${engine}/${variant}/disabled`);
        passed++;
      }

      // 4. Baseline: no ring on Tab in
      for (const kind of ["factory", "element"] as const) {
        const q = new URLSearchParams({ kind, variant: "baseline", value: "a" });
        await page.goto(`http://127.0.0.1:${server.port}/?${q}`);
        await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready);
        await page.locator("#before").focus();
        await page.keyboard.press("Tab");
        assertRingHidden(await measure(page), `${engine}/${kind}/baseline`);
        passed++;
      }

      // 4b. Submenu selects (menu-button, no listbox): ring on Tab, none on a pointer.
      // Element selects are not built here: <m-select-option> has no submenu and setOptions keeps the listbox kind.
      for (const kind of ["factory"] as const) {
        for (const variant of ["filled", "outlined"] as const) {
          const tag = `${engine}/${kind}/${variant}/submenu`;
          const q = new URLSearchParams({ kind, variant, value: "b", submenu: "1" });
          await page.goto(`http://127.0.0.1:${server.port}/?${q}`);
          await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready);
          const { secondary } = await tokens(page);
          const rest = await measure(page);
          assertRingHidden(rest, `${tag} rest`);
          await page.locator("#before").focus();
          await page.keyboard.press("Tab");
          assertRingShown(await measure(page), secondary, rest.rect, `${tag} tab-in`);
          await page.locator(".mtrl-text-field__field").click();
          await page.waitForTimeout(250);
          assertRingHidden(await measure(page), `${tag} click-open`);
          await page.locator(".mtrl-text-field__field").click();
          await page.waitForTimeout(250);
          assertRingHidden(await measure(page), `${tag} click-close`);
          passed++;
        }
      }

      // 5. Window switch & script-driven focus from external button (mouse vs keyboard).
      // These are guards: they also pass on next (no ring, menu closes on blur)
      // and catch an intermediate ring commit whose window-switch blur returned
      // early without closing the menu.
      for (const kind of ["factory", "element"] as const) {
        for (const variant of ["filled", "outlined"] as const) {
          const tag = `${engine}/${kind}/${variant}/edge`;
          const q = new URLSearchParams({ kind, variant, value: "a" });
          await page.goto(`http://127.0.0.1:${server.port}/?${q}`);
          await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready);
          const { secondary } = await tokens(page);
          const rest = await measure(page);

          // Mouse pick -> window switch and back: stays no ring
          await page.locator(".mtrl-text-field__field").click();
          await waitExpanded(page, true, `${tag} mouse-pick-open`);
          await page.locator('[role="option"]').nth(1).click();
          await waitExpanded(page, false, `${tag} mouse-pick-close`);
          assertRingHidden(await measure(page), `${tag} mouse-pick`);
          await page.evaluate(() => (window as unknown as { __windowSwitch(): void }).__windowSwitch());
          assertRingHidden(await measure(page), `${tag} mouse-pick-window-switch`);

          // Tab in -> window switch and back: keeps ring
          await page.locator("#before").focus();
          await page.keyboard.press("Tab");
          assertRingShown(await measure(page), secondary, rest.rect, `${tag} tab-before-switch`);
          await page.evaluate(() => (window as unknown as { __windowSwitch(): void }).__windowSwitch());
          assertRingShown(await measure(page), secondary, rest.rect, `${tag} tab-window-switch`);

          // Menu open by keyboard -> window switch: closes the menu and keeps the keyboard ring
          await page.locator("#before").focus();
          await page.keyboard.press("Tab");
          await page.keyboard.press("ArrowDown");
          await waitExpanded(page, true, `${tag} key-open-window-switch`);
          await page.evaluate(() => (window as unknown as { __windowSwitch(): void }).__windowSwitch());
          await waitExpanded(page, false, `${tag} key-open-window-switch-close`);
          assertRingShown(await measure(page), secondary, rest.rect, `${tag} key-open-window-switch`);

          // Menu open by pointer -> window switch: closes the menu, no ring
          await page.locator(".mtrl-text-field__field").click();
          await waitExpanded(page, true, `${tag} pointer-open-window-switch`);
          await page.evaluate(() => (window as unknown as { __windowSwitch(): void }).__windowSwitch());
          await waitExpanded(page, false, `${tag} pointer-open-window-switch-close`);
          assertRingHidden(await measure(page), `${tag} pointer-open-window-switch`);

          // Mouse click on external button that focuses select by script: no ring
          await page.locator("#focus-btn").click();
          assertRingHidden(await measure(page), `${tag} mouse-btn-focus`);

          // Keyboard Enter on external button that focuses select by script: ring shown
          await page.locator("#focus-btn").focus();
          await page.keyboard.press("Enter");
          assertRingShown(await measure(page), secondary, rest.rect, `${tag} key-btn-focus`);

          passed++;
        }
      }

      await context.close();

      // 6. Forced colours: ring shown on Tab in
      const fcContext = await browser.newContext({ forcedColors: "active" });
      const fcPage = await fcContext.newPage();
      for (const variant of ["filled", "outlined"] as const) {
        const q = new URLSearchParams({ kind: "factory", variant, value: "a" });
        await fcPage.goto(`http://127.0.0.1:${server.port}/?${q}`);
        await fcPage.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready);
        const rest = await measure(fcPage);
        await fcPage.locator("#before").focus();
        await fcPage.keyboard.press("Tab");
        assertRingShown(await measure(fcPage), null, rest.rect, `${engine}/${variant}/forced-colors`);
        passed++;
      }
      await fcContext.close();

      console.log(`check-select-focus-ring: ${engine} pass`);
    } finally {
      await browser.close();
    }
  }
  console.log(`check-select-focus-ring: ${passed} scenarios passed across chromium, firefox, webkit`);
} finally {
  server.stop(true);
}
