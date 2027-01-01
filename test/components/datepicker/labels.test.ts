// test/components/datepicker/labels.test.ts
//
// The picker's visible words default to today's strings and every one can be
// replaced; both the eager and the deferred entry read the same options.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { installGlobals } from "../../dom-globals";
import createDatePicker, { type DatePickerComponent, type DatePickerConfig } from "../../../src/components/datepicker";
import createDeferredDatePicker from "../../../src/components/datepicker/deferred";

let dom: JSDOM;
let pickers: DatePickerComponent[];
let restoreDOM: (() => void) | undefined;

beforeEach(() => {
  dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true, url: "http://localhost/" });
  restoreDOM = installGlobals({
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element, Node: dom.window.Node, Event: dom.window.Event,
    MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent,
  }, () => dom.window.close());
  pickers = [];
});

afterEach(() => {
  try {
    for (const picker of pickers) picker.destroy();
  } finally {
    restoreDOM?.();
  }
});

const query = <T extends HTMLElement = HTMLElement>(picker: DatePickerComponent, selector: string) =>
  picker.element.querySelector<T>(selector)!;
const click = (picker: DatePickerComponent, selector: string) => query<HTMLButtonElement>(picker, selector).click();
const inputDate = (input: HTMLInputElement, value: string, event = "input") => {
  input.value = value;
  input.dispatchEvent(new Event(event, { bubbles: true }));
};

const create = async (entry: "default" | "deferred", config: DatePickerConfig): Promise<DatePickerComponent> => {
  const picker = (entry === "default" ? createDatePicker : createDeferredDatePicker)(config);
  pickers.push(picker);
  document.body.append(picker.element);
  picker.open();
  if (entry === "deferred") {
    const rendered = () => !!picker.element.querySelector("dialog .mtrl-datepicker__content");
    for (let i = 0; i < 200 && !rendered(); i++) await new Promise(resolve => setTimeout(resolve, 5));
    if (!rendered()) throw new Error("the deferred date picker surface did not render");
  }
  return picker;
};

