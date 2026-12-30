/**
 * Date picker official month and year menu buttons across modal and docked
 * variants and Chromium, Firefox, and WebKit:
 * - Toggling the menu button returns to day view in one press (not three).
 * - Escape in a month or year list returns to day view without closing the
 *   picker, restores focus to the menu button, and a second Escape closes.
 * - Choosing a year returns directly to day view in the same month (clamping
 *   the day to the target month), never to the month list.
 * - Modal and docked header geometry, disabled peer button, 1-column docked
 *   check list vs 3-column modal pill grid, RTL, zoom 1.25, phone viewports
 *   (320, 412), forced colors, reduced motion, min/max disabled months/years,
 *   keyboard-only (Shift+M, Shift+Y, arrows, Home, End, Enter, Escape),
 *   VoiceOver / accessibility tree names, 1900-2100 centered year scroll with
 *   no page scroll jump, deferred entry, custom element hydration, and adapters.
 *
 * Converted from scripts/check-datepicker-menu-buttons.ts: its loop over
 * Chromium, Firefox and WebKit is gone, and each project runs the body once.
 * Its `--engine=` flag only chose the engine, so the project is the engine.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import type createDatePicker from "../src/components/datepicker";
import type createDeferredDatePicker from "../src/components/datepicker/deferred";
import { datepickerElement, type defineDatepicker } from "../src/elements/datepicker";
import { renderElement } from "../src/ssr";
import { engines, expect, test, type Page } from "./fixtures";

let ssrHtml: string;
let ssrDockedCloseHtml: string;
let css: string;
let js: string;

engines("chromium", "firefox", "webkit");

test.use({ plainChromium: true });

test.beforeAll(async () => {
  ssrHtml =
    renderElement(
      "m-datepicker",
      { id: "ssr-modal", variant: "modal", value: "2025-08-15", open: true },
      undefined,
      { styles: "link", cssBase: "/dist/elements/css" },
    ) +
    renderElement(
      "m-datepicker",
      { id: "ssr-docked", variant: "docked", value: "2025-08-15", open: true },
      undefined,
      { styles: "link", cssBase: "/dist/elements/css" },
    );
  ssrDockedCloseHtml = renderElement(
    "m-datepicker",
    { id: "ssr-docked-close", variant: "docked", value: "2025-08-15", open: true, "close-on-select": true },
    undefined,
    { styles: "link", cssBase: "/dist/elements/css" },
  );
  assert.equal(datepickerElement.spec.name, "datepicker");
  assert.ok(
    datepickerElement.spec.attributes &&
      "initial-view" in datepickerElement.spec.attributes,
  );

  css = sass.compileString(
    directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()),
    sassOptions(),
  ).css;

  const bundle = await Bun.build({
    entrypoints: ["datepicker-menu-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [
      {
        name: "datepicker-menu-entry",
        setup(builder) {
          builder.onResolve({ filter: /^datepicker-menu-entry\.ts$/ }, () => ({
            path: resolve("datepicker-menu-entry.ts"),
          }));
          builder.onLoad({ filter: /datepicker-menu-entry\.ts$/ }, () => ({
            loader: "ts",
            contents: `
            import createDatePicker from "./src/components/datepicker";
            import createDeferredDatePicker from "./src/components/datepicker/deferred";
            import { defineDatepicker } from "./src/elements/datepicker";
            Object.assign(window, {
              mtrl: { createDatePicker, createDeferredDatePicker, defineDatepicker },
            });
          `,
          }));
        },
      },
    ],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

type MtrlWindow = Window & {
  mtrl: {
    createDatePicker: typeof createDatePicker;
    createDeferredDatePicker: typeof createDeferredDatePicker;
    defineDatepicker: typeof defineDatepicker;
  };
  picker: ReturnType<typeof createDatePicker>;
};

// The script's --engine= flag only chose the engine: the project is the engine now (step 8).
// removed: assert(requested in engines, `Unknown engine: ${requested}`);
test.use({ contextOptions: { viewport: { width: 900, height: 800 } } });

test("date picker menu buttons", async ({ page, browserName }) => {
  const failures: string[] = [];

  await page.setContent(
    `<!doctype html><html lang="en" data-theme="baseline"><head><style>${css}</style><style>body{margin:0;padding:24px}</style></head><body><div id="stage"></div></body></html>`,
  );
  await page.addScriptTag({ content: js });

  for (const variant of ["modal", "docked"] as const) {
    for (const selectionMode of ["single", "range"] as const) {
      // 1. Toggle menu button to open and press once more to return to day view
      const toggleResult = await page.evaluate(
        ({ v, mode }) => {
          const w = window as unknown as MtrlWindow;
          const stage = document.getElementById("stage")!;
          stage.replaceChildren();
          const picker = w.mtrl.createDatePicker({
            variant: v,
            selectionMode: mode,
            value: mode === "range" ? ["2025-08-10", "2025-08-15"] : "2025-08-15",
            animate: false,
          });
          stage.append(picker.element);
          picker.open();
          const dialog = picker.element.querySelector("dialog")!;
          const menuAction = v === "modal" ? "year" : "month";
          const menuBtnBefore = dialog.querySelector<HTMLButtonElement>(
            `[data-action="${menuAction}"]`,
          );
          const expandedBefore = menuBtnBefore?.getAttribute("aria-expanded");
          menuBtnBefore?.click();
          const viewAfterFirstClick = picker.calendar.getCurrentView();
          const menuBtnOpen = dialog.querySelector<HTMLButtonElement>(
            `[data-action="${menuAction}"]`,
          );
          const expandedOpen = menuBtnOpen?.getAttribute("aria-expanded");
          const arrowsWhileOpen = dialog.querySelectorAll(
            '[data-action="prev"], [data-action="next"], [data-action="prev-year"], [data-action="next-year"]',
          ).length;
          menuBtnOpen?.click();
          const viewAfterSecondClick = picker.calendar.getCurrentView();
          const menuBtnAfter = dialog.querySelector<HTMLButtonElement>(
            `[data-action="${menuAction}"]`,
          );
          const expandedAfter = menuBtnAfter?.getAttribute("aria-expanded");
          const focusOnMenuBtn = document.activeElement === menuBtnAfter;
          picker.destroy();
          return {
            expandedBefore,
            viewAfterFirstClick,
            expandedOpen,
            arrowsWhileOpen,
            viewAfterSecondClick,
            expandedAfter,
            focusOnMenuBtn,
          };
        },
        { v: variant, mode: selectionMode },
      );

      if (
        toggleResult.expandedBefore !== "false" ||
        toggleResult.viewAfterFirstClick !== (variant === "modal" ? "year" : "month") ||
        toggleResult.expandedOpen !== "true" ||
        toggleResult.arrowsWhileOpen !== 0 ||
        toggleResult.viewAfterSecondClick !== "day" ||
        toggleResult.expandedAfter !== "false" ||
        !toggleResult.focusOnMenuBtn
      ) {
        failures.push(
          `${browserName} ${variant} ${selectionMode} toggle: ${JSON.stringify(toggleResult)}`,
        );
      }

      // 2. Escape in list returns to day view without closing; held repeat stays open; fresh Escape after keyup closes
      await page.evaluate(
        ({ v, mode }) => {
          const w = window as unknown as MtrlWindow;
          const stage = document.getElementById("stage")!;
          stage.replaceChildren();
          w.picker = w.mtrl.createDatePicker({
            variant: v,
            selectionMode: mode,
            value: mode === "range" ? ["2025-08-10", "2025-08-15"] : "2025-08-15",
            animate: false,
          });
          stage.append(w.picker.element);
          w.picker.open();
          const action = v === "modal" ? "year" : "month";
          w.picker.element.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)?.click();
        },
        { v: variant, mode: selectionMode },
      );

      await page.keyboard.down("Escape");
      const afterFirstEscape = await page.evaluate((v) => {
        const w = window as unknown as MtrlWindow;
        const action = v === "modal" ? "year" : "month";
        const menuBtn = w.picker.element.querySelector<HTMLButtonElement>(
          `[data-action="${action}"]`,
        );
        return {
          open: w.picker.isOpen(),
          view: w.picker.calendar.getCurrentView(),
          focusOnMenuBtn: document.activeElement === menuBtn,
        };
      }, variant);

      // Held Escape repeat must NOT close the picker
      await page.keyboard.down("Escape");
      const afterHeldRepeat = await page.evaluate(() => {
        const w = window as unknown as MtrlWindow;
        return { open: w.picker.isOpen(), view: w.picker.calendar.getCurrentView() };
      });
      await page.keyboard.up("Escape");

      await page.keyboard.press("Escape");
      const afterSecondEscape = await page.evaluate(() => {
        const w = window as unknown as MtrlWindow;
        const open = w.picker.isOpen();
        w.picker.destroy();
        return { open };
      });

      if (
        !afterFirstEscape.open ||
        afterFirstEscape.view !== "day" ||
        !afterFirstEscape.focusOnMenuBtn ||
        !afterHeldRepeat.open ||
        afterHeldRepeat.view !== "day" ||
        afterSecondEscape.open
      ) {
        failures.push(
          `${browserName} ${variant} ${selectionMode} Escape: first=${JSON.stringify(afterFirstEscape)} repeat=${JSON.stringify(afterHeldRepeat)} second=${JSON.stringify(afterSecondEscape)}`,
        );
      }

      // 3. Year choice goes directly to day view in the same month (clamping Feb 29 -> Feb 28)
      const yearChoiceResult = await page.evaluate(
        ({ v, mode }) => {
          const w = window as unknown as MtrlWindow;
          const stage = document.getElementById("stage")!;
          stage.replaceChildren();
          const picker = w.mtrl.createDatePicker({
            variant: v,
            selectionMode: mode,
            value: mode === "range" ? ["2024-02-29", "2024-03-05"] : "2024-02-29",
            animate: false,
          });
          stage.append(picker.element);
          picker.open();
          const dialog = picker.element.querySelector("dialog")!;
          dialog.querySelector<HTMLButtonElement>('[data-action="year"]')?.click();
          const viewBefore = picker.calendar.getCurrentView();
          dialog.querySelector<HTMLButtonElement>('[data-year="2025"]')?.click();
          const viewAfter = picker.calendar.getCurrentView();
          const hasFeb2025Day = !!dialog.querySelector('[data-date="2025-02-28"][tabindex="0"]');
          const yearBtn = dialog.querySelector<HTMLButtonElement>('[data-action="year"]');
          const focusOnYearBtn = document.activeElement === yearBtn;
          picker.destroy();
          return { viewBefore, viewAfter, hasFeb2025Day, focusOnYearBtn };
        },
        { v: variant, mode: selectionMode },
      );

      if (
        yearChoiceResult.viewBefore !== "year" ||
        yearChoiceResult.viewAfter !== "day" ||
        !yearChoiceResult.hasFeb2025Day ||
        !yearChoiceResult.focusOnYearBtn
      ) {
        failures.push(
          `${browserName} ${variant} ${selectionMode} year->day: ${JSON.stringify(yearChoiceResult)}`,
        );
      }
    }
  }

  // 4. Official M3 anatomy & geometry in LTR and RTL (modal and docked)
  for (const dir of ["ltr", "rtl"] as const) {
    const geo = await page.evaluate((d) => {
      document.documentElement.dir = d;
      const w = window as unknown as MtrlWindow;
      const stage = document.getElementById("stage")!;
      stage.replaceChildren();

      // Modal anatomy & geometry
      const modalPicker = w.mtrl.createDatePicker({
        variant: "modal",
        value: "2025-08-15",
        animate: false,
      });
      stage.append(modalPicker.element);
      modalPicker.open();
      const mDialog = modalPicker.element.querySelector("dialog")!;
      const mDialogRect = mDialog.getBoundingClientRect();
      const mHeaderRect = mDialog
        .querySelector(".mtrl-datepicker__header")!
        .getBoundingClientRect();
      const mMenuBtn = mDialog.querySelector<HTMLButtonElement>(".mtrl-datepicker__year-menu")!;
      const mMenuRect = mMenuBtn.getBoundingClientRect();
      const mTextRange = document.createRange();
      mTextRange.selectNodeContents(mMenuBtn.firstChild!);
      const mLabelRect = mTextRange.getBoundingClientRect();
      const mNext = mDialog.querySelector<HTMLButtonElement>('[data-action="next"]')!;
      const mNextRect = mNext.getBoundingClientRect();
      const mTargetExtension = (parseFloat(getComputedStyle(mNext, "::after").width) - mNextRect.width) / 2;
      const mStartEdge =
        d === "ltr" ? mMenuRect.left - mDialogRect.left : mDialogRect.right - mMenuRect.right;
      const mLabelEdge =
        d === "ltr" ? mLabelRect.left - mDialogRect.left : mDialogRect.right - mLabelRect.right;
      const mEndEdge =
        d === "ltr" ? mDialogRect.right - mNextRect.right - mTargetExtension : mNextRect.left - mDialogRect.left - mTargetExtension;

      mMenuBtn.click();
      const mMenuBtnOpen = mDialog.querySelector<HTMLButtonElement>(
        ".mtrl-datepicker__year-menu",
      )!;
      const mArrowTransform = getComputedStyle(mMenuBtnOpen.querySelector("svg")!).transform;
      const mYears = mDialog.querySelector<HTMLElement>(".mtrl-datepicker__years")!;
      const mYearsHeight = mYears.getBoundingClientRect().height;
      const mYearsDivider = getComputedStyle(mYears).borderBottomWidth;
      const mSelectedYear = mYears.querySelector<HTMLElement>('[aria-pressed="true"]')!;
      const mPillStyle = getComputedStyle(mSelectedYear);
      const mPillWidth = mPillStyle.width;
      const mPillHeight = mPillStyle.height;
      const mManyItems = Array.from(mYears.querySelectorAll<HTMLElement>("[data-year]"));
      const mManyRow0Top = mManyItems[0]!.offsetTop;
      const mManyRowPitch = mManyItems[3]!.offsetTop - mManyItems[0]!.offsetTop;
      const mManyRowHeight = mManyItems[0]!.offsetHeight;

      // API month view in modal returns to day when clicking year-menu
      modalPicker.calendar.showMonthView();
      const mApiMonthView = modalPicker.calendar.getCurrentView();
      mDialog.querySelector<HTMLButtonElement>(".mtrl-datepicker__year-menu")!.click();
      const mApiReturnView = modalPicker.calendar.getCurrentView();
      modalPicker.destroy();

      // Modal with few years (2020-2025, 2 rows): must stay at 52px pitch from top (16px) with no stretching
      const fewModalPicker = w.mtrl.createDatePicker({
        variant: "modal",
        value: "2025-08-15",
        minDate: "2020-01-01",
        maxDate: "2025-12-31",
        animate: false,
      });
      stage.append(fewModalPicker.element);
      fewModalPicker.open();
      fewModalPicker.element
        .querySelector<HTMLButtonElement>(".mtrl-datepicker__year-menu")!
        .click();
      const mFewItems = Array.from(
        fewModalPicker.element.querySelectorAll<HTMLElement>(".mtrl-datepicker__years [data-year]"),
      );
      const mFewRow0Top = mFewItems[0]!.offsetTop;
      const mFewRowPitch = mFewItems[3]!.offsetTop - mFewItems[0]!.offsetTop;
      const mFewRowHeight = mFewItems[0]!.offsetHeight;
      const mFewItem0Rect = mFewItems[0]!.getBoundingClientRect();
      const mFewAfter = getComputedStyle(mFewItems[0]!, "::after");
      const mFewHitTargetHeight =
        mFewItem0Rect.height - parseFloat(mFewAfter.top) - parseFloat(mFewAfter.bottom);
      const mFewHitCenterX = mFewItem0Rect.left + mFewItem0Rect.width / 2;
      const mFewHitTopEdge =
        document.elementFromPoint(mFewHitCenterX, mFewItem0Rect.top - 5) === mFewItems[0];
      const mFewHitBottomEdge =
        document.elementFromPoint(mFewHitCenterX, mFewItem0Rect.bottom + 5) === mFewItems[0];
      stage.style.zoom = "1.25";
      const mZoomItem0Rect = mFewItems[0]!.getBoundingClientRect();
      const mZoomCenterX = mZoomItem0Rect.left + mZoomItem0Rect.width / 2;
      const mZoomHitTopEdge =
        document.elementFromPoint(mZoomCenterX, mZoomItem0Rect.top - 6) === mFewItems[0];
      const mZoomHitBottomEdge =
        document.elementFromPoint(mZoomCenterX, mZoomItem0Rect.bottom + 6) === mFewItems[0];
      stage.style.zoom = "";
      fewModalPicker.destroy();

      // Docked anatomy & geometry
      const dockedPicker = w.mtrl.createDatePicker({
        variant: "docked",
        value: "2025-08-15",
        animate: false,
      });
      stage.append(dockedPicker.element);
      dockedPicker.open();
      const dDialog = dockedPicker.element.querySelector("dialog")!;
      const dDialogRect = dDialog.getBoundingClientRect();
      const dHeaderRect = dDialog
        .querySelector(".mtrl-datepicker__header")!
        .getBoundingClientRect();
      const dMonthBtn = dDialog.querySelector<HTMLButtonElement>(
        ".mtrl-datepicker__month-selector",
      )!;
      const dYearBtn = dDialog.querySelector<HTMLButtonElement>(
        ".mtrl-datepicker__year-selector",
      )!;
      const dPrevBtn = dDialog.querySelector<HTMLButtonElement>('[data-action="prev"]')!;
      const dNextBtn = dDialog.querySelector<HTMLButtonElement>('[data-action="next"]')!;
      const dPrevYearBtn = dDialog.querySelector<HTMLButtonElement>('[data-action="prev-year"]')!;
      const dNextYearBtn = dDialog.querySelector<HTMLButtonElement>('[data-action="next-year"]')!;
      const startDist = (rect: DOMRect) =>
        d === "ltr" ? rect.left - dDialogRect.left : dDialogRect.right - rect.right;
      const centerDist = (rect: DOMRect) =>
        d === "ltr"
          ? (rect.left + rect.right) / 2 - dDialogRect.left
          : dDialogRect.right - (rect.left + rect.right) / 2;
      const textStartDist = (node: Node) => {
        const r = document.createRange();
        r.selectNodeContents(node);
        return startDist(r.getBoundingClientRect());
      };
      const dPrevSvgRect = dPrevBtn.querySelector("svg")!.getBoundingClientRect();
      const dNextSvgRect = dNextBtn.querySelector("svg")!.getBoundingClientRect();
      const dPrevYearSvgRect = dPrevYearBtn.querySelector("svg")!.getBoundingClientRect();
      const dNextYearSvgRect = dNextYearBtn.querySelector("svg")!.getBoundingClientRect();
      const arrowButtons = [dPrevBtn, dNextBtn, dPrevYearBtn, dNextYearBtn];
      const targetBoxes = () => Object.fromEntries(arrowButtons.map(button => {
        const { x, y, width, height } = button.getBoundingClientRect();
        const hit = getComputedStyle(button, "::after");
        const targetWidth = Number.parseFloat(hit.width);
        const targetHeight = Number.parseFloat(hit.height);
        const cx = x + width / 2;
        const cy = y + height / 2;
        // Sample one pixel inside each edge so integer hit-test rounding
        // does not pick the neighbouring control at a shared boundary.
        const takesEdges = [[cx - 23, cy], [cx + 23, cy], [cx, cy - 23], [cx, cy + 23]]
          .every(([px, py]) => button.contains(document.elementFromPoint(px!, py!)));
        return [button.dataset.action!, { x, y, width, height, targetWidth, targetHeight, takesEdges }];
      }));
      const targetsAre48 = (boxes: ReturnType<typeof targetBoxes>) =>
        Object.values(boxes).every(({ targetWidth, targetHeight, takesEdges }) =>
          Math.abs(targetWidth - 48) < 0.02 && Math.abs(targetHeight - 48) < 0.02 && takesEdges);
      const dTargets = targetBoxes();
      const dAllTargets48 = targetsAre48(dTargets);
      // Measure the label itself, independent of how flex lays out its siblings.
      const labelWidth = (button: HTMLButtonElement): number => {
        const range = document.createRange();
        range.selectNodeContents(button.firstChild!);
        return range.getBoundingClientRect().width;
      };
      const dMonthTextWidth = labelWidth(dMonthBtn);
      const dYearTextWidth = labelWidth(dYearBtn);
      const dAllGlyphs24 = [dPrevSvgRect, dNextSvgRect, dPrevYearSvgRect, dNextYearSvgRect].every(
        (r) => Math.round(r.width) === 24 && Math.round(r.height) === 24,
      );
      const dPrevGlyphEdge = Math.round(startDist(dPrevSvgRect));
      const dNextYearGlyphEndEdge = Math.round(
        d === "ltr"
          ? dDialogRect.right - dNextYearSvgRect.right
          : dNextYearSvgRect.left - dDialogRect.left,
      );
      const dPrevCenter = Math.round(centerDist(dPrevSvgRect));
      const dNextCenter = Math.round(centerDist(dNextSvgRect));
      const dPrevYearCenter = Math.round(centerDist(dPrevYearSvgRect));
      const dNextYearCenter = Math.round(centerDist(dNextYearSvgRect));
      const dMonthLabelDay = Math.round(textStartDist(dMonthBtn.firstChild!));
      const dYearLabelDay = Math.round(textStartDist(dYearBtn.firstChild!));
      // Vertical 20/24/30 in day view: 20px above 24px arrow/text row, 30px below to 24px weekday text row
      const dRowTop = Math.round(dPrevSvgRect.top - dDialogRect.top);
      const dRowHeight = Math.round(dPrevSvgRect.height);
      const dWeekday = dDialog.querySelector<HTMLElement>(".mtrl-datepicker__weekday")!;
      const dWeekdayRange = document.createRange();
      dWeekdayRange.selectNodeContents(dWeekday);
      const dWeekdayTextRect = dWeekdayRange.getBoundingClientRect();
      const dBelowRowToWeekday = Math.round(dWeekdayTextRect.top - dPrevSvgRect.bottom);
      const dDayArrows = dDialog.querySelectorAll(
        '[data-action="prev"], [data-action="next"], [data-action="prev-year"], [data-action="next-year"]',
      ).length;
      const dMonthText = dMonthBtn.textContent;
      const dYearText = dYearBtn.textContent;
      const dMonthHeight = dMonthBtn.getBoundingClientRect().height;
      const dIconWidth = dMonthBtn.querySelector("svg")!.getBoundingClientRect().width;

      // A wider face can spend more than the default 63px year selector slot.
      const selectors = [dMonthBtn, dYearBtn];
      selectors.forEach(button => { button.style.letterSpacing = "1px"; });
      const dWideTargets = targetBoxes();
      const dWideTargets48 = targetsAre48(dWideTargets);
      const dWideChevronsInside = selectors.every(button => {
        const box = button.getBoundingClientRect();
        const icon = button.querySelector("svg")!.getBoundingClientRect();
        return icon.left >= box.left - 0.02 && icon.right <= box.right + 0.02;
      });
      selectors.forEach(button => { button.style.letterSpacing = ""; });

      // Prev-year / next-year stepping in docked day view
      dNextYearBtn.click();
      const dYearAfterNext = dDialog.querySelector(".mtrl-datepicker__year-selector")!.textContent;
      dDialog.querySelector<HTMLButtonElement>('[data-action="prev-year"]')!.click();
      const dYearAfterPrev = dDialog.querySelector(".mtrl-datepicker__year-selector")!.textContent;

      // Open month list in docked
      dDialog.querySelector<HTMLButtonElement>(".mtrl-datepicker__month-selector")!.click();
      const dMonthBtnInMonthList = dDialog.querySelector<HTMLButtonElement>(
        ".mtrl-datepicker__month-selector",
      )!;
      const dYearBtnWhileMonthOpen = dDialog.querySelector<HTMLButtonElement>(
        ".mtrl-datepicker__year-selector",
      )!;
      const dMonthLabelMonthList = Math.round(textStartDist(dMonthBtnInMonthList.firstChild!));
      const dYearLabelMonthList = Math.round(textStartDist(dYearBtnWhileMonthOpen.firstChild!));
      const dPeerDisabled = dYearBtnWhileMonthOpen.disabled;
      const dPeerHasSvg = !!dYearBtnWhileMonthOpen.querySelector("svg");
      const dMonths = dDialog.querySelector<HTMLElement>(".mtrl-datepicker__months")!;
      const dMonthsDivider = getComputedStyle(dMonths).borderTopWidth;
      const dSelectedMonth = dMonths.querySelector<HTMLElement>('[aria-pressed="true"]')!;
      const dUnselectedMonth = dMonths.querySelector<HTMLElement>('[aria-pressed="false"]')!;
      const dSelectedHasCheck = !!dSelectedMonth.querySelector("svg");
      const dUnselectedHasCheck = !!dUnselectedMonth.querySelector("svg");
      const dSelectedMonthText = dSelectedMonth.textContent;
      const dSelectedMonthHeight = dSelectedMonth.getBoundingClientRect().height;
      const dCheckRect = dSelectedMonth.querySelector("svg")!.getBoundingClientRect();
      const dCheckEdge = Math.round(startDist(dCheckRect));
      const dCheckSize = Math.round(dCheckRect.width);

      const sTextRange = document.createRange();
      sTextRange.selectNode(Array.from(dSelectedMonth.childNodes).find(node => node.nodeType === Node.TEXT_NODE)!);
      const uTextRange = document.createRange();
      uTextRange.selectNode(Array.from(dUnselectedMonth.childNodes).find(node => node.nodeType === Node.TEXT_NODE)!);
      const sRect = dSelectedMonth.getBoundingClientRect();
      const uRect = dUnselectedMonth.getBoundingClientRect();
      const sLabelOffset =
        d === "ltr"
          ? sTextRange.getBoundingClientRect().left - sRect.left
          : sRect.right - sTextRange.getBoundingClientRect().right;
      const uLabelOffset =
        d === "ltr"
          ? uTextRange.getBoundingClientRect().left - uRect.left
          : uRect.right - uTextRange.getBoundingClientRect().right;

      // Also check year list open label stability
      dMonthBtnInMonthList.click();
      dDialog.querySelector<HTMLButtonElement>(".mtrl-datepicker__year-selector")!.click();
      const dMonthBtnInYearList = dDialog.querySelector<HTMLButtonElement>(
        ".mtrl-datepicker__month-selector",
      )!;
      const dYearBtnInYearList = dDialog.querySelector<HTMLButtonElement>(
        ".mtrl-datepicker__year-selector",
      )!;
      const dMonthLabelYearList = Math.round(textStartDist(dMonthBtnInYearList.firstChild!));
      const dYearLabelYearList = Math.round(textStartDist(dYearBtnInYearList.firstChild!));
      // The disabled month menu button keeps its 18px dropdown icon painted
      // on-surface at opacity 0.38 (md.comp.date-picker.docked.menu-button.disabled.icon.{color,opacity}).
      const dMonthDisabledInYearList = dMonthBtnInYearList.disabled;
      const dMonthDisabledSvg = dMonthBtnInYearList.querySelector("svg");
      const dMonthDisabledIconWidth = dMonthDisabledSvg
        ? Math.round(dMonthDisabledSvg.getBoundingClientRect().width) : 0;
      const dMonthDisabledIconHeight = dMonthDisabledSvg
        ? Math.round(dMonthDisabledSvg.getBoundingClientRect().height) : 0;
      let dMonthDisabledIconColor = "";
      let dMonthDisabledIconColorMatches = false;
      if (dMonthDisabledSvg) {
        const probe = document.createElement("span");
        probe.style.color =
          "color-mix(in srgb, var(--mtrl-sys-color-on-surface) 38%, transparent)";
        document.body.append(probe);
        dMonthDisabledIconColor = getComputedStyle(dMonthDisabledSvg).color;
        dMonthDisabledIconColorMatches =
          dMonthDisabledIconColor === getComputedStyle(probe).color;
        probe.remove();
      }

      dockedPicker.destroy();
      document.documentElement.dir = "ltr";

      return {
        mDialogWidth: mDialogRect.width,
        mHeaderHeight: mHeaderRect.height,
        mMenuHeight: mMenuRect.height,
        mStartEdge: Math.round(mStartEdge),
        mLabelEdge: Math.round(mLabelEdge),
        mEndEdge: Math.round(mEndEdge),
        mArrowRotated: mArrowTransform !== "none",
        mYearsHeight,
        mYearsDivider,
        mPillWidth,
        mPillHeight,
        mManyRow0Top,
        mManyRowPitch,
        mManyRowHeight,
        mFewRow0Top,
        mFewRowPitch,
        mFewRowHeight,
        mFewHitTargetHeight,
        mFewHitTopEdge,
        mFewHitBottomEdge,
        mZoomHitTopEdge,
        mZoomHitBottomEdge,
        mApiMonthView,
        mApiReturnView,
        dDialogWidth: dDialogRect.width,
        dHeaderHeight: dHeaderRect.height,
        dAllTargets48,
        dTargets,
        dWideTargets,
        dWideTargets48,
        dWideChevronsInside,
        dMonthTextWidth,
        dYearTextWidth,
        dAllGlyphs24,
        dPrevGlyphEdge,
        dNextYearGlyphEndEdge,
        dPrevCenter,
        dNextCenter,
        dPrevYearCenter,
        dNextYearCenter,
        dMonthLabelDay,
        dMonthLabelMonthList,
        dMonthLabelYearList,
        dYearLabelDay,
        dYearLabelMonthList,
        dYearLabelYearList,
        dRowTop,
        dRowHeight,
        dBelowRowToWeekday,
        dDayArrows,
        dMonthText,
        dYearText,
        dMonthHeight,
        dIconWidth,
        dYearAfterNext,
        dYearAfterPrev,
        dPeerDisabled,
        dPeerHasSvg,
        dMonthDisabledInYearList,
        dMonthDisabledIconWidth,
        dMonthDisabledIconHeight,
        dMonthDisabledIconColor,
        dMonthDisabledIconColorMatches,
        dMonthsDivider,
        dSelectedHasCheck,
        dUnselectedHasCheck,
        dSelectedMonthText,
        dSelectedMonthHeight,
        dCheckEdge,
        dCheckSize,
        sLabelOffset: Math.round(sLabelOffset),
        uLabelOffset: Math.round(uLabelOffset),
      };
    }, dir);

    // Two 48px arrows plus the label with 8px padding, 4px gap and 18px dropdown.
    const monthGroup = Math.max(dir === "ltr" ? 159 : 167, 126 + geo.dMonthTextWidth);
    const yearGroup = Math.max(dir === "ltr" ? 167 : 159, 126 + geo.dYearTextWidth);
    const expectedYearLabel = Math.round(360 - yearGroup + 56);
    const expectedNextCenter = Math.round(monthGroup - 24);
    const expectedPrevYearCenter = Math.round(360 - yearGroup + 24);
    if (
      geo.mDialogWidth !== 360 ||
      geo.mHeaderHeight !== 56 ||
      geo.mMenuHeight !== 40 ||
      geo.mStartEdge !== 18 ||
      geo.mLabelEdge !== 24 ||
      geo.mEndEdge !== 12 ||
      !geo.mArrowRotated ||
      geo.mYearsHeight !== 288 ||
      geo.mYearsDivider !== "1px" ||
      geo.mPillWidth !== "72px" ||
      geo.mPillHeight !== "36px" ||
      geo.mManyRow0Top !== 16 ||
      geo.mManyRowPitch !== 52 ||
      geo.mManyRowHeight !== 36 ||
      geo.mFewRow0Top !== 16 ||
      geo.mFewRowPitch !== 52 ||
      geo.mFewRowHeight !== 36 ||
      geo.mFewHitTargetHeight !== 48 ||
      !geo.mFewHitTopEdge ||
      !geo.mFewHitBottomEdge ||
      !geo.mZoomHitTopEdge ||
      !geo.mZoomHitBottomEdge ||
      geo.mApiMonthView !== "month" ||
      geo.mApiReturnView !== "day" ||
      geo.dDialogWidth !== 360 ||
      geo.dHeaderHeight !== 64 ||
      !geo.dAllTargets48 ||
      !geo.dWideTargets48 ||
      !geo.dWideChevronsInside ||
      !geo.dAllGlyphs24 ||
      geo.dPrevGlyphEdge !== 12 ||
      geo.dNextYearGlyphEndEdge !== 12 ||
      geo.dPrevCenter !== 24 ||
      geo.dNextCenter !== expectedNextCenter ||
      geo.dPrevYearCenter !== expectedPrevYearCenter ||
      geo.dNextYearCenter !== 336 ||
      geo.dMonthLabelDay !== 56 ||
      geo.dMonthLabelMonthList !== 56 ||
      geo.dMonthLabelYearList !== 56 ||
      Math.abs(geo.dYearLabelDay - expectedYearLabel) > 1 ||
      Math.abs(geo.dYearLabelDay - geo.dYearLabelMonthList) > 1 ||
      Math.abs(geo.dYearLabelDay - geo.dYearLabelYearList) > 1 ||
      geo.dRowTop !== 20 ||
      geo.dRowHeight !== 24 ||
      Math.abs(geo.dBelowRowToWeekday - 30) > 1 ||
      geo.dDayArrows !== 4 ||
      geo.dMonthText !== "Aug" ||
      geo.dYearText !== "2025" ||
      geo.dMonthHeight !== 40 ||
      geo.dIconWidth !== 18 ||
      geo.dYearAfterNext !== "2026" ||
      geo.dYearAfterPrev !== "2025" ||
      !geo.dPeerDisabled ||
      geo.dPeerHasSvg ||
      !geo.dMonthDisabledInYearList ||
      geo.dMonthDisabledIconWidth !== 18 ||
      geo.dMonthDisabledIconHeight !== 18 ||
      !geo.dMonthDisabledIconColorMatches ||
      geo.dMonthsDivider !== "1px" ||
      !geo.dSelectedHasCheck ||
      geo.dUnselectedHasCheck ||
      geo.dSelectedMonthText !== "August" ||
      geo.dSelectedMonthHeight !== 48 ||
      geo.dCheckEdge !== 16 ||
      geo.dCheckSize !== 24 ||
      geo.sLabelOffset !== 56 ||
      geo.uLabelOffset !== 56
    ) {
      failures.push(`${browserName} ${dir} geometry: ${JSON.stringify(geo)}`);
    }
  }

  // 4b. Pointer click vs keyboard focus ring check (no focus ring on 15, August, or 2025 after real mouse click; focus ring present with keyboard)
  for (const v of ["docked", "modal"] as const) {
    await page.evaluate((variant) => {
      const w = window as unknown as MtrlWindow;
      const stage = document.getElementById("stage")!;
      stage.replaceChildren();
      w.picker = w.mtrl.createDatePicker({
        variant,
        value: "2025-08-15",
        animate: false,
      });
      stage.append(w.picker.element);
    }, v);
    // Real mouse click on trigger to open, then real mouse click on year menu button to open year list
    await page.locator('[data-action="open"]').click();
    const dayOutlineAfterMouseOpen = await page.evaluate(() => {
      const day = document.querySelector<HTMLElement>('[data-date="2025-08-15"]')!;
      return getComputedStyle(day, "::after").outlineStyle;
    });
    await page.locator('[data-action="year"]').click();
    const yearOutlineAfterMouseOpen = await page.evaluate(() => {
      const year = document.querySelector<HTMLElement>('[data-year="2025"]')!;
      return getComputedStyle(year).outlineStyle;
    });
    // Keyboard step in year list -> focus ring must show on 2026
    await page.keyboard.press(v === "docked" ? "ArrowDown" : "ArrowRight");
    const yearOutlineAfterKey = await page.evaluate(() => {
      const year = document.querySelector<HTMLElement>('[data-year="2026"]')!;
      return getComputedStyle(year).outlineStyle;
    });
    // Real mouse click on year 2025 -> returns to day view with no focus ring on year menu button
    await page.locator('[data-year="2025"]').click();
    const menuOutlineAfterMouseYearPick = await page.evaluate(() => {
      const btn = document.querySelector<HTMLElement>('[data-action="year"]')!;
      return getComputedStyle(btn).outlineStyle;
    });
    // Keyboard Shift+Y then Escape -> focus ring must show on year menu button
    await page.keyboard.press("Shift+Y");
    await page.keyboard.press("Escape");
    const menuOutlineAfterKeyEscape = await page.evaluate(() => {
      const btn = document.querySelector<HTMLElement>('[data-action="year"]')!;
      return getComputedStyle(btn).outlineStyle;
    });
    // Close and open via an app's own external button activated with Enter key -> focus ring must show
    await page.evaluate(() => {
      const w = window as unknown as MtrlWindow;
      w.picker.close();
      const ext = document.createElement("button");
      ext.id = "ext-open";
      ext.textContent = "External open";
      ext.addEventListener("click", () => w.picker.open());
      document.getElementById("stage")!.prepend(ext);
      ext.focus();
    });
    await page.keyboard.press("Enter");
    const dayOutlineAfterExtKeyOpen = await page.evaluate(() => {
      const day = document.querySelector<HTMLElement>('[data-date="2025-08-15"]')!;
      return getComputedStyle(day, "::after").outlineStyle;
    });
    await page.evaluate(() => (window as unknown as MtrlWindow).picker.destroy());
    if (
      (browserName !== "webkit" && dayOutlineAfterMouseOpen !== "none") ||
      yearOutlineAfterMouseOpen !== "none" ||
      yearOutlineAfterKey !== "solid" ||
      menuOutlineAfterMouseYearPick !== "none" ||
      menuOutlineAfterKeyEscape !== "solid" ||
      dayOutlineAfterExtKeyOpen !== "solid"
    ) {
      failures.push(
        `${browserName} ${v} focus-ring modality: dayMouse=${dayOutlineAfterMouseOpen} yearMouse=${yearOutlineAfterMouseOpen} yearKey=${yearOutlineAfterKey} menuMouse=${menuOutlineAfterMouseYearPick} menuKey=${menuOutlineAfterKeyEscape} extKey=${dayOutlineAfterExtKeyOpen}`,
      );
    }
  }

  // 5. Phone viewports (320, 412) in RTL Finnish WITH 1.25 CSS zoom together (no protruding arrow, disjoint hit targets)
  for (const width of [320, 412] as const) {
    await page.setViewportSize({ width, height: 820 });
    const phoneFit = await page.evaluate((wWidth) => {
      const w = window as unknown as MtrlWindow;
      document.documentElement.dir = "rtl";
      const stage = document.getElementById("stage")!;
      stage.style.padding = "0";
      stage.style.zoom = "1.25";
      stage.replaceChildren();
      const out: Record<string, boolean> = {};
      for (const v of ["modal", "docked"] as const) {
        const picker = w.mtrl.createDatePicker({
          variant: v,
          locale: "fi-FI",
          value: "2025-11-20",
          animate: false,
        });
        stage.append(picker.element);
        picker.open();
        const dialog = picker.element.querySelector("dialog")!;
        const buttons = Array.from(
          dialog.querySelectorAll<HTMLButtonElement>(
            'button[data-action="month"],button[data-action="year"],button[data-action^="prev"],button[data-action^="next"]',
          ),
        );
        const rects = buttons.map((b) => {
          const box = b.getBoundingClientRect();
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return {
            left: box.left,
            right: box.right,
            width: box.width,
            height: box.height,
            hit: !!hit && (hit === b || b.contains(hit)),
          };
        });
        const hits = rects.every((r) => r.hit && r.left >= -1 && r.right <= wWidth + 1);
        const spans = rects.map((r) => [r.left, r.right] as const).sort((a, b) => a[0] - b[0]);
        const disjoint = spans.every((span, i) => i === 0 || span[0] >= spans[i - 1]![1] - 1);
        out[`${v}Hits`] = hits;
        out[`${v}Disjoint`] = disjoint;
        picker.destroy();
      }
      stage.style.zoom = "";
      document.documentElement.dir = "ltr";
      return out;
    }, width);
    if (!phoneFit.modalHits || !phoneFit.modalDisjoint || !phoneFit.dockedHits || !phoneFit.dockedDisjoint) {
      failures.push(`${browserName} phone ${width}px RTL zoom 1.25: ${JSON.stringify(phoneFit)}`);
    }
  }

  // 5b. Disabled year-list view at phone widths in LTR and RTL, 1x and 1.25x zoom,
  // factory and element: the disabled month selector keeps its label width, start
  // alignment and contained 18px icon; the disabled year selector keeps its
  // no-icon geometry; enabled controls keep their label widths and start positions.
  for (const width of [320, 412] as const) {
    await page.setViewportSize({ width, height: 820 });
    const phoneDisabled = await page.evaluate(async () => {
      const w = window as unknown as MtrlWindow;
      w.mtrl.defineDatepicker();
      const stage = document.getElementById("stage")!;
      stage.style.padding = "0";
      document.body.style.padding = "0";
      const out: Array<Record<string, unknown>> = [];
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      };
      const startDist = (label: ReturnType<typeof box>, dialog: ReturnType<typeof box>, dir: string) =>
        dir === "ltr" ? label.left - dialog.left : dialog.right - label.right;
      const frames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const read = (dialog: Element, dir: string) => {
        const dialogBox = box(dialog);
        const month = dialog.querySelector(".mtrl-datepicker__month-selector")!;
        const year = dialog.querySelector(".mtrl-datepicker__year-selector")!;
        const monthLabel = month.querySelector(".mtrl-button__text")!;
        const yearLabel = year.querySelector(".mtrl-button__text")!;
        const monthSvg = month.querySelector("svg");
        const yearSvg = year.querySelector("svg");
        const monthBox = box(month);
        const yearBox = box(year);
        const monthLabelBox = box(monthLabel);
        const yearLabelBox = box(yearLabel);
        const svgBox = monthSvg ? box(monthSvg) : null;
        const range = document.createRange();
        range.selectNodeContents(monthLabel);
        return {
          monthRangeWidth: range.getBoundingClientRect().width,
          monthWrong: (month as HTMLButtonElement).disabled,
          yearWrong: (year as HTMLButtonElement).disabled,
          monthLabelWidth: monthLabelBox.width,
          monthLabelStart: startDist(monthLabelBox, dialogBox, dir),
          monthStart: startDist(monthBox, dialogBox, dir),
          monthInDialog: monthBox.left >= dialogBox.left - 0.5 && monthBox.right <= dialogBox.right + 0.5,
          monthSvgWidth: svgBox?.width ?? 0,
          monthSvgHeight: svgBox?.height ?? 0,
          monthSvgInside: !!svgBox && svgBox.left >= monthBox.left - 0.5 && svgBox.right <= monthBox.right + 0.5,
          monthHasSvg: !!monthSvg,
          yearLabelWidth: yearLabelBox.width,
          yearLabelStart: startDist(yearLabelBox, dialogBox, dir),
          yearInDialog: yearBox.left >= dialogBox.left - 0.5 && yearBox.right <= dialogBox.right + 0.5,
          yearHasSvg: !!yearSvg,
        };
      };
      for (const [dir, locale] of [["ltr", "en-US"], ["rtl", "fi-FI"]] as const) {
        for (const zoom of ["", "1.25"] as const) {
          document.documentElement.dir = dir;
          stage.style.zoom = zoom;
          for (const api of ["factory", "element"] as const) {
            stage.replaceChildren();
            let picker: ReturnType<typeof w.mtrl.createDatePicker>;
            let dialog: Element;
            let element: (HTMLElement & { component: ReturnType<typeof w.mtrl.createDatePicker> }) | undefined;
            if (api === "factory") {
              picker = w.mtrl.createDatePicker({ variant: "docked", locale, value: "2025-11-20", animate: false });
              stage.append(picker.element);
              picker.open();
              dialog = picker.element.querySelector("dialog")!;
            } else {
              element = document.createElement("m-datepicker") as HTMLElement & {
                component: ReturnType<typeof w.mtrl.createDatePicker>;
              };
              element.setAttribute("variant", "docked");
              element.setAttribute("locale", locale);
              element.setAttribute("value", "2025-11-20");
              stage.append(element);
              await frames();
              picker = element.component;
              picker.open();
              dialog = element.shadowRoot!.querySelector("dialog")!;
            }
            await frames();
            const day = read(dialog, dir);
            dialog.querySelector<HTMLButtonElement>(".mtrl-datepicker__month-selector")!.click();
            await frames();
            const monthView = read(dialog, dir);
            dialog.querySelector<HTMLButtonElement>(".mtrl-datepicker__month-selector")!.click();
            await frames();
            dialog.querySelector<HTMLButtonElement>(".mtrl-datepicker__year-selector")!.click();
            await frames();
            const yearView = read(dialog, dir);
            out.push({ width: window.innerWidth, dir, zoom: zoom || "1x", api, day, monthView, yearView });
            if (api === "factory") picker.destroy();
            else { element!.remove(); picker.destroy(); }
          }
        }
      }
      stage.style.zoom = "";
      stage.style.padding = "";
      document.body.style.padding = "";
      document.documentElement.dir = "ltr";
      return out;
    });
    for (const row of phoneDisabled) {
      const day = row.day as Record<string, number>;
      const monthView = row.monthView as Record<string, number>;
      const yearView = row.yearView as Record<string, number>;
      const near = (a: number, b: number, tolerance = 1) => Math.abs(a - b) <= tolerance;
      const scale = row.zoom === "1.25" ? 1.25 : 1;
      const svg = 18 * scale;
      const ok =
        !day.monthWrong && !day.yearWrong &&
        day.monthHasSvg && near(day.monthSvgWidth, svg, 0.5) && near(day.monthSvgHeight, svg, 0.5) &&
        !monthView.monthWrong && monthView.yearWrong && !monthView.yearHasSvg &&
        monthView.monthHasSvg && near(monthView.monthSvgWidth, svg, 0.5) &&
        monthView.monthInDialog && monthView.yearInDialog &&
        monthView.yearLabelWidth > 0 &&
        yearView.monthWrong && !yearView.yearWrong &&
        yearView.monthHasSvg && near(yearView.monthSvgWidth, svg, 0.5) && near(yearView.monthSvgHeight, svg, 0.5) &&
        yearView.monthSvgInside && yearView.monthInDialog &&
        // The enabled year control keeps its button, icon and start position; its
        // label width can already be clipped at the 1.25x phone zoom in the base layout.
        yearView.yearHasSvg && yearView.yearInDialog &&
        // The disabled month selector keeps the base label width: near the day
        // view's enabled width, never collapsed by the added icon. The 20% floor
        // covers font metrics and the zoomed phone header: at 320px/1.25x the
        // next base is 29.8px against a 34.1px day width on Linux fonts and
        // 29.8px against 31.6px on macOS fonts, while the pre-fix collapse was
        // 2.3px (RTL) and 0px (LTR).
        yearView.monthLabelWidth > 0 && yearView.monthLabelWidth >= day.monthLabelWidth * 0.8 &&
        near(yearView.monthLabelStart, monthView.monthLabelStart) &&
        near(yearView.yearLabelStart, monthView.yearLabelStart) &&
        near(yearView.monthStart, monthView.monthStart);
      if (!ok) failures.push(`${browserName} phone ${width}px disabled year-list ${JSON.stringify(row)}`);
    }
  }
  await page.setViewportSize({ width: 900, height: 800 });

  // 6. 1.25 CSS zoom & 1900-2100 year list opening at selected year with no scroll jump
  const zoomAndScroll = await page.evaluate(async () => {
    const w = window as unknown as MtrlWindow;
    const stage = document.getElementById("stage")!;
    stage.replaceChildren();
    const topSpacer = document.createElement("div");
    topSpacer.style.height = "600px";
    const zoomed = document.createElement("div");
    zoomed.style.cssText = "zoom: 1.25";
    const bottomSpacer = document.createElement("div");
    bottomSpacer.style.height = "1600px";
    stage.append(topSpacer, zoomed, bottomSpacer);
    window.scrollTo({ top: 400, behavior: "instant" });
    const scrollBefore = window.scrollY;
    const picker = w.mtrl.createDatePicker({
      variant: "docked",
      value: "2025-08-15",
      animate: false,
    });
    zoomed.append(picker.element);
    picker.open();
    const scrollAfterOpen = window.scrollY;
    picker.element.querySelector<HTMLButtonElement>('[data-action="year"]')!.click();
    const scrollAfterYearOpen = window.scrollY;
    const years = picker.element.querySelector<HTMLElement>(".mtrl-datepicker__years")!;
    const initialYearScrollTop = years.scrollTop;
    await new Promise((r) => requestAnimationFrame(r));
    const settledYearScrollTop = years.scrollTop;
    const selected = years.querySelector<HTMLElement>('[aria-pressed="true"]')!;
    const allYears = years.querySelectorAll("[data-year]");
    const firstYear = allYears[0]?.getAttribute("data-year");
    const lastYear = allYears[allYears.length - 1]?.getAttribute("data-year");
    const offCentre = Math.abs(
      selected.offsetTop + selected.offsetHeight / 2 - (years.scrollTop + years.clientHeight / 2),
    );
    picker.destroy();
    window.scrollTo({ top: 0, behavior: "instant" });
    return {
      scrollBefore,
      scrollAfterOpen,
      scrollAfterYearOpen,
      initialYearScrollTop,
      settledYearScrollTop,
      firstYear,
      lastYear,
      count: allYears.length,
      offCentre,
    };
  });
  if (
    zoomAndScroll.scrollBefore !== 400 ||
    zoomAndScroll.scrollAfterOpen !== 400 ||
    zoomAndScroll.scrollAfterYearOpen !== 400 ||
    zoomAndScroll.initialYearScrollTop <= 0 ||
    zoomAndScroll.initialYearScrollTop !== zoomAndScroll.settledYearScrollTop ||
    zoomAndScroll.firstYear !== "1900" ||
    zoomAndScroll.lastYear !== "2100" ||
    zoomAndScroll.count !== 201 ||
    zoomAndScroll.offCentre > 30
  ) {
    failures.push(`${browserName} zoom 1.25 & 1900-2100 scroll: ${JSON.stringify(zoomAndScroll)}`);
  }

  // 7. Min/max dates (disabled months & paging arrows) & Keyboard-only navigation (Shift+Y, Shift+M, IME, arrows, Home, End, Enter, Escape) & early years 0001-0099
  await page.evaluate(() => {
    const w = window as unknown as MtrlWindow;
    const stage = document.getElementById("stage")!;
    stage.replaceChildren();
    w.picker = w.mtrl.createDatePicker({
      variant: "docked",
      value: "2025-08-15",
      minDate: "2025-03-10",
      maxDate: "2026-10-20",
      animate: false,
    });
    stage.append(w.picker.element);
    w.picker.open();
  });
  const prevYearDisabledAtMin = await page.evaluate(() => {
    const w = window as unknown as MtrlWindow;
    return w.picker.element.querySelector<HTMLButtonElement>('[data-action="prev-year"]')!.disabled;
  });
  await page.keyboard.press("Shift+M");
  const afterShiftM = await page.evaluate(() => {
    const w = window as unknown as MtrlWindow;
    const dialog = w.picker.element.querySelector("dialog")!;
    const months = Array.from(dialog.querySelectorAll<HTMLButtonElement>("[data-month]"));
    const disabledMonths = months.filter((b) => b.disabled).map((b) => Number(b.dataset.month));
    const focusedMonth = (document.activeElement as HTMLElement | null)?.dataset.month;
    return {
      view: w.picker.calendar.getCurrentView(),
      disabledMonths,
      focusedMonth,
    };
  });
  await page.keyboard.press("Home");
  const afterHomeInMonths = await page.evaluate(
    () => (document.activeElement as HTMLElement | null)?.dataset.month,
  );
  await page.keyboard.press("ArrowDown");
  const afterDownInMonths = await page.evaluate(
    () => (document.activeElement as HTMLElement | null)?.dataset.month,
  );
  await page.keyboard.press("Shift+Y");
  const afterShiftY = await page.evaluate(() => {
    const w = window as unknown as MtrlWindow;
    return {
      view: w.picker.calendar.getCurrentView(),
      focusedYear: (document.activeElement as HTMLElement | null)?.dataset.year,
    };
  });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const afterYearEnter = await page.evaluate(() => {
    const w = window as unknown as MtrlWindow;
    const dialog = w.picker.element.querySelector("dialog")!;
    const view = w.picker.calendar.getCurrentView();
    const focusAction = (document.activeElement as HTMLElement | null)?.dataset.action;
    const yearText = dialog.querySelector(".mtrl-datepicker__year-selector")?.textContent;
    const nextYearDisabledAtMax = dialog.querySelector<HTMLButtonElement>('[data-action="next-year"]')!.disabled;
    w.picker.destroy();

    // Early years 0001-0099 check
    const earlyPicker = w.mtrl.createDatePicker({
      variant: "modal",
      value: "0009-06-15",
      minDate: "0001-01-01",
      maxDate: "0099-12-31",
      animate: false,
    });
    document.getElementById("stage")!.append(earlyPicker.element);
    earlyPicker.open();
    // Modal Shift+M must do nothing; Shift+Y with isComposing must do nothing
    const dayEl = earlyPicker.element.querySelector<HTMLElement>('[data-date][tabindex="0"]')!;
    dayEl.dispatchEvent(new KeyboardEvent("keydown", { key: "M", shiftKey: true, bubbles: true, cancelable: true }));
    const modalViewAfterShiftM = earlyPicker.calendar.getCurrentView();
    dayEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Y", shiftKey: true, isComposing: true, bubbles: true, cancelable: true }));
    const modalViewAfterComposing = earlyPicker.calendar.getCurrentView();
    earlyPicker.element.querySelector<HTMLButtonElement>('[data-action="year"]')!.click();
    const earlyYearsDisabled = Array.from(
      earlyPicker.element.querySelectorAll<HTMLButtonElement>("[data-year]"),
    ).filter((b) => b.disabled).length;
    earlyPicker.destroy();

    return {
      view,
      focusAction,
      yearText,
      nextYearDisabledAtMax,
      modalViewAfterShiftM,
      modalViewAfterComposing,
      earlyYearsDisabled,
    };
  });

  if (
    !prevYearDisabledAtMin ||
    afterShiftM.view !== "month" ||
    JSON.stringify(afterShiftM.disabledMonths) !== "[0,1]" ||
    afterShiftM.focusedMonth !== "7" ||
    afterHomeInMonths !== "2" ||
    afterDownInMonths !== "3" ||
    afterShiftY.view !== "year" ||
    afterShiftY.focusedYear !== "2025" ||
    afterYearEnter.view !== "day" ||
    afterYearEnter.focusAction !== "year" ||
    afterYearEnter.yearText !== "2026" ||
    !afterYearEnter.nextYearDisabledAtMax ||
    afterYearEnter.modalViewAfterShiftM !== "day" ||
    afterYearEnter.modalViewAfterComposing !== "day" ||
    afterYearEnter.earlyYearsDisabled !== 0
  ) {
    failures.push(
      `${browserName} min/max & keyboard: prevYearDis=${prevYearDisabledAtMin} ShiftM=${JSON.stringify(afterShiftM)} Home=${afterHomeInMonths} Down=${afterDownInMonths} ShiftY=${JSON.stringify(afterShiftY)} Enter=${JSON.stringify(afterYearEnter)}`,
    );
  }

  // 8. Forced colors, reduced motion, deferred entry, and custom element <m-datepicker>
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  const deferredAndElement = await page.evaluate(async () => {
    const w = window as unknown as MtrlWindow;
    const stage = document.getElementById("stage")!;
    stage.replaceChildren();
    const defPicker = w.mtrl.createDeferredDatePicker({
      variant: "modal",
      value: "2025-08-15",
      animate: false,
    });
    stage.append(defPicker.element);
    defPicker.open();
    for (let i = 0; i < 100 && !defPicker.element.querySelector("[data-date]"); i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const dialog = defPicker.element.querySelector("dialog")!;
    dialog.querySelector<HTMLButtonElement>(".mtrl-datepicker__year-menu")!.click();
    const defYearView = defPicker.calendar.getCurrentView();
    dialog.querySelector<HTMLButtonElement>('[data-year="2026"]')!.click();
    const defReturnView = defPicker.calendar.getCurrentView();
    defPicker.destroy();

    w.mtrl.defineDatepicker();
    const el = document.createElement("m-datepicker") as HTMLElement & {
      component: ReturnType<typeof createDatePicker>;
    };
    el.setAttribute("variant", "modal");
    el.setAttribute("value", "2025-08-15");
    el.setAttribute("open", "");
    stage.append(el);
    await new Promise((r) => requestAnimationFrame(r));
    const elDialog = el.shadowRoot!.querySelector("dialog")!;
    const elMenuText = elDialog.querySelector(".mtrl-datepicker__year-menu")?.textContent;
    elDialog.querySelector<HTMLButtonElement>(".mtrl-datepicker__year-menu")!.click();
    const elYearView = el.component.calendar.getCurrentView();
    elDialog.querySelector<HTMLButtonElement>(".mtrl-datepicker__year-menu")!.click();
    const elDayView = el.component.calendar.getCurrentView();
    el.remove();
    return { defYearView, defReturnView, elMenuText, elYearView, elDayView };
  });
  await page.emulateMedia({ forcedColors: "none", reducedMotion: "no-preference" });

  if (
    deferredAndElement.defYearView !== "year" ||
    deferredAndElement.defReturnView !== "day" ||
    deferredAndElement.elMenuText !== "August 2025" ||
    deferredAndElement.elYearView !== "year" ||
    deferredAndElement.elDayView !== "day"
  ) {
    failures.push(`${browserName} deferred & element: ${JSON.stringify(deferredAndElement)}`);
  }

  // 9. VoiceOver / Accessibility tree names and SSR declarative shadow DOM hydration
  const a11yAndHydrate = await page.evaluate(async (html) => {
    const w = window as unknown as MtrlWindow;
    const stage = document.getElementById("stage")!;
    stage.replaceChildren();

    // French localized accessibility roles & names
    const frModal = w.mtrl.createDatePicker({
      variant: "modal",
      locale: "fr-FR",
      value: "2025-08-15",
      animate: false,
    });
    const frDocked = w.mtrl.createDatePicker({
      variant: "docked",
      locale: "fr-FR",
      value: "2025-08-15",
      animate: false,
    });
    stage.append(frModal.element, frDocked.element);
    frModal.open();
    frDocked.open();
    const frModalBtn = frModal.element.querySelector<HTMLButtonElement>(".mtrl-datepicker__year-menu")!;
    const frModalBtnRole = frModalBtn.tagName.toLowerCase();
    const frModalBtnName = frModalBtn.getAttribute("aria-label")?.toLowerCase();
    const frModalExpanded0 = frModalBtn.getAttribute("aria-expanded");
    const frModalHasPopup = frModalBtn.getAttribute("aria-haspopup");
    frModalBtn.click();
    const frModalGroup = frModal.element.querySelector(".mtrl-datepicker__years")!;
    const frModalGroupRole = frModalGroup.getAttribute("role");
    const frModalGroupLabel = frModalGroup.getAttribute("aria-label");
    const frModalPressed = frModalGroup.querySelector('[data-year="2025"]')?.getAttribute("aria-pressed");

    const frDockedMonthBtn = frDocked.element.querySelector<HTMLButtonElement>(".mtrl-datepicker__month-selector")!;
    const frDockedMonthLabel = frDockedMonthBtn.getAttribute("aria-label")?.toLowerCase();
    const frDockedYearBtn = frDocked.element.querySelector<HTMLButtonElement>(".mtrl-datepicker__year-selector")!;
    const frDockedYearLabel = frDockedYearBtn.getAttribute("aria-label");
    frDockedMonthBtn.click();
    const frDockedMonthGroup = frDocked.element.querySelector(".mtrl-datepicker__months")!;
    const frDockedMonthGroupRole = frDockedMonthGroup.getAttribute("role");
    const frDockedMonthPressed = frDockedMonthGroup.querySelector('[data-month="7"]')?.getAttribute("aria-pressed");
    frModal.destroy();
    frDocked.destroy();

    // SSR Declarative Shadow DOM hydration
    const host = document.createElement("div");
    if (typeof (host as HTMLElement & { setHTMLUnsafe?: (s: string) => void }).setHTMLUnsafe === "function") {
      (host as HTMLElement & { setHTMLUnsafe: (s: string) => void }).setHTMLUnsafe(html);
    } else {
      host.innerHTML = html;
    }
    stage.append(host);
    w.mtrl.defineDatepicker();
    await new Promise((r) => requestAnimationFrame(r));
    const ssrModal = host.querySelector("#ssr-modal") as HTMLElement & {
      component: ReturnType<typeof createDatePicker>;
    };
    const ssrDocked = host.querySelector("#ssr-docked") as HTMLElement & {
      component: ReturnType<typeof createDatePicker>;
    };
    const ssrModalMenu = ssrModal.shadowRoot?.querySelector<HTMLButtonElement>(".mtrl-datepicker__year-menu");
    const ssrModalText = ssrModalMenu?.textContent;
    ssrModalMenu?.click();
    const ssrModalView1 = ssrModal.component.calendar.getCurrentView();
    ssrModal.shadowRoot?.querySelector<HTMLButtonElement>('[data-year="2026"]')?.click();
    const ssrModalView2 = ssrModal.component.calendar.getCurrentView();

    const ssrDockedMonth = ssrDocked.shadowRoot?.querySelector<HTMLButtonElement>(".mtrl-datepicker__month-selector");
    const ssrDockedText = ssrDockedMonth?.textContent;
    ssrDockedMonth?.click();
    const ssrDockedView1 = ssrDocked.component.calendar.getCurrentView();
    ssrDocked.shadowRoot?.querySelector<HTMLButtonElement>(".mtrl-datepicker__month-selector")?.click();
    const ssrDockedView2 = ssrDocked.component.calendar.getCurrentView();
    host.remove();

    return {
      frModalBtnRole,
      frModalBtnName,
      frModalExpanded0,
      frModalHasPopup,
      frModalGroupRole,
      frModalGroupLabel,
      frModalPressed,
      frDockedMonthLabel,
      frDockedYearLabel,
      frDockedMonthGroupRole,
      frDockedMonthPressed,
      ssrModalText,
      ssrModalView1,
      ssrModalView2,
      ssrDockedText,
      ssrDockedView1,
      ssrDockedView2,
    };
  }, ssrHtml);

  if (
    a11yAndHydrate.frModalBtnRole !== "button" ||
    a11yAndHydrate.frModalBtnName !== "août 2025, select year" ||
    a11yAndHydrate.frModalExpanded0 !== "false" ||
    a11yAndHydrate.frModalHasPopup !== null ||
    a11yAndHydrate.frModalGroupRole !== "group" ||
    a11yAndHydrate.frModalGroupLabel !== "Choose year" ||
    a11yAndHydrate.frModalPressed !== "true" ||
    a11yAndHydrate.frDockedMonthLabel !== "août, select month" ||
    a11yAndHydrate.frDockedYearLabel !== "2025, Select year" ||
    a11yAndHydrate.frDockedMonthGroupRole !== "group" ||
    a11yAndHydrate.frDockedMonthPressed !== "true" ||
    a11yAndHydrate.ssrModalText !== "August 2025" ||
    a11yAndHydrate.ssrModalView1 !== "year" ||
    a11yAndHydrate.ssrModalView2 !== "day" ||
    a11yAndHydrate.ssrDockedText !== "Aug" ||
    a11yAndHydrate.ssrDockedView1 !== "month" ||
    a11yAndHydrate.ssrDockedView2 !== "day"
  ) {
    failures.push(`${browserName} a11y & SSR hydrate: ${JSON.stringify(a11yAndHydrate)}`);
  }

  console.log(`${browserName}: all datepicker menu button checks passed (failures: ${failures.length})`);

  assert.deepEqual(failures, [], `Date picker menu buttons failures:\n${failures.join("\n")}`);
});

// A new page for each action keeps the custom element registry empty until
// the browser has parsed the server's declarative shadow root.
for (const action of ["Escape", "outside click", "day selection", "open attribute removal"]) {
  test(`server-rendered docked calendar stays open through upgrade and closes on ${action}`, async ({ page }) => {
    await page.setContent(`<!doctype html><html lang="en"><body><input id="outside" aria-label="Outside">${ssrDockedCloseHtml}</body></html>`);
    const host = page.locator("m-datepicker");
    const state = () => page.evaluate(() => {
      const picker = document.querySelector("m-datepicker")!;
      const root = picker.shadowRoot!;
      return {
        defined: picker.matches(":defined"),
        api: picker.component?.isOpen() ?? null,
        open: picker.hasAttribute("open"),
        dialog: root.querySelector("dialog")!.open,
        expanded: root.querySelector('[data-action="open"]')!.getAttribute("aria-expanded"),
      };
    });
    const outside = page.locator("#outside");
    await outside.focus();
    expect(await state()).toEqual({ defined: false, api: null, open: true, dialog: true, expanded: "true" });
    await expect(outside).toBeFocused();

    await page.addScriptTag({ content: js });
    await page.evaluate(() => { (window as unknown as MtrlWindow).mtrl.defineDatepicker(); });
    expect(await state()).toEqual({ defined: true, api: true, open: true, dialog: true, expanded: "true" });
    await expect(outside).toBeFocused();
    const trigger = host.locator('[data-action="open"]');
    if (action === "Escape") {
      const day = host.locator('[data-date="2025-08-15"]');
      await day.focus();
      await expect(day).toBeFocused();
      await page.keyboard.press("Escape");
    } else if (action === "outside click") {
      await host.locator('[data-date="2025-08-15"]').focus();
      await outside.click();
    } else if (action === "open attribute removal") {
      await host.evaluate(element => element.removeAttribute("open"));
    } else {
      const day = host.locator('[data-date="2025-08-20"]');
      await day.focus();
      await day.click();
    }

    expect(await state()).toEqual({ defined: true, api: false, open: false, dialog: false, expanded: "false" });
    await expect(host).toHaveJSProperty("value", action === "day selection" ? "2025-08-20" : "2025-08-15");
    await expect(action === "Escape" || action === "day selection" ? trigger : outside).toBeFocused();
    if (action === "Escape") {
      await trigger.press("Enter");
      await expect(host.locator('[data-date="2025-08-15"]')).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
    }
  });
}

test("Tab behaves the same when a docked calendar is opened by markup or a user", async ({ page }) => {
  await page.setContent(`<!doctype html><html lang="en"><body><input id="outside" aria-label="Outside">${ssrDockedCloseHtml}</body></html>`);
  const outside = page.locator("#outside");
  await outside.focus();
  await page.addScriptTag({ content: js });
  await page.evaluate(() => { (window as unknown as MtrlWindow).mtrl.defineDatepicker(); });

  const host = page.locator("m-datepicker");
  const trigger = host.locator('[data-action="open"]');
  const tabFromTrigger = async () => {
    await trigger.focus();
    await page.keyboard.press("Tab");
    return host.evaluate(element => {
      const root = element.shadowRoot!;
      const active = root.activeElement ?? document.activeElement;
      return {
        open: element.hasAttribute("open"),
        focus: active?.getAttribute("data-action") ?? active?.getAttribute("data-date") ?? active?.id ?? active?.tagName,
      };
    });
  };
  const initial = await tabFromTrigger();
  await outside.focus();
  await host.evaluate(element => element.removeAttribute("open"));
  await expect(outside).toBeFocused();

  await trigger.press("Enter");
  await expect(host.locator('[data-date="2025-08-15"]')).toBeFocused();
  expect(await tabFromTrigger()).toEqual(initial);
});

type DockedWindow = MtrlWindow & { log: string[] };

for (const entry of ["default", "deferred"] as const) {
  test.describe(`docked date input (${entry})`, () => {
    const mount = async (page: Page, selectionMode: "single" | "range" = "single") => {
      await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><style>${css}</style><body><main></main><button id="outside">Outside</button></body></html>`);
      await page.addScriptTag({ content: js });
      await page.evaluate(({ kind, mode }) => {
        const w = window as unknown as DockedWindow;
        const create = kind === "default" ? w.mtrl.createDatePicker : w.mtrl.createDeferredDatePicker;
        const picker = create({ variant: "docked", selectionMode: mode, locale: "en-US", animate: false, closeOnSelect: true });
        document.querySelector("main")!.append(picker.element);
        w.picker = picker;
        w.log = [];
        picker.on("open", () => w.log.push("open"));
        picker.on("close", () => w.log.push("close"));
        picker.on("change", v => w.log.push(`change:${v.iso}`));
        picker.input.focus();
      }, { kind: entry, mode: selectionMode });
    };

    test("ArrowDown commits once with or without Enter and focuses the selected day", async ({ page }) => {
      await mount(page);
      for (const day of ["15", "16"]) {
        await page.evaluate(() => {
          const w = window as unknown as DockedWindow;
          w.log.length = 0;
          w.picker.input.select();
        });
        await page.keyboard.type(`03/${day}/2026`);
        if (day === "15") await page.keyboard.press("Enter");
        await page.keyboard.press("ArrowDown");
        await expect(page.locator(`dialog[open] [data-date="2026-03-${day}"]`)).toBeFocused();
        expect(await page.evaluate(() => {
          const w = window as unknown as DockedWindow;
          return { open: w.picker.isOpen(), events: w.log };
        })).toEqual({ open: true, events: [`change:2026-03-${day}`, "open"] });
        await page.keyboard.press("Escape");
      }
    });

    for (const mode of ["single", "range"] as const) {
      test(`a day click survives leaving edited text (${mode})`, async ({ page }) => {
        await mount(page, mode);
        const date = (d: string) => mode === "single" ? `03/${d}/2026` : `03/${d}/2026 - 03/20/2026`;
        await page.keyboard.type(date("15"));
        await page.keyboard.press("ArrowDown");
        await expect(page.locator('dialog[open] [data-date="2026-03-15"]')).toBeFocused();
        await page.evaluate(() => {
          const w = window as unknown as DockedWindow;
          w.picker.input.select();
          w.log.length = 0;
        });
        await page.keyboard.type(date("16"));
        await page.locator('[data-date="2026-03-17"]').click();
        if (mode === "range") {
          await expect(page.locator('dialog[open] [data-date="2026-03-17"]')).toBeFocused();
          await page.locator('[data-date="2026-03-20"]').click();
        }
        expect(await page.evaluate(() => {
          const w = window as unknown as DockedWindow;
          return { open: w.picker.isOpen(), text: w.picker.input.value, events: w.log };
        })).toEqual({
          open: false, text: date("17"),
          events: [mode === "single" ? "change:2026-03-17" : "change:2026-03-17/2026-03-20", "close"],
        });
      });
    }

    for (const [kind, text] of [
      ["edited", "03/16/2026"], ["cleared", ""], ["invalid", "02/31/2026"], ["range", "03/16/2026 - 03/21/2026"],
    ] as const) {
      test(`calendar navigation with ${kind} text keeps the edit pending`, async ({ page }) => {
        const range = kind === "range";
        await mount(page, range ? "range" : "single");
        await page.evaluate(range => {
          (window as unknown as DockedWindow).picker.setValue(range ? ["2026-03-15", "2026-03-20"] : "2026-03-15").open();
        }, range);
        const dialog = page.locator("dialog[open]");
        await expect(dialog.locator('[data-date="2026-03-15"]')).toBeFocused();
        const live = dialog.locator('[aria-live="polite"][aria-atomic="true"]');
        await expect(live).toHaveText("March 2026");
        await page.evaluate(() => (window as unknown as DockedWindow).picker.input.select());
        if (text) await page.keyboard.type(text);
        else await page.keyboard.press("Backspace");

        const state = () => page.evaluate(() => {
          const w = window as unknown as DockedWindow;
          return { open: w.picker.isOpen(), text: w.picker.input.value, value: w.picker.getFormattedValue(), events: w.log };
        });
        const pending = { open: true, text, value: range ? "03/15/2026 - 03/20/2026" : "03/15/2026", events: ["open"] };
        const press = async (selector: string, announcement: string) => {
          await dialog.locator(selector).click();
          expect(await state(), selector).toEqual(pending);
          expect(await page.evaluate(() => document.activeElement === (window as unknown as DockedWindow).picker.input)).toBe(true);
          await expect(live).toHaveText(announcement);
        };
        await press('[data-action="month"]', "Choose month, March 2026");
        await press('[data-month="2"]', "March 2026");
        await press('[data-action="year"]', "Choose year, March 2026");
        await press('[data-action="year"]', "March 2026");
        await press('[data-action="month"]', "Choose month, March 2026");
        await press('[data-month="3"]', "April 2026");
        await press('[data-action="year"]', "Choose year, April 2026");
        await press('[data-year="2027"]', "April 2027");
        await press('[data-action="next-year"]', "April 2028");
        await press('[data-action="next"]', "May 2028");
        const day = dialog.locator('[data-date="2028-05-17"]');
        await expect(day).toBeVisible();
        expect(await state()).toEqual(pending);
        if (kind === "edited" || range) {
          await page.keyboard.press("Enter");
          const iso = range ? "2026-03-16/2026-03-21" : "2026-03-16";
          expect(await state()).toEqual({ open: true, text, value: text, events: ["open", `change:${iso}`] });
        } else {
          await day.click();
          expect(await state()).toEqual({ open: false, text: "05/17/2028", value: "05/17/2028", events: ["open", "change:2028-05-17", "close"] });
        }
      });
    }

    for (const action of ["ArrowDown", "open"]) {
      test(`${action} respects focus moved by a change listener`, async ({ page }) => {
        await mount(page);
        await page.evaluate(() => {
          const w = window as unknown as DockedWindow;
          w.picker.on("change", () => document.getElementById("outside")!.focus());
        });
        await page.keyboard.type("03/15/2026");
        if (action === "ArrowDown") await page.keyboard.press(action);
        else await page.evaluate(() => { (window as unknown as DockedWindow).picker.open(); });
        await page.waitForFunction(() => (window as unknown as DockedWindow).log.some(e => e.startsWith("change:")));
        expect(await page.evaluate(() => {
          const w = window as unknown as DockedWindow;
          return { focus: document.activeElement?.id || document.activeElement?.tagName, events: w.log };
        })).toEqual({ focus: "outside", events: ["change:2026-03-15"] });
      });
    }
  });
}
