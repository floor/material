// Date picker keyboard handling during IME composition: composing keydowns
// and Safari's keyCode 229 keydown right after compositionend leave Enter,
// Escape, and the arrows to the IME in the default and deferred entries.
import { installGlobals } from "../../dom-globals";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createDatePicker, { type DatePickerComponent, type DatePickerConfig } from "../../../src/components/datepicker";
import createDeferredDatePicker from "../../../src/components/datepicker/deferred";

type Mode = { name: string; make: (w: JSDOM["window"], key: string) => KeyboardEvent };
const MODES: readonly Mode[] = [
  {
    name: "composing",
    make: (w, key) => {
      const event = new w.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      Object.defineProperty(event, "isComposing", { get: () => true });
      return event;
    },
  },
  {
    name: "keyCode229",
    make: (w, key) => {
      const event = new w.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      Object.defineProperty(event, "isComposing", { get: () => false });
      Object.defineProperty(event, "keyCode", { get: () => 229 });
      Object.defineProperty(event, "which", { get: () => 229 });
      return event;
    },
  },
];

const ENTRIES = [
  ["default", createDatePicker, false],
  ["deferred", createDeferredDatePicker, true],
] as const;

let dom: JSDOM;
let pickers: DatePickerComponent[];
let restoreDOM: (() => void) | undefined;
beforeEach(() => {
  dom = new JSDOM("<!DOCTYPE html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
  restoreDOM = installGlobals({
    window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, Node: dom.window.Node,
    Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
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

const dialogOf = (picker: DatePickerComponent) => picker.element.querySelector("dialog")!;
const landed = async (picker: DatePickerComponent): Promise<void> => {
  for (let i = 0; i < 200; i += 1) {
    if (dialogOf(picker).querySelector("[data-date], [data-entry]")) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error("the surface chunk never landed");
};

for (const [entryName, create, deferred] of ENTRIES) {
  const mount = (config: DatePickerConfig) => {
    const picker = create(config);
    pickers.push(picker);
    document.body.append(picker.element);
    return picker;
  };
  const open = async (picker: DatePickerComponent) => {
    picker.open();
    if (deferred) await landed(picker);
  };

  describe(`${entryName} date picker IME composition`, () => {
    for (const mode of MODES) {
      for (const selection of [
        { name: "single", value: "2026-09-15", original: "09/15/2026", typed: "09/20/2026" },
        { name: "range", value: ["2026-09-10", "2026-09-15"], original: "09/10/2026 - 09/15/2026", typed: "09/20/2026 - 09/25/2026" },
      ] as const) {
        test(`docked Enter (${mode.name}, ${selection.name}) leaves the typed date uncommitted`, async () => {
          const picker = mount({
            variant: "docked",
            selectionMode: selection.name,
            value: selection.value as DatePickerConfig["value"],
          });
          let changes = 0;
          picker.on("change", () => { changes += 1; });
          await open(picker);
          picker.input.focus();
          picker.input.value = selection.typed;
          const event = mode.make(dom.window, "Enter");
          picker.input.dispatchEvent(event);
          expect(event.defaultPrevented).toBe(false);
          expect(picker.isOpen()).toBe(true);
          expect(dialogOf(picker).hasAttribute("open")).toBe(true);
          expect(picker.getFormattedValue()).toBe(selection.original);
          expect(changes).toBe(0);
        });

        test(`docked Escape (${mode.name}, ${selection.name}) keeps the calendar open and the value unchanged`, async () => {
          const picker = mount({
            variant: "docked",
            selectionMode: selection.name,
            value: selection.value as DatePickerConfig["value"],
          });
          let changes = 0;
          picker.on("change", () => { changes += 1; });
          await open(picker);
          picker.input.focus();
          picker.input.value = selection.typed;
          const event = mode.make(dom.window, "Escape");
          picker.input.dispatchEvent(event);
          expect(event.defaultPrevented).toBe(false);
          expect(picker.isOpen()).toBe(true);
          expect(dialogOf(picker).hasAttribute("open")).toBe(true);
          expect(picker.getFormattedValue()).toBe(selection.original);
          expect(changes).toBe(0);
        });
      }

      test(`docked ArrowDown (${mode.name}) does not open a closed picker`, () => {
        const picker = mount({ variant: "docked", value: "2026-09-15" });
        picker.input.focus();
        const event = mode.make(dom.window, "ArrowDown");
        picker.input.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
        expect(picker.isOpen()).toBe(false);
        expect(dialogOf(picker).hasAttribute("open")).toBe(false);
      });

      for (const variant of ["modal", "modal-input", "fullscreen"] as const) {
        test(`${variant} Escape (${mode.name}) keeps the picker open and the value unchanged`, async () => {
          const picker = mount({ variant, value: "2026-09-15" });
          let changes = 0;
          picker.on("change", () => { changes += 1; });
          await open(picker);
          const dialog = dialogOf(picker);
          const target = dialog.querySelector<HTMLElement>('[data-entry="start"], [data-date]')!;
          target.focus();
          const event = mode.make(dom.window, "Escape");
          target.dispatchEvent(event);
          expect(event.defaultPrevented).toBe(false);
          expect(picker.isOpen()).toBe(true);
          expect(dialog.hasAttribute("open")).toBe(true);
          expect(picker.getFormattedValue()).toBe("09/15/2026");
          expect(changes).toBe(0);
        });
      }

      test(`modal-input entry Enter (${mode.name}) does not validate, commit, or close`, async () => {
        const picker = mount({ variant: "modal-input", value: "2026-09-15" });
        let changes = 0;
        picker.on("change", () => { changes += 1; });
        await open(picker);
        const dialog = dialogOf(picker);
        const field = dialog.querySelector<HTMLInputElement>('[data-entry="start"]')!;
        field.focus();
        field.value = "09/20/2026";
        field.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
        const event = mode.make(dom.window, "Enter");
        field.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
        expect(picker.isOpen()).toBe(true);
        expect(dialog.hasAttribute("open")).toBe(true);
        expect(picker.getFormattedValue()).toBe("09/15/2026");
        expect(changes).toBe(0);
      });

      for (const arrow of ["ArrowRight", "ArrowUp"] as const) {
        test(`calendar ${arrow} (${mode.name}) leaves focus on the same day`, async () => {
          const picker = mount({ variant: "modal", value: "2026-09-15" });
          await open(picker);
          const dialog = dialogOf(picker);
          const day = dialog.querySelector<HTMLElement>('[data-date="2026-09-15"]')!;
          day.focus();
          const event = mode.make(dom.window, arrow);
          day.dispatchEvent(event);
          expect(event.defaultPrevented).toBe(false);
          expect((document.activeElement as HTMLElement | null)?.dataset.date).toBe("2026-09-15");
          expect(picker.getFormattedValue()).toBe("09/15/2026");
        });
      }
    }
  });
}
