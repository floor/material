import { installGlobals } from "../../dom-globals";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { JSDOM } from "jsdom";
import createDatePicker from "../../../src/components/datepicker";
import type { DatePickerComponent, DatePickerConfig } from "../../../src/components/datepicker";
import { datepickerElement } from "../../../src/elements/datepicker";

let dom: JSDOM;
let pickers: DatePickerComponent[];
let restoreDOM: (() => void) | undefined;
beforeEach(() => {
  dom = new JSDOM("<!doctype html><body><button id='outside'>Outside</button></body>", { pretendToBeVisual: true });
  restoreDOM = installGlobals({ window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, Node: dom.window.Node, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent }, () => dom.window.close());
  pickers = [];
});
afterEach(() => {
  try {
    pickers.forEach(picker => picker.destroy());
  } finally {
    restoreDOM?.();
  }
});
const mount = (config: DatePickerConfig = {}) => {
  const picker = createDatePicker({ value: "2026-09-15", ...config }); pickers.push(picker); document.body.append(picker.element); return picker;
};
const query = <T extends HTMLElement = HTMLElement>(picker: DatePickerComponent, selector: string) => picker.element.querySelector<T>(selector)!;
const click = (picker: DatePickerComponent, selector: string) => query<HTMLButtonElement>(picker, selector).click();
const key = (element: HTMLElement, key: string, shiftKey = false) => element.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
const day = (picker: DatePickerComponent, date: string) => query<HTMLButtonElement>(picker, `[data-date="${date}"]`);
const inputDate = (input: HTMLInputElement, value: string, event = "input") => { input.value = value; input.dispatchEvent(new Event(event, { bubbles: true })); };

