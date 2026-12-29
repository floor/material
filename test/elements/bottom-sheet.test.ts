// test/elements/bottom-sheet.test.ts
// <m-bottom-sheet>: the headline slot and accessible name, open and expanded
// through the attributes, the properties and show()/close()/expand()/collapse()
// with their events, the modal and standard variants, peek-height, max-width,
// the drag handle and no-drag-handle, the scrim and Escape options, the content
// slot, and in-place updates of open, expanded, headline and aria-label.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { defineBottomSheet, type BottomSheetElement } from "../../src/elements/bottom-sheet";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
const w = dom.window;
let restore: () => void;

beforeAll(() => {
  restore = installGlobals({
    window: w,
    document: w.document,
    customElements: w.customElements,
    HTMLElement: w.HTMLElement,
    SVGElement: w.SVGElement,
    Element: w.Element,
    Node: w.Node,
    Event: w.Event,
    MouseEvent: w.MouseEvent,
    KeyboardEvent: w.KeyboardEvent,
    FocusEvent: w.FocusEvent,
    CustomEvent: w.CustomEvent,
    MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  registerStyles({ ripple: "", "bottom-sheet": "" });
  defineBottomSheet();
});

afterEach(async () => {
  document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  restore();
  w.close();
});

const create = (attributes: Record<string, string> = {}, content = "<p>Body</p>"): BottomSheetElement => {
  const host = document.createElement("m-bottom-sheet") as BottomSheetElement;
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  host.innerHTML = content;
  document.body.append(host);
  return host;
};

const root = (host: BottomSheetElement): HTMLElement =>
  host.shadowRoot!.querySelector<HTMLElement>(".mtrl-bottom-sheet")!;
const container = (host: BottomSheetElement): HTMLElement =>
  root(host).querySelector<HTMLElement>(".mtrl-bottom-sheet__container")!;
const header = (host: BottomSheetElement): HTMLElement =>
  root(host).querySelector<HTMLElement>(".mtrl-bottom-sheet__header")!;
const title = (host: BottomSheetElement): HTMLElement =>
  root(host).querySelector<HTMLElement>(".mtrl-bottom-sheet__title")!;
const headlineSlot = (host: BottomSheetElement): HTMLSlotElement =>
  title(host).querySelector<HTMLSlotElement>('slot[name="headline"]')!;
const scrim = (host: BottomSheetElement): HTMLElement | null =>
  root(host).querySelector<HTMLElement>(".mtrl-bottom-sheet__scrim");
const handle = (host: BottomSheetElement): HTMLButtonElement | null =>
  root(host).querySelector<HTMLButtonElement>(".mtrl-bottom-sheet__handle");
const stateClass = (host: BottomSheetElement): string =>
  ["hidden", "partial", "expanded"].find((name) =>
    root(host).classList.contains(`mtrl-bottom-sheet--${name}`)) ?? "none";
const recordEvents = (host: BottomSheetElement): Array<{ type: string; detail: unknown }> => {
  const seen: Array<{ type: string; detail: unknown }> = [];
  for (const type of ["open", "close", "expand", "collapse"]) {
    host.addEventListener(type, (event) => seen.push({ type, detail: (event as CustomEvent).detail }));
  }
  return seen;
};

describe("<m-bottom-sheet>", () => {
  test("it mounts standard and hidden with its drag handle and default max width", () => {
    const host = create();

    expect(root(host).classList.contains("mtrl-bottom-sheet--standard")).toBe(true);
    expect(root(host).classList.contains("mtrl-bottom-sheet--modal")).toBe(false);
    expect(stateClass(host)).toBe("hidden");
    expect(root(host).getAttribute("aria-hidden")).toBe("true");
    expect(root(host).style.pointerEvents).toBe("none");
    expect(container(host).getAttribute("role")).toBe("region");
    expect(container(host).hasAttribute("aria-modal")).toBe(false);
    expect(scrim(host)).toBeNull();
    expect(container(host).style.maxWidth).toBe("640px");
    expect(container(host).style.getPropertyValue("--mtrl-bottom-sheet-peek-height")).toBe("");

    const button = handle(host);
    expect(button).not.toBeNull();
    expect([button!.tagName, button!.type]).toEqual(["BUTTON", "button"]);
    expect(button!.getAttribute("aria-label")).toBe("Expand sheet");
  });

  test("the headline fallback names the sheet and an empty header hides", () => {
    const host = create({ headline: "Share" });
    const surface = container(host);
    const heading = title(host);

    expect(headlineSlot(host).textContent).toBe("Share");
    expect(heading.style.display).toBe("");
    expect(header(host).style.display).toBe("");
    expect(surface.getAttribute("aria-labelledby")).toBe(heading.id);

    const plain = create();
    expect(title(plain).style.display).toBe("none");
    expect(header(plain).style.display).toBe("none");
    expect(container(plain).hasAttribute("aria-labelledby")).toBe(false);
    expect(container(plain).hasAttribute("aria-label")).toBe(false);
  });

  test("headline updates in place and a slotted headline names the sheet", async () => {
    const host = create({ headline: "Share" });
    const surface = container(host);
    const heading = title(host);
    const slot = headlineSlot(host);

    host.setAttribute("headline", "Send");
    expect(title(host)).toBe(heading);
    expect(slot.textContent).toBe("Send");
    expect(surface.getAttribute("aria-labelledby")).toBe(heading.id);

    host.removeAttribute("headline");
    expect(title(host)).toBe(heading);
    expect(slot.textContent).toBe("");
    expect(heading.style.display).toBe("none");
    expect(header(host).style.display).toBe("none");
    expect(surface.hasAttribute("aria-labelledby")).toBe(false);

    host.setAttribute("headline", "Share");
    expect(heading.style.display).toBe("");
    expect(header(host).style.display).toBe("");
    expect(surface.getAttribute("aria-labelledby")).toBe(heading.id);

    const slotted = create({}, '<span slot="headline">Layers</span><p>Body</p>');
    await Promise.resolve();
    const span = slotted.querySelector('span[slot="headline"]')!;
    expect(slotted.shadowRoot!.contains(span)).toBe(false);
    expect(Array.from(headlineSlot(slotted).assignedNodes())).toContain(span);
    expect(title(slotted).style.display).toBe("");
    expect(header(slotted).style.display).toBe("");
    expect(container(slotted).getAttribute("aria-labelledby")).toBe(title(slotted).id);
  });

  test("aria-label names the surface and restores the headline name when removed", () => {
    const host = create({ headline: "Share" });
    const surface = container(host);
    const heading = title(host);

    host.setAttribute("aria-label", "Share options");
    expect(container(host)).toBe(surface);
    expect(surface.getAttribute("aria-label")).toBe("Share options");
    expect(surface.hasAttribute("aria-labelledby")).toBe(false);

    host.setAttribute("aria-label", "Send options");
    expect(surface.getAttribute("aria-label")).toBe("Send options");

    host.removeAttribute("aria-label");
    expect(surface.hasAttribute("aria-label")).toBe(false);
    expect(surface.getAttribute("aria-labelledby")).toBe(heading.id);

    const titled = create({ title: "Details" });
    expect(title(titled).style.display).toBe("none");
    expect(container(titled).getAttribute("aria-label")).toBe("Details");
    expect(container(titled).hasAttribute("aria-labelledby")).toBe(false);

    const unlabelled = create({ "aria-label": "Body options" });
    expect(title(unlabelled).style.display).toBe("none");
    expect(container(unlabelled).getAttribute("aria-label")).toBe("Body options");
    unlabelled.removeAttribute("aria-label");
    expect(container(unlabelled).hasAttribute("aria-label")).toBe(false);
    expect(container(unlabelled).hasAttribute("aria-labelledby")).toBe(false);
  });

  test("open shows and hides through the attribute, the property and show()/close()", () => {
    const host = create();
    const surface = root(host);

    expect(host.open).toBe(false);
    expect(host.expanded).toBe(false);
    expect(stateClass(host)).toBe("hidden");
    expect(surface.getAttribute("aria-hidden")).toBe("true");

    host.setAttribute("open", "");
    expect(root(host)).toBe(surface);
    expect(host.open).toBe(true);
    expect(stateClass(host)).toBe("partial");
    expect(surface.getAttribute("aria-hidden")).toBe("false");
    expect(surface.style.pointerEvents).toBe("");

    host.removeAttribute("open");
    expect(root(host)).toBe(surface);
    expect(host.open).toBe(false);
    expect(stateClass(host)).toBe("hidden");
    expect(surface.getAttribute("aria-hidden")).toBe("true");

    host.open = true;
    expect(root(host)).toBe(surface);
    expect(host.hasAttribute("open")).toBe(true);
    expect(stateClass(host)).toBe("partial");

    host.close();
    expect(root(host)).toBe(surface);
    expect(host.hasAttribute("open")).toBe(false);
    expect(stateClass(host)).toBe("hidden");

    host.show();
    expect(root(host)).toBe(surface);
    expect(host.hasAttribute("open")).toBe(true);
    expect(host.open).toBe(true);
    expect(stateClass(host)).toBe("partial");

    const initial = create({ open: "" });
    expect(initial.open).toBe(true);
    expect(stateClass(initial)).toBe("partial");
    expect(root(initial).getAttribute("aria-hidden")).toBe("false");
  });

  test("open, close, expand and collapse events carry no detail and attribute changes stay silent", () => {
    const host = create();
    const seen = recordEvents(host);

    host.setAttribute("open", "");
    host.removeAttribute("open");
    expect(seen).toEqual([]);

    host.show();
    expect(seen).toEqual([{ type: "open", detail: null }]);
    host.show();
    expect(seen).toHaveLength(1);

    host.expand();
    expect(seen).toEqual([
      { type: "open", detail: null },
      { type: "expand", detail: null },
    ]);
    host.expand();
    expect(seen).toHaveLength(2);

    host.collapse();
    expect(seen).toEqual([
      { type: "open", detail: null },
      { type: "expand", detail: null },
      { type: "collapse", detail: null },
    ]);
    host.collapse();
    expect(seen).toHaveLength(3);

    host.close();
    expect(seen).toEqual([
      { type: "open", detail: null },
      { type: "expand", detail: null },
      { type: "collapse", detail: null },
      { type: "close", detail: null },
    ]);
    host.close();
    expect(seen).toHaveLength(4);

    host.open = true;
    host.open = false;
    expect(seen).toHaveLength(4);
  });

  test("closing an expanded sheet removes expanded and reports collapse before close", () => {
    const host = create();
    const seen = recordEvents(host);

    host.show();
    host.expand();
    expect(host.expanded).toBe(true);
    expect(host.hasAttribute("expanded")).toBe(true);
    expect(stateClass(host)).toBe("expanded");

    host.close();
    expect(host.open).toBe(false);
    expect(host.expanded).toBe(false);
    expect(host.hasAttribute("expanded")).toBe(false);
    expect(stateClass(host)).toBe("hidden");
    expect(seen).toEqual([
      { type: "open", detail: null },
      { type: "expand", detail: null },
      { type: "collapse", detail: null },
      { type: "close", detail: null },
    ]);
  });

  test("expanded set while closed opens expanded; on an open sheet it moves the height", () => {
    const host = create({ expanded: "" });
    expect(host.open).toBe(false);
    expect(stateClass(host)).toBe("hidden");

    host.setAttribute("open", "");
    expect(stateClass(host)).toBe("expanded");
    expect(host.expanded).toBe(true);

    const second = create({ expanded: "" });
    second.open = true;
    expect(stateClass(second)).toBe("expanded");

    const third = create();
    third.show();
    expect(stateClass(third)).toBe("partial");

    third.expanded = true;
    expect(stateClass(third)).toBe("expanded");
    expect(third.hasAttribute("expanded")).toBe(true);

    third.expanded = false;
    expect(stateClass(third)).toBe("partial");
    expect(third.hasAttribute("expanded")).toBe(false);

    third.close();
    third.expanded = true;
    expect(stateClass(third)).toBe("hidden");
    expect(third.hasAttribute("expanded")).toBe(true);
  });

  test("show() opens a closed sheet with expanded in its markup at full height", () => {
    const host = create({ expanded: "" });
    const surface = root(host);
    const seen = recordEvents(host);

    expect(host.open).toBe(false);
    expect(stateClass(host)).toBe("hidden");

    host.show();
    expect(root(host)).toBe(surface);
    expect(stateClass(host)).toBe("expanded");
    expect(host.open).toBe(true);
    expect(host.hasAttribute("open")).toBe(true);
    expect(host.expanded).toBe(true);
    expect(host.hasAttribute("expanded")).toBe(true);
    expect(seen).toEqual([
      { type: "expand", detail: null },
      { type: "open", detail: null },
    ]);
  });

  test("show() opens expanded when expanded is set before it, and does nothing on an open sheet", () => {
    const host = create();
    host.expanded = true;
    expect(host.open).toBe(false);
    expect(stateClass(host)).toBe("hidden");
    expect(host.hasAttribute("expanded")).toBe(true);

    const surface = root(host);
    const seen = recordEvents(host);
    host.show();
    expect(root(host)).toBe(surface);
    expect(stateClass(host)).toBe("expanded");
    expect(host.open).toBe(true);
    expect(host.hasAttribute("open")).toBe(true);
    expect(host.expanded).toBe(true);
    expect(host.hasAttribute("expanded")).toBe(true);
    expect(seen).toEqual([
      { type: "expand", detail: null },
      { type: "open", detail: null },
    ]);

    host.show();
    expect(root(host)).toBe(surface);
    expect(stateClass(host)).toBe("expanded");
    expect(seen).toHaveLength(2);

    const plain = create();
    const plainSeen = recordEvents(plain);
    plain.show();
    expect(stateClass(plain)).toBe("partial");
    expect(plain.open).toBe(true);
    expect(plain.hasAttribute("open")).toBe(true);
    expect(plain.expanded).toBe(false);
    expect(plain.hasAttribute("expanded")).toBe(false);
    expect(plainSeen).toEqual([{ type: "open", detail: null }]);

    plain.show();
    expect(stateClass(plain)).toBe("partial");
    expect(plainSeen).toHaveLength(1);
  });

  test("show() opens a closed modal sheet with expanded at full height", () => {
    for (const attributes of [{ modal: "", expanded: "" }, { variant: "modal", expanded: "" }] as const) {
      const host = create({ ...attributes });
      const seen = recordEvents(host);

      host.show();
      expect(container(host).getAttribute("role")).toBe("dialog");
      expect(stateClass(host)).toBe("expanded");
      expect(host.open).toBe(true);
      expect(host.hasAttribute("open")).toBe(true);
      expect(host.expanded).toBe(true);
      expect(seen).toEqual([
        { type: "expand", detail: null },
        { type: "open", detail: null },
      ]);
    }
  });

  test("modal and variant=modal make a dialog with a scrim; standard is a region", () => {
    const standard = create();
    expect(container(standard).getAttribute("role")).toBe("region");
    expect(container(standard).hasAttribute("aria-modal")).toBe(false);
    expect(scrim(standard)).toBeNull();
    expect(root(standard).classList.contains("mtrl-bottom-sheet--standard")).toBe(true);

    for (const attributes of [{ modal: "" }, { variant: "modal" }] as const) {
      const modal = create({ ...attributes });
      expect(container(modal).getAttribute("role")).toBe("dialog");
      expect(container(modal).getAttribute("aria-modal")).toBe("true");
      expect(scrim(modal)).not.toBeNull();
      expect(scrim(modal)!.isConnected).toBe(true);
      expect(root(modal).classList.contains("mtrl-bottom-sheet--modal")).toBe(true);
      expect(root(modal).classList.contains("mtrl-bottom-sheet--standard")).toBe(false);
    }

    const switched = create();
    const before = root(switched);
    switched.setAttribute("variant", "modal");
    expect(root(switched)).not.toBe(before);
    expect(container(switched).getAttribute("role")).toBe("dialog");
    expect(scrim(switched)).not.toBeNull();

    const toggled = create();
    const standardRoot = root(toggled);
    toggled.setAttribute("modal", "");
    expect(root(toggled)).not.toBe(standardRoot);
    expect(container(toggled).getAttribute("role")).toBe("dialog");
    expect(scrim(toggled)).not.toBeNull();
  });

  test("peek-height, max-width and no-drag-handle apply to the mounted sheet", () => {
    const defaults = create();
    expect(container(defaults).style.maxWidth).toBe("640px");
    expect(container(defaults).style.getPropertyValue("--mtrl-bottom-sheet-peek-height")).toBe("");
    expect(handle(defaults)).not.toBeNull();

    const host = create({ "peek-height": "120", "max-width": "400", "no-drag-handle": "" });
    expect(container(host).style.getPropertyValue("--mtrl-bottom-sheet-peek-height")).toBe("120px");
    expect(container(host).style.maxWidth).toBe("400px");
    expect(handle(host)).toBeNull();
  });

  test("the drag handle is a button that expands a partial sheet, then closes it", () => {
    const host = create();
    const button = handle(host)!;
    const seen = recordEvents(host);

    expect(button.getAttribute("aria-label")).toBe("Expand sheet");
    button.click();
    expect(host.open).toBe(true);
    expect(stateClass(host)).toBe("partial");
    expect(button.getAttribute("aria-label")).toBe("Expand sheet");

    button.click();
    expect(stateClass(host)).toBe("expanded");
    expect(host.expanded).toBe(true);
    expect(button.getAttribute("aria-label")).toBe("Close sheet");

    button.click();
    expect(host.open).toBe(false);
    expect(host.expanded).toBe(false);
    expect(stateClass(host)).toBe("hidden");
    expect(seen.map((event) => event.type)).toEqual(["open", "expand", "collapse", "close"]);
  });

  test("a scrim click closes a modal sheet unless no-close-on-scrim-click is set", () => {
    const host = create({ modal: "" });
    const seen = recordEvents(host);
    host.show();
    scrim(host)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(host.open).toBe(false);
    expect(host.hasAttribute("open")).toBe(false);
    expect(stateClass(host)).toBe("hidden");
    expect(seen).toEqual([
      { type: "open", detail: null },
      { type: "close", detail: null },
    ]);

    const sticky = create({ modal: "", "no-close-on-scrim-click": "" });
    sticky.show();
    scrim(sticky)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(sticky.open).toBe(true);
    expect(stateClass(sticky)).toBe("partial");
  });

  test("Escape closes a modal sheet unless no-close-on-escape is set", () => {
    const host = create({ modal: "" });
    host.show();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.open).toBe(false);
    expect(stateClass(host)).toBe("hidden");

    const sticky = create({ modal: "", "no-close-on-escape": "" });
    sticky.show();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(sticky.open).toBe(true);
    expect(stateClass(sticky)).toBe("partial");
  });

  test("a standard sheet closes on Escape from inside it only", () => {
    const host = create({}, "<button>Inside</button>");
    host.show();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.open).toBe(true);

    host.querySelector("button")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }),
    );
    expect(host.open).toBe(false);
    expect(stateClass(host)).toBe("hidden");

    const sticky = create({ "no-close-on-escape": "" }, "<button>Inside</button>");
    sticky.show();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    sticky.querySelector("button")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }),
    );
    expect(sticky.open).toBe(true);
    expect(stateClass(sticky)).toBe("partial");
  });

  test("the default slot carries the host content into the sheet", () => {
    const host = create({}, '<p id="body">Body</p>');
    const content = root(host).querySelector<HTMLElement>(".mtrl-bottom-sheet__content")!;
    const slot = content.querySelector<HTMLSlotElement>("slot:not([name])")!;
    const paragraph = host.querySelector("#body")!;

    expect(slot).not.toBeNull();
    expect(Array.from(slot.assignedNodes())).toContain(paragraph);
    expect(host.contains(paragraph)).toBe(true);
    expect(host.shadowRoot!.contains(paragraph)).toBe(false);
  });

  test("open, expanded, headline and aria-label updates keep the same inner sheet", () => {
    const host = create({ headline: "Share" });
    const surface = root(host);
    const box = container(host);
    const head = header(host);
    const heading = title(host);

    host.setAttribute("open", "");
    expect(root(host)).toBe(surface);
    expect(container(host)).toBe(box);
    expect(title(host)).toBe(heading);

    host.setAttribute("expanded", "");
    expect(root(host)).toBe(surface);
    expect(container(host)).toBe(box);
    expect(stateClass(host)).toBe("expanded");

    host.setAttribute("headline", "Send");
    expect(root(host)).toBe(surface);
    expect(container(host)).toBe(box);
    expect(title(host)).toBe(heading);
    expect(header(host)).toBe(head);
    expect(headlineSlot(host).textContent).toBe("Send");

    host.setAttribute("aria-label", "Send options");
    expect(root(host)).toBe(surface);
    expect(container(host)).toBe(box);
    expect(title(host)).toBe(heading);
    expect(box.getAttribute("aria-label")).toBe("Send options");

    host.removeAttribute("aria-label");
    host.removeAttribute("expanded");
    host.removeAttribute("open");
    expect(root(host)).toBe(surface);
    expect(container(host)).toBe(box);
    expect(title(host)).toBe(heading);
    expect(box.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(stateClass(host)).toBe("hidden");
  });
});