describe.each(["default", "deferred"] as const)("date picker labels (%s entry)", entry => {
  test("repeats the literal format and leaves other placeholders alone", async () => {
    const dateFormat = "MM$&DD$1YYYY";
    const picker = await create(entry, {
      variant: "modal-input", animate: false, dateFormat,
      invalidDateText: "{format} or {format} ({unknown})",
    });
    inputDate(query<HTMLInputElement>(picker, '[data-entry="start"]'), "invalid");
    expect(query(picker, ".mtrl-datepicker__field .mtrl-datepicker__error").textContent)
      .toBe(`${dateFormat} or ${dateFormat} ({unknown})`);
  });

  test("the visible words default to the strings rendered today", async () => {
    const modal = await create(entry, { variant: "modal", animate: false });
    expect(query(modal, ".mtrl-datepicker__cancel").textContent).toBe("Cancel");
    expect(query(modal, ".mtrl-datepicker__confirm").textContent).toBe("OK");
    expect(query(modal, ".mtrl-datepicker__headline").textContent).toBe("Select date");
    modal.destroy();

    const rangeModal = await create(entry, { variant: "modal", selectionMode: "range", animate: false });
    expect(query(rangeModal, ".mtrl-datepicker__headline").textContent).toBe("Select range");
    rangeModal.destroy();

    const fullscreen = await create(entry, { variant: "fullscreen", animate: false });
    expect(query(fullscreen, ".mtrl-datepicker__save").textContent).toBe("Save");
    fullscreen.destroy();

    const input = await create(entry, { variant: "modal-input", animate: false });
    expect(query(input, ".mtrl-datepicker__fields .mtrl-datepicker__label").textContent).toBe("Date");
    input.destroy();

    const rangeInput = await create(entry, { variant: "modal-input", selectionMode: "range", animate: false });
    expect(Array.from(rangeInput.element.querySelectorAll(".mtrl-datepicker__fields .mtrl-datepicker__label"), el => el.textContent))
      .toEqual(["Start date", "End date"]);
    rangeInput.destroy();
  });

  test("the input messages default to the strings rendered today", async () => {
    const input = await create(entry, { variant: "modal-input", animate: false });
    const start = query<HTMLInputElement>(input, '[data-entry="start"]');
    const errorOf = (field: HTMLInputElement) =>
      field.closest(".mtrl-datepicker__field")!.querySelector(".mtrl-datepicker__error")!.textContent;
    inputDate(start, "02/30/2026");
    expect(errorOf(start)).toBe("Enter a valid date (MM/DD/YYYY).");

    const bounded = await create(entry, { variant: "modal-input", minDate: "2026-09-01", animate: false });
    const boundedStart = query<HTMLInputElement>(bounded, '[data-entry="start"]');
    inputDate(boundedStart, "08/01/2026");
    expect(errorOf(boundedStart)).toBe("Date is not selectable.");
    bounded.destroy();

    const range = await create(entry, { variant: "modal-input", selectionMode: "range", animate: false });
    const rangeFields = Array.from(range.element.querySelectorAll<HTMLInputElement>("[data-entry]"));
    inputDate(rangeFields[0]!, "09/20/2026");
    inputDate(rangeFields[1]!, "09/10/2026");
    expect(errorOf(rangeFields[1]!)).toBe("End date must be on or after start date.");
    range.destroy();

    const docked = (config: DatePickerConfig) => create(entry, { variant: "docked", value: "2026-09-15", animate: false, ...config });
    const dockedSingle = await docked({});
    inputDate(dockedSingle.input, "not a date", "change");
    expect(query(dockedSingle, ".mtrl-datepicker__error").textContent).toBe("Enter a selectable date (MM/DD/YYYY).");
    dockedSingle.destroy();

    const dockedRange = await docked({ selectionMode: "range", value: ["2026-09-10", "2026-09-15"] });
    inputDate(dockedRange.input, "not a date", "change");
    expect(query(dockedRange, ".mtrl-datepicker__error").textContent).toBe("Enter a selectable date range (MM/DD/YYYY).");
    dockedRange.destroy();

    const requiredSingle = await create(entry, { variant: "docked", required: true, animate: false });
    expect(requiredSingle.reportValidity()).toBe(false);
    expect(query(requiredSingle, ".mtrl-datepicker__error").textContent).toBe("Select a date.");
    requiredSingle.destroy();

    const requiredRange = await create(entry, { variant: "docked", required: true, selectionMode: "range", animate: false });
    expect(requiredRange.reportValidity()).toBe(false);
    expect(query(requiredRange, ".mtrl-datepicker__error").textContent).toBe("Select a date range.");
    requiredRange.destroy();
    input.destroy();
  });

  test("every visible word can be replaced", async () => {
    const text = {
      cancelText: "Vazgeç",
      confirmText: "Tamam",
      saveText: "Kaydet",
      dateHeadlineText: "Tarih seç",
      rangeHeadlineText: "Aralık seç",
      dateInputLabel: "Tarih",
      startDateInputLabel: "Başlangıç",
      endDateInputLabel: "Bitiş",
      invalidDateText: "Geçerli bir tarih girin ({format}).",
      unselectableDateText: "Bu tarih seçilemez.",
      rangeOrderText: "Bitiş başlangıçtan önce olamaz.",
      invalidDockedDateText: "Seçilebilir bir tarih girin ({format}).",
      invalidDockedRangeText: "Seçilebilir bir aralık girin ({format}).",
      requiredDateText: "Bir tarih seçin.",
      requiredRangeText: "Bir aralık seçin.",
    };
    const modal = await create(entry, { variant: "modal", animate: false, ...text });
    expect(query(modal, ".mtrl-datepicker__cancel").textContent).toBe("Vazgeç");
    expect(query(modal, ".mtrl-datepicker__confirm").textContent).toBe("Tamam");
    expect(query(modal, ".mtrl-datepicker__headline").textContent).toBe("Tarih seç");
    modal.destroy();

    const rangeModal = await create(entry, { variant: "modal", selectionMode: "range", animate: false, ...text });
    expect(query(rangeModal, ".mtrl-datepicker__headline").textContent).toBe("Aralık seç");
    rangeModal.destroy();

    const fullscreen = await create(entry, { variant: "fullscreen", animate: false, ...text });
    expect(query(fullscreen, ".mtrl-datepicker__save").textContent).toBe("Kaydet");
    fullscreen.destroy();

    const input = await create(entry, { variant: "modal-input", animate: false, ...text });
    const start = query<HTMLInputElement>(input, '[data-entry="start"]');
    expect(query(input, ".mtrl-datepicker__fields .mtrl-datepicker__label").textContent).toBe("Tarih");
    const errorOf = (field: HTMLInputElement) =>
      field.closest(".mtrl-datepicker__field")!.querySelector(".mtrl-datepicker__error")!.textContent;
    inputDate(start, "02/30/2026");
    expect(errorOf(start)).toBe("Geçerli bir tarih girin (MM/DD/YYYY).");
    input.destroy();

    const bounded = await create(entry, { variant: "modal-input", minDate: "2026-09-01", animate: false, ...text });
    const boundedStart = query<HTMLInputElement>(bounded, '[data-entry="start"]');
    inputDate(boundedStart, "08/01/2026");
    expect(errorOf(boundedStart)).toBe("Bu tarih seçilemez.");
    bounded.destroy();

    const range = await create(entry, { variant: "modal-input", selectionMode: "range", animate: false, ...text });
    expect(Array.from(range.element.querySelectorAll(".mtrl-datepicker__fields .mtrl-datepicker__label"), el => el.textContent))
      .toEqual(["Başlangıç", "Bitiş"]);
    const rangeFields = Array.from(range.element.querySelectorAll<HTMLInputElement>("[data-entry]"));
    inputDate(rangeFields[0]!, "09/20/2026");
    inputDate(rangeFields[1]!, "09/10/2026");
    expect(errorOf(rangeFields[1]!)).toBe("Bitiş başlangıçtan önce olamaz.");
    range.destroy();

    const dockedSingle = await create(entry, { variant: "docked", value: "2026-09-15", animate: false, ...text });
    inputDate(dockedSingle.input, "yok", "change");
    expect(query(dockedSingle, ".mtrl-datepicker__error").textContent).toBe("Seçilebilir bir tarih girin (MM/DD/YYYY).");
    dockedSingle.destroy();

    const dockedRange = await create(entry, {
      variant: "docked", selectionMode: "range", value: ["2026-09-10", "2026-09-15"], animate: false, ...text,
    });
    inputDate(dockedRange.input, "yok", "change");
    expect(query(dockedRange, ".mtrl-datepicker__error").textContent).toBe("Seçilebilir bir aralık girin (MM/DD/YYYY).");
    dockedRange.destroy();

    const requiredSingle = await create(entry, { variant: "docked", required: true, animate: false, ...text });
    expect(requiredSingle.reportValidity()).toBe(false);
    expect(query(requiredSingle, ".mtrl-datepicker__error").textContent).toBe("Bir tarih seçin.");
    requiredSingle.destroy();

    const requiredRange = await create(entry, { variant: "docked", required: true, selectionMode: "range", animate: false, ...text });
    expect(requiredRange.reportValidity()).toBe(false);
    expect(query(requiredRange, ".mtrl-datepicker__error").textContent).toBe("Bir aralık seçin.");
    requiredRange.destroy();
  });
});