describe("Material date picker", () => {
  // The full-screen range picker (m3.material.io: close (x) and Save, months
  // scrolling vertically).
  test("full screen: close and Save above a list of months, each date once, no footer", () => {
    const picker = mount({ variant: "fullscreen", selectionMode: "range", value: ["2026-09-10", "2026-09-15"] }); picker.open();
    expect(query(picker, '[aria-label="Close"]')).not.toBeNull();
    expect(query(picker, '.mtrl-datepicker__save').textContent).toBe('Save');
    expect(picker.element.querySelector('.mtrl-datepicker__footer, [data-action="month"], [data-action="prev"]')).toBeNull();
    const subheads = Array.from(picker.element.querySelectorAll('.mtrl-datepicker__subhead')).map(el => el.textContent);
    expect([subheads[0], subheads[12], subheads.at(-1), subheads.length]).toEqual(['September 2025', 'September 2026', 'September 2027', 25]);
    const dates = Array.from(picker.element.querySelectorAll('[data-date]')).map(el => el.getAttribute('data-date'));
    expect(new Set(dates).size).toBe(dates.length);
    expect(picker.element.querySelectorAll('[data-date][tabindex="0"]').length).toBe(1);
    expect(query(picker, '.mtrl-datepicker__headline').textContent).toBe('Sep 10 – Sep 15');
  });

  test("full screen: the list stays within minDate and maxDate", () => {
    const picker = mount({ variant: "fullscreen", selectionMode: "range", minDate: '2026-08-01', maxDate: '2026-11-30' }); picker.open();
    const subheads = Array.from(picker.element.querySelectorAll('.mtrl-datepicker__subhead')).map(el => el.textContent);
    expect(subheads).toEqual(['August 2026', 'September 2026', 'October 2026', 'November 2026']);
  });

  test("the live region is reused when the open calendar changes month", () => {
    const picker = mount({ variant: "docked", value: "2026-09-15" });
    picker.open();
    const live = query(picker, '.mtrl-datepicker__sr-only[aria-live="polite"]');
    expect(live.textContent).toContain("September");
    picker.calendar.nextMonth();
    expect(query(picker, '.mtrl-datepicker__sr-only[aria-live="polite"]')).toBe(live);
    expect(live.textContent).toContain("October");
  });

  test("navigation over an edit keeps the live region mounted and adds the view to the localized date", () => {
    const picker = mount({ variant: "docked", locale: "fr-FR" });
    picker.open();
    const dialog = query(picker, "dialog");
    const live = query(picker, 'dialog [aria-live="polite"]');
    const observer = new dom.window.MutationObserver(() => {});
    observer.observe(dialog, { childList: true });
    picker.input.focus();
    inputDate(picker.input, "31/02/2026");
    for (const action of ["month", "year"]) {
      click(picker, `[data-action="${action}"]`);
      const label = query(picker, '[role="group"]').getAttribute("aria-label");
      expect(live.textContent).toBe(`${label}, septembre 2026`);
      click(picker, `[data-action="${action}"]`);
      expect(live.textContent).toBe("septembre 2026");
    }
    expect(observer.takeRecords().some(record => Array.from(record.removedNodes).includes(live))).toBe(false);
    observer.disconnect();
    expect(document.activeElement).toBe(picker.input);
  });

  test("full screen: Save commits the range, Close discards the draft", () => {
    const picker = mount({ variant: "fullscreen", selectionMode: "range", value: ["2026-09-10", "2026-09-15"] });
    picker.open(); day(picker, '2026-10-02').click(); day(picker, '2026-10-20').click(); click(picker, '.mtrl-datepicker__save');
    expect(picker.getFormattedValue()).toBe('10/02/2026 - 10/20/2026');
    picker.open(); day(picker, '2026-11-01').click(); click(picker, '[aria-label="Close"]');
    expect(picker.getFormattedValue()).toBe('10/02/2026 - 10/20/2026');
    expect(query(picker, 'dialog').hasAttribute('open')).toBe(false);
  });

  test("labels, controls and descriptions resolve uniquely across instances", () => {
    const a = mount({ label: '<b>Departure</b>' }), b = mount({ label: 'Return' });
    expect(a.element.querySelector('b')).toBeNull();
    expect(query(a, 'label').textContent).toBe('<b>Departure</b>');
    expect(a.input.id).not.toBe(b.input.id);
    for (const picker of [a, b]) {
      expect(query(picker, 'label').getAttribute('for')).toBe(picker.input.id);
      picker.open();
      for (const el of picker.element.querySelectorAll('[aria-controls], [aria-labelledby], [aria-describedby]')) {
        for (const attr of ['aria-controls', 'aria-labelledby', 'aria-describedby']) for (const id of (el.getAttribute(attr) ?? '').split(' ').filter(Boolean)) expect(document.getElementById(id)).not.toBeNull();
      }
      expect(picker.element.getAttribute('role')).not.toBe('application');
    }
  });
  test("modal renders header and draft selection; Cancel discards and OK commits once", () => {
    const picker = mount({ variant: 'modal' }); const changes: string[] = [];
    picker.on('change', value => changes.push(value.formattedValue)); picker.open();
    expect(query(picker, 'dialog').getAttribute('aria-modal')).toBe('true');
    expect(query(picker, '.mtrl-datepicker__headline').textContent).toContain('Sep');
    day(picker, '2026-09-18').click();
    expect(picker.getFormattedValue()).toBe('09/15/2026'); expect(changes).toEqual([]);
    click(picker, '[data-action="cancel"]');
    expect(query(picker, 'dialog').hasAttribute('open')).toBe(false);
    picker.open(); day(picker, '2026-09-19').click(); click(picker, '[data-action="confirm"]');
    expect(picker.getFormattedValue()).toBe('09/19/2026'); expect(changes).toEqual(['09/19/2026']);
  });
  test("modal input validates actual dates and bounds before confirmation", () => {
    const picker = mount({ variant: 'modal-input', minDate: '2026-01-01', maxDate: '2026-12-31' }); picker.open();
    const field = query<HTMLInputElement>(picker, '[data-entry="start"]');
    expect(field.readOnly).toBe(false);
    for (const invalid of ['02/30/2026', '02/29/2025', '13/01/2026', '01/01/2027']) {
      inputDate(field, invalid); expect(field.getAttribute('aria-invalid')).toBe('true'); expect(query<HTMLButtonElement>(picker, '[data-action="confirm"]').disabled).toBe(true);
    }
    inputDate(field, '02/28/2026'); expect(field.hasAttribute('aria-invalid')).toBe(false);
    click(picker, '[data-action="confirm"]'); expect(picker.getFormattedValue()).toBe('02/28/2026');
  });
  test("input mode can switch to calendar and back without committing a draft", () => {
    const picker = mount({ variant: 'modal-input' }); picker.open();
    inputDate(query<HTMLInputElement>(picker, '[data-entry="start"]'), '09/20/2026');
    click(picker, '[data-action="toggle-mode"]');
    expect(day(picker, '2026-09-20').getAttribute('aria-selected')).toBe('true');
    click(picker, '[data-action="toggle-mode"]');
    expect(query<HTMLInputElement>(picker, '[data-entry="start"]').value).toBe('09/20/2026');
    key(query(picker, 'dialog'), 'Escape'); expect(picker.getFormattedValue()).toBe('09/15/2026');
  });
  test("docked input accepts configured formats, rejects rollover and clears", () => {
    const picker = mount({ dateFormat: 'DD/MM/YYYY' });
    expect(picker.input.readOnly).toBe(false);
    inputDate(picker.input, '31/02/2026', 'change'); expect(picker.input.getAttribute('aria-invalid')).toBe('true'); expect(picker.getFormattedValue()).toBe('15/09/2026');
    inputDate(picker.input, '25/12/2026', 'change'); expect(picker.getFormattedValue()).toBe('25/12/2026');
    inputDate(picker.input, '', 'change'); expect(picker.getValue()).toBeNull();
  });
  test("date-only values remain local and detached from caller dates", () => {
    const value = new Date(2024, 1, 29, 15); const picker = mount({ value }); value.setDate(1);
    expect(picker.getFormattedValue()).toBe('02/29/2024');
    const returned = picker.getValue() as Date; returned.setDate(2); expect(picker.getFormattedValue()).toBe('02/29/2024');
    picker.setValue('2026-02-30'); expect(picker.getFormattedValue()).toBe('02/29/2024');
  });
  test("range input requires an ordered complete range and shares validation", () => {
    const picker = mount({ variant: 'modal-input', selectionMode: 'range', value: ['2026-09-10', '2026-09-15'] }); picker.open();
    inputDate(query<HTMLInputElement>(picker, '[data-entry="end"]'), '09/01/2026');
    expect(query<HTMLButtonElement>(picker, '[data-action="confirm"]').disabled).toBe(true);
    inputDate(query<HTMLInputElement>(picker, '[data-entry="end"]'), '09/20/2026'); click(picker, '[data-action="confirm"]');
    expect(picker.getFormattedValue()).toBe('09/10/2026 - 09/20/2026'); expect(Array.isArray(picker.getValue())).toBe(true);
  });
  test("range calendar orders endpoints and confirms only a complete range", () => {
    const picker = mount({ variant: 'modal', selectionMode: 'range', value: ['2026-09-10', '2026-09-15'] }); picker.open();
    day(picker, '2026-09-22').click(); expect(query<HTMLButtonElement>(picker, '[data-action="confirm"]').disabled).toBe(true);
    day(picker, '2026-09-18').click(); click(picker, '[data-action="confirm"]');
    expect(picker.getFormattedValue()).toBe('09/18/2026 - 09/22/2026');
  });
  test("visible other-month days retain the range band and endpoint cap", () => {
    const picker = mount({ variant: 'modal', selectionMode: 'range', value: ['2026-09-28', '2026-10-03'] }); picker.open();
    const cell = (date: string) => day(picker, date).parentElement!;
    for (const date of ['2026-09-28', '2026-09-30']) expect(cell(date).classList.contains('mtrl-datepicker__cell--range')).toBe(true);
    expect(cell('2026-09-28').classList.contains('mtrl-datepicker__cell--range-start')).toBe(true);
    for (const date of ['2026-10-01', '2026-10-02', '2026-10-03']) {
      expect(day(picker, date).classList.contains('mtrl-datepicker__day--outside')).toBe(true);
      expect(cell(date).classList.contains('mtrl-datepicker__cell--range')).toBe(true);
    }
    expect(cell('2026-10-03').classList.contains('mtrl-datepicker__cell--range-end')).toBe(true);
    expect(day(picker, '2026-10-02').getAttribute('aria-selected')).toBe('true');
  });
  test("bounds and special disabled dates apply to click, keyboard, entry and API", () => {
    const picker = mount({ minDate: new Date(2026, 8, 10, 14), maxDate: '2026-09-20', specialDates: [{ date: '2026-09-16', disabled: true }, { date: '2026-09-17', highlight: true, tooltip: 'Holiday' }] }); picker.open();
    expect(day(picker, '2026-09-10').disabled).toBe(false); expect(day(picker, '2026-09-09').disabled).toBe(true);
    expect(day(picker, '2026-09-16').disabled).toBe(true); expect(day(picker, '2026-09-17').title).toBe('Holiday');
    day(picker, '2026-09-15').focus(); key(day(picker, '2026-09-15'), 'ArrowRight'); expect(document.activeElement).toBe(day(picker, '2026-09-17'));
    picker.setValue('2026-09-16'); expect(picker.getFormattedValue()).toBe('09/15/2026');
    picker.setMinDate('2026-09-18'); expect(day(picker, '2026-09-17').disabled).toBe(true);
  });
  test("roving calendar focus crosses month/year and clamps page navigation", () => {
    const picker = mount({ value: '2024-01-31' }); picker.open();
    expect(query(picker, '[data-date][tabindex="0"]')).toBe(day(picker, '2024-01-31'));
    key(day(picker, '2024-01-31'), 'PageDown'); expect(document.activeElement).toBe(day(picker, '2024-02-29'));
    key(day(picker, '2024-02-29'), 'PageDown', true); expect(document.activeElement).toBe(day(picker, '2025-02-28'));
    key(day(picker, '2025-02-28'), 'ArrowRight'); expect(document.activeElement).toBe(day(picker, '2025-03-01'));
    key(day(picker, '2025-03-01'), 'Home'); expect(document.activeElement).toBe(day(picker, '2025-02-23'));
    expect(picker.element.querySelectorAll('[data-date][tabindex="0"]')).toHaveLength(1);
  });
  // The year picker is one scrolling list, from minDate to maxDate or
  // 1900-2100, with no arrows to page it.
  test("the year view lists every allowed year, with no paging arrows", () => {
    const bounded = mount({ minDate: '2019-03-01', maxDate: '2031-06-30' }); bounded.open(); bounded.calendar.showYearView();
    const years = Array.from(bounded.element.querySelectorAll('[data-year]')).map(el => Number(el.getAttribute('data-year')));
    expect([years[0], years.at(-1), years.length]).toEqual([2019, 2031, 13]);
    expect(bounded.element.querySelector('[data-action="prev"], [data-action="next"]')).toBeNull();
    const open = mount(); open.open(); open.calendar.showYearView();
    const all = open.element.querySelectorAll('[data-year]');
    expect([all[0].getAttribute('data-year'), all[all.length - 1].getAttribute('data-year')]).toEqual(['1900', '2100']);
  });

  test("month/year views expose navigation and keyboard focus", () => {
    const picker = mount(); picker.open(); picker.calendar.showYearView();
    const selected = query(picker, '[data-year="2026"]'); selected.focus(); key(selected, 'ArrowRight');
    expect(document.activeElement?.getAttribute('data-year')).toBe('2027'); (document.activeElement as HTMLButtonElement).click();
    expect(picker.calendar.getCurrentView()).toBe('day');
    expect(document.activeElement).toBe(query(picker, '[data-action="year"]'));
    expect(picker.element.querySelector('[data-date="2027-09-15"]')).not.toBeNull();
    click(picker, '[data-action="month"]'); expect(picker.calendar.getCurrentView()).toBe('month');
    click(picker, '[data-month="0"]'); expect(picker.calendar.getCurrentView()).toBe('day');
    expect(document.activeElement).toBe(query(picker, '[data-action="month"]'));
    expect(picker.element.querySelector('[data-date="2027-01-15"]')).not.toBeNull();
  });

  test("modal and docked menu buttons toggle in one press, Escape returns to day view first, and year selection clamps directly to days", () => {
    // Modal: single .mtrl-datepicker__year-menu button ("February 2024"), toggles year view, Escape returns to day view
    const modal = mount({ variant: "modal", value: "2024-02-29", minDate: "2024-02-01", maxDate: "2025-10-31" });
    modal.open();
    const modalMenu = () => query<HTMLButtonElement>(modal, ".mtrl-datepicker__year-menu");
    expect(modal.element.querySelector(".mtrl-datepicker__month-selector, .mtrl-datepicker__year-selector")).toBeNull();
    expect(modalMenu().textContent).toBe("February 2024");
    expect(modalMenu().getAttribute("aria-label")).toBe("February 2024, Select year");
    expect(modalMenu().getAttribute("aria-expanded")).toBe("false");
    expect(modal.element.querySelectorAll('[data-action="prev"], [data-action="next"]').length).toBe(2);
    expect(query<HTMLButtonElement>(modal, '[data-action="prev"]').disabled).toBe(true);
    expect(query<HTMLButtonElement>(modal, '[data-action="next"]').disabled).toBe(false);

    // Shift+M in modal does nothing; Shift+Y with isComposing does nothing
    key(query(modal, '[data-date][tabindex="0"]'), "M", true);
    expect(modal.calendar.getCurrentView()).toBe("day");
    query(modal, '[data-date][tabindex="0"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Y", shiftKey: true, isComposing: true, bubbles: true, cancelable: true }));
    expect(modal.calendar.getCurrentView()).toBe("day");

    modalMenu().click();
    expect(modal.calendar.getCurrentView()).toBe("year");
    expect(modalMenu().getAttribute("aria-expanded")).toBe("true");
    expect(modal.element.querySelectorAll('[data-action="prev"], [data-action="next"]').length).toBe(0);
    expect(document.activeElement).toBe(query(modal, '[data-year="2024"]'));

    // One press on the open menu button returns to day view and keeps focus on the menu button
    modalMenu().click();
    expect(modal.calendar.getCurrentView()).toBe("day");
    expect(modalMenu().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(modalMenu());

    // Escape in year list returns to day view without closing; held repeat stays open; fresh Escape after keyup closes
    modalMenu().click();
    expect(modal.calendar.getCurrentView()).toBe("year");
    key(query(modal, "dialog"), "Escape");
    expect(modal.isOpen()).toBe(true);
    expect(modal.calendar.getCurrentView()).toBe("day");
    expect(document.activeElement).toBe(modalMenu());
    // Second Escape keydown before keyup (held key) stays open
    key(query(modal, "dialog"), "Escape");
    expect(modal.isOpen()).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
    key(query(modal, "dialog"), "Escape");
    expect(modal.isOpen()).toBe(false);

    // Year choice goes directly to day view in the same month, clamping 2024-02-29 -> 2025-02-28
    modal.open();
    modalMenu().click();
    click(modal, '[data-year="2025"]');
    expect(modal.calendar.getCurrentView()).toBe("day");
    expect(document.activeElement).toBe(modalMenu());
    expect(modalMenu().textContent).toBe("February 2025");
    expect(query(modal, '[data-date][tabindex="0"]').getAttribute("data-date")).toBe("2025-02-28");

    // API month view in modal stays reachable and its menu button returns to day view
    modal.calendar.showMonthView();
    expect(modal.calendar.getCurrentView()).toBe("month");
    expect(modalMenu().getAttribute("aria-expanded")).toBe("true");
    modalMenu().click();
    expect(modal.calendar.getCurrentView()).toBe("day");

    // Docked: dual steppers, short month in header, full month in list with check on selected only, disabled peer button
    const docked = mount({ variant: "docked", value: "2025-08-15", minDate: "2025-03-10", maxDate: "2026-10-20" });
    docked.open();
    const dMonth = () => query<HTMLButtonElement>(docked, ".mtrl-datepicker__month-selector");
    const dYear = () => query<HTMLButtonElement>(docked, ".mtrl-datepicker__year-selector");
    expect(dMonth().textContent).toBe("Aug");
    expect(dMonth().getAttribute("aria-label")).toBe("Aug, Select month");
    expect(dYear().textContent).toBe("2025");
    expect(dYear().getAttribute("aria-label")).toBe("2025, Select year");
    expect(docked.element.querySelectorAll('[data-action="prev"], [data-action="next"], [data-action="prev-year"], [data-action="next-year"]').length).toBe(4);
    expect(query<HTMLButtonElement>(docked, '[data-action="prev-year"]').disabled).toBe(true);
    expect(query<HTMLButtonElement>(docked, '[data-action="next-year"]').disabled).toBe(false);

    // Year stepper buttons in docked day view: stepping to 2026 disables next-year and transfers focus to year menu button
    click(docked, '[data-action="next-year"]');
    expect(dYear().textContent).toBe("2026");
    expect(query<HTMLButtonElement>(docked, '[data-action="next-year"]').disabled).toBe(true);
    expect(document.activeElement).toBe(dYear());
    click(docked, '[data-action="prev-year"]');
    expect(dYear().textContent).toBe("2025");

    // Open docked month list: peer year button disabled without icon, 4 arrows removed, disabled months 0 and 1
    dMonth().click();
    expect(docked.calendar.getCurrentView()).toBe("month");
    expect(dMonth().getAttribute("aria-expanded")).toBe("true");
    expect(dYear().disabled).toBe(true);
    expect(dYear().querySelector("svg")).toBeNull();
    expect(docked.element.querySelectorAll('[data-action="prev"], [data-action="next"], [data-action="prev-year"], [data-action="next-year"]').length).toBe(0);
    expect(query<HTMLButtonElement>(docked, '[data-month="0"]').disabled).toBe(true);
    expect(query<HTMLButtonElement>(docked, '[data-month="1"]').disabled).toBe(true);
    expect(query<HTMLButtonElement>(docked, '[data-month="2"]').disabled).toBe(false);
    expect(query(docked, '[data-month="7"]').textContent).toBe("August");
    expect(query(docked, '[data-month="7"] svg')).not.toBeNull();
    expect(query(docked, '[data-month="6"] svg')).toBeNull();

    // Shift+Y switches to year list, Escape returns to day view and focuses year button
    key(query(docked, '[data-month="7"]'), "Y", true);
    expect(docked.calendar.getCurrentView()).toBe("year");
    expect(dMonth().disabled).toBe(true);
    // The disabled month menu button keeps its dropdown icon (#1312); the year selector still drops its own.
    expect(dMonth().querySelector("svg")).not.toBeNull();
    key(query(docked, "dialog"), "Escape");
    expect(docked.isOpen()).toBe(true);
    expect(docked.calendar.getCurrentView()).toBe("day");
    expect(document.activeElement).toBe(dYear());
  });
  test("open/close are idempotent, Escape and native cancellation restore trigger focus", async () => {
    const picker = mount({ variant: 'modal' }); let opened = 0, closed = 0;
    picker.on('open', () => opened++).on('close', () => closed++);
    const trigger = query<HTMLButtonElement>(picker, '[data-action="open"]'); trigger.focus(); trigger.click(); picker.open();
    key(query(picker, 'dialog'), 'Escape'); picker.close(); expect(opened).toBe(1); expect(closed).toBe(1); expect(document.activeElement).toBe(trigger);
    // A cancel in the task of open() is the opening key's: this one comes later
    picker.open(); await new Promise((resolve) => setTimeout(resolve, 0));
    query(picker, 'dialog').dispatchEvent(new Event('cancel', { cancelable: true })); expect(closed).toBe(2);
  });
  test("disabled state covers both APIs, open controls, and closes an active modal", () => {
    const picker = mount({ variant: 'modal', disabled: true }); picker.open(); expect(query(picker, 'dialog').hasAttribute('open')).toBe(false);
    expect(picker.input.disabled).toBe(true); expect(query<HTMLButtonElement>(picker, '[data-action="open"]').disabled).toBe(true);
    picker.disabled.enable(); picker.open(); expect(query(picker, 'dialog').hasAttribute('open')).toBe(true);
    picker.disabled.disable(); expect(query(picker, 'dialog').hasAttribute('open')).toBe(false); expect(picker.input.disabled).toBe(true);
  });
  test("closeOnSelect commits and hides the visible surface with one close event", () => {
    const picker = mount({ variant: 'modal', closeOnSelect: true }); let close = 0; picker.on('close', () => close++); picker.open(); day(picker, '2026-09-20').click();
    expect(picker.getFormattedValue()).toBe('09/20/2026'); expect(query(picker, 'dialog').hasAttribute('open')).toBe(false); expect(close).toBe(1);
  });
  test("Enter accepts valid modal input and docked text", () => {
    const modal = mount({ variant: 'modal-input' }); modal.open();
    const field = query<HTMLInputElement>(modal, '[data-entry="start"]');
    inputDate(field, '09/21/2026'); key(field, 'Enter');
    expect(modal.getFormattedValue()).toBe('09/21/2026'); expect(query(modal, 'dialog').hasAttribute('open')).toBe(false);
    const docked = mount(); docked.input.value = '09/22/2026'; key(docked.input, 'Enter'); expect(docked.getFormattedValue()).toBe('09/22/2026');
  });
  for (const variant of ['docked', 'modal', 'modal-input', 'fullscreen'] as const) {
    test(`Enter on a focused ${variant} day accepts once, closes and restores field focus`, () => {
      for (const closeOnSelect of [false, true]) {
        const picker = mount({ variant, closeOnSelect }); const events: string[] = [];
        picker.on('change', value => events.push(`change:${value.iso}`)).on('close', () => events.push('close'));
        picker.input.focus(); picker.open();
        if (variant === 'modal-input') click(picker, '[data-action="toggle-mode"]');
        const target = day(picker, '2026-09-16'); target.focus();
        expect(key(target, 'Enter')).toBe(false);
        expect(picker.getFormattedValue()).toBe('09/16/2026');
        expect(picker.isOpen()).toBe(false);
        expect(query<HTMLDialogElement>(picker, 'dialog').hasAttribute('open')).toBe(false);
        expect(document.activeElement).toBe(picker.input);
        expect(events).toEqual(['change:2026-09-16', 'close']);
      }
    });
  }
  test("Enter cannot accept a disabled day", () => {
    const picker = mount({ variant: 'modal', specialDates: [{ date: '2026-09-16', disabled: true }] });
    const changes: string[] = []; picker.on('change', value => changes.push(value.iso)); picker.open();
    key(day(picker, '2026-09-16'), 'Enter');
    expect(picker.isOpen()).toBe(true);
    expect(picker.getFormattedValue()).toBe('09/15/2026'); expect(changes).toEqual([]);
  });
  test("navigation before opening is retained and month buttons do not close a docked picker", () => {
    const picker = mount(); picker.calendar.goToDate(new Date(2024, 1, 29)); picker.open();
    expect(query(picker, '[data-date][tabindex="0"]')).toBe(day(picker, '2024-02-29'));
    click(picker, '[data-action="next"]'); expect(query(picker, 'dialog').hasAttribute('open')).toBe(true);
    expect(picker.element.querySelector('[data-date="2024-03-29"]')).not.toBeNull();
  });
  test("a focus destination inside the calendar cannot close it during a native focus transition", async () => {
    const picker = mount(); picker.open();
    // A native focusout can run before activeElement changes to relatedTarget.
    // Model that interval with real elements; the destination is authoritative.
    const from = day(picker, '2026-09-15'), to = day(picker, '2026-09-16');
    from.blur();
    from.dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true, relatedTarget: to }));
    await Promise.resolve();
    expect(query(picker, 'dialog').hasAttribute('open')).toBe(true);
    to.click(); expect(picker.getFormattedValue()).toBe('09/16/2026');
    day(picker, '2026-09-16').dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true, relatedTarget: document.getElementById('outside') }));
    expect(query(picker, 'dialog').hasAttribute('open')).toBe(false);
  });
  test("two modal instances preserve body scroll locking until the last closes", () => {
    document.body.style.overflow = 'scroll';
    const a = mount({ variant: 'modal' }), b = mount({ variant: 'modal-input' }); a.open(); b.open(); a.destroy();
    expect(document.body.style.overflow).toBe('hidden'); b.close(); expect(document.body.style.overflow).toBe('scroll');
  });
  test("destroy and lifecycle.destroy remove global listeners and leave retained controls inert", () => {
    const picker = mount({ variant: 'modal' }); let opens = 0; picker.on('open', () => opens++); picker.open();
    const trigger = query<HTMLButtonElement>(picker, '[data-action="open"]'); picker.lifecycle.destroy(); picker.destroy(); trigger.click(); picker.open();
    expect(opens).toBe(1); expect(picker.element.isConnected).toBe(false); expect(document.body.style.overflow).toBe('');
  });
  test("localized calendars retain accessible names, selected gridcells and in-place name updates", () => {
    for (const variant of ["docked", "modal", "modal-input", "fullscreen"] as const) {
      const picker = mount({ variant, locale: "fr-FR", label: "Départ", ariaLabel: "Choisir les dates", selectionMode: "range", value: ["2026-09-10", "2026-09-15"] });
      expect(picker.getFormattedValue()).toBe("10/09/2026 - 15/09/2026");
      picker.open();
      if (variant === "modal-input") click(picker, '[data-action="toggle-mode"]');
      const dialog = query(picker, "dialog");
      expect(dialog.getAttribute("aria-label")).toBe("Choisir les dates");
      expect(dialog.hasAttribute("aria-labelledby")).toBe(false);
      const selected = day(picker, "2026-09-12");
      const expectedName = new Intl.DateTimeFormat("fr-FR", { weekday: "long", year: "numeric", month: "long", day: "numeric", calendar: "gregory", numberingSystem: "latn" }).format(new Date(2026, 8, 12));
      expect(selected.getAttribute("aria-label")).toBe(expectedName);
      expect(selected.getAttribute("role")).toBe("gridcell");
      expect(selected.getAttribute("aria-selected")).toBe("true");
      expect(selected.hasAttribute("aria-pressed")).toBe(false);
      expect(selected.parentElement!.hasAttribute("role")).toBe(false);
      expect(selected.parentElement!.hasAttribute("aria-selected")).toBe(false);
      expect(day(picker, "2026-09-16").getAttribute("aria-selected")).toBe("false");
      selected.focus();
      picker.setAriaLabel("Nouveau nom");
      expect(query(picker, "dialog")).toBe(dialog);
      expect(document.activeElement).toBe(selected);
      expect(dialog.getAttribute("aria-label")).toBe("Nouveau nom");
      picker.setAriaLabel("");
      expect(document.activeElement).toBe(selected);
      if (variant === "docked") expect(dialog.getAttribute("aria-label")).toBe("Départ");
      else {
        expect(dialog.hasAttribute("aria-label")).toBe(false);
        expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)!.textContent).toBe("Départ");
      }
    }
  });

  test("locale drives month/weekday names, first weekday, default dateFormat, and <m-datepicker locale> while keeping en-US default", () => {
    const def = mount({ value: "2026-09-15" });
    const en = mount({ value: "2026-09-15", locale: "en-US" });
    const fr = mount({ value: "2026-09-15", locale: "fr-FR" });

    expect(def.getFormattedValue()).toBe("09/15/2026");
    expect(en.getFormattedValue()).toBe("09/15/2026");
    expect(fr.getFormattedValue()).toBe("15/09/2026");
    expect(def.input.placeholder).toBe("MM/DD/YYYY");
    expect(fr.input.placeholder).toBe("DD/MM/YYYY");
    expect(query(fr, ".mtrl-datepicker__help").textContent).toBe("DD/MM/YYYY");

    def.open(); en.open(); fr.open();
    expect(query(def, '[data-action="month"]').textContent).toBe("Sep");
    expect(query(en, '[data-action="month"]').textContent).toBe("Sep");
    expect(query(fr, '[data-action="month"]').textContent?.toLowerCase()).toBe("sept.");
    expect(query(fr, '[role="grid"]:not([aria-hidden])').getAttribute("aria-label")?.toLowerCase()).toBe("septembre 2026");

    const weekdays = (p: DatePickerComponent) =>
      Array.from(p.element.querySelectorAll('[role="grid"]:not([aria-hidden]) .mtrl-datepicker__weekday')).map((el) => ({
        narrow: el.textContent,
        long: el.getAttribute("aria-label")?.toLowerCase(),
      }));
    expect(weekdays(def)).toEqual(weekdays(en));
    expect(weekdays(en)[0]).toEqual({ narrow: "S", long: "sunday" });
    expect(weekdays(fr)[0]).toEqual({ narrow: "L", long: "lundi" });
    expect(weekdays(fr)[6]).toEqual({ narrow: "D", long: "dimanche" });

    const gridDates = (p: DatePickerComponent) =>
      Array.from(p.element.querySelectorAll<HTMLElement>("[data-date]")).map((el) => el.dataset.date);
    expect(gridDates(def)[0]).toBe("2026-08-30");
    expect(gridDates(en)[0]).toBe("2026-08-30");
    expect(gridDates(fr)[0]).toBe("2026-08-31");

    en.open();
    key(day(en, "2026-09-16"), "Home");
    expect((document.activeElement as HTMLElement)?.dataset.date).toBe("2026-09-13");
    key(day(en, "2026-09-16"), "End");
    expect((document.activeElement as HTMLElement)?.dataset.date).toBe("2026-09-19");

    fr.open();
    key(day(fr, "2026-09-16"), "Home");
    expect((document.activeElement as HTMLElement)?.dataset.date).toBe("2026-09-14");
    key(day(fr, "2026-09-16"), "End");
    expect((document.activeElement as HTMLElement)?.dataset.date).toBe("2026-09-20");

    fr.input.value = "21/09/2026";
    key(fr.input, "Enter");
    expect((fr.getValue() as Date).getDate()).toBe(21);
    expect(fr.getFormattedValue()).toBe("21/09/2026");

    const frCustom = mount({ value: "2026-09-15", locale: "fr-FR", dateFormat: "YYYY-MM-DD" });
    expect(frCustom.getFormattedValue()).toBe("2026-09-15");
    frCustom.open();
    expect(query(frCustom, '[data-action="month"]').textContent?.toLowerCase()).toBe("sept.");
    expect(gridDates(frCustom)[0]).toBe("2026-08-31");

    const proto = Intl.Locale.prototype as unknown as Record<string, unknown>;
    const origGetWeekInfo = Object.getOwnPropertyDescriptor(proto, "getWeekInfo");
    const origWeekInfo = Object.getOwnPropertyDescriptor(proto, "weekInfo");
    try {
      delete proto.getWeekInfo;
      delete proto.weekInfo;
      const frFallback = mount({ value: "2026-09-15", locale: "fr-FR" });
      const gbFallback = mount({ value: "2026-09-15", locale: "en-GB" });
      const cnFallback = mount({ value: "2026-09-15", locale: "zh-CN" });
      const arFallback = mount({ value: "2026-09-15", locale: "ar-EG" });
      const heFallback = mount({ value: "2026-09-15", locale: "he-IL" });
      frFallback.open(); gbFallback.open(); cnFallback.open(); arFallback.open(); heFallback.open();
      expect(gridDates(frFallback)[0]).toBe("2026-08-31");
      expect(gridDates(gbFallback)[0]).toBe("2026-08-31");
      expect(gridDates(cnFallback)[0]).toBe("2026-08-31");
      expect(gridDates(arFallback)[0]).toBe("2026-08-29");
      expect(gridDates(heFallback)[0]).toBe("2026-08-30");
    } finally {
      if (origGetWeekInfo) Object.defineProperty(proto, "getWeekInfo", origGetWeekInfo);
      if (origWeekInfo) Object.defineProperty(proto, "weekInfo", origWeekInfo);
    }

    for (const bad of ["en_US", "not a locale", "invalid"]) {
      const fallback = mount({ value: "2026-09-15", locale: bad });
      expect(fallback.getFormattedValue()).toBe("09/15/2026");
      expect(fallback.input.placeholder).toBe("MM/DD/YYYY");
      fallback.open();
      expect(query(fallback, '[data-action="month"]').textContent).toBe("Sep");
      expect(gridDates(fallback)[0]).toBe("2026-08-30");
    }

    const ar = mount({ value: "2026-09-15", locale: "ar-EG" });
    expect(ar.input.placeholder).toBe("DD/MM/YYYY");
    expect(ar.getFormattedValue()).toBe("15/09/2026");
    ar.open();
    expect(gridDates(ar)[0]).toBe("2026-08-29");
    ar.input.value = "22/11/2026";
    key(ar.input, "Enter");
    expect(ar.getFormattedValue()).toBe("22/11/2026");
    expect((ar.getValue() as Date).getMonth()).toBe(10);
    expect((ar.getValue() as Date).getDate()).toBe(22);

    const th = mount({ value: "2026-09-15", locale: "th-TH" });
    expect(th.input.placeholder).toBe("DD/MM/YYYY");
    expect(th.getFormattedValue()).toBe("15/09/2026");
    th.open();
    expect(day(th, "2026-09-15").getAttribute("aria-label")).toContain("2026");
    expect(day(th, "2026-09-15").getAttribute("aria-label")).not.toContain("2569");
    expect(query(th, '.mtrl-datepicker__sr-only[aria-live="polite"]').textContent).toContain("2026");
    expect(query(th, '.mtrl-datepicker__sr-only[aria-live="polite"]').textContent).not.toContain("2569");

    const fa = mount({ value: "2026-09-15", locale: "fa-IR" });
    fa.open();
    const expectedFaSep = new Intl.DateTimeFormat("fa-IR", { month: "long", calendar: "gregory", numberingSystem: "latn" }).format(new Date(2026, 8, 1));
    const expectedFaSepShort = new Intl.DateTimeFormat("fa-IR", { month: "short", calendar: "gregory", numberingSystem: "latn" }).format(new Date(2026, 8, 1));
    expect(query(fa, '[data-action="month"]').textContent).toBe(expectedFaSepShort);
    expect(query(fa, '[role="grid"]:not([aria-hidden])').getAttribute("aria-label")).toBe(`${expectedFaSep} 2026`);
    fa.calendar.showMonthView();
    const expectedFaMonthsLong = Array.from({ length: 12 }, (_, m) =>
      new Intl.DateTimeFormat("fa-IR", { month: "long", calendar: "gregory", numberingSystem: "latn" }).format(new Date(2026, m, 1))
    );
    expect(Array.from(fa.element.querySelectorAll("[data-month]")).map((el) => el.textContent)).toEqual(expectedFaMonthsLong);

    expect(datepickerElement.spec.attributes.locale).toEqual({ type: "string", config: "locale" });
  });
});

