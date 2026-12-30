// A standard bottom sheet with a text field inside ignores Escape during IME
// composition and on Safari's keyCode 229 keydown right after compositionend;
// the next normal Escape closes it once.
import { describe, expect, test } from "bun:test";
import createBottomSheet from "../../../src/components/bottom-sheet";
import createTextField from "../../../src/components/text-field";
import { endComposition, flush, keyEvent, startComposition, withDom } from "../ime-escape-helpers";

type Scenario = "isComposing" | "keyCode229AfterCompositionEnd" | "normalAfterCompositionEnd";
const scenarios: readonly Scenario[] = ["isComposing", "keyCode229AfterCompositionEnd", "normalAfterCompositionEnd"];

describe("bottom sheet IME composition Escape", () => {
  for (const scenario of scenarios) {
    test(`${scenario}: blocked Escape leaves the sheet open and the next normal Escape closes it once`, () =>
      withDom(async (w) => {
        let closes = 0;
        const field = createTextField({ label: "Query", variant: "filled", value: "initial" });
        const sheet = createBottomSheet({
          variant: "standard",
          title: "IME",
          content: field.element,
          closeOnEscape: true,
          on: { close: () => { closes += 1; } },
        });
        sheet.open();
        await flush();
        const input = field.element.querySelector("input") as HTMLInputElement;
        input.focus();
        const state = () => ({ open: sheet.isOpen(), close: closes });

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

        sheet.destroy();
        field.destroy();
        await flush(10);
      }));
  }
  test("modal composition Escape then a noncancelable cancel lets the sheet follow the close", () =>
    withDom(async (w) => {
      let closes = 0;
      const field = createTextField({ label: "Query", variant: "filled", value: "initial" });
      const sheet = createBottomSheet({
        variant: "modal",
        title: "IME",
        content: field.element,
        closeOnEscape: true,
        on: { close: () => { closes += 1; } },
      });
      sheet.open();
      await flush();
      const input = field.element.querySelector("input") as HTMLInputElement;
      input.focus();
      startComposition(w, input);
      endComposition(w, input);
      input.dispatchEvent(keyEvent(w, "Escape", 229, false));
      expect(sheet.isOpen()).toBe(true);
      expect(closes).toBe(0);
      const cancel = new w.Event("cancel", { cancelable: false });
      sheet.element.dispatchEvent(cancel);
      expect(cancel.defaultPrevented).toBe(false);
      expect(sheet.isOpen()).toBe(false);
      expect(closes).toBe(1);
      sheet.destroy();
      field.destroy();
      await flush(10);
    }));
});
