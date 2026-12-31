// Regression check for IME composition keyboard handling in Chromium,
// Firefox, and WebKit: Search in bar, docked, and full-screen views, Dialog
// with a text field inside, and standard bottom/side sheets with a text field
// inside.
//
// While an IME is composing, and for Safari's keyCode 229 keydown immediately
// after compositionend, Search must ignore Enter/Escape/arrows and the modal
// hosts must ignore Escape. The next normal key must still submit, clear,
// highlight, select, or close exactly once. Chromium also drives a real
// composition through CDP.
import assert from "node:assert/strict";
import type { SearchComponent, SearchConfig } from "../src/components/search/types";
import type { DialogComponent, DialogConfig } from "../src/components/dialog/types";
import type { BottomSheetComponent, BottomSheetConfig } from "../src/components/bottom-sheet/types";
import type { SideSheetComponent, SideSheetConfig } from "../src/components/side-sheet/types";
import type { TextFieldComponent, TextFieldConfig } from "../src/components/text-field/types";
import { createSpecHarness } from "./harness";
import { engines, test, type Engine, type Page } from "./fixtures";

type SearchVariant = "bar" | "docked" | "fullscreen";
type HostComponent = "dialog" | "bottom-sheet" | "side-sheet";
type Component = "search" | HostComponent;
type Variant = SearchVariant | "modal" | "standard";
type Scenario = "isComposing" | "keyCode229AfterCompositionEnd" | "normalAfterCompositionEnd" | "cdpComposition"
  | "cancelAfterKeyup" | "cancelAfterNextTask" | "cdpCompositionActivated";
type ScenarioChoice = "isComposing" | "keyCode229AfterCompositionEnd" | "normalAfterCompositionEnd";
type KeyCase = { label: string; key: string; keyCode: number; highlighted?: boolean };
type KeyTrace = { key: string; keyCode: number; isComposing: boolean; trusted: boolean };

type Mtrl = {
  createSearch: (config: SearchConfig) => SearchComponent;
  createDialog: (config: DialogConfig) => DialogComponent;
  createBottomSheet: (config: BottomSheetConfig) => BottomSheetComponent;
  createSideSheet: (config: SideSheetConfig) => SideSheetComponent;
  createTextField: (config: TextFieldConfig) => TextFieldComponent;
};

type Fixture = Window & {
  mtrl: Mtrl;
  __search?: SearchComponent;
  __events?: { submit: number; select: number; clear: number; collapse: number; input: number };
  __host?: { isOpen: () => boolean; destroy: () => void };
  __hostElement?: HTMLElement;
  __hostInput?: HTMLInputElement;
  __hostClose?: number;
  __hostAfterOpen?: boolean;
  __hostTrace?: KeyTrace[];
};

type Snapshot = {
  value: string;
  inputValue: string;
  state: string;
  expanded: boolean;
  modalOpen: boolean;
  highlighted: string | null;
  active: string | null;
  events: { submit: number; select: number; clear: number; collapse: number; input: number };
};

type HostSnapshot = { open: boolean; close: number };

const KEY_CASES: readonly KeyCase[] = [
  { label: "Enter", key: "Enter", keyCode: 13 },
  { label: "Enter-highlighted", key: "Enter", keyCode: 13, highlighted: true },
  { label: "Escape", key: "Escape", keyCode: 27 },
  { label: "ArrowDown", key: "ArrowDown", keyCode: 40 },
  { label: "ArrowUp", key: "ArrowUp", keyCode: 38 },
];

const HOST_KEY: KeyCase = { label: "Escape", key: "Escape", keyCode: 27 };
const HOST_COMPONENTS: readonly HostComponent[] = ["dialog", "bottom-sheet", "side-sheet"];
const SCENARIOS: readonly ScenarioChoice[] = [
  "isComposing",
  "keyCode229AfterCompositionEnd",
  "normalAfterCompositionEnd",
];
const SEARCH_VARIANTS: readonly SearchVariant[] = ["bar", "docked", "fullscreen"];

const hostVariant = (component: HostComponent): Variant => component === "dialog" ? "modal" : "standard";

const waitFrames = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => {
  setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), 25);
}));

