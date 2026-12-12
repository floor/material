#!/usr/bin/env bun
// Scroll field keyboard, M3 states, sizing, a11y tree, and <m-scroll-field>
// custom element check in Chromium and WebKit.
//
// Spec sources:
// - m3.material.io/components/scroll-fields/accessibility (lines 34-38):
//   Tab focuses spinbutton; Up/Down selects; Space/Enter activates text input.
// - m3.material.io/components/scroll-fields/specs:
//   200dp height, 100/120/186dp min-widths, 16dp corner radius, 8 states
//   (enabled/hovered/focused/disabled x inactive/active), 2dp Primary active
//   outline, 3dp Secondary keyboard focus ring with 2dp outer offset.
//
//   bun run scripts/check-scroll-field-a11y.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import { compileString, Logger } from "sass";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;
const css = [compile("themes/baseline"), compile("base/reset"), compile("components/scroll-field")].join("\n");

const entry = "scroll-field-a11y-entry.ts";
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "scroll-field-a11y-fixture",
    setup(build) {
      build.onResolve({ filter: /^scroll-field-a11y-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
      build.onLoad({ filter: /scroll-field-a11y-entry\.ts$/ }, () => ({
        contents: `
          import { createScrollField } from "./src/components/scroll-field";
          import { defineScrollField, registerStyles } from "./src/elements";
          window.createScrollField = createScrollField;
          window.defineScrollField = defineScrollField;
          window.registerStyles = registerStyles;
        `,
        loader: "ts",
      }));
    },
  }],
});
assert.ok(bundle.success, bundle.logs.map((l) => l.message).join("\n"));
const js = await bundle.outputs[0]!.text();

const html = `<!doctype html><html><head>
  <style>${css}</style>
  <style>body{margin:40px;display:flex;gap:24px;align-items:flex-start;flex-wrap:wrap;}</style>
</head><body>
  <button id="before" type="button">Before</button>
  <div id="mount"></div>
  <script>${js}</script>
  <script>
    const mount = document.getElementById("mount");
    window.__css = ${JSON.stringify(css)};
    window.registerStyles("scroll-field", window.__css);
    window.defineScrollField();

    const sfSmall = window.createScrollField({
      values: [10, { value: 11, disabled: true }, 12, 13, 14],
      value: 10,
      size: "small",
      ariaLabel: "Minutes",
    });
    const sfMed = window.createScrollField({
      values: ["Jan", "Feb", "Mar", "Apr"],
      value: "Feb",
      size: "medium",
      ariaLabel: "Month",
    });
    const sfLarge = window.createScrollField({
      values: [2024, 2025, 2026, 2027],
      value: 2026,
      size: "large",
      ariaLabel: "Year",
    });
    const sfDis = window.createScrollField({
      values: [0, 1, 2],
      value: 1,
      disabled: true,
      ariaLabel: "Disabled field",
    });
    mount.append(sfSmall.element, sfMed.element, sfLarge.element, sfDis.element);

    const el = document.createElement("m-scroll-field");
    el.setAttribute("min", "0");
    el.setAttribute("max", "5");
    el.setAttribute("value", "2");
    el.setAttribute("aria-label", "Element field");
    mount.append(el);

    window.__sf = { sfSmall, sfMed, sfLarge, sfDis, el };
  </script>
</body></html>`;