test("uses Material action controls and keeps month and year choices as picker items", () => {
  const picker = mount({ variant: "docked" });
  picker.open();
  for (const action of ["prev", "next", "prev-year", "next-year"]) {
    const button = query(picker, `[data-action="${action}"]`);
    expect(button.classList.contains("mtrl-icon-button")).toBe(true);
    expect(button.querySelector(".mtrl-icon-button__icon svg")).not.toBeNull();
    expect(button.querySelector(".mtrl-ripple")).not.toBeNull();
  }
  for (const action of ["month", "year"]) {
    const button = query(picker, `[data-action="${action}"]`);
    expect(button.classList.contains("mtrl-button--text")).toBe(true);
    expect(button.querySelector(".mtrl-button__icon--end svg")).not.toBeNull();
  }
  click(picker, '[data-action="month"]');
  const august = query(picker, '[data-month="7"]');
  expect(august.classList.contains("mtrl-button")).toBe(false);
  expect(august.querySelector(".mtrl-ripple")).not.toBeNull();
  expect(query<HTMLButtonElement>(picker, '[data-action="year"]').disabled).toBe(true);
  click(picker, '[data-action="month"]');
  expect(picker.calendar.getCurrentView()).toBe("day");
});

test("builds the calendar on the first open, not at creation; destroy works before and after", () => {
  const preDestroy = mount({ variant: "docked" });
  expect(preDestroy.element.querySelector("dialog")!.children.length).toBe(0);
  expect(preDestroy.element.querySelector("[data-date]")).toBeNull();
  preDestroy.destroy();

  const docked = mount({ variant: "docked" });
  expect(docked.element.querySelector("dialog")!.children.length).toBe(0);
  docked.open();
  expect(docked.isOpen()).toBe(true);
  expect(docked.element.querySelector("[data-date]")).not.toBeNull();
  expect(docked.element.querySelector('[role="grid"]')).not.toBeNull();
  docked.destroy();

  const modal = mount({ variant: "modal" });
  expect(modal.element.querySelector("dialog")!.children.length).toBe(0);
  modal.open();
  expect(modal.isOpen()).toBe(true);
  expect(modal.element.querySelector("#" + modal.element.querySelector("dialog")!.getAttribute("aria-labelledby"))).not.toBeNull();
  modal.destroy();
});