async function mountSearch(page: Page, variant: SearchVariant) {
  await page.evaluate(({ variant }) => {
    const w = window as unknown as Fixture;
    w.__search?.destroy();
    w.__search = undefined;
    const mount = document.querySelector<HTMLElement>("#mount")!;
    mount.replaceChildren();
    w.__events = { submit: 0, select: 0, clear: 0, collapse: 0, input: 0 };
    const suggestions = ["Apple", "Banana", "Cherry"];
    const search = w.mtrl.createSearch({
      viewMode: variant === "fullscreen" ? "fullscreen" : "docked",
      initialState: variant === "bar" ? "bar" : "view",
      expandOnFocus: variant !== "bar",
      collapseOnBlur: false,
      value: "initial",
      placeholder: "Search",
      suggestions,
      onSubmit: () => { w.__events!.submit++; },
      onClear: () => { w.__events!.clear++; },
      onSuggestionSelect: () => { w.__events!.select++; },
      onCollapse: () => { w.__events!.collapse++; },
      onInput: () => { w.__events!.input++; },
    });
    w.__search = search;
    mount.append(search.element);
  }, { variant });
  await waitFrames(page);
  await page.evaluate(() => {
    const w = window as unknown as Fixture;
    w.__search!.element.querySelector<HTMLInputElement>("input")!.focus();
  });
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
}

async function mountHost(page: Page, component: HostComponent) {
  await page.evaluate(({ component }) => {
    const w = window as unknown as Fixture;
    w.__host?.destroy();
    w.__host = undefined;
    w.__hostElement = undefined;
    w.__hostInput = undefined;
    w.__hostTrace = undefined;
    w.__hostClose = 0;
    w.__hostAfterOpen = false;
    const mount = document.querySelector<HTMLElement>("#mount")!;
    mount.replaceChildren();
    const field = w.mtrl.createTextField({ label: "Query", variant: "filled", value: "initial" });
    const input = field.element.querySelector<HTMLInputElement>("input")!;
    const close = () => { w.__hostClose = (w.__hostClose ?? 0) + 1; };
    const afteropen = () => { w.__hostAfterOpen = true; };
    if (component === "dialog") {
      const dialog = w.mtrl.createDialog({
        title: "IME", layer: "top", animationDuration: 0, closeOnEscape: true, container: mount, on: { close, afteropen },
      });
      dialog.getContentElement()!.append(field.element);
      dialog.open();
      w.__hostElement = dialog.element;
      w.__host = { isOpen: () => dialog.isOpen(), destroy: () => { dialog.destroy(); field.destroy(); } };
    } else if (component === "bottom-sheet") {
      const sheet = w.mtrl.createBottomSheet({
        variant: "standard", title: "IME", content: field.element, closeOnEscape: true, container: mount, on: { close },
      });
      sheet.open();
      w.__hostAfterOpen = true;
      w.__hostElement = sheet.element;
      w.__host = { isOpen: () => sheet.isOpen(), destroy: () => { sheet.destroy(); field.destroy(); } };
    } else {
      const sheet = w.mtrl.createSideSheet({
        variant: "standard", title: "IME", content: field.element, closeOnEscape: true, container: mount, on: { close },
      });
      sheet.open();
      w.__hostAfterOpen = true;
      w.__hostElement = sheet.element;
      w.__host = { isOpen: () => sheet.isOpen(), destroy: () => { sheet.destroy(); field.destroy(); } };
    }
    w.__hostInput = input;
  }, { component });
  await waitFrames(page);
  await page.waitForFunction(() => {
    const w = window as unknown as Fixture;
    if (!w.__hostAfterOpen || !w.__hostInput) return false;
    if (document.activeElement !== w.__hostInput) w.__hostInput.focus();
    return document.activeElement === w.__hostInput;
  });
}

const readSnapshot = (page: Page): Promise<Snapshot> => page.evaluate(() => {
  const w = window as unknown as Fixture;
  const search = w.__search!;
  const input = search.element.querySelector<HTMLInputElement>("input")!;
  const surface = search.element.querySelector<HTMLDialogElement>("dialog");
  return {
    value: search.getValue(),
    inputValue: input.value,
    state: search.getState(),
    expanded: search.isExpanded(),
    modalOpen: !!surface?.open,
    highlighted: search.element.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.getAttribute("data-index") ?? null,
    active: input.getAttribute("aria-activedescendant"),
    events: { ...w.__events! },
  };
});

const readHostSnapshot = (page: Page): Promise<HostSnapshot> => page.evaluate(() => {
  const w = window as unknown as Fixture;
  return { open: w.__host!.isOpen(), close: w.__hostClose ?? 0 };
});

const diffSnapshot = (before: Snapshot, after: Snapshot): string[] => {
  const diffs: string[] = [];
  const compare = <K extends keyof Snapshot>(key: K) => {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      diffs.push(`${String(key)}:${JSON.stringify(before[key])}->${JSON.stringify(after[key])}`);
    }
  };
  compare("value");
  compare("inputValue");
  compare("state");
  compare("expanded");
  compare("modalOpen");
  compare("highlighted");
  compare("active");
  compare("events");
  return diffs;
};

