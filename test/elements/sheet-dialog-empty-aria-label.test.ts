// test/elements/sheet-dialog-empty-aria-label.test.ts
// Regression for #2489: empty or whitespace-only aria-label on mounted
// <m-side-sheet>, <m-bottom-sheet>, and <m-dialog> elements must omit
// aria-label on the inner surface and keep the headline / title fallback.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { bottomSheetElement } from "../../src/elements/bottom-sheet";
import { createElementClass } from "../../src/elements/define";
import { dialogElement } from "../../src/elements/dialog";
import { sideSheetElement } from "../../src/elements/side-sheet";
import { registerStyles } from "../../src/elements/styles";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
const w = dom.window;
const globals = {
  window: w,
  document: w.document,
  HTMLElement: w.HTMLElement,
  SVGElement: w.SVGElement,
  Element: w.Element,
  Node: w.Node,
  Event: w.Event,
  CustomEvent: w.CustomEvent,
  MutationObserver: w.MutationObserver,
  getComputedStyle: w.getComputedStyle.bind(w),
  requestAnimationFrame: w.requestAnimationFrame.bind(w),
  cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

const SIDE_TAG = "test-side-sheet-empty-aria";
const BOTTOM_TAG = "test-bottom-sheet-empty-aria";
const DIALOG_TAG = "test-dialog-empty-aria";

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  registerStyles({
    ripple: "",
    "icon-button": "",
    "side-sheet": "",
    "bottom-sheet": "",
    progress: "",
    button: "",
    divider: "",
    dialog: "",
  });
  w.customElements.define(SIDE_TAG, createElementClass(sideSheetElement.spec));
  w.customElements.define(BOTTOM_TAG, createElementClass(bottomSheetElement.spec));
  w.customElements.define(DIALOG_TAG, createElementClass(dialogElement.spec));
});

afterEach(async () => {
  w.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  w.close();
});

const mount = (tag: string, attributes: Record<string, string> = {}): HTMLElement => {
  const host = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  document.body.append(host);
  return host;
};

