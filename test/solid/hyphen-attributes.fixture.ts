import { afterAll, afterEach, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { installGlobals } from "../dom-globals";

// Install the DOM before importing solid-js/web so isServer is false.
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const w = dom.window;
Object.defineProperty(w.HTMLElement.prototype, "attachInternals", {
  value: () => ({ setFormValue() {}, setValidity() {}, validity: { valid: true }, states: new Set() }),
});
const restore = installGlobals({
  window: w,
  document: w.document,
  navigator: w.navigator,
  HTMLElement: w.HTMLElement,
  Element: w.Element,
  SVGElement: w.SVGElement,
  Node: w.Node,
  Event: w.Event,
  MouseEvent: w.MouseEvent,
  KeyboardEvent: w.KeyboardEvent,
  FocusEvent: w.FocusEvent,
  CustomEvent: w.CustomEvent,
  MutationObserver: w.MutationObserver,
  customElements: w.customElements,
  getComputedStyle: w.getComputedStyle.bind(w),
  HTMLInputElement: w.HTMLInputElement,
  HTMLButtonElement: w.HTMLButtonElement,
  HTMLDivElement: w.HTMLDivElement,
  DOMRect: w.DOMRect,
  DocumentFragment: w.DocumentFragment,
  DOMParser: w.DOMParser,
});

const { createComponent: solidComponent, createSignal, mergeProps } = await import("solid-js");
const { render } = await import("solid-js/web");
const { createComponent, createDeclaration } = await import("../../src/solid/create");
const { buttonElement, defineButton } = await import("../../src/elements/button");
const { listItemDeclaration } = await import("../../src/elements/list");
const { scaffoldSpec, defineScaffold } = await import("../../src/components/scaffold/element");

const disposers: Array<() => void> = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  w.document.body.replaceChildren();
});
afterAll(() => {
  restore();
  w.close();
});

function mount(Component: unknown, props: Record<string, unknown>): HTMLElement {
  const container = w.document.createElement("div");
  w.document.body.appendChild(container);
  const dispose = render(() => solidComponent(Component as never, props as never), container);
  disposers.push(dispose);
  const element = container.firstElementChild;
  if (!element) throw new Error("expected a rendered element");
  return element as HTMLElement;
}

test("createComponent puts hyphenated host attributes on the element and keeps them reactive", async () => {
  const Button = createComponent(buttonElement.spec, defineButton);
  const [state, setState] = createSignal("one");
  const [gone, setGone] = createSignal<string | undefined>("present");
  let seenRef: HTMLElement | undefined;
  const element = mount(Button, {
    "data-cancel": "yes",
    "aria-describedby": "hint",
    "aria-label": "Cancel",
    get "data-state"() { return state(); },
    get "data-gone"() { return gone(); },
    id: "cancel",
    class: "control",
    ref: (node: HTMLElement) => { seenRef = node; },
    children: "Cancel",
  });
  expect(element.id).toBe("cancel");
  expect(element.className).toBe("control");
  expect(seenRef).toBe(element);
  expect(element.getAttribute("data-cancel")).toBe("yes");
  expect(element.getAttribute("aria-describedby")).toBe("hint");
  expect(element.getAttribute("aria-label")).toBe("Cancel");
  expect(element.getAttribute("data-state")).toBe("one");
  expect(element.getAttribute("data-gone")).toBe("present");
  setState("two");
  setGone(undefined);
  await Promise.resolve();
  expect(element.getAttribute("data-state")).toBe("two");
  expect(element.hasAttribute("data-gone")).toBe(false);
});

test.each([
  ["createComponent", () => createComponent(buttonElement.spec, defineButton)],
  ["createDeclaration", () => createDeclaration(listItemDeclaration)],
])("%s keeps a changing spread reactive for id, title and hyphenated attributes", async (_name, makeComponent) => {
  const Component = makeComponent();
  const [rest, setRest] = createSignal<Record<string, unknown>>({});
  const props = mergeProps({}, () => rest());
  const element = mount(Component, props);
  expect(element.hasAttribute("id")).toBe(false);
  expect(element.hasAttribute("title")).toBe(false);
  expect(element.hasAttribute("data-late")).toBe(false);

  setRest({ id: "late-id", title: "Late title", "data-late": "late" });
  await Promise.resolve();
  expect(element.id).toBe("late-id");
  expect(element.getAttribute("title")).toBe("Late title");
  expect(element.getAttribute("data-late")).toBe("late");

  setRest({});
  await Promise.resolve();
  expect(element.id).not.toBe("late-id");
  expect(element.getAttribute("title")).not.toBe("Late title");
  expect(element.hasAttribute("data-late")).toBe(false);
});

test("createDeclaration puts hyphenated host attributes on the element and keeps them reactive", async () => {
  const ListItem = createDeclaration(listItemDeclaration);
  const [state, setState] = createSignal("one");
  const [gone, setGone] = createSignal<string | undefined>("present");
  const element = mount(ListItem, {
    "data-for": "folder",
    "aria-describedby": "hint",
    "aria-label": "Folder",
    get "data-state"() { return state(); },
    get "data-gone"() { return gone(); },
    id: "folder",
    class: "row",
    children: "Folder",
  });
  expect(element.id).toBe("folder");
  expect(element.className).toBe("row");
  expect(element.getAttribute("data-for")).toBe("folder");
  expect(element.getAttribute("aria-describedby")).toBe("hint");
  expect(element.getAttribute("aria-label")).toBe("Folder");
  expect(element.getAttribute("data-state")).toBe("one");
  expect(element.getAttribute("data-gone")).toBe("present");
  setState("two");
  setGone(undefined);
  await Promise.resolve();
  expect(element.getAttribute("data-state")).toBe("two");
  expect(element.hasAttribute("data-gone")).toBe(false);
});

test("Solid component own attributes without a JS property are written as HTML attributes", async () => {
  const Scaffold = createComponent(scaffoldSpec, defineScaffold);
  const [listLabel, setListLabel] = createSignal<string | undefined>("Items");
  const scaffold = mount(Scaffold, {
    get listLabel() { return listLabel(); },
    detailLabel: "Details",
  });
  expect(scaffold.getAttribute("list-label")).toBe("Items");
  expect(scaffold.getAttribute("detail-label")).toBe("Details");
  setListLabel("Updated");
  await Promise.resolve();
  expect(scaffold.getAttribute("list-label")).toBe("Updated");
  setListLabel(undefined);
  await Promise.resolve();
  expect(scaffold.hasAttribute("list-label")).toBe(false);
});