// Snapshots were recorded by running this test against the factory at
// 1233c25ca35d2a31fbc3619c9d99c2e66bc223c7, before deferring the calendar.
const firstOpenActions: Record<string, (picker: DatePickerComponent) => void> = {
  "no calls": () => {},
  setValue: picker => { picker.setValue("2026-06-15"); },
  setMinDate: picker => { picker.setMinDate("2026-09-20"); },
  setMaxDate: picker => { picker.setMaxDate("2026-09-10"); },
  goToDate: picker => { picker.calendar.goToDate(new Date(2026, 7, 10)); },
  nextMonth: picker => { picker.calendar.nextMonth(); },
  prevYear: picker => { picker.calendar.prevYear(); },
  showYearView: picker => { picker.calendar.showYearView(); },
  "disable then enable": picker => { picker.disable(); picker.open(); picker.enable(); },
  "setReadOnly then clear": picker => { picker.setReadOnly(true); picker.open(); picker.setReadOnly(false); },
  "navigate then set a bound": picker => {
    picker.calendar.goToDate(new Date(2026, 7, 10));
    picker.setMinDate("2026-01-05");
  },
  "set value, navigate, then set a bound": picker => {
    picker.setValue("2026-06-15");
    picker.calendar.nextMonth();
    picker.setMaxDate("2026-12-20");
  },
  "combined calls": picker => {
    picker.setMinDate("2026-01-05");
    picker.setMaxDate("2026-12-20");
    picker.setValue("2026-06-15");
    picker.calendar.goToDate(new Date(2026, 7, 10));
    picker.calendar.nextMonth();
    picker.calendar.prevYear();
    picker.calendar.showYearView();
    picker.disable();
    picker.enable();
    picker.setReadOnly(true);
    picker.setReadOnly(false);
  },
};

