// test/elements/side-sheet.test.ts
// <m-side-sheet>: the headline slot and accessible name, open through the
// attribute and show()/close() with their events, modal and standard variants,
// position, detached, width, close button and scrim/Escape options, content
// slot, and in-place updates of open, headline and aria-label.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { defineSideSheet, type SideSheetElement } from "../../src/elements/side-sheet";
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
  registerStyles({ ripple: "", "icon-button": "", "side-sheet": "" });
  defineSideSheet();
});

afterEach(async () => {
  document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  restore();
  w.close();
});

const create = (attributes: Record<string, string> = {}, content = "<p>Body</p>"): SideSheetElement => {
  const host = document.createElement("m-side-sheet") as SideSheetElement;
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  host.innerHTML = content;
  document.body.append(host);
  return host;
};

const root = (host: SideSheetElement): HTMLElement =>
  host.shadowRoot!.querySelector<HTMLElement>(".mtrl-side-sheet")!;
const container = (host: SideSheetElement): HTMLElement =>
  root(host).querySelector<HTMLElement>(".mtrl-side-sheet__container")!;
const header = (host: SideSheetElement): HTMLElement =>
  root(host).querySelector<HTMLElement>(".mtrl-side-sheet__header")!;
const title = (host: SideSheetElement): HTMLElement =>
  root(host).querySelector<HTMLElement>(".mtrl-side-sheet__title")!;
const headlineSlot = (host: SideSheetElement): HTMLSlotElement =>
  title(host).querySelector<HTMLSlotElement>('slot[name="headline"]')!;
const closeButton = (host: SideSheetElement): HTMLButtonElement | null =>
  root(host).querySelector<HTMLButtonElement>(".mtrl-side-sheet__close");
const scrim = (host: SideSheetElement): HTMLElement | null =>
  root(host).querySelector<HTMLElement>(".mtrl-side-sheet__scrim");
const isShown = (host: SideSheetElement): boolean =>
  root(host).classList.contains("mtrl-side-sheet--open");

