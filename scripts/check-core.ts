#!/usr/bin/env bun
/** Exercise the packed shared ripple and component teardown in Chromium. */
import { checkCheckableValues } from "./check-checkable-values";
import { checkTextFieldNames } from "./check-text-field-names";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium, webkit, type Browser } from "playwright";
import { launchChromium } from "./browser-profile";
import type createButton from "../src/components/button";
import { checkThemeContrast } from "./check-theme-contrast-browser";
import { checkDatePicker } from "./check-datepicker-browser";
import { checkList } from "./check-list-browser";
import { checkFactoryFocusNames } from "./check-factory-focus-names";
import { checkChips, checkChipSecondaryTargets } from "./check-chips-browser";
import { checkChipCellNames } from "./check-chip-cell-names";
import { checkComposeIconLabel } from "./check-compose-icon-browser";
import { checkCard, checkCardIconSlot } from "./check-card-browser";
import { checkHeldTouch, checkRippleIsThePress } from "./check-ripple-browser";
import { checkButtonStateLayers } from "./check-button-browser";
import { checkButtonIcon } from "./check-button-icon-browser";
import { checkTimePicker } from "./check-timepicker-browser";
import { checkInputBEM } from "./check-input-bem-browser";
import { checkMenuOpenerPlacement, checkMenuOpeners } from "./check-menu-opener-browser";
import { checkDialogAriaHiddenFocus, checkDialogFocusReach, checkDialogForcedColorsBorder, checkDialogMount } from "./check-dialog-browser";
import { checkTextField, checkTextFieldTokens, checkTextFieldAnatomy, checkTextFieldPlaceholder, checkTextFieldA11y, checkTextFieldLatePlacement, checkTextFieldLayout, checkTextFieldSearchCancel, checkTextFieldReducedMotion, checkTextFieldLabelGeometry } from "./check-text-field-browser";
import { checkControls, checkRadioFocusWithoutRipple } from "./check-controls-browser";
import { checkRadiosLayout } from "./check-radios-layout";
import { checkMenu, checkMenuDisabledColors, checkMenuForcedColorsBorder, checkMenuHiddenItems, checkMenuItemFocusRing, checkMenuSubmenuSetItems, checkMenuVerticalSelectedCheck, captureMenuDefaultComparisons } from "./check-menu-browser";
import { checkSearch } from "./check-search-browser";
import { checkSelectMenu, checkSelectWidth, checkSelectHiddenOptions, checkSelectActiveOptionFocusRing } from "./check-select-browser";
import { createPackageFixture } from "./package-fixture";

