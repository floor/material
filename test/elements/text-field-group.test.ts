import { installGlobals } from "../dom-globals";
import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const globals = {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element, Node: dom.window.Node, Event: dom.window.Event,
  MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent,
  FocusEvent: dom.window.FocusEvent, CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver, customElements: dom.window.customElements,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
};

import { defineTextFieldGroup, textFieldGroupElement } from "../../src/elements/text-field-group";
import { registerStyles } from "../../src/elements/styles";

let restoreDOM: (() => void) | undefined;

afterAll(() => dom.window.close());
beforeEach(() => {
  restoreDOM = installGlobals(globals);
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", {
    configurable: true,
    value: () => ({ setFormValue() {}, setValidity() {}, validity: { valid: true, customError: false } }),
  });
  registerStyles({ ripple: "", "text-field": "" });
  defineTextFieldGroup();
});
afterEach(() => {
  dom.window.document.body.innerHTML = "";
  restoreDOM?.();
  restoreDOM = undefined;
});

describe("<m-text-field-group>", () => {
  test("defines the custom element and updates orientation and ARIA attributes live", () => {
    const attrs = textFieldGroupElement.spec.attributes;
    expect("orientation" in attrs).toBe(true);
    expect("aria-label" in attrs).toBe(true);
    expect("aria-labelledby" in attrs).toBe(true);

    const group = document.createElement("m-text-field-group");
    group.setAttribute("aria-label", "Address");
    document.body.appendChild(group);

    const root = group.shadowRoot?.querySelector("[role='group']") as HTMLElement | null;
    expect(root).not.toBeNull();
    expect(root?.classList.contains("mtrl-text-field-group--vertical")).toBe(true);
    expect(root?.getAttribute("aria-label")).toBe("Address");

    group.setAttribute("orientation", "horizontal");
    expect(root?.classList.contains("mtrl-text-field-group--horizontal")).toBe(true);
    expect(root?.classList.contains("mtrl-text-field-group--vertical")).toBe(false);

    group.removeAttribute("orientation");
    expect(root?.classList.contains("mtrl-text-field-group--vertical")).toBe(true);
    expect(root?.classList.contains("mtrl-text-field-group--horizontal")).toBe(false);

    const heading = document.createElement("h2");
    heading.id = "heading-1";
    heading.textContent = "Shipping name";
    document.body.appendChild(heading);

    group.setAttribute("aria-labelledby", "heading-1");
    expect(root?.getAttribute("aria-labelledby")).toBeNull();
    expect(root?.getAttribute("aria-label")).toBe("Shipping name");

    group.removeAttribute("aria-labelledby");
    expect(root?.getAttribute("aria-label")).toBe("Address");
  });

  test("follows text edits to the aria-labelledby label after upgrade", async () => {
    const heading = document.createElement("h2");
    heading.id = "live-heading";
    heading.textContent = "Shipping name";
    document.body.appendChild(heading);
    const group = document.createElement("m-text-field-group");
    group.setAttribute("aria-labelledby", "live-heading");
    document.body.appendChild(group);
    await new Promise((resolve) => setTimeout(resolve, 0));

    const root = group.shadowRoot?.querySelector("[role='group']") as HTMLElement;
    expect(root.getAttribute("aria-label")).toBe("Shipping name");

    heading.textContent = "Billing name";
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(root.getAttribute("aria-label")).toBe("Billing name");
  });

  test("follows a label element inserted after upgrade and keeps aria-labelledby precedence over aria-label", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("aria-labelledby", "late-heading");
    group.setAttribute("aria-label", "Fallback name");
    document.body.appendChild(group);
    await new Promise((resolve) => setTimeout(resolve, 0));

    const root = group.shadowRoot?.querySelector("[role='group']") as HTMLElement;
    expect(root.getAttribute("aria-label")).toBe("Fallback name");

    const late = document.createElement("h2");
    late.id = "late-heading";
    late.textContent = "Shipping address";
    document.body.appendChild(late);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(root.getAttribute("aria-label")).toBe("Shipping address");
  });

  test("continues tracking error state after a child shadow root rebuilds its inner field", async () => {
    const group = document.createElement("m-text-field-group");
    const makeChild = () => {
      const el = document.createElement("div");
      const sr = el.attachShadow({ mode: "open" });
      const inner = document.createElement("div");
      inner.className = "mtrl-text-field";
      sr.appendChild(inner);
      return el;
    };
    const c0 = makeChild();
    const c1 = makeChild();
    const c2 = makeChild();
    group.append(c0, c1, c2);
    document.body.appendChild(group);

    // Wait for microtask/slot sync
    await Promise.resolve();
    expect(c1.style.getPropertyValue("--mtrl-text-field-corner-ss")).toContain("extra-small");

    // Simulate child field rebuild (like form.reset() or label/type change)
    const rebuilt = document.createElement("div");
    rebuilt.className = "mtrl-text-field";
    c1.shadowRoot!.replaceChildren(rebuilt);
    await Promise.resolve();

    // Toggling error on the rebuilt inner field must still disconnect c1
    rebuilt.classList.add("mtrl-text-field--error");
    await Promise.resolve();
    expect(c1.style.getPropertyValue("--mtrl-text-field-corner-ss")).toBe("");
    expect(c0.style.getPropertyValue("--mtrl-text-field-corner-se")).toBe("");

    // Rebuilding clean must reconnect c1
    const clean = document.createElement("div");
    clean.className = "mtrl-text-field";
    c1.shadowRoot!.replaceChildren(clean);
    await Promise.resolve();
    expect(c1.style.getPropertyValue("--mtrl-text-field-corner-ss")).toContain("extra-small");
  });
});