const runEngine = async (engine: "Chromium" | "WebKit", page: Page): Promise<void> => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(html, { waitUntil: "load" });
  await page.waitForTimeout(80);

  // 1. Sizes, corner radius, ARIA role & attributes.
  const metrics = await page.evaluate(() => {
    const { sfSmall, sfMed, sfLarge, sfDis } = (window as unknown as {
      __sf: Record<string, { fieldElement: HTMLElement; element: HTMLElement }>;
    }).__sf;
    const rect = (el: HTMLElement) => el.getBoundingClientRect();
    const cs = (el: HTMLElement) => getComputedStyle(el);
    return {
      smallW: rect(sfSmall.fieldElement).width,
      smallH: rect(sfSmall.fieldElement).height,
      medW: rect(sfMed.fieldElement).width,
      largeW: rect(sfLarge.fieldElement).width,
      radius: Number.parseFloat(cs(sfSmall.fieldElement).borderTopLeftRadius),
      role: sfSmall.fieldElement.getAttribute("role"),
      valuenow: sfSmall.fieldElement.getAttribute("aria-valuenow"),
      valuemin: sfSmall.fieldElement.getAttribute("aria-valuemin"),
      valuemax: sfSmall.fieldElement.getAttribute("aria-valuemax"),
      listHidden: sfSmall.fieldElement.querySelector(".mtrl-scroll-field__list")?.getAttribute("aria-hidden"),
      disTabIndex: sfDis.fieldElement.tabIndex,
      disAria: sfDis.fieldElement.getAttribute("aria-disabled"),
    };
  });
  assert.ok(metrics.smallW >= 100, `${engine} small width: ${metrics.smallW}`);
  assert.equal(metrics.smallH, 200, `${engine} height: ${metrics.smallH}`);
  assert.ok(metrics.medW >= 120, `${engine} medium width: ${metrics.medW}`);
  assert.ok(metrics.largeW >= 186, `${engine} large width: ${metrics.largeW}`);
  assert.equal(metrics.radius, 16, `${engine} radius: ${metrics.radius}`);
  assert.equal(metrics.role, "spinbutton", `${engine} role`);
  assert.equal(metrics.valuenow, "10", `${engine} valuenow`);
  assert.equal(metrics.valuemin, "10", `${engine} valuemin`);
  assert.equal(metrics.valuemax, "14", `${engine} valuemax`);
  assert.equal(metrics.listHidden, "true", `${engine} list aria-hidden`);
  assert.equal(metrics.disTabIndex, -1, `${engine} disabled tabIndex`);
  assert.equal(metrics.disAria, "true", `${engine} disabled aria-disabled`);

  // 2. Keyboard navigation: Tab -> focus ring, ArrowDown skips disabled 11 -> 12, Enter activates input mode.
  await page.focus("#before");
  await page.keyboard.press("Tab");
  const focusState = await page.evaluate(() => {
    const f = (window as unknown as { __sf: { sfSmall: { fieldElement: HTMLElement } } }).__sf.sfSmall.fieldElement;
    const cs = getComputedStyle(f);
    return {
      active: document.activeElement === f,
      pointer: f.hasAttribute("data-pointer"),
      outlineWidth: Number.parseFloat(cs.outlineWidth),
      outlineOffset: Number.parseFloat(cs.outlineOffset),
    };
  });
  assert.equal(focusState.active, true, `${engine} Tab focuses scroll field`);
  assert.equal(focusState.pointer, false, `${engine} Tab has no data-pointer`);
  assert.equal(focusState.outlineWidth, 3, `${engine} keyboard focus ring 3px`);
  assert.equal(focusState.outlineOffset, 2, `${engine} keyboard focus ring offset 2px`);

  // ArrowDown from 10 skips disabled 11 -> lands on 12.
  await page.keyboard.press("ArrowDown");
  const afterDown = await page.evaluate(() =>
    (window as unknown as { __sf: { sfSmall: { getValue: () => number } } }).__sf.sfSmall.getValue(),
  );
  assert.equal(afterDown, 12, `${engine} ArrowDown skips disabled item`);

  // Enter activates input mode, typing "14" + Enter commits and returns to scroll mode.
  await page.keyboard.press("Enter");
  const inInput = await page.evaluate(() => {
    const sf = (window as unknown as { __sf: { sfSmall: { getMode: () => string; inputElement: HTMLInputElement; fieldElement: HTMLElement } } }).__sf.sfSmall;
    return {
      mode: sf.getMode(),
      active: document.activeElement === sf.inputElement,
      dataActive: sf.fieldElement.hasAttribute("data-active"),
    };
  });
  assert.equal(inInput.mode, "input", `${engine} Enter activates input mode`);
  assert.equal(inInput.active, true, `${engine} input is focused`);
  assert.equal(inInput.dataActive, true, `${engine} data-active set`);

  await page.keyboard.type("99");
  await page.keyboard.press("Enter");
  const errState = await page.evaluate(() => {
    const sf = (window as unknown as { __sf: { sfSmall: { fieldElement: HTMLElement; element: HTMLElement } } }).__sf.sfSmall;
    const alert = sf.element.querySelector<HTMLElement>('[role="alert"]');
    return {
      invalid: sf.fieldElement.getAttribute("aria-invalid"),
      alertVisible: alert ? !alert.hidden : false,
      alertText: alert?.textContent ?? "",
    };
  });
  assert.equal(errState.invalid, "true", `${engine} invalid entry sets aria-invalid`);
  assert.equal(errState.alertVisible, true, `${engine} error alert shown below field`);

  await page.keyboard.press("Escape");
  const afterEsc = await page.evaluate(() => {
    const sf = (window as unknown as { __sf: { sfSmall: { getMode: () => string; fieldElement: HTMLElement } } }).__sf.sfSmall;
    return { mode: sf.getMode(), focused: document.activeElement === sf.fieldElement };
  });
  assert.equal(afterEsc.mode, "scroll", `${engine} Escape exits input mode`);
  assert.equal(afterEsc.focused, true, `${engine} Escape restores focus to field`);

  // 3. Pointer click sets data-pointer (suppresses keyboard focus ring).
  const smallBox = await page.evaluate(() => {
    const r = (window as unknown as { __sf: { sfSmall: { fieldElement: HTMLElement } } }).__sf.sfSmall.fieldElement.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(smallBox.x, smallBox.y);
  const pointerState = await page.evaluate(() => {
    const f = (window as unknown as { __sf: { sfSmall: { fieldElement: HTMLElement } } }).__sf.sfSmall.fieldElement;
    return f.hasAttribute("data-pointer");
  });
  assert.equal(pointerState, true, `${engine} pointer click sets data-pointer`);

  // 4. <m-scroll-field> custom element upgrade, value property, and change event.
  const elCheck = await page.evaluate(() => {
    const el = (window as unknown as { __sf: { el: HTMLElement & { value: number; values: number[]; setMode: (m: string) => void } } }).__sf.el;
    let changed: unknown = null;
    el.addEventListener("change", (ev) => { changed = (ev as CustomEvent).detail; });
    const initial = el.value;
    const count = el.values.length;
    el.value = 4;
    const updated = el.value;
    const shadowRole = el.shadowRoot?.querySelector('[role="spinbutton"]')?.getAttribute("aria-valuenow");
    return { initial, count, updated, shadowRole, changed };
  });
  assert.equal(elCheck.initial, 2, `${engine} <m-scroll-field> initial value`);
  assert.equal(elCheck.count, 6, `${engine} <m-scroll-field> min/max range length`);
  assert.equal(elCheck.updated, 4, `${engine} <m-scroll-field> updated value`);
  assert.equal(elCheck.shadowRole, "4", `${engine} <m-scroll-field> shadow spinbutton valuenow`);

  assert.deepEqual(errors, [], `${engine} page errors: ${errors.join("; ")}`);
};

{
  const browser = await launchChromium();
  const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const page = await context.newPage();
  try {
    await runEngine("Chromium", page);
  } finally {
    await browser.close();
  }
}

{
  const browser = await webkit.launch();
  const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const page = await context.newPage();
  try {
    await runEngine("WebKit", page);
  } finally {
    await browser.close();
  }
}

console.log("scroll-field a11y/states/element: PASS (Chromium + WebKit)");