const diffSideEffects = (before: Snapshot, after: Snapshot): string[] => {
  const fields = ["state", "expanded", "modalOpen", "highlighted", "active", "events"] as const;
  const diffs: string[] = [];
  for (const field of fields) {
    if (JSON.stringify(before[field]) !== JSON.stringify(after[field])) {
      diffs.push(`${field}:${JSON.stringify(before[field])}->${JSON.stringify(after[field])}`);
    }
  }
  const events = ["submit", "select", "clear", "collapse"] as const;
  for (const event of events) {
    if (before.events[event] !== after.events[event]) {
      diffs.push(`events.${event}:${before.events[event]}->${after.events[event]}`);
    }
  }
  return diffs;
};

type SyntheticResult = {
  checkBlocked: boolean;
  beforeBlocked?: Snapshot;
  afterBlocked?: Snapshot;
  blockedPrevented?: boolean;
  beforeNormal: Snapshot;
  afterNormal: Snapshot;
  normalPrevented: boolean;
};

async function synthetic(page: Page, keyCase: KeyCase, scenario: ScenarioChoice): Promise<SyntheticResult> {
  return page.evaluate(({ keyCase, scenario }) => {
    const w = window as unknown as Fixture;
    const search = w.__search!;
    const input = search.element.querySelector<HTMLInputElement>("input")!;
    const events = w.__events!;
    const snapshot = () => ({
      value: search.getValue(),
      inputValue: input.value,
      state: search.getState(),
      expanded: search.isExpanded(),
      modalOpen: !!search.element.querySelector<HTMLDialogElement>("dialog")?.open,
      highlighted: search.element.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.getAttribute("data-index") ?? null,
      active: input.getAttribute("aria-activedescendant"),
      events: { ...events },
    });
    const dispatch = (key: string, keyCode: number, isComposing: boolean) => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, isComposing });
      Object.defineProperty(event, "keyCode", { get: () => keyCode });
      Object.defineProperty(event, "which", { get: () => keyCode });
      input.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const compositionStart = () => {
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      input.dispatchEvent(new CompositionEvent("compositionupdate", { bubbles: true, data: "にほん" }));
      input.value = "にほん";
      input.dispatchEvent(new InputEvent("input", { bubbles: true, data: "にほん", inputType: "insertCompositionText", isComposing: true }));
    };
    const compositionEnd = () => {
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "にほん" }));
    };

    if (keyCase.highlighted) dispatch("ArrowDown", 40, false);
    if (scenario === "isComposing") {
      compositionStart();
    } else {
      compositionStart();
      compositionEnd();
    }

    let checkBlocked = false;
    let beforeBlocked: ReturnType<typeof snapshot> | undefined;
    let afterBlocked: ReturnType<typeof snapshot> | undefined;
    let blockedPrevented: boolean | undefined;
    if (scenario === "isComposing" || scenario === "keyCode229AfterCompositionEnd") {
      checkBlocked = true;
      beforeBlocked = snapshot();
      const dispatchBlocked = () => scenario === "isComposing"
        ? dispatch(keyCase.key, keyCase.keyCode, true)
        : dispatch(keyCase.key, 229, false);
      dispatchBlocked();
      blockedPrevented = dispatchBlocked();
      afterBlocked = snapshot();
    }
    if (scenario === "isComposing") compositionEnd();

    const beforeNormal = snapshot();
    const normalPrevented = dispatch(keyCase.key, keyCase.keyCode, false);
    const afterNormal = snapshot();
    return { checkBlocked, beforeBlocked, afterBlocked, blockedPrevented, beforeNormal, afterNormal, normalPrevented };
  }, { keyCase, scenario });
}

async function cdpBlocked(page: Page, keyCase: KeyCase, activate = false) {
  await page.evaluate(({ keyCase }) => {
    const w = window as unknown as Fixture & { __imeTrace?: KeyTrace[] };
    const input = w.__search!.element.querySelector<HTMLInputElement>("input")!;
    if (keyCase.highlighted) {
      const event = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
      Object.defineProperty(event, "keyCode", { get: () => 40 });
      Object.defineProperty(event, "which", { get: () => 40 });
      input.dispatchEvent(event);
    }
    const trace: KeyTrace[] = [];
    w.__imeTrace = trace;
    input.addEventListener("keydown", (event) => {
      trace.push({ key: event.key, keyCode: event.keyCode, isComposing: event.isComposing, trusted: event.isTrusted });
    });
  }, { keyCase });
  if (activate) {
    await page.keyboard.type("a");
    await page.waitForTimeout(15);
  }
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Input.imeSetComposition", { text: "にほん", selectionStart: 3, selectionEnd: 3 });
    await page.waitForTimeout(30);
    const before = await readSnapshot(page);
    await page.keyboard.press(keyCase.key);
    await page.waitForTimeout(40);
    const after = await readSnapshot(page);
    const trace = await page.evaluate(() => {
      const w = window as unknown as Fixture & { __imeTrace?: KeyTrace[] };
      return w.__imeTrace ?? [];
    });
    await session.send("Input.insertText", { text: "にほん" });
    await page.waitForTimeout(30);
    const beforeNormal = await readSnapshot(page);
    await page.keyboard.press(keyCase.key);
    await page.waitForTimeout(40);
    const afterNormal = await readSnapshot(page);
    return { before, after, beforeNormal, afterNormal, trace };
  } finally {
    await session.detach();
  }
}