describe("<m-side-sheet>", () => {
  test("the headline fallback names the sheet and an empty header hides", () => {
    const host = create({ headline: "Filters" });
    const surface = container(host);
    const heading = title(host);

    expect(surface.getAttribute("role")).toBe("complementary");
    expect(headlineSlot(host).textContent).toBe("Filters");
    expect(heading.style.display).toBe("");
    expect(header(host).style.display).toBe("");
    expect(surface.getAttribute("aria-labelledby")).toBe(heading.id);

    const plain = create();
    expect(title(plain).style.display).toBe("none");
    expect(header(plain).style.display).toBe("");
    expect(closeButton(plain)).not.toBeNull();
    expect(container(plain).hasAttribute("aria-labelledby")).toBe(false);
    expect(container(plain).hasAttribute("aria-label")).toBe(false);

    const bare = create({ "no-close-button": "" });
    expect(header(bare).style.display).toBe("none");
  });

  test("headline updates in place and a slotted headline names the sheet", async () => {
    const host = create({ headline: "Filters" });
    const surface = container(host);
    const heading = title(host);
    const slot = headlineSlot(host);

    host.setAttribute("headline", "Advanced");
    expect(title(host)).toBe(heading);
    expect(slot.textContent).toBe("Advanced");
    expect(surface.getAttribute("aria-labelledby")).toBe(heading.id);

    host.removeAttribute("headline");
    expect(title(host)).toBe(heading);
    expect(slot.textContent).toBe("");
    expect(heading.style.display).toBe("none");
    expect(surface.hasAttribute("aria-labelledby")).toBe(false);

    host.setAttribute("headline", "Filters");
    expect(heading.style.display).toBe("");
    expect(surface.getAttribute("aria-labelledby")).toBe(heading.id);

    const bare = create({ headline: "Filters", "no-close-button": "" });
    bare.removeAttribute("headline");
    expect(title(bare).style.display).toBe("none");
    expect(header(bare).style.display).toBe("none");

    const slotted = create({}, '<span slot="headline">Layers</span><p>Body</p>');
    await Promise.resolve();
    const span = slotted.querySelector('span[slot="headline"]')!;
    expect(slotted.shadowRoot!.contains(span)).toBe(false);
    expect(Array.from(headlineSlot(slotted).assignedNodes())).toContain(span);
    expect(title(slotted).style.display).toBe("");
    expect(container(slotted).getAttribute("aria-labelledby")).toBe(title(slotted).id);
  });

  test("aria-label names the surface and restores the headline name when removed", () => {
    const host = create({ headline: "Filters" });
    const surface = container(host);
    const heading = title(host);

    host.setAttribute("aria-label", "Filter options");
    expect(container(host)).toBe(surface);
    expect(surface.getAttribute("aria-label")).toBe("Filter options");
    expect(surface.hasAttribute("aria-labelledby")).toBe(false);

    host.setAttribute("aria-label", "Filters panel");
    expect(container(host)).toBe(surface);
    expect(surface.getAttribute("aria-label")).toBe("Filters panel");

    host.removeAttribute("aria-label");
    expect(container(host)).toBe(surface);
    expect(surface.hasAttribute("aria-label")).toBe(false);
    expect(surface.getAttribute("aria-labelledby")).toBe(heading.id);

    const unlabelled = create({ "aria-label": "Filters" });
    expect(title(unlabelled).style.display).toBe("none");
    expect(container(unlabelled).getAttribute("aria-label")).toBe("Filters");
    expect(container(unlabelled).hasAttribute("aria-labelledby")).toBe(false);
    unlabelled.removeAttribute("aria-label");
    expect(container(unlabelled).hasAttribute("aria-label")).toBe(false);
    expect(container(unlabelled).hasAttribute("aria-labelledby")).toBe(false);

    const titled = create({ title: "Details" });
    expect(container(titled).getAttribute("aria-label")).toBe("Details");
    expect(container(titled).hasAttribute("aria-labelledby")).toBe(false);
  });

  test("open shows and hides through the attribute, the property and show()/close()", () => {
    const host = create();
    const surface = root(host);

    expect(host.open).toBe(false);
    expect(isShown(host)).toBe(false);
    expect(surface.getAttribute("aria-hidden")).toBe("true");
    expect(surface.hasAttribute("inert")).toBe(true);
    expect(surface.style.pointerEvents).toBe("none");

    host.setAttribute("open", "");
    expect(root(host)).toBe(surface);
    expect(host.open).toBe(true);
    expect(isShown(host)).toBe(true);
    expect(surface.getAttribute("aria-hidden")).toBe("false");
    expect(surface.hasAttribute("inert")).toBe(false);
    expect(surface.style.pointerEvents).toBe("");

    host.removeAttribute("open");
    expect(root(host)).toBe(surface);
    expect(host.open).toBe(false);
    expect(isShown(host)).toBe(false);
    expect(surface.getAttribute("aria-hidden")).toBe("true");

    host.open = true;
    expect(root(host)).toBe(surface);
    expect(host.hasAttribute("open")).toBe(true);
    expect(isShown(host)).toBe(true);

    host.close();
    expect(root(host)).toBe(surface);
    expect(host.hasAttribute("open")).toBe(false);
    expect(isShown(host)).toBe(false);

    host.show();
    expect(root(host)).toBe(surface);
    expect(host.hasAttribute("open")).toBe(true);
    expect(host.open).toBe(true);
    expect(isShown(host)).toBe(true);

    const initial = create({ open: "" });
    expect(initial.open).toBe(true);
    expect(isShown(initial)).toBe(true);
    expect(root(initial).getAttribute("aria-hidden")).toBe("false");
    expect(root(initial).hasAttribute("inert")).toBe(false);
  });

  test("open and close events carry no detail and attribute changes stay silent", () => {
    const host = create();
    const seen: Array<{ type: string; detail: unknown }> = [];
    host.addEventListener("open", (event) =>
      seen.push({ type: "open", detail: (event as CustomEvent).detail }));
    host.addEventListener("close", (event) =>
      seen.push({ type: "close", detail: (event as CustomEvent).detail }));

    host.setAttribute("open", "");
    host.removeAttribute("open");
    expect(seen).toEqual([]);

    host.show();
    expect(seen).toEqual([{ type: "open", detail: null }]);
    host.show();
    expect(seen).toHaveLength(1);

    host.close();
    expect(seen).toEqual([
      { type: "open", detail: null },
      { type: "close", detail: null },
    ]);
    host.close();
    expect(seen).toHaveLength(2);

    host.open = true;
    host.open = false;
    expect(seen).toHaveLength(2);
  });

  test("modal and variant=modal make a dialog with a scrim; standard is complementary", () => {
    const standard = create();
    expect(container(standard).getAttribute("role")).toBe("complementary");
    expect(container(standard).hasAttribute("aria-modal")).toBe(false);
    expect(scrim(standard)).toBeNull();
    expect(root(standard).classList.contains("mtrl-side-sheet--standard")).toBe(true);
    expect(root(standard).classList.contains("mtrl-side-sheet--end")).toBe(true);

    for (const attributes of [{ modal: "" }, { variant: "modal" }] as const) {
      const modal = create({ ...attributes });
      expect(container(modal).getAttribute("role")).toBe("dialog");
      expect(container(modal).getAttribute("aria-modal")).toBe("true");
      expect(scrim(modal)).not.toBeNull();
      expect(root(modal).classList.contains("mtrl-side-sheet--modal")).toBe(true);
      expect(root(modal).classList.contains("mtrl-side-sheet--standard")).toBe(false);
    }

    const switched = create();
    const before = root(switched);
    switched.setAttribute("variant", "modal");
    expect(root(switched)).not.toBe(before);
    expect(container(switched).getAttribute("role")).toBe("dialog");
    expect(scrim(switched)).not.toBeNull();
  });

  test("position, detached and width apply to the mounted sheet", () => {
    const defaults = create();
    expect(root(defaults).classList.contains("mtrl-side-sheet--end")).toBe(true);
    expect(root(defaults).classList.contains("mtrl-side-sheet--start")).toBe(false);
    expect(root(defaults).classList.contains("mtrl-side-sheet--detached")).toBe(false);
    expect(container(defaults).style.width).toBe("256px");

    const host = create({ position: "start", detached: "", width: "320" });
    expect(root(host).classList.contains("mtrl-side-sheet--start")).toBe(true);
    expect(root(host).classList.contains("mtrl-side-sheet--end")).toBe(false);
    expect(root(host).classList.contains("mtrl-side-sheet--detached")).toBe(true);
    expect(container(host).style.width).toBe("320px");
  });

  test("no-close-button drops the close button, and the close button closes the open sheet", () => {
    const host = create();
    const button = closeButton(host);
    expect(button).not.toBeNull();
    expect(button!.getAttribute("aria-label")).toBe("Close");

    const seen: string[] = [];
    host.addEventListener("open", () => seen.push("open"));
    host.addEventListener("close", () => seen.push("close"));
    host.show();
    button!.click();
    expect(seen).toEqual(["open", "close"]);
    expect(host.open).toBe(false);
    expect(host.hasAttribute("open")).toBe(false);
    expect(isShown(host)).toBe(false);

    const bare = create({ "no-close-button": "" });
    expect(closeButton(bare)).toBeNull();
  });

  test("a scrim click closes a modal sheet unless no-close-on-scrim-click is set", () => {
    const host = create({ variant: "modal" });
    const seen: string[] = [];
    host.addEventListener("close", () => seen.push("close"));
    host.show();
    scrim(host)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(host.open).toBe(false);
    expect(isShown(host)).toBe(false);
    expect(seen).toEqual(["close"]);

    const sticky = create({ modal: "", "no-close-on-scrim-click": "" });
    sticky.show();
    scrim(sticky)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(sticky.open).toBe(true);
    expect(isShown(sticky)).toBe(true);
  });

  test("Escape closes a modal sheet unless no-close-on-escape is set", () => {
    const host = create({ modal: "" });
    host.show();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.open).toBe(false);
    expect(isShown(host)).toBe(false);

    const sticky = create({ modal: "", "no-close-on-escape": "" });
    sticky.show();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(sticky.open).toBe(true);
    expect(isShown(sticky)).toBe(true);
  });

  test("a standard sheet closes on Escape from inside it only", () => {
    const host = create({}, "<button>Inside</button>");
    host.show();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.open).toBe(true);

    host.querySelector("button")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    expect(host.open).toBe(false);

    const sticky = create({ "no-close-on-escape": "" }, "<button>Inside</button>");
    sticky.show();
    sticky.querySelector("button")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    expect(sticky.open).toBe(true);
  });

  test("the default slot carries the host content into the sheet", () => {
    const host = create({}, '<p id="body">Body</p>');
    const content = root(host).querySelector<HTMLElement>(".mtrl-side-sheet__content")!;
    const slot = content.querySelector<HTMLSlotElement>("slot:not([name])")!;
    const paragraph = host.querySelector("#body")!;

    expect(slot).not.toBeNull();
    expect(Array.from(slot.assignedNodes())).toContain(paragraph);
    expect(host.contains(paragraph)).toBe(true);
    expect(host.shadowRoot!.contains(paragraph)).toBe(false);
  });

  test("open, headline and aria-label updates keep the same inner sheet", () => {
    const host = create({ headline: "Filters" });
    const surface = root(host);
    const box = container(host);
    const heading = title(host);

    host.setAttribute("open", "");
    expect(root(host)).toBe(surface);
    expect(container(host)).toBe(box);
    expect(title(host)).toBe(heading);

    host.setAttribute("headline", "Advanced");
    expect(root(host)).toBe(surface);
    expect(container(host)).toBe(box);
    expect(title(host)).toBe(heading);

    host.setAttribute("aria-label", "Filters panel");
    expect(root(host)).toBe(surface);
    expect(container(host)).toBe(box);
    expect(title(host)).toBe(heading);
    expect(box.getAttribute("aria-label")).toBe("Filters panel");

    host.removeAttribute("aria-label");
    host.removeAttribute("open");
    expect(root(host)).toBe(surface);
    expect(container(host)).toBe(box);
    expect(title(host)).toBe(heading);
    expect(box.getAttribute("aria-labelledby")).toBe(heading.id);
  });
});
