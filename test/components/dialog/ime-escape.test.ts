// A dialog with a text field inside ignores Escape during IME composition and
// on Safari's keyCode 229 keydown right after compositionend; the next normal
// Escape closes it once.
import { describe, expect, test } from "bun:test";
import createDialog from "../../../src/components/dialog";
import createTextField from "../../../src/components/text-field";
import { endComposition, flush, keyEvent, startComposition, withDom } from "../ime-escape-helpers";

type Scenario = "isComposing" | "keyCode229AfterCompositionEnd" | "normalAfterCompositionEnd";
const scenarios: readonly Scenario[] = ["isComposing", "keyCode229AfterCompositionEnd", "normalAfterCompositionEnd"];

describe("dialog IME composition Escape", () => {
  for (const scenario of scenarios) {
    test(`${scenario}: blocked Escape leaves the dialog open and the next normal Escape closes it once`, () =>
      withDom(async (w) => {
        let closes = 0;
        const field = createTextField({ label: "Query", variant: "filled", value: "initial" });
        const dialog = createDialog({
          title: "IME",
          animationDuration: 0,
          closeOnEscape: true,
          on: { close: () => { closes += 1; } },
        });
        dialog.getContentElement()!.append(field.element);
        dialog.open();
        await flush();
        const input = field.element.querySelector("input") as HTMLInputElement;
        input.focus();
        const state = () => ({ open: dialog.isOpen(), close: closes });

        if (scenario === "normalAfterCompositionEnd") {
          startComposition(w, input);
          endComposition(w, input);
          const before = state();
          const event = keyEvent(w, "Escape", 27, false);
          input.dispatchEvent(event);
          expect(event.defaultPrevented).toBe(true);
          expect(state()).toEqual({ open: false, close: before.close + 1 });
        } else {
          if (scenario === "isComposing") startComposition(w, input);
          else {
            startComposition(w, input);
            endComposition(w, input);
          }
          const before = state();
          for (let attempt = 0; attempt < 2; attempt += 1) {
            input.dispatchEvent(scenario === "isComposing"
              ? keyEvent(w, "Escape", 27, true)
              : keyEvent(w, "Escape", 229, false));
            expect(state(), `${scenario} blocked state ${attempt + 1}`).toEqual(before);
          }

          if (scenario === "isComposing") endComposition(w, input);
          const beforeNormal = state();
          const normal = keyEvent(w, "Escape", 27, false);
          input.dispatchEvent(normal);
          expect(normal.defaultPrevented).toBe(true);
          expect(state(), `${scenario} normal Escape`).toEqual({ open: false, close: beforeNormal.close + 1 });
        }

        dialog.destroy();
        field.destroy();
        await flush(10);
      }));
  }

  test("composition Escape then a normal Escape at once closes the top-layer dialog once", () =>
    withDom(async (w) => {
      let closes = 0;
      const field = createTextField({ label: "Query", variant: "filled", value: "initial" });
      const dialog = createDialog({
        title: "IME",
        layer: "top",
        animationDuration: 0,
        closeOnEscape: true,
        on: { close: () => { closes += 1; } },
      });
      dialog.getContentElement()!.append(field.element);
      dialog.open();
      await flush();
      const input = field.element.querySelector("input") as HTMLInputElement;
      input.focus();
      startComposition(w, input);
      endComposition(w, input);
      input.dispatchEvent(keyEvent(w, "Escape", 229, false));
      expect(dialog.isOpen()).toBe(true);
      // No keyup or timer between the composition Escape and this normal Escape.
      input.dispatchEvent(keyEvent(w, "Escape", 27, false));
      expect(dialog.isOpen()).toBe(false);
      expect(closes).toBe(1);
      dialog.destroy();
      field.destroy();
      await flush(10);
    }));

  for (const clear of ["keyup", "task"] as const) {
    test(`composition Escape followed by ${clear} then a non-key cancel closes once`, () =>
      withDom(async (w) => {
        let closes = 0;
        const field = createTextField({ label: "Query", variant: "filled", value: "initial" });
        const dialog = createDialog({
          title: "IME",
          animationDuration: 0,
          closeOnEscape: true,
          on: { close: () => { closes += 1; } },
        });
        dialog.getContentElement()!.append(field.element);
        dialog.open();
        await flush();
        const input = field.element.querySelector("input") as HTMLInputElement;
        input.focus();
        startComposition(w, input);
        endComposition(w, input);
        input.dispatchEvent(keyEvent(w, "Escape", 229, false));
        input.dispatchEvent(keyEvent(w, "Escape", 229, false));
        expect(dialog.isOpen()).toBe(true);
        expect(closes).toBe(0);
        if (clear === "keyup") {
          input.dispatchEvent(new w.KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
        } else {
          await flush(10);
        }
        const cancel = new w.Event("cancel", { cancelable: true });
        dialog.element.dispatchEvent(cancel);
        expect(cancel.defaultPrevented).toBe(true);
        expect(dialog.isOpen()).toBe(false);
        expect(closes).toBe(1);
        dialog.destroy();
        field.destroy();
        await flush(10);
      }));
  }
  test("composition Escape then a noncancelable cancel lets the dialog follow the close", () =>
    withDom(async (w) => {
      let closes = 0;
      const field = createTextField({ label: "Query", variant: "filled", value: "initial" });
      const dialog = createDialog({
        title: "IME",
        animationDuration: 0,
        closeOnEscape: true,
        on: { close: () => { closes += 1; } },
      });
      dialog.getContentElement()!.append(field.element);
      dialog.open();
      await flush();
      const input = field.element.querySelector("input") as HTMLInputElement;
      input.focus();
      startComposition(w, input);
      endComposition(w, input);
      input.dispatchEvent(keyEvent(w, "Escape", 229, false));
      expect(dialog.isOpen()).toBe(true);
      expect(closes).toBe(0);
      const cancel = new w.Event("cancel", { cancelable: false });
      dialog.element.dispatchEvent(cancel);
      expect(cancel.defaultPrevented).toBe(false);
      expect(dialog.isOpen()).toBe(false);
      expect(closes).toBe(1);
      dialog.destroy();
      field.destroy();
      await flush(10);
    }));
});