type HostSyntheticResult = {
  checkBlocked: boolean;
  beforeBlocked?: HostSnapshot;
  afterBlocked?: HostSnapshot;
  blockedPrevented?: boolean;
  beforeNormal: HostSnapshot;
  afterNormal: HostSnapshot;
  normalPrevented: boolean;
};

async function hostSynthetic(page: Page, scenario: ScenarioChoice): Promise<HostSyntheticResult> {
  return page.evaluate(({ scenario }) => {
    const w = window as unknown as Fixture;
    const input = w.__hostInput!;
    const snapshot = () => ({ open: w.__host!.isOpen(), close: w.__hostClose ?? 0 });
    const dispatch = (key: string, keyCode: number, isComposing: boolean) => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, isComposing });
      Object.defineProperty(event, "keyCode", { get: () => keyCode });
      Object.defineProperty(event, "which", { get: () => keyCode });
      input.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const compositionStart = () => {
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      input.dispatchEvent(new CompositionEvent("compositionupdate", { bubbles: true, data: "にほん" }));
      input.value = "にほん";
      input.dispatchEvent(new InputEvent("input", { bubbles: true, data: "にほん", inputType: "insertCompositionText", isComposing: true }));
    };
    const compositionEnd = () => {
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "にほん" }));
    };

    if (scenario === "isComposing") {
      compositionStart();
    } else {
      compositionStart();
      compositionEnd();
    }
    let checkBlocked = false;
    let beforeBlocked: HostSnapshot | undefined;
    let afterBlocked: HostSnapshot | undefined;
    let blockedPrevented: boolean | undefined;
    if (scenario === "isComposing" || scenario === "keyCode229AfterCompositionEnd") {
      checkBlocked = true;
      beforeBlocked = snapshot();
      const dispatchBlocked = () => scenario === "isComposing"
        ? dispatch("Escape", 27, true)
        : dispatch("Escape", 229, false);
      dispatchBlocked();
      blockedPrevented = dispatchBlocked();
      afterBlocked = snapshot();
    }
    if (scenario === "isComposing") compositionEnd();
    const beforeNormal = snapshot();
    const normalPrevented = dispatch("Escape", 27, false);
    const afterNormal = snapshot();
    return { checkBlocked, beforeBlocked, afterBlocked, blockedPrevented, beforeNormal, afterNormal, normalPrevented };
  }, { scenario });
}

async function hostCdp(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as Fixture;
    const input = w.__hostInput!;
    const trace: KeyTrace[] = [];
    w.__hostTrace = trace;
    input.addEventListener("keydown", (event) => {
      trace.push({ key: event.key, keyCode: event.keyCode, isComposing: event.isComposing, trusted: event.isTrusted });
    });
  });
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Input.imeSetComposition", { text: "にほん", selectionStart: 3, selectionEnd: 3 });
    await page.waitForTimeout(30);
    const before = await readHostSnapshot(page);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(40);
    const after = await readHostSnapshot(page);
    const trace = await page.evaluate(() => (window as unknown as Fixture).__hostTrace ?? []);
    await session.send("Input.insertText", { text: "にほん" });
    await page.waitForTimeout(30);
    const beforeNormal = await readHostSnapshot(page);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(40);
    const afterNormal = await readHostSnapshot(page);
    return { before, after, beforeNormal, afterNormal, trace };
  } finally {
    await session.detach();
  }
}

type CancelResult = {
  before: Snapshot;
  afterBlocked: Snapshot;
  afterCancel: Snapshot;
  cancelPrevented: boolean;
};

