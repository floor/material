// IME composition keyboard handling for Search: composing keydowns and Safari's
// keyCode 229 immediately after compositionend do nothing in the bar, docked,
// and full-screen views, while the next normal key still submits, clears,
// highlights, or selects once.
import { describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createSearch from "../../../src/components/search";
import { registerStyles } from "../../../src/elements/styles";
import { installGlobals } from "../../dom-globals";

type Variant = "bar" | "docked" | "fullscreen";
type KeyCase = { label: string; key: string; keyCode: number; highlighted?: boolean };

const VARIANTS: readonly Variant[] = ["bar", "docked", "fullscreen"];
const KEY_CASES: readonly KeyCase[] = [
  { label: "Enter", key: "Enter", keyCode: 13 },
  { label: "Enter-highlighted", key: "Enter", keyCode: 13, highlighted: true },
  { label: "Escape", key: "Escape", keyCode: 27 },
  { label: "ArrowDown", key: "ArrowDown", keyCode: 40 },
  { label: "ArrowUp", key: "ArrowUp", keyCode: 38 },
];

const flush = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

async function withDom(run: (w: JSDOM["window"]) => Promise<void>): Promise<void> {
  const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
  const w = dom.window;
  const restore = installGlobals({
    window: w, document: w.document, customElements: w.customElements,
    HTMLElement: w.HTMLElement, HTMLInputElement: w.HTMLInputElement, HTMLButtonElement: w.HTMLButtonElement,
    Element: w.Element, Node: w.Node, Event: w.Event, KeyboardEvent: w.KeyboardEvent,
    CompositionEvent: w.CompositionEvent, InputEvent: w.InputEvent,
    CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w), cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  registerStyles({ search: "", ripple: "" });
  try {
    await run(w);
  } finally {
    w.document.body.replaceChildren();
    await flush(10);
    restore();
    w.close();
  }
}

type Counters = { submit: number; select: number; clear: number; collapse: number; input: number };

async function mount(w: JSDOM["window"], variant: Variant) {
  const counters: Counters = { submit: 0, select: 0, clear: 0, collapse: 0, input: 0 };
  const search = createSearch({
    viewMode: variant === "fullscreen" ? "fullscreen" : "docked",
    initialState: variant === "bar" ? "bar" : "view",
    expandOnFocus: variant !== "bar",
    collapseOnBlur: false,
    value: "initial",
    placeholder: "Search",
    suggestions: ["Apple", "Banana", "Cherry"],
    onSubmit: () => { counters.submit += 1; },
    onClear: () => { counters.clear += 1; },
    onSuggestionSelect: () => { counters.select += 1; },
    onCollapse: () => { counters.collapse += 1; },
    onInput: () => { counters.input += 1; },
  });
  w.document.body.append(search.element);
  await flush();
  const input = search.element.querySelector("input") as HTMLInputElement;
  input.focus();
  await flush(5);
  return { search, input, counters };
}

function keyEvent(w: JSDOM["window"], key: string, keyCode: number, isComposing: boolean): KeyboardEvent {
  const event = new w.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  Object.defineProperty(event, "keyCode", { get: () => keyCode });
  Object.defineProperty(event, "which", { get: () => keyCode });
  Object.defineProperty(event, "isComposing", { get: () => isComposing });
  return event;
}

function dispatchKey(w: JSDOM["window"], input: HTMLInputElement, keyCase: KeyCase, keyCode = keyCase.keyCode, isComposing = false): KeyboardEvent {
  const event = keyEvent(w, keyCase.key, keyCode, isComposing);
  input.dispatchEvent(event);
  return event;
}

function startComposition(w: JSDOM["window"], input: HTMLInputElement): void {
  input.dispatchEvent(new w.CompositionEvent("compositionstart", { bubbles: true, data: "" }));
  input.dispatchEvent(new w.CompositionEvent("compositionupdate", { bubbles: true, data: "にほん" }));
  input.value = "にほん";
  input.dispatchEvent(new w.InputEvent("input", { bubbles: true, data: "にほん", inputType: "insertCompositionText", isComposing: true }));
}

function endComposition(w: JSDOM["window"], input: HTMLInputElement): void {
  input.dispatchEvent(new w.CompositionEvent("compositionend", { bubbles: true, data: "にほん" }));
}

function snapshot(search: ReturnType<typeof createSearch>, input: HTMLInputElement, counters: Counters) {
  return {
    value: search.getValue(),
    inputValue: input.value,
    state: search.getState(),
    expanded: search.isExpanded(),
    highlighted: search.element.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.getAttribute("data-index") ?? null,
    active: input.getAttribute("aria-activedescendant"),
    counters: { ...counters },
  };
}

function expectNormal(variant: Variant, keyCase: KeyCase, before: ReturnType<typeof snapshot>, after: ReturnType<typeof snapshot>, event: KeyboardEvent): void {
  if (keyCase.label === "Enter-highlighted") {
    expect(after.value).toBe("Apple");
    expect(after.inputValue).toBe("Apple");
    expect(after.state).toBe("bar");
    expect(after.expanded).toBe(false);
    expect(after.active).toBeNull();
    expect(after.counters.select - before.counters.select).toBe(1);
    expect(after.counters.collapse - before.counters.collapse).toBe(1);
    expect(after.counters.submit - before.counters.submit).toBe(0);
    expect(after.counters.clear - before.counters.clear).toBe(0);
    expect(event.defaultPrevented).toBe(true);
  } else if (keyCase.label === "Enter") {
    expect(after.counters.submit - before.counters.submit).toBe(1);
    expect(after.counters.select - before.counters.select).toBe(0);
    expect(after.counters.clear - before.counters.clear).toBe(0);
    expect(after.counters.collapse - before.counters.collapse).toBe(0);
    expect({ value: after.value, inputValue: after.inputValue, state: after.state, expanded: after.expanded, highlighted: after.highlighted, active: after.active })
      .toEqual({ value: before.value, inputValue: before.inputValue, state: before.state, expanded: before.expanded, highlighted: before.highlighted, active: before.active });
    expect(event.defaultPrevented).toBe(true);
  } else if (keyCase.label === "Escape") {
    expect(after.value).toBe("");
    expect(after.inputValue).toBe("");
    expect(after.counters.clear - before.counters.clear).toBe(1);
    expect(after.counters.submit - before.counters.submit).toBe(0);
    expect(after.counters.select - before.counters.select).toBe(0);
    expect(after.counters.collapse - before.counters.collapse).toBe(0);
    expect(after.state).toBe(before.state);
    expect(after.expanded).toBe(before.expanded);
    expect(event.defaultPrevented).toBe(true);
  } else {
    if (variant === "bar") {
      expect({ value: after.value, inputValue: after.inputValue, state: after.state, expanded: after.expanded, highlighted: after.highlighted, active: after.active, counters: after.counters })
        .toEqual({ value: before.value, inputValue: before.inputValue, state: before.state, expanded: before.expanded, highlighted: before.highlighted, active: before.active, counters: before.counters });
      expect(event.defaultPrevented).toBe(false);
    } else {
      const index = keyCase.label === "ArrowDown" ? "0" : "2";
      expect(after.highlighted).toBe(index);
      expect(after.active?.endsWith(`-listbox-${index}`)).toBe(true);
      expect(after.value).toBe(before.value);
      expect(after.inputValue).toBe(before.inputValue);
      expect(after.state).toBe(before.state);
      expect(after.expanded).toBe(before.expanded);
      expect(after.counters.submit - before.counters.submit).toBe(0);
      expect(after.counters.select - before.counters.select).toBe(0);
      expect(after.counters.clear - before.counters.clear).toBe(0);
      expect(after.counters.collapse - before.counters.collapse).toBe(0);
      expect(event.defaultPrevented).toBe(true);
    }
  }
}

const keysFor = (variant: Variant) => KEY_CASES.filter((keyCase) => !(keyCase.highlighted && variant === "bar"));

describe("search IME composition keydown handling", () => {
  test("composing keydown does nothing and the next normal key works", () =>
    withDom(async (w) => {
      for (const variant of VARIANTS) {
        for (const keyCase of keysFor(variant)) {
          const { search, input, counters } = await mount(w, variant);
          if (keyCase.highlighted) dispatchKey(w, input, KEY_CASES[3]!);
          startComposition(w, input);
          const before = snapshot(search, input, counters);
          for (let attempt = 0; attempt < 2; attempt += 1) {
            dispatchKey(w, input, keyCase, keyCase.keyCode, true);
            expect(snapshot(search, input, counters), `${variant} ${keyCase.label} attempt ${attempt + 1}`).toEqual(before);
          }
          endComposition(w, input);
          const beforeNormal = snapshot(search, input, counters);
          const normal = dispatchKey(w, input, keyCase);
          expectNormal(variant, keyCase, beforeNormal, snapshot(search, input, counters), normal);
          search.destroy();
        }
      }
    }));

  test("keyCode 229 right after compositionend does nothing and the next normal key works", () =>
    withDom(async (w) => {
      for (const variant of VARIANTS) {
        for (const keyCase of keysFor(variant)) {
          const { search, input, counters } = await mount(w, variant);
          if (keyCase.highlighted) dispatchKey(w, input, KEY_CASES[3]!);
          startComposition(w, input);
          endComposition(w, input);
          const before = snapshot(search, input, counters);
          for (let attempt = 0; attempt < 2; attempt += 1) {
            dispatchKey(w, input, keyCase, 229, false);
            expect(snapshot(search, input, counters), `${variant} ${keyCase.label} state ${attempt + 1}`).toEqual(before);
          }
          const beforeNormal = snapshot(search, input, counters);
          const normal = dispatchKey(w, input, keyCase);
          expectNormal(variant, keyCase, beforeNormal, snapshot(search, input, counters), normal);
          search.destroy();
        }
      }
    }));

  test("a normal key after compositionend is not suppressed", () =>
    withDom(async (w) => {
      for (const variant of VARIANTS) {
        for (const keyCase of keysFor(variant)) {
          const { search, input, counters } = await mount(w, variant);
          if (keyCase.highlighted) dispatchKey(w, input, KEY_CASES[3]!);
          startComposition(w, input);
          endComposition(w, input);
          const before = snapshot(search, input, counters);
          const normal = dispatchKey(w, input, keyCase);
          expectNormal(variant, keyCase, before, snapshot(search, input, counters), normal);
          search.destroy();
        }
      }
    }));

  for (const clear of ["keyup", "task"] as const) {
    test(`fullscreen composition Escape followed by ${clear} then a non-key cancel closes once`, () =>
      withDom(async (w) => {
        const { search, input, counters } = await mount(w, "fullscreen");
        startComposition(w, input);
        endComposition(w, input);
        const escapeCase = KEY_CASES.find((keyCase) => keyCase.label === "Escape")!;
        dispatchKey(w, input, escapeCase, 229, false);
        dispatchKey(w, input, escapeCase, 229, false);
        expect(search.isExpanded()).toBe(true);
        expect(search.getState()).toBe("view");
        expect(counters.collapse).toBe(0);
        if (clear === "keyup") {
          input.dispatchEvent(new w.KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
        } else {
          await flush(10);
        }
        const cancel = new w.Event("cancel", { cancelable: true });
        search.element.querySelector("dialog")!.dispatchEvent(cancel);
        expect(cancel.defaultPrevented).toBe(true);
        expect(search.isExpanded()).toBe(false);
        expect(search.getState()).toBe("bar");
        expect(counters.collapse).toBe(1);
        search.destroy();
      }));
  }
  test("fullscreen composition Escape then a noncancelable cancel lets Search follow the close", () =>
    withDom(async (w) => {
      const { search, input, counters } = await mount(w, "fullscreen");
      startComposition(w, input);
      endComposition(w, input);
      const escapeCase = KEY_CASES.find((keyCase) => keyCase.label === "Escape")!;
      dispatchKey(w, input, escapeCase, 229, false);
      expect(search.isExpanded()).toBe(true);
      expect(search.getState()).toBe("view");
      expect(counters.collapse).toBe(0);
      const cancel = new w.Event("cancel", { cancelable: false });
      search.element.querySelector("dialog")!.dispatchEvent(cancel);
      expect(cancel.defaultPrevented).toBe(false);
      expect(search.isExpanded()).toBe(false);
      expect(search.getState()).toBe("bar");
      expect(counters.collapse).toBe(1);
      search.destroy();
    }));
});