type CoreWindow = Window & {
  core: { createButton: typeof createButton };
  button: ReturnType<typeof createButton>;
  documentListeners: Map<string, Set<EventListenerOrEventListenerObject>>;
  offsetReads: number;
};
const fixture = await createPackageFixture();
let browser: Awaited<ReturnType<typeof chromium.launchPersistentContext>> | undefined;
try {
  const entry = join(fixture.directory, "core.ts");
  await writeFile(entry, `import { createButton, createButtonGroup, createAssistChip, createFilterChip, createInputChip, createSuggestionChip, createChips, createList, createDatePicker } from 'material'; window.core = { createButton, createButtonGroup, createAssistChip, createFilterChip, createInputChip, createSuggestionChip, createChips, createList, createDatePicker };`);
  await writeFile(entry, `${await readFile(entry, "utf8")} import * as cardParts from 'material/components/card'; window.cardParts = cardParts;`);
  await writeFile(entry, `${await readFile(entry, "utf8")} import { defineCard } from 'material/elements'; import 'material/elements/css/card'; window.cardElement = { defineCard };`);
  await writeFile(entry, `${await readFile(entry, "utf8")} import { createCheckbox, createSwitch, createTextField, createRadios } from 'material'; window.inputs = { createCheckbox, createSwitch, createTextField, createRadios };`);
  await writeFile(entry, `${await readFile(entry, "utf8")} import { createTimePicker } from 'material'; window.createTimePicker = createTimePicker;`);
  await writeFile(entry, `${await readFile(entry, "utf8")} import { createSearch } from 'material'; window.createSearch = createSearch;`);
  await writeFile(entry, `${await readFile(entry, "utf8")} import { createSelect, setComponentDefaults } from 'material'; window.createSelect = createSelect; window.setComponentDefaults = setComponentDefaults;`);
  // createMenu for the menu checks, and the openers for it: one import, two windows
  await writeFile(entry, `${await readFile(entry, "utf8")} import { createFabMenu, createIconButton, createMenu, createSplitButton } from 'material'; window.createMenu = createMenu; window.openers = { createFabMenu, createIconButton, createMenu, createSplitButton };`);
  await writeFile(entry, `${await readFile(entry, "utf8")} import { createDialog } from 'material'; window.createDialog = createDialog;`);
  // The public compose surface, for the icon label guard: what npm exports,
  // not the source tree's module.
  await writeFile(entry, `${await readFile(entry, "utf8")} import { withIcon } from 'material/core/compose'; window.withIcon = withIcon;`);
  const bundle = await Bun.build({ entrypoints: [entry], target: "browser", format: "iife", minify: true });
  assert(bundle.success, String(bundle.logs));
  browser = await launchChromium({ headless: true });
  const page = await browser.browser()!.newPage({ viewport: { width: 600, height: 300 } });
  await page.setContent('<!doctype html><html><body></body></html>');
  await page.addStyleTag({ content: await readFile(join(fixture.installed, "dist/styles.css"), "utf8") });
  await checkThemeContrast(page);
  await page.addScriptTag({ content: await bundle.outputs[0].text() });
  await checkTextFieldLabelGeometry(page);
  await checkDialogMount(page);
  await checkDialogForcedColorsBorder(page);
  await checkDialogFocusReach(page);
  await checkDialogAriaHiddenFocus(page);
  await checkRadiosLayout(page, "factory", (name) => console.log(`  ok ${name}`));
  await checkCheckableValues(page, "factory");
  await page.evaluate(() => {
    const state = window as unknown as CoreWindow;
    state.documentListeners = new Map(); state.offsetReads = 0;
    const add = document.addEventListener.bind(document), remove = document.removeEventListener.bind(document);
    document.addEventListener = (type: string, fn: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      if (["pointerup", "pointercancel", "mouseleave"].includes(type)) {
        if (!state.documentListeners.has(type)) state.documentListeners.set(type, new Set());
        state.documentListeners.get(type)!.add(fn);
      }
      add(type, fn, options);
    };
    document.removeEventListener = (type: string, fn: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => {
      state.documentListeners.get(type)?.delete(fn); remove(type, fn, options);
    };
    const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight")!;
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { ...height, get() { state.offsetReads++; return height.get!.call(this); } });
    state.button = state.core.createButton({ text: "Save", variant: "filled" });
    state.button.element.id = "button"; document.body.append(state.button.element);
  });
  await page.locator("#button").hover();
  await page.mouse.down();
  await page.waitForFunction(() => {
    const wave = document.querySelector(".mtrl-ripple-wave");
    return wave && getComputedStyle(wave).animationName === "mtrl-ripple-expand" && Number(getComputedStyle(wave).opacity) > 0;
  });
  assert.equal(await page.evaluate(() => (window as unknown as CoreWindow).offsetReads), 0, "Ripple forced an offsetHeight read");
  const artifacts = resolve("analysis/core"); await mkdir(artifacts, { recursive: true });
  await page.screenshot({ path: join(artifacts, "ripple-pressed.png") });
  await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector(".mtrl-ripple-wave"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.down();
  assert.equal(await page.locator(".mtrl-ripple-wave").evaluate(element => getComputedStyle(element).animationName), "none");
  await page.mouse.up();
  await page.evaluate(() => {
    const state = window as unknown as CoreWindow;
    state.button.destroy();
    for (let i = 0; i < 40; i++) {
      const button = state.core.createButton({ text: "Save" }); document.body.append(button.element);
      button.element.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      if (i % 2) document.dispatchEvent(new MouseEvent("pointerup"));
      button.destroy(); button.destroy();
    }
  });
  await page.waitForTimeout(500); // stays: the listeners are removed on a later task after destroy()
  assert.equal(await page.evaluate(() => [...(window as unknown as CoreWindow).documentListeners.values()].reduce((sum, set) => sum + set.size, 0)), 0);
  assert.equal(await page.locator(".mtrl-ripple-wave").count(), 0);
  await checkRippleIsThePress(page);
  await checkHeldTouch(browser.browser()!, await readFile(join(fixture.installed, "dist/styles.css"), "utf8"), await bundle.outputs[0].text());
  await checkButtonStateLayers(page, artifacts);
  await checkButtonIcon(page);
  await checkChipCellNames(page, artifacts);
  await checkFactoryFocusNames(page, artifacts);
  await checkChips(page, artifacts);
  await checkChipSecondaryTargets(page);
  await checkList(page, artifacts);
  await checkInputBEM(page);
  await checkTextFieldNames(page);
  await checkComposeIconLabel(page);
  await checkTextField(page);
  await checkTextFieldTokens(page);
  await checkTextFieldAnatomy(page, await readFile(join(fixture.installed, "dist/compat/3.16.css"), "utf8"));
  await checkTextFieldPlaceholder(page);
  await checkTextFieldA11y(page);
  await checkTextFieldLatePlacement(page);
  await checkTextFieldLayout(page, "factory");
  await checkTextFieldSearchCancel(page, "factory");
  await checkTextFieldReducedMotion(page, "factory", "reduce");
  await checkMenuOpeners(page);
  await checkMenuOpenerPlacement(page);
  await checkControls(page);
  // These checks also run in WebKit in CI. A local install may have only Chromium.
  let webkitBrowser: Browser | null = null;
  try {
    webkitBrowser = await webkit.launch({ headless: true });
  } catch (error) {
    if (process.env.CI === "true") throw error;
    console.log("core: WebKit is not installed here, chip targets, text field label geometry and radio focus skipped");
  }
  if (webkitBrowser) {
    try {
      const webkitPage = await webkitBrowser.newPage({ viewport: { width: 600, height: 300 } });
      await webkitPage.setContent("<!doctype html><html><body></body></html>");
      await webkitPage.addStyleTag({ content: await readFile(join(fixture.installed, "dist/styles.css"), "utf8") });
      await webkitPage.addScriptTag({ content: await bundle.outputs[0].text() });
      await checkChipSecondaryTargets(webkitPage);
      await checkTextFieldLabelGeometry(webkitPage);
      await checkRadioFocusWithoutRipple(webkitPage);
      await checkButtonIcon(webkitPage);
      await checkCardIconSlot(webkitPage);
    } finally {
      await webkitBrowser.close();
    }
  }
  await checkMenu(page);
  await checkMenuForcedColorsBorder(page);
  await checkMenuDisabledColors(page);
  await checkMenuHiddenItems(page);
  await checkMenuSubmenuSetItems(page);
  await checkMenuVerticalSelectedCheck(page);
  await checkMenuItemFocusRing(page);
  await checkSearch(page);
  await checkSelectMenu(page, "factory");
  await checkSelectMenu(page, "factory-top");
  await checkSelectWidth(page, "factory");
  await checkSelectHiddenOptions(page);
  await checkSelectActiveOptionFocusRing(page);
  await captureMenuDefaultComparisons(page, artifacts);
  await checkTimePicker(page, artifacts);
  await checkCard(page, artifacts);
  // Datepicker must also work with only base + its selective stylesheet.
  await page.locator("style").evaluateAll(elements => elements.forEach(element => element.remove()));
  for (const name of ["base", "datepicker"]) await page.addStyleTag({ content: await readFile(join(fixture.installed, `dist/styles/${name}.css`), "utf8") });
  await page.addStyleTag({ content: await readFile(join(fixture.installed, "dist/themes/baseline.css"), "utf8") });
  await checkDatePicker(page, artifacts);
  // Card's selective stylesheet must agree with the same packed DOM as well.
  await page.locator("style").evaluateAll(elements => elements.forEach(element => element.remove()));
  for (const name of ["base", "card"]) await page.addStyleTag({ content: await readFile(join(fixture.installed, `dist/styles/${name}.css`), "utf8") });
  await page.addStyleTag({ content: await readFile(join(fixture.installed, "dist/themes/baseline.css"), "utf8") });
  await checkCard(page, artifacts);
  // The selective Time Picker stylesheet must style the same public markup.
  await page.locator("style").evaluateAll(elements => elements.forEach(element => element.remove()));
  for (const name of ["base", "timepicker"]) await page.addStyleTag({ content: await readFile(join(fixture.installed, `dist/styles/${name}.css`), "utf8") });
  await page.addStyleTag({ content: await readFile(join(fixture.installed, "dist/themes/baseline.css"), "utf8") });
  await checkTimePicker(page, artifacts);
  console.log("Passed packed ripple animation, reduced motion, the ripple as the press, the button state layer in currentColor, no forced offsetHeight read, and 40 pressed teardown cycles.");
} finally {
  await browser?.close();
  await fixture.cleanup();
}