describe("first-open parity with the eager date picker", () => {
  for (const variant of ["docked", "modal", "modal-input", "fullscreen"] as const) {
    for (const [sequence, prepare] of Object.entries(firstOpenActions)) {
      test(`${variant}, ${sequence}`, () => {
        setSystemTime(new Date(2026, 8, 1, 12));
        try {
          const picker = mount({ variant, locale: "en-US" });
          prepare(picker);
          picker.open();

          const dialog = query(picker, "dialog");
          const focused = document.activeElement;
          const nameFrom = dialog.getAttribute("aria-labelledby");
          const normalize = (html: string) => html.replace(/mtrl-datepicker-\d+/g, "mtrl-datepicker-N");
          const html = normalize(dialog.innerHTML);
          expect(picker.isOpen()).toBe(true);
          expect(dialog.contains(focused)).toBe(true);
          expect({
            name: nameFrom ? document.getElementById(nameFrom)?.textContent : dialog.getAttribute("aria-label"),
            focus: normalize((focused!.cloneNode(false) as Element).outerHTML),
            htmlBytes: Buffer.byteLength(html),
            htmlSha256: createHash("sha256").update(html).digest("hex"),
          }).toMatchSnapshot();
        } finally {
          setSystemTime();
        }
      });
    }
  }
});