describe("<m-text-field-group rows=\"1,2\"> (card form, #2064)", () => {
  const makeField = () => {
    const el = document.createElement("div");
    el.className = "mtrl-text-field";
    return el;
  };
  const corner = (el: HTMLElement, c: string) => el.style.getPropertyValue(`--mtrl-text-field-corner-${c}`);
  const tight = (el: HTMLElement, c: string) => expect(corner(el, c)).toContain("extra-small");
  const loose = (el: HTMLElement, c: string) => expect(corner(el, c)).toBe("");

  test("assigns flat children to shadow rows and sets card-form corners", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "1,2");
    group.setAttribute("aria-label", "Card");
    const card = makeField();
    const mm = makeField();
    const cvc = makeField();
    group.append(card, mm, cvc);
    document.body.appendChild(group);
    await Promise.resolve();

    const root = group.shadowRoot?.querySelector("[role='group']") as HTMLElement;
    const rowEls = root.querySelectorAll(".mtrl-text-field-group__row");
    expect(rowEls.length).toBe(2);
    expect(card.getAttribute("slot")).toBe("row-0");
    expect(mm.getAttribute("slot")).toBe("row-1");
    expect(cvc.getAttribute("slot")).toBe("row-1");

    // Card number: outer top 16dp, bottom connected to row 2 (4dp).
    loose(card, "ss"); loose(card, "se"); tight(card, "es"); tight(card, "ee");
    // MM / YY: top 4dp (row above), bottom-start 16dp, bottom-end 4dp (CVC).
    tight(mm, "ss"); tight(mm, "se"); loose(mm, "es"); tight(mm, "ee");
    // CVC: top 4dp, bottom-start 4dp (MM / YY), bottom-end 16dp.
    tight(cvc, "ss"); tight(cvc, "se"); tight(cvc, "es"); loose(cvc, "ee");
  });

  test("corners are logical and identical under dir=rtl", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "1,2");
    group.setAttribute("dir", "rtl");
    const card = makeField();
    const mm = makeField();
    const cvc = makeField();
    group.append(card, mm, cvc);
    document.body.appendChild(group);
    await Promise.resolve();

    tight(card, "es"); tight(card, "ee");
    tight(mm, "ss"); tight(mm, "se"); tight(mm, "ee");
    tight(cvc, "ss"); tight(cvc, "se"); tight(cvc, "es");
  });

  test("a field in error separates per field in a two-row group", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "1,2");
    const card = makeField();
    const mm = makeField();
    const cvc = makeField();
    group.append(card, mm, cvc);
    document.body.appendChild(group);
    await Promise.resolve();

    mm.classList.add("mtrl-text-field--error");
    await Promise.resolve();
    for (const c of ["ss", "se", "es", "ee"]) loose(mm, c);
    // CVC loses its inline-start connection to the errored MM / YY (es), but
    // keeps its top corners (ss/se) connected to the clean row above.
    loose(cvc, "es");
    tight(cvc, "ss"); tight(cvc, "se");
    // Card keeps its bottom connection (row below still has a clean field).
    tight(card, "es"); tight(card, "ee");

    mm.classList.remove("mtrl-text-field--error");
    await Promise.resolve();
    tight(mm, "ss"); tight(cvc, "es");
  });

  test("rows whose counts do not sum to the child count fall back to single-axis", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "2,2");
    const a = makeField();
    const b = makeField();
    group.append(a, b);
    document.body.appendChild(group);
    await Promise.resolve();
    const root = group.shadowRoot?.querySelector("[role='group']") as HTMLElement;
    expect(root.querySelectorAll(".mtrl-text-field-group__row").length).toBe(0);
    expect(a.getAttribute("slot")).toBeNull();
    // single-axis vertical: a's bottom corners tighten, b's top corners tighten
    tight(a, "es"); tight(a, "ee"); tight(b, "ss"); tight(b, "se");
  });

  test("setting or clearing rows after mount rebuilds the row slots", async () => {
    const group = document.createElement("m-text-field-group");
    const card = makeField();
    const mm = makeField();
    const cvc = makeField();
    group.append(card, mm, cvc);
    document.body.appendChild(group);
    await Promise.resolve();

    const root = group.shadowRoot?.querySelector("[role='group']") as HTMLElement;
    const slot = group.shadowRoot?.querySelector("slot") as HTMLSlotElement;
    expect(root.querySelectorAll(".mtrl-text-field-group__row").length).toBe(0);
    expect(slot.style.display).toBe("");

    group.setAttribute("rows", "1,2");
    await Promise.resolve();
    expect(root.classList.contains("mtrl-text-field-group--rows")).toBe(true);
    expect(root.querySelectorAll(".mtrl-text-field-group__row").length).toBe(2);
    expect(card.getAttribute("slot")).toBe("row-0");
    expect(mm.getAttribute("slot")).toBe("row-1");
    expect(slot.style.display).toBe("none");
    tight(card, "es"); tight(card, "ee");

    group.removeAttribute("rows");
    await Promise.resolve();
    expect(root.classList.contains("mtrl-text-field-group--rows")).toBe(false);
    expect(root.querySelectorAll(".mtrl-text-field-group__row").length).toBe(0);
    expect(card.getAttribute("slot")).toBeNull();
    expect(slot.style.display).toBe("");
    // back to single-axis vertical: card bottom, MM top+bottom, CVC top tighten
    tight(card, "es"); tight(card, "ee"); tight(mm, "ss"); tight(cvc, "ss");

    // clearing rows on a horizontal group also removes --rows so it does not stay stacked
    group.setAttribute("orientation", "horizontal");
    group.setAttribute("rows", "1,2");
    await Promise.resolve();
    expect(root.classList.contains("mtrl-text-field-group--horizontal")).toBe(true);
    expect(root.classList.contains("mtrl-text-field-group--rows")).toBe(true);
    group.removeAttribute("rows");
    await Promise.resolve();
    expect(root.classList.contains("mtrl-text-field-group--horizontal")).toBe(true);
    expect(root.classList.contains("mtrl-text-field-group--rows")).toBe(false);
  });

  test("a field moved out of a rows group gets the slot it had before back", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "1,2");
    const card = makeField();
    const mm = makeField();
    const cvc = makeField();
    group.append(card, mm, cvc);
    document.body.appendChild(group);
    await Promise.resolve();
    expect(mm.getAttribute("slot")).toBe("row-1");

    const outside = document.createElement("div");
    document.body.appendChild(outside);
    outside.appendChild(mm);
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The group assigned row-1; leaving restores the prior value (none), so
    // the field is assignable to another host's default slot instead of
    // collapsing to 0 px.
    expect(mm.getAttribute("slot")).toBeNull();
    expect(card.getAttribute("slot")).toBeNull();
    expect(cvc.getAttribute("slot")).toBeNull();
  });

  test("a caller's own slot attribute survives a group without rows", async () => {
    const group = document.createElement("m-text-field-group");
    const a = makeField();
    a.setAttribute("slot", "row-custom");
    const b = makeField();
    group.append(a, b);
    document.body.appendChild(group);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(a.getAttribute("slot")).toBe("row-custom");
    expect(b.getAttribute("slot")).toBeNull();
  });

  test("a child arriving with a matching row slot (SSR markup) is adopted and released on reparent", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "1,2");
    const card = makeField();
    card.setAttribute("slot", "row-0");
    const mm = makeField();
    mm.setAttribute("slot", "row-1");
    const cvc = makeField();
    cvc.setAttribute("slot", "row-1");
    group.append(card, mm, cvc);
    document.body.appendChild(group);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mm.getAttribute("slot")).toBe("row-1");

    const outside = document.createElement("div");
    document.body.appendChild(outside);
    outside.appendChild(mm);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mm.getAttribute("slot")).toBeNull();
    expect(card.getAttribute("slot")).toBeNull();
    expect(cvc.getAttribute("slot")).toBeNull();
  });

  test("disconnecting the group restores the slots it assigned", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "1,2");
    const card = makeField();
    const mm = makeField();
    const cvc = makeField();
    group.append(card, mm, cvc);
    document.body.appendChild(group);
    await Promise.resolve();
    expect(card.getAttribute("slot")).toBe("row-0");
    expect(mm.getAttribute("slot")).toBe("row-1");

    group.remove();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(card.getAttribute("slot")).toBeNull();
    expect(mm.getAttribute("slot")).toBeNull();
    expect(cvc.getAttribute("slot")).toBeNull();
  });
});
