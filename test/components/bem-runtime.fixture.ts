import { installGlobals } from "../dom-globals";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createButton from "../../src/components/button";
import { BUTTON_CLASSES } from "../../src/components/button/constants";
import createCheckbox from "../../src/components/checkbox";
import createSwitch from "../../src/components/switch";
import createTextField from "../../src/components/text-field";
import { TEXT_FIELD_CLASSES } from "../../src/components/text-field/constants";
import createMenu from "../../src/components/menu";
import createSegmentedButton from "../../src/components/segmented-button";

let dom: JSDOM;
let cleanup: (() => void)[];
let restoreDOM: (() => void) | undefined;
beforeEach(() => {
  dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
  restoreDOM = installGlobals({
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLButtonElement: dom.window.HTMLButtonElement,
    HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    Event: dom.window.Event,
    CustomEvent: dom.window.CustomEvent,
    MouseEvent: dom.window.MouseEvent,
    KeyboardEvent: dom.window.KeyboardEvent,
    MutationObserver: dom.window.MutationObserver,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
  }, () => dom.window.close());
  cleanup = [];
});
afterEach(() => {
  try {
    cleanup.reverse().forEach(destroy => destroy());
  } finally {
    restoreDOM?.();
  }
});

test("shared inputs expose the BEM classes their styles target", () => {
  const controls = [createCheckbox({ label: "Agree" }), createSwitch({ label: "Wi-Fi" }), createTextField({ label: "Email" })];
  for (const [index, control] of controls.entries()) {
    cleanup.push(() => control.destroy());
    const block = ["checkbox", "switch", "text-field"][index];
    expect(control.input.classList.contains(`mtrl-${block}__input`)).toBe(true);
    expect(control.input.classList.contains(`mtrl-${block}-input`)).toBe(false);
  }
});

test("switch supporting text reuses the existing BEM content wrapper", () => {
  const control = createSwitch({ label: "Wi-Fi", supportingText: "Network access" });
  cleanup.push(() => control.destroy());
  control.setSupportingText("Updated");
  expect(control.element.querySelectorAll(".mtrl-switch__content")).toHaveLength(1);
  const content = control.element.querySelector(".mtrl-switch__content")!;
  expect(content.querySelector(".mtrl-switch__label")?.textContent).toBe("Wi-Fi");
  expect(content.querySelector(".mtrl-switch__helper")?.textContent).toBe("Updated");
  expect(control.element.querySelector(".mtrl-switch-content")).toBeNull();
});

test("text field constants select live slots and their error state", () => {
  const field = createTextField({ label: "Cost", prefixText: "$", suffixText: "USD", supportingText: "Required", error: true });
  cleanup.push(() => field.destroy());
  for (const [key, text] of [["PREFIX_TEXT", "$"], ["SUFFIX_TEXT", "USD"], ["SUPPORTING_TEXT", "Required"], ["SUPPORTING_TEXT_ERROR", "Required"]] as const) {
    expect(field.element.querySelector(`.mtrl-${TEXT_FIELD_CLASSES[key]}`)?.textContent).toBe(text);
  }
  field.setError(false);
  expect(field.element.querySelector(`.mtrl-${TEXT_FIELD_CLASSES.SUPPORTING_TEXT_ERROR}`)).toBeNull();
});

test("text field icon setters add and remove BEM input modifiers", () => {
  const field = createTextField();
  cleanup.push(() => field.destroy());
  field.setLeadingIcon("<svg></svg>"); field.setTrailingIcon("<svg></svg>");
  for (const side of ["leading", "trailing"]) {
    expect(field.input.classList.contains(`mtrl-text-field__input--with-${side}-icon`)).toBe(true);
    expect(field.input.classList.contains(`mtrl-text-field-input--with-${side}-icon`)).toBe(false);
  }
  field.removeLeadingIcon(); field.removeTrailingIcon();
  expect(field.input.className).toBe("mtrl-text-field__input");
});

test("button disabled constant follows the real disabled state", () => {
  const button = createButton({ text: "Save", disabled: true });
  cleanup.push(() => button.destroy());
  expect(button.element.classList.contains(`mtrl-${BUTTON_CLASSES.DISABLED}`)).toBe(true);
  button.enable();
  expect(button.element.classList.contains(`mtrl-${BUTTON_CLASSES.DISABLED}`)).toBe(false);
});

test("menu opener hook is BEM and is removed when the menu closes", async () => {
  const opener = document.createElement("div"); opener.tabIndex = 0; document.body.append(opener);
  const menu = createMenu({ opener, items: [{ id: "copy", text: "Copy" }] });
  cleanup.push(() => menu.destroy());
  menu.open();
  expect(opener.classList.contains("mtrl-menu__opener--active")).toBe(true);
  expect(opener.classList.contains("mtrl-menu-opener--active")).toBe(false);
  const closed = new Promise<void>(resolve => menu.on("close", () => resolve()));
  menu.close();
  await closed;
  expect(opener.classList.contains("mtrl-menu__opener--active")).toBe(false);
});

test("button active constant selects an active menu opener", async () => {
  const opener = document.createElement("button"); opener.className = "mtrl-button"; document.body.append(opener);
  const menu = createMenu({ opener, items: [{ id: "copy", text: "Copy" }] });
  cleanup.push(() => menu.destroy());
  menu.open();
  expect(opener.classList.contains(`mtrl-${BUTTON_CLASSES.ACTIVE}`)).toBe(true);
  const closed = new Promise<void>(resolve => menu.on("close", () => resolve()));
  menu.close();
  await closed;
  expect(opener.classList.contains(`mtrl-${BUTTON_CLASSES.ACTIVE}`)).toBe(false);
});

// A <button> that is not an mtrl button (a FAB, an icon button) is not
// given the button's pressed class, which would reshape it
test("a <button> opener that is not an mtrl button gets the menu's own opener class", () => {
  const opener = document.createElement("button"); opener.className = "mtrl-fab"; document.body.append(opener);
  const menu = createMenu({ opener, items: [{ id: "copy", text: "Copy" }] });
  cleanup.push(() => menu.destroy());
  menu.open();
  expect(opener.classList.contains(`mtrl-${BUTTON_CLASSES.ACTIVE}`)).toBe(false);
  expect(opener.classList.contains("mtrl-menu__opener--active")).toBe(true);
});

test("segmented buttons expose only their own BEM segment classes", () => {
  const group = createSegmentedButton({ segments: [{ value: "day", text: "Day" }, { value: "week", text: "Week" }] });
  cleanup.push(() => group.destroy());
  for (const segment of group.segments) {
    expect(segment.element.classList.contains("mtrl-button")).toBe(false);
    expect(segment.element.classList.contains("mtrl-segmented-button__segment")).toBe(true);
    expect(segment.element.classList.contains("mtrl-segmented-button-segment")).toBe(false);
  }
  (group.segments[1].element as HTMLButtonElement).click();
  expect(group.getValue()).toEqual(["week"]);
  expect(group.segments[1].element.classList.contains("mtrl-segmented-button__segment--selected")).toBe(true);
  expect(group.segments[1].element.querySelector(".mtrl-segmented-button__checkmark")).not.toBeNull();
});