async function searchCancel(page: Page, clearBy: "keyup" | "task"): Promise<CancelResult> {
  return page.evaluate(async ({ clearBy }) => {
    const w = window as unknown as Fixture;
    const search = w.__search!;
    const input = search.element.querySelector<HTMLInputElement>("input")!;
    const surface = search.element.querySelector<HTMLDialogElement>("dialog")!;
    const events = w.__events!;
    const snap = () => ({
      value: search.getValue(),
      inputValue: input.value,
      state: search.getState(),
      expanded: search.isExpanded(),
      modalOpen: !!surface.open,
      highlighted: search.element.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.getAttribute("data-index") ?? null,
      active: input.getAttribute("aria-activedescendant"),
      events: { ...events },
    });
    const dispatchEscape229 = () => {
      const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      Object.defineProperty(event, "keyCode", { get: () => 229 });
      Object.defineProperty(event, "which", { get: () => 229 });
      input.dispatchEvent(event);
    };
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    input.dispatchEvent(new CompositionEvent("compositionupdate", { bubbles: true, data: "にほん" }));
    input.value = "にほん";
    input.dispatchEvent(new InputEvent("input", { bubbles: true, data: "にほん", inputType: "insertCompositionText", isComposing: true }));
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "にほん" }));
    const before = snap();
    dispatchEscape229();
    dispatchEscape229();
    const afterBlocked = snap();
    if (clearBy === "keyup") {
      input.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
    } else {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const cancel = new Event("cancel", { cancelable: true });
    surface.dispatchEvent(cancel);
    const afterCancel = snap();
    return { before, afterBlocked, afterCancel, cancelPrevented: cancel.defaultPrevented };
  }, { clearBy });
}

async function hostCancel(page: Page, clearBy: "keyup" | "task"): Promise<{
  before: HostSnapshot;
  afterBlocked: HostSnapshot;
  afterCancel: HostSnapshot;
  cancelPrevented: boolean;
}> {
  return page.evaluate(async ({ clearBy }) => {
    const w = window as unknown as Fixture;
    const input = w.__hostInput!;
    const element = w.__hostElement!;
    const snap = () => ({ open: w.__host!.isOpen(), close: w.__hostClose ?? 0 });
    const dispatchEscape229 = () => {
      const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      Object.defineProperty(event, "keyCode", { get: () => 229 });
      Object.defineProperty(event, "which", { get: () => 229 });
      input.dispatchEvent(event);
    };
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    input.dispatchEvent(new CompositionEvent("compositionupdate", { bubbles: true, data: "にほん" }));
    input.value = "にほん";
    input.dispatchEvent(new InputEvent("input", { bubbles: true, data: "にほん", inputType: "insertCompositionText", isComposing: true }));
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "にほん" }));
    const before = snap();
    dispatchEscape229();
    dispatchEscape229();
    const afterBlocked = snap();
    if (clearBy === "keyup") {
      input.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
    } else {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const cancel = new Event("cancel", { cancelable: true });
    element.dispatchEvent(cancel);
    const afterCancel = snap();
    return { before, afterBlocked, afterCancel, cancelPrevented: cancel.defaultPrevented };
  }, { clearBy });
}

function normalDiff(variant: Variant, keyCase: KeyCase, before: Snapshot, after: Snapshot, prevented: boolean | undefined): string[] {
  const diffs: string[] = [];
  const expectEqual = <K extends keyof Snapshot>(key: K) => {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      diffs.push(`${String(key)}:${JSON.stringify(before[key])}->${JSON.stringify(after[key])}`);
    }
  };
  const expectDelta = (event: keyof Snapshot["events"], delta: number) => {
    const actual = after.events[event] - before.events[event];
    if (actual !== delta) diffs.push(`events.${event}:delta ${actual} (expected ${delta})`);
  };
  if (keyCase.label === "Enter-highlighted") {
    if (after.value !== "Apple") diffs.push(`value:${JSON.stringify(after.value)} (expected "Apple")`);
    if (after.inputValue !== "Apple") diffs.push(`inputValue:${JSON.stringify(after.inputValue)} (expected "Apple")`);
    if (after.state !== "bar") diffs.push(`state:${JSON.stringify(after.state)} (expected "bar")`);
    if (after.expanded !== false) diffs.push(`expanded:${after.expanded} (expected false)`);
    if (after.modalOpen !== false) diffs.push(`modalOpen:${after.modalOpen} (expected false)`);
    if (after.active !== null) diffs.push(`active:${JSON.stringify(after.active)} (expected null)`);
    expectDelta("select", 1);
    expectDelta("collapse", 1);
    expectDelta("submit", 0);
    expectDelta("clear", 0);
    if (prevented === false) diffs.push("prevented:false (expected true)");
  } else if (keyCase.label === "Enter") {
    expectDelta("submit", 1);
    expectDelta("select", 0);
    expectDelta("clear", 0);
    expectDelta("collapse", 0);
    expectEqual("value");
    expectEqual("inputValue");
    expectEqual("state");
    expectEqual("expanded");
    expectEqual("modalOpen");
    expectEqual("highlighted");
    expectEqual("active");
    if (prevented === false) diffs.push("prevented:false (expected true)");
  } else if (keyCase.label === "Escape") {
    if (after.value !== "") diffs.push(`value:${JSON.stringify(after.value)} (expected "")`);
    if (after.inputValue !== "") diffs.push(`inputValue:${JSON.stringify(after.inputValue)} (expected "")`);
    expectDelta("clear", 1);
    expectDelta("submit", 0);
    expectDelta("select", 0);
    expectDelta("collapse", 0);
    expectEqual("state");
    expectEqual("expanded");
    expectEqual("modalOpen");
    if (prevented === false) diffs.push("prevented:false (expected true)");
  } else if (keyCase.label === "ArrowDown" || keyCase.label === "ArrowUp") {
    if (variant === "bar") {
      expectEqual("value");
      expectEqual("inputValue");
      expectEqual("state");
      expectEqual("expanded");
      expectEqual("modalOpen");
      expectEqual("highlighted");
      expectEqual("active");
      expectEqual("events");
      if (prevented === true) diffs.push("prevented:true (expected false)");
    } else {
      const index = keyCase.label === "ArrowDown" ? "0" : "2";
      if (after.highlighted !== index) diffs.push(`highlighted:${JSON.stringify(after.highlighted)} (expected ${JSON.stringify(index)})`);
      if (!after.active?.endsWith(`-listbox-${index}`)) diffs.push(`active:${JSON.stringify(after.active)} (expected *-listbox-${index})`);
      expectEqual("value");
      expectEqual("inputValue");
      expectEqual("state");
      expectEqual("expanded");
      expectEqual("modalOpen");
      expectDelta("submit", 0);
      expectDelta("select", 0);
      expectDelta("clear", 0);
      expectDelta("collapse", 0);
      if (prevented === false) diffs.push("prevented:false (expected true)");
    }
  }
  return diffs;
}