describe("empty aria-label fallback on mounted sheets and dialog (#2489)", () => {
  test("<m-side-sheet> keeps headline or title fallback on empty and whitespace aria-label", () => {
    const initialEmpty = mount(SIDE_TAG, { headline: "Filters", "aria-label": "" });
    const initialSurface = initialEmpty.shadowRoot!.querySelector<HTMLElement>(".mtrl-side-sheet__container")!;
    const initialTitle = initialEmpty.shadowRoot!.querySelector<HTMLElement>(".mtrl-side-sheet__title")!;
    expect(initialSurface.hasAttribute("aria-label")).toBe(false);
    expect(initialSurface.getAttribute("aria-labelledby")).toBe(initialTitle.id);

    const initialSpaces = mount(SIDE_TAG, { headline: "Filters", "aria-label": "   " });
    const spacesSurface = initialSpaces.shadowRoot!.querySelector<HTMLElement>(".mtrl-side-sheet__container")!;
    const spacesTitle = initialSpaces.shadowRoot!.querySelector<HTMLElement>(".mtrl-side-sheet__title")!;
    expect(spacesSurface.hasAttribute("aria-label")).toBe(false);
    expect(spacesSurface.getAttribute("aria-labelledby")).toBe(spacesTitle.id);

    // Live override, empty/whitespace clear, and attribute removal
    initialEmpty.setAttribute("aria-label", "Filter panel");
    expect(initialSurface.getAttribute("aria-label")).toBe("Filter panel");
    expect(initialSurface.hasAttribute("aria-labelledby")).toBe(false);

    initialEmpty.setAttribute("aria-label", "");
    expect(initialSurface.hasAttribute("aria-label")).toBe(false);
    expect(initialSurface.getAttribute("aria-labelledby")).toBe(initialTitle.id);

    initialEmpty.setAttribute("aria-label", "   ");
    expect(initialSurface.hasAttribute("aria-label")).toBe(false);
    expect(initialSurface.getAttribute("aria-labelledby")).toBe(initialTitle.id);

    initialEmpty.setAttribute("aria-label", "Filter panel");
    initialEmpty.removeAttribute("aria-label");
    expect(initialSurface.hasAttribute("aria-label")).toBe(false);
    expect(initialSurface.getAttribute("aria-labelledby")).toBe(initialTitle.id);

    // Named sheet with title: headline wins over title when aria-label is empty
    const namedWithTitle = mount(SIDE_TAG, { headline: "Filters", title: "Details", "aria-label": "" });
    const namedSurface = namedWithTitle.shadowRoot!.querySelector<HTMLElement>(".mtrl-side-sheet__container")!;
    const namedTitle = namedWithTitle.shadowRoot!.querySelector<HTMLElement>(".mtrl-side-sheet__title")!;
    expect(namedSurface.hasAttribute("aria-label")).toBe(false);
    expect(namedSurface.getAttribute("aria-labelledby")).toBe(namedTitle.id);

    // Unnamed sheet with title fallback and empty/whitespace title
    const titled = mount(SIDE_TAG, { title: "Details", "aria-label": "" });
    const titledSurface = titled.shadowRoot!.querySelector<HTMLElement>(".mtrl-side-sheet__container")!;
    expect(titledSurface.getAttribute("aria-label")).toBe("Details");
    expect(titledSurface.hasAttribute("aria-labelledby")).toBe(false);

    const blankTitle = mount(SIDE_TAG, { title: "   ", "aria-label": "" });
    const blankSurface = blankTitle.shadowRoot!.querySelector<HTMLElement>(".mtrl-side-sheet__container")!;
    expect(blankSurface.hasAttribute("aria-label")).toBe(false);
    expect(blankSurface.hasAttribute("aria-labelledby")).toBe(false);

    // Modal side sheet
    const modal = mount(SIDE_TAG, { modal: "", headline: "Filters", "aria-label": "" });
    const modalSurface = modal.shadowRoot!.querySelector<HTMLElement>(".mtrl-side-sheet__container")!;
    const modalTitle = modal.shadowRoot!.querySelector<HTMLElement>(".mtrl-side-sheet__title")!;
    expect(modalSurface.hasAttribute("aria-label")).toBe(false);
    expect(modalSurface.getAttribute("aria-labelledby")).toBe(modalTitle.id);
  });

  test("<m-bottom-sheet> keeps headline or title fallback on empty and whitespace aria-label", () => {
    const host = mount(BOTTOM_TAG, { headline: "Share", "aria-label": "" });
    const surface = host.shadowRoot!.querySelector<HTMLElement>(".mtrl-bottom-sheet__container")!;
    const title = host.shadowRoot!.querySelector<HTMLElement>(".mtrl-bottom-sheet__title")!;
    expect(surface.hasAttribute("aria-label")).toBe(false);
    expect(surface.getAttribute("aria-labelledby")).toBe(title.id);

    host.setAttribute("aria-label", "Share options");
    expect(surface.getAttribute("aria-label")).toBe("Share options");
    expect(surface.hasAttribute("aria-labelledby")).toBe(false);

    host.setAttribute("aria-label", "");
    expect(surface.hasAttribute("aria-label")).toBe(false);
    expect(surface.getAttribute("aria-labelledby")).toBe(title.id);

    host.setAttribute("aria-label", "   ");
    expect(surface.hasAttribute("aria-label")).toBe(false);
    expect(surface.getAttribute("aria-labelledby")).toBe(title.id);

    host.setAttribute("aria-label", "Share options");
    host.removeAttribute("aria-label");
    expect(surface.hasAttribute("aria-label")).toBe(false);
    expect(surface.getAttribute("aria-labelledby")).toBe(title.id);

    const titled = mount(BOTTOM_TAG, { title: "Options", "aria-label": "" });
    const titledSurface = titled.shadowRoot!.querySelector<HTMLElement>(".mtrl-bottom-sheet__container")!;
    expect(titledSurface.getAttribute("aria-label")).toBe("Options");
    expect(titledSurface.hasAttribute("aria-labelledby")).toBe(false);

    const blankTitle = mount(BOTTOM_TAG, { title: "", "aria-label": "" });
    const blankSurface = blankTitle.shadowRoot!.querySelector<HTMLElement>(".mtrl-bottom-sheet__container")!;
    expect(blankSurface.hasAttribute("aria-label")).toBe(false);
    expect(blankSurface.hasAttribute("aria-labelledby")).toBe(false);
  });

  test("<m-dialog> keeps headline fallback on initial and live empty or whitespace aria-label", () => {
    const initialEmpty = mount(DIALOG_TAG, { headline: "Confirm", "aria-label": "" });
    const dialog = initialEmpty.shadowRoot!.querySelector<HTMLElement>(".mtrl-dialog")!;
    const title = initialEmpty.shadowRoot!.querySelector<HTMLElement>(".mtrl-dialog__header-title")!;
    expect(dialog.hasAttribute("aria-label")).toBe(false);
    expect(dialog.getAttribute("aria-labelledby")).toBe(title.id);

    const initialSpaces = mount(DIALOG_TAG, { headline: "Confirm", "aria-label": "   " });
    const spacesDialog = initialSpaces.shadowRoot!.querySelector<HTMLElement>(".mtrl-dialog")!;
    const spacesTitle = initialSpaces.shadowRoot!.querySelector<HTMLElement>(".mtrl-dialog__header-title")!;
    expect(spacesDialog.hasAttribute("aria-label")).toBe(false);
    expect(spacesDialog.getAttribute("aria-labelledby")).toBe(spacesTitle.id);

    initialEmpty.setAttribute("aria-label", "Confirm deletion");
    expect(dialog.getAttribute("aria-label")).toBe("Confirm deletion");
    expect(dialog.hasAttribute("aria-labelledby")).toBe(false);

    initialEmpty.setAttribute("aria-label", "");
    expect(dialog.hasAttribute("aria-label")).toBe(false);
    expect(dialog.getAttribute("aria-labelledby")).toBe(title.id);

    initialEmpty.setAttribute("aria-label", "   ");
    expect(dialog.hasAttribute("aria-label")).toBe(false);
    expect(dialog.getAttribute("aria-labelledby")).toBe(title.id);

    initialEmpty.setAttribute("aria-label", "Confirm deletion");
    initialEmpty.removeAttribute("aria-label");
    expect(dialog.hasAttribute("aria-label")).toBe(false);
    expect(dialog.getAttribute("aria-labelledby")).toBe(title.id);

    // Unnamed dialog: non-empty overrides, empty omits both
    const unnamed = mount(DIALOG_TAG, { "aria-label": "Alert" });
    const unnamedDialog = unnamed.shadowRoot!.querySelector<HTMLElement>(".mtrl-dialog")!;
    expect(unnamedDialog.getAttribute("aria-label")).toBe("Alert");
    expect(unnamedDialog.hasAttribute("aria-labelledby")).toBe(false);

    unnamed.setAttribute("aria-label", "");
    expect(unnamedDialog.hasAttribute("aria-label")).toBe(false);
    expect(unnamedDialog.hasAttribute("aria-labelledby")).toBe(false);
  });
});
