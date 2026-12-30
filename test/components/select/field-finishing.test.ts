// test/components/select/field-finishing.test.ts
//
// The select keeps the text field's finishing step for onTrailingClick: the
// configured handler runs before a listener registered later, both when the
// app-wide default gives the trailing icon its label and when setTrailingIcon
// supplies the label later.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { installGlobals } from "../../dom-globals";
import { clearGlobalDefaults, setComponentDefaults } from "../../../src/core/config/global";
import createSelect from "../../../src/components/select";

const SVG = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';
const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
let restore: (() => void) | undefined;

beforeAll(() => {
  const w = dom.window;
  restore = installGlobals({
    window: w,
    document: w.document,
    HTMLElement: w.HTMLElement,
    HTMLInputElement: w.HTMLInputElement,
    HTMLButtonElement: w.HTMLButtonElement,
    Element: w.Element,
    Node: w.Node,
    Event: w.Event,
    CustomEvent: w.CustomEvent,
    MouseEvent: w.MouseEvent,
    KeyboardEvent: w.KeyboardEvent,
    MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
});

afterAll(() => {
  restore?.();
  dom.window.close();
});

afterEach(() => {
  clearGlobalDefaults();
  dom.window.document.body.replaceChildren();
});

const options = [{ id: "apple", text: "Apple" }];

const record = () => {
  const calls: string[] = [];
  return {
    calls,
    handler: () => { calls.push("handler"); },
    listener: () => { calls.push("listener"); },
  };
};

describe("select keeps the trailing click finishing step", () => {
  test("factory calls onTrailingClick then a trailing listener", () => {
    const { calls, handler, listener } = record();
    setComponentDefaults("text-field", { trailingIconLabel: "More", onTrailingClick: handler });
    const select = createSelect({ label: "Fruit", options });
    select.textField.on("trailing", listener);
    const button = select.textField.trailingIcon as HTMLButtonElement;
    expect(button.tagName).toBe("BUTTON");
    button.click();
    expect(calls).toEqual(["handler", "listener"]);
    select.destroy();
  });

  test("factory registers onTrailingClick before setTrailingIcon supplies a label", () => {
    const { calls, handler, listener } = record();
    setComponentDefaults("text-field", { onTrailingClick: handler });
    const select = createSelect({ label: "Fruit", options });
    select.textField.on("trailing", listener);
    select.textField.setTrailingIcon(SVG, "More");
    const button = select.textField.trailingIcon as HTMLButtonElement;
    expect(button.tagName).toBe("BUTTON");
    button.click();
    expect(calls).toEqual(["handler", "listener"]);
    select.destroy();
  });
});