function hostBlockedDiff(before: HostSnapshot, after: HostSnapshot): string[] {
  const diffs: string[] = [];
  if (after.open !== before.open) diffs.push(`open:${before.open}->${after.open}`);
  if (after.close !== before.close) diffs.push(`close:${before.close}->${after.close}`);
  return diffs;
}

function hostNormalDiff(before: HostSnapshot, after: HostSnapshot, prevented: boolean | undefined): string[] {
  const diffs: string[] = [];
  if (before.open !== true) diffs.push(`before normal open:${before.open} (expected true)`);
  if (after.open !== false) diffs.push(`after normal open:${after.open} (expected false)`);
  if (after.close !== before.close + 1) diffs.push(`close:${before.close}->${after.close} (expected +1)`);
  if (prevented === false) diffs.push("normal prevented:false (expected true)");
  return diffs;
}

function traceDiff(trace: readonly KeyTrace[]): string[] {
  const keydown = trace.at(-1);
  if (!keydown) return ["no keydown delivered during composition"];
  if (!keydown.trusted || (!keydown.isComposing && keydown.keyCode !== 229)) {
    return [`keydown not composing/229: ${JSON.stringify(keydown)}`];
  }
  return [];
}

engines("chromium", "firefox", "webkit");

test("Search, Dialog, Bottom sheet, and Side sheet ignore IME composition keys", async ({ launchBrowser, browserName }) => {
  const engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "search", packageEntry: true, engine }, await launchBrowser());
  const rows: Array<{ component: Component; variant: Variant; scenario: Scenario; key: string; pass: boolean; detail: string }> = [];
  try {
    const { page } = harness;
    await page.emulateMedia({ reducedMotion: "reduce" });
    const scenarios: readonly (ScenarioChoice | "cdpComposition")[] = engine === "chromium"
      ? [...SCENARIOS, "cdpComposition"]
      : [...SCENARIOS];

    for (const variant of SEARCH_VARIANTS) {
      for (const scenario of scenarios) {
        for (const keyCase of KEY_CASES) {
          if (keyCase.highlighted && variant === "bar") continue;
          await mountSearch(page, variant);
          if (scenario !== "cdpComposition") {
            const result = await synthetic(page, keyCase, scenario);
            const diffs: string[] = [];
            if (result.checkBlocked) {
              diffs.push(...diffSnapshot(result.beforeBlocked!, result.afterBlocked!));
            }
            diffs.push(...normalDiff(variant, keyCase, result.beforeNormal, result.afterNormal, result.normalPrevented));
            rows.push({ component: "search", variant, scenario, key: keyCase.label, pass: diffs.length === 0, detail: diffs.join(", ") });
          } else {
            const result = await cdpBlocked(page, keyCase);
            const diffs = diffSideEffects(result.before as Snapshot, result.after as Snapshot);
            diffs.push(...traceDiff(result.trace));
            diffs.push(...normalDiff(variant, keyCase, result.beforeNormal, result.afterNormal, undefined));
            rows.push({ component: "search", variant, scenario, key: keyCase.label, pass: diffs.length === 0, detail: diffs.join(", ") });
          }
        }
      }
    }

    for (const component of HOST_COMPONENTS) {
      const variant = hostVariant(component);
      for (const scenario of scenarios) {
        await mountHost(page, component);
        if (scenario !== "cdpComposition") {
          const result = await hostSynthetic(page, scenario);
          const diffs: string[] = [];
          if (result.checkBlocked) {
            diffs.push(...hostBlockedDiff(result.beforeBlocked!, result.afterBlocked!));
          }
          diffs.push(...hostNormalDiff(result.beforeNormal, result.afterNormal, result.normalPrevented));
          rows.push({ component, variant, scenario, key: HOST_KEY.label, pass: diffs.length === 0, detail: diffs.join(", ") });
        } else {
          const result = await hostCdp(page);
          const diffs: string[] = [];
          diffs.push(...hostBlockedDiff(result.before, result.after));
          diffs.push(...traceDiff(result.trace));
          diffs.push(...hostNormalDiff(result.beforeNormal, result.afterNormal, undefined));
          rows.push({ component, variant, scenario, key: HOST_KEY.label, pass: diffs.length === 0, detail: diffs.join(", ") });
        }
      }
    }

    for (const component of ["search", "dialog"] as const) {
      for (const clearBy of ["keyup", "task"] as const) {
        const scenario: Scenario = clearBy === "keyup" ? "cancelAfterKeyup" : "cancelAfterNextTask";
        if (component === "search") {
          await mountSearch(page, "fullscreen");
          const result = await searchCancel(page, clearBy);
          const diffs = diffSnapshot(result.before, result.afterBlocked);
          if (!result.cancelPrevented) diffs.push("cancel not prevented");
          if (result.afterCancel.state !== "bar") diffs.push(`after cancel state:${JSON.stringify(result.afterCancel.state)} (expected "bar")`);
          if (result.afterCancel.expanded !== false) diffs.push(`after cancel expanded:${result.afterCancel.expanded} (expected false)`);
          if (result.afterCancel.modalOpen !== false) diffs.push(`after cancel modalOpen:${result.afterCancel.modalOpen} (expected false)`);
          const delta = result.afterCancel.events.collapse - result.before.events.collapse;
          if (delta !== 1) diffs.push(`after cancel collapse delta ${delta} (expected 1)`);
          rows.push({ component: "search", variant: "fullscreen", scenario, key: HOST_KEY.label, pass: diffs.length === 0, detail: diffs.join(", ") });
        } else {
          await mountHost(page, "dialog");
          const result = await hostCancel(page, clearBy);
          const diffs = hostBlockedDiff(result.before, result.afterBlocked);
          if (!result.cancelPrevented) diffs.push("cancel not prevented");
          if (result.afterCancel.open !== false) diffs.push(`after cancel open:${result.afterCancel.open} (expected false)`);
          if (result.afterCancel.close !== result.before.close + 1) diffs.push(`after cancel close:${result.before.close}->${result.afterCancel.close} (expected +1)`);
          rows.push({ component: "dialog", variant: "modal", scenario, key: HOST_KEY.label, pass: diffs.length === 0, detail: diffs.join(", ") });
        }
      }
    }

    if (engine === "chromium") {
      const escapeCase = KEY_CASES.find((keyCase) => keyCase.label === "Escape")!;
      await mountSearch(page, "fullscreen");
      const result = await cdpBlocked(page, escapeCase, true);
      const diffs = diffSideEffects(result.before as Snapshot, result.after as Snapshot);
      diffs.push(...traceDiff(result.trace));
      diffs.push(...normalDiff("fullscreen", escapeCase, result.beforeNormal, result.afterNormal, undefined));
      rows.push({ component: "search", variant: "fullscreen", scenario: "cdpCompositionActivated", key: "Escape", pass: diffs.length === 0, detail: diffs.join(", ") });
    }
  } finally {
    await harness.close();
  }

  for (const component of ["search", ...HOST_COMPONENTS] as const) {
    const componentRows = rows.filter((row) => row.component === component);
    const variants = [...new Set(componentRows.map((row) => row.variant))];
    for (const variant of variants) {
      const variantRows = componentRows.filter((row) => row.variant === variant);
      const scenarios = [...new Set(variantRows.map((row) => row.scenario))];
      for (const scenario of scenarios) {
        const group = variantRows.filter((row) => row.scenario === scenario);
        const passed = group.filter((row) => row.pass).length;
        const failed = group.length - passed;
        console.log(`SEARCH_IME_GROUP ${engine} component=${component} variant=${variant} scenario=${scenario} total=${group.length} pass=${passed} fail=${failed}`);
        for (const row of group) {
          console.log(`SEARCH_IME ${engine} component=${row.component} variant=${row.variant} scenario=${row.scenario} key=${row.key} ${row.pass ? "PASS" : `FAIL ${row.detail}`}`);
        }
      }
    }
    const componentFailures = componentRows.filter((row) => !row.pass).length;
    console.log(`SEARCH_IME_COMPONENT_TOTAL ${engine} component=${component} total=${componentRows.length} pass=${componentRows.length - componentFailures} fail=${componentFailures}`);
  }
  const failures = rows.filter((row) => !row.pass);
  console.log(`SEARCH_IME_TOTAL ${engine} total=${rows.length} pass=${rows.length - failures.length} fail=${failures.length}`);
  assert.equal(
    failures.length,
    0,
    failures.map((row) => `${engine} ${row.component} ${row.variant} ${row.scenario} ${row.key}: ${row.detail}`).join("\n"),
  );
});



test("two trusted composing Escapes in a row keep full-screen Search in step with its dialog", async ({ launchBrowser, browserName }) => {
  test.skip(browserName !== "chromium", "trusted CDP IME composition is Chromium-only");
  const harness = await createSpecHarness({ component: "search", packageEntry: true, engine: "chromium" }, await launchBrowser());
  try {
    const page = harness.page;
    await page.emulateMedia({ reducedMotion: "reduce" });
    const session = await page.context().newCDPSession(page);
    const prepare = async () => {
      await mountSearch(page, "fullscreen");
      await page.evaluate(() => {
        const w = window as unknown as Fixture & { __cancelables?: boolean[]; __imeTrace?: KeyTrace[] };
        const input = w.__search!.element.querySelector<HTMLInputElement>("input")!;
        const surface = w.__search!.element.querySelector<HTMLDialogElement>("dialog")!;
        w.__cancelables = [];
        w.__imeTrace = [];
        surface.addEventListener("cancel", (event) => {
          w.__cancelables!.push(event.cancelable);
        });
        input.addEventListener("keydown", (event) => {
          w.__imeTrace!.push({ key: event.key, keyCode: event.keyCode, isComposing: event.isComposing, trusted: event.isTrusted });
        });
      });
    };
    const pressTwice = async () => {
      await session.send("Input.imeSetComposition", { text: "にほん", selectionStart: 3, selectionEnd: 3 });
      await page.waitForTimeout(30);
      const before = await readSnapshot(page);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(80);
      const first = await readSnapshot(page);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(80);
      const second = await readSnapshot(page);
      const cancelables = await page.evaluate(() => (window as unknown as { __cancelables?: boolean[] }).__cancelables ?? []);
      const trace = await page.evaluate(() => (window as unknown as { __imeTrace?: KeyTrace[] }).__imeTrace ?? []);
      return { before, first, second, cancelables, trace };
    };
    try {
      // Chromium's close-watcher allowance grants the harness page's first close
      // requests a cancelable cancel. One refused composing pair spends that
      // allowance, so on the reopened dialog the second Escape is a real
      // noncancelable cancel that closes the dialog regardless of preventDefault.
      await prepare();
      const warmup = await pressTwice();
      console.log(`SEARCH_IME_TWO_ESCAPES warmup cancelable=${JSON.stringify(warmup.cancelables)}`);
      await session.send("Input.insertText", { text: "" });
      await page.waitForTimeout(30);

      await prepare();
      const measured = await pressTwice();
      const { before, first, second, cancelables, trace } = measured;
      console.log(`SEARCH_IME_TWO_ESCAPES cancelable=${JSON.stringify(cancelables)} trace=${JSON.stringify(trace)} before=${JSON.stringify({ state: before.state, expanded: before.expanded, modalOpen: before.modalOpen })} first=${JSON.stringify({ state: first.state, expanded: first.expanded, modalOpen: first.modalOpen })} second=${JSON.stringify({ state: second.state, expanded: second.expanded, modalOpen: second.modalOpen, events: second.events })}`);
      assert.deepEqual(
        trace,
        [
          { key: "Escape", keyCode: 27, isComposing: true, trusted: true },
          { key: "Escape", keyCode: 27, isComposing: true, trusted: true },
        ],
        "both Escapes are trusted composing keydowns",
      );
      assert.deepEqual(cancelables, [true, false], "the first cancel is cancelable and the second is not");
      assert.equal(first.modalOpen, true, "the first composing Escape leaves the dialog open");
      assert.equal(first.expanded, true, "the first composing Escape leaves Search expanded");
      assert.equal(second.modalOpen, false, "the second composing Escape closes the dialog");
      assert.equal(second.expanded, false, "Search follows the closed dialog");
      assert.equal(second.state, "bar", "Search returns to the bar");
      assert.equal(second.events.collapse - before.events.collapse, 1, "Search collapses once");
      await session.send("Input.insertText", { text: "" });
    } finally {
      await session.detach();
    }
  } finally {
    await harness.close();
  }
});
