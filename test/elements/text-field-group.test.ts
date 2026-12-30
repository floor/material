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

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const norm = (text: string): string => text.replace(/\s+/g, "");
const fieldTag = (prefix = "m"): string => `${prefix}-text-field`;
const makeField = (prefix = "m", attrs: Record<string, string> = {}): HTMLElement => {
  const el = document.createElement(fieldTag(prefix));
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
};
const rowsCss = (host: HTMLElement): string =>
  host.shadowRoot?.querySelector("style[data-mtrl-rows]")?.textContent ?? "";
const nthRule = (css: string, index: number): { selector: string; body: string } => {
  const marker = `slot::slotted(:nth-child(${index} of `;
  const at = css.indexOf(marker);
  expect(at, `rule for field ${index} in ${css}`).toBeGreaterThan(-1);
  const open = css.indexOf("{", at);
  const close = css.indexOf("}", open);
  return { selector: css.slice(at, open).trim(), body: norm(css.slice(open + 1, close)) };
};
const filterOf = (prefix = "m"): string =>
  `${prefix}-text-field:is(:not([slot]),[slot=""]):not([hidden],[type="hidden" i])`;
const inner = (): string => "var(--mtrl-sys-shape-corner-extra-small,4px)";
const corner = (c: string): string => `--mtrl-text-field-corner-${c}:${inner()}`;
const fieldIsUntouched = (el: HTMLElement): void => {
  expect(el.getAttribute("slot")).toBeNull();
  expect(el.getAttribute("style")).toBeNull();
  expect(el.className).toBe("");
};

describe("<m-text-field-group> rows: one visible default slot, shadow style only", () => {
  test("keeps caller fields untouched, has one visible slot, and emits placement and corner rules", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "1,2");
    group.setAttribute("aria-label", "Card");
    const card = makeField();
    const mm = makeField();
    const cvc = makeField();
    group.append(card, mm, cvc);
    document.body.appendChild(group);
    await tick();

    const slots = group.shadowRoot!.querySelectorAll("slot");
    expect(slots.length).toBe(1);
    expect(slots[0]!.hasAttribute("name")).toBe(false);
    expect(slots[0]!.style.display).toBe("");
    expect(group.shadowRoot!.querySelectorAll(".mtrl-text-field-group__row").length).toBe(0);
    const root = group.shadowRoot!.querySelector("[role='group']") as HTMLElement;
    expect(root.classList.contains("mtrl-text-field-group--rows")).toBe(false);
    for (const el of [card, mm, cvc]) fieldIsUntouched(el);

    const css = rowsCss(group);
    expect(css).toContain("@supports selector(:nth-child(1 of *))");
    const flat = norm(css);
    expect(flat).toContain("display:grid");
    expect(flat).toContain("grid-template-columns:minmax(0,1fr)");
    expect(flat).toContain("row-gap:2px");
    expect(flat).toContain("align-items:start");
    expect(flat).toContain("align-content:start");
    expect(flat).toContain(">slot{display:contents}");

    const r1 = nthRule(css, 1);
    expect(r1.selector).toContain(filterOf());
    expect(r1.body).toContain("grid-area:1/1");
    expect(r1.body).toContain("box-sizing:border-box");
    expect(r1.body).toContain("inline-size:calc((100% + 2px) / 1 - 2px)".replace(/\s+/g, ""));
    expect(r1.body).toContain(`margin-inline-start:calc(0 * (100% + 2px) / 1)`.replace(/\s+/g, ""));
    expect(r1.body).toContain("min-inline-size:0");
    expect(r1.body).toContain(corner("es"));
    expect(r1.body).toContain(corner("ee"));
    expect(r1.body).not.toContain(corner("ss"));
    expect(r1.body).not.toContain(corner("se"));

    const r2 = nthRule(css, 2);
    expect(r2.body).toContain("grid-area:2/1");
    expect(r2.body).toContain("inline-size:calc((100% + 2px) / 2 - 2px)".replace(/\s+/g, ""));
    expect(r2.body).toContain(`margin-inline-start:calc(0 * (100% + 2px) / 2)`.replace(/\s+/g, ""));
    expect(r2.body).toContain(corner("ss"));
    expect(r2.body).toContain(corner("se"));
    expect(r2.body).toContain(corner("ee"));
    expect(r2.body).not.toContain(corner("es"));

    const r3 = nthRule(css, 3);
    expect(r3.body).toContain("grid-area:2/1");
    expect(r3.body).toContain(`margin-inline-start:calc(1 * (100% + 2px) / 2)`.replace(/\s+/g, ""));
    // The inline-start corner touches the error-free MM / YY inline-start? No:
    // it touches the inline-end side, so ss/es and se/ee.
    expect(r3.body).toContain(corner("ss"));
    expect(r3.body).toContain(corner("se"));
    expect(r3.body).toContain(corner("es"));
    expect(r3.body).not.toContain(corner("ee"));
  });

  test("2+3 rows use per-row denominators without a common multiple", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "2,3");
    const fields = ["A", "B", "C", "D", "E"].map((label) => makeField("m", { label }));
    group.append(...fields);
    document.body.appendChild(group);
    await tick();
    const css = rowsCss(group);
    const r1 = nthRule(css, 1);
    expect(r1.body).toContain("grid-area:1/1");
    expect(r1.body).toContain("inline-size:calc((100% + 2px) / 2 - 2px)".replace(/\s+/g, ""));
    expect(nthRule(css, 2).body).toContain(`margin-inline-start:calc(1 * (100% + 2px) / 2)`.replace(/\s+/g, ""));
    const r3 = nthRule(css, 3);
    expect(r3.body).toContain("grid-area:2/1");
    expect(r3.body).toContain("inline-size:calc((100% + 2px) / 3 - 2px)".replace(/\s+/g, ""));
    expect(nthRule(css, 4).body).toContain(`margin-inline-start:calc(1 * (100% + 2px) / 3)`.replace(/\s+/g, ""));
    expect(nthRule(css, 5).body).toContain(`margin-inline-start:calc(2 * (100% + 2px) / 3)`.replace(/\s+/g, ""));
    for (const field of fields) fieldIsUntouched(field);
  });

  test("errors recompute the corner variables in the shadow style, never on the fields", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "1,2");
    const card = makeField();
    const mm = makeField();
    const cvc = makeField();
    group.append(card, mm, cvc);
    document.body.appendChild(group);
    await tick();

    mm.setAttribute("error", "");
    await tick();
    let css = rowsCss(group);
    const r2 = nthRule(css, 2).body;
    for (const c of ["ss", "se", "es", "ee"]) expect(r2).not.toContain(corner(c));
    const r1 = nthRule(css, 1).body;
    expect(r1).toContain(corner("es"));
    expect(r1).toContain(corner("ee"));
    const r3 = nthRule(css, 3).body;
    expect(r3).toContain(corner("ss"));
    expect(r3).toContain(corner("se"));
    expect(r3).not.toContain(corner("es"));
    for (const el of [card, mm, cvc]) fieldIsUntouched(el);

    // Two invalid lower fields release both card bottom corners.
    cvc.setAttribute("error", "");
    await tick();
    css = rowsCss(group);
    const cardRule = nthRule(css, 1).body;
    expect(cardRule).not.toContain(corner("es"));
    expect(cardRule).not.toContain(corner("ee"));

    mm.removeAttribute("error");
    cvc.removeAttribute("error");
    await tick();
    css = rowsCss(group);
    expect(nthRule(css, 2).body).toContain(corner("ee"));
    expect(nthRule(css, 3).body).toContain(corner("es"));
  });

  test("hidden fields and native hidden inputs are excluded; comments and blank text are ignored", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "1,2");
    const card = makeField();
    const mm = makeField();
    const cvc = makeField();
    const hiddenField = makeField("m", { hidden: "" });
    const typeHidden = makeField("m", { type: "hidden" });
    const nativeHidden = document.createElement("input");
    nativeHidden.setAttribute("type", "hidden");
    group.append(document.createTextNode(" \n "), document.createComment("note"), card, nativeHidden, mm, hiddenField, cvc, typeHidden, document.createTextNode("\t"));
    document.body.appendChild(group);
    await tick();

    const css = rowsCss(group);
    expect(nthRule(css, 1).body).toContain("inline-size:calc((100% + 2px) / 1 - 2px)".replace(/\s+/g, ""));
    expect(nthRule(css, 2).body).toContain(`inline-size:calc((100% + 2px) / 2 - 2px)`.replace(/\s+/g, ""));
    expect(nthRule(css, 3).body).toContain(`margin-inline-start:calc(1 * (100% + 2px) / 2)`.replace(/\s+/g, ""));
    expect(() => nthRule(css, 4)).toThrow();
    expect(norm(css)).toContain("slot::slotted(m-text-field:is([hidden],[type=\"hidden\"i])){display:none}");
    for (const el of [card, mm, cvc]) fieldIsUntouched(el);
    expect(hiddenField.getAttribute("style")).toBeNull();
    expect(typeHidden.getAttribute("style")).toBeNull();
  });

  test("hidden children are observed for re-entry", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "2,2");
    const a = makeField();
    const b = makeField();
    const c = makeField();
    const hidden = makeField("m", { hidden: "" });
    group.append(a, b, c, hidden);
    document.body.appendChild(group);
    await tick();
    expect(rowsCss(group)).toBe("");
    // Ordinary axis fallback: the three assigned fields get their inline corner
    // properties from the no-rows behavior while one field is hidden.
    expect(a.style.getPropertyValue("--mtrl-text-field-corner-es")).toContain("extra-small");

    hidden.removeAttribute("hidden");
    await tick();
    const css = rowsCss(group);
    expect(css).not.toBe("");
    expect(nthRule(css, 4).body).toContain("grid-area:2/1");
    expect(a.getAttribute("style")).toBeNull();

    hidden.setAttribute("hidden", "");
    await tick();
    expect(rowsCss(group)).toBe("");
  });

  test("named children keep their slots and stay outside the count; authored slot attributes are preserved", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "1,2");
    const billing = makeField("m", { slot: "billing" });
    const authoredRow = makeField("m", { slot: "row-0" });
    const card = makeField();
    const mm = makeField();
    const cvc = makeField();
    group.append(billing, card, authoredRow, mm, cvc);
    document.body.appendChild(group);
    await tick();

    expect(billing.getAttribute("slot")).toBe("billing");
    expect(authoredRow.getAttribute("slot")).toBe("row-0");
    const css = rowsCss(group);
    expect(nthRule(css, 1).body).toContain("grid-area:1/1");
    expect(nthRule(css, 3).body).toContain("grid-area:2/1");
    expect(() => nthRule(css, 4)).toThrow();
    fieldIsUntouched(card);
    fieldIsUntouched(mm);
    fieldIsUntouched(cvc);

    // Removing a participating field leaves a row mismatch: the ordinary
    // axis returns while the authored row-0 slot stays untouched.
    const outside = document.createElement("div");
    document.body.appendChild(outside);
    outside.appendChild(cvc);
    await tick();
    expect(authoredRow.getAttribute("slot")).toBe("row-0");
    expect(rowsCss(group)).toBe("");
    expect(authoredRow.getAttribute("style")).toBeNull();
  });

  test("nonblank text, foreign content, forwarded slots and invalid rows leave the ordinary axis", async () => {
    const cases: Array<{ name: string; setup: (group: HTMLElement) => void }> = [];
    const add = (name: string, rows: string, child: Node) => {
      const group = document.createElement("m-text-field-group");
      group.setAttribute("rows", rows);
      group.append(makeField(), child, makeField());
      document.body.appendChild(group);
      cases.push({ name, setup: () => undefined });
    };
    add("nonblank text", "1,1", document.createTextNode("Label"));
    add("foreign element", "1,1", document.createElement("div"));
    const forwarded = document.createElement("slot");
    add("forwarded slot", "1,1", forwarded);
    for (const c of cases) {
      const group = [...document.body.children].find((el) => el.getAttribute("rows") === "1,1") as HTMLElement;
      expect(rowsCss(group), c.name).toBe("");
      const fields = Array.from(group.children).filter((el) => el.localName === fieldTag()) as HTMLElement[];
      // Ordinary axis vertical: top field bottom corners tighten, bottom field top corners tighten.
      expect(fields[0]!.style.getPropertyValue("--mtrl-text-field-corner-es"), c.name).toContain("extra-small");
      expect(fields[1]!.style.getPropertyValue("--mtrl-text-field-corner-ss"), c.name).toContain("extra-small");
      group.remove();
    }

    for (const rows of ["2,2", "1,3", "0,2", "1.5,0.5", "x,2"]) {
      const group = document.createElement("m-text-field-group");
      group.setAttribute("rows", rows);
      const a = makeField();
      const b = makeField();
      group.append(a, b);
      document.body.appendChild(group);
      await tick();
      expect(rowsCss(group), rows).toBe("");
      expect(a.style.getPropertyValue("--mtrl-text-field-corner-es"), rows).toContain("extra-small");
      expect(b.style.getPropertyValue("--mtrl-text-field-corner-ss"), rows).toContain("extra-small");
      group.remove();
    }
  });

  test("custom tag prefixes are escaped in the slotted filter", async () => {
    defineTextFieldGroup({ prefix: "x-tf" });
    const group = document.createElement("x-tf-text-field-group");
    group.setAttribute("rows", "1,2");
    const card = makeField("x-tf");
    const mm = makeField("x-tf");
    const cvc = makeField("x-tf");
    group.append(card, mm, cvc);
    document.body.appendChild(group);
    await tick();
    const css = rowsCss(group);
    expect(nthRule(css, 1).selector).toContain(filterOf("x-tf"));
    expect(nthRule(css, 3).body).toContain(`margin-inline-start:calc(1 * (100% + 2px) / 2)`.replace(/\s+/g, ""));
    fieldIsUntouched(card);
  });

  test("recomputes on rows changes, reorder, and field attribute changes; releases owned overrides", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("orientation", "horizontal");
    const a = makeField();
    const b = makeField();
    const c = makeField();
    a.style.setProperty("--mtrl-text-field-corner-ss", "7px");
    group.append(a, b, c);
    document.body.appendChild(group);
    await tick();
    // Ordinary horizontal: a -> b connect; authored ss stays 7px.
    expect(a.style.getPropertyValue("--mtrl-text-field-corner-ss")).toBe("7px");
    expect(a.style.getPropertyValue("--mtrl-text-field-corner-se")).toContain("extra-small");

    group.setAttribute("rows", "1,2");
    await tick();
    expect(rowsCss(group)).not.toBe("");
    // Release only overrides this group owned: authored 7px stays, others gone.
    expect(a.style.getPropertyValue("--mtrl-text-field-corner-ss")).toBe("7px");
    expect(a.style.getPropertyValue("--mtrl-text-field-corner-se")).toBe("");
    expect(b.getAttribute("style")).toBeNull();
    expect(c.getAttribute("style")).toBeNull();

    // Reorder in one task: CVC first, card, then MM / YY.
    group.insertBefore(c, a);
    await tick();
    const css = rowsCss(group);
    expect(nthRule(css, 1).body).toContain("grid-area:1/1");
    expect(nthRule(css, 2).body).toContain("grid-area:2/1");
    expect(nthRule(css, 2).body).toContain(`margin-inline-start:calc(0 * (100% + 2px) / 2)`.replace(/\s+/g, ""));
    expect(nthRule(css, 3).body).toContain(`margin-inline-start:calc(1 * (100% + 2px) / 2)`.replace(/\s+/g, ""));
    expect(a.getAttribute("style")).toContain("--mtrl-text-field-corner-ss: 7px");

    // Hidden attribute on a named child? A slot attribute move takes it out of the count.
    b.setAttribute("slot", "billing");
    await tick();
    expect(rowsCss(group)).toBe("");
    expect(b.getAttribute("slot")).toBe("billing");
    b.removeAttribute("slot");
    await tick();
    expect(rowsCss(group)).not.toBe("");
    expect(b.getAttribute("slot")).toBeNull();

    group.removeAttribute("rows");
    await tick();
    expect(rowsCss(group)).toBe("");
    // Ordinary horizontal corners: CVC -> card -> MM. Card is now in the
    // middle, so its inline-start corner tightens and records the authored
    // 7px as the prior value; switching back releases the override.
    expect(c.style.getPropertyValue("--mtrl-text-field-corner-se")).toContain("extra-small");
    expect(a.style.getPropertyValue("--mtrl-text-field-corner-ss")).toContain("extra-small");
    expect(b.style.getPropertyValue("--mtrl-text-field-corner-se")).toBe("");
    group.setAttribute("rows", "1,2");
    await tick();
    expect(rowsCss(group)).not.toBe("");
    expect(a.style.getPropertyValue("--mtrl-text-field-corner-ss")).toBe("7px");
  });

  test("tracks error classes in a field's rebuilt inner shadow and late upgrades", async () => {
    const lateGroup = document.createElement("late-text-field-group");
    lateGroup.setAttribute("rows", "1,2");
    const card = document.createElement("late-text-field");
    const mm = document.createElement("late-text-field");
    const cvc = document.createElement("late-text-field");
    lateGroup.append(card, mm, cvc);
    defineTextFieldGroup({ prefix: "late" });
    document.body.appendChild(lateGroup);
    await tick();

    const css = rowsCss(lateGroup);
    expect(nthRule(css, 2).body).toContain(corner("ss"));

    class LateField extends dom.window.HTMLElement {
      connectedCallback() {
        if (this.shadowRoot) return;
        const root = this.attachShadow({ mode: "open" });
        const inner = document.createElement("div");
        inner.className = "mtrl-text-field";
        root.appendChild(inner);
      }
    }
    dom.window.customElements.define("late-text-field", LateField);
    await tick();
    const inner = mm.shadowRoot!.querySelector(".mtrl-text-field")!;
    inner.classList.add("mtrl-text-field--error");
    await tick();
    expect(nthRule(rowsCss(lateGroup), 2).body).not.toContain(corner("ss"));

    // Rebuild the field's inner shadow: the same observer tracks the new tree.
    const rebuilt = document.createElement("div");
    rebuilt.className = "mtrl-text-field";
    mm.shadowRoot!.replaceChildren(rebuilt);
    await tick();
    expect(nthRule(rowsCss(lateGroup), 2).body).toContain(corner("ss"));
    rebuilt.classList.add("mtrl-text-field--error");
    await tick();
    expect(nthRule(rowsCss(lateGroup), 2).body).not.toContain(corner("ss"));
    // The card's bottom corners stay tight because CVC in row 1 is clean,
    // while CVC's inline-start bottom corner is released.
    const r1 = nthRule(rowsCss(lateGroup), 1).body;
    expect(r1).toContain(corner("es"));
    expect(r1).toContain(corner("ee"));
    const r3 = nthRule(rowsCss(lateGroup), 3).body;
    expect(r3).toContain(corner("ss"));
    expect(r3).toContain(corner("se"));
    expect(r3).not.toContain(corner("es"));
  });

  test("no-rows group keeps next's flattened assignment, named child slot, and releases only owned styles on disconnect", async () => {
    const group = document.createElement("m-text-field-group");
    const named = makeField("m", { slot: "billing" });
    const a = makeField();
    const b = makeField();
    b.style.setProperty("--mtrl-text-field-corner-ss", "9px");
    group.append(named, a, b);
    document.body.appendChild(group);
    await tick();
    expect(rowsCss(group)).toBe("");
    expect(named.getAttribute("slot")).toBe("billing");
    expect(named.getAttribute("style")).toBeNull();
    expect(a.style.getPropertyValue("--mtrl-text-field-corner-es")).toContain("extra-small");
    // Ordinary vertical: b connects above, overriding the authored 9px while
    // the group owns the override and keeping 9px as its prior value.
    expect(b.style.getPropertyValue("--mtrl-text-field-corner-ss")).toContain("extra-small");
    expect(b.style.getPropertyValue("--mtrl-text-field-corner-se")).toContain("extra-small");

    group.setAttribute("rows", "1,1");
    await tick();
    expect(rowsCss(group)).not.toBe("");
    expect(named.getAttribute("slot")).toBe("billing");
    expect(a.getAttribute("style")).toBeNull();
    expect(b.getAttribute("style")).toContain("--mtrl-text-field-corner-ss: 9px");

    group.remove();
    await tick();
    expect(a.getAttribute("style")).toBeNull();
    expect(b.getAttribute("style")).toContain("--mtrl-text-field-corner-ss: 9px");
    expect(named.getAttribute("slot")).toBe("billing");
  });

  test("keeps focus, edits and the group name working while rows are active", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "1,1");
    group.setAttribute("aria-label", "Card");
    const inputA = document.createElement("input");
    const inputB = document.createElement("input");
    const a = makeField();
    const b = makeField();
    a.appendChild(inputA);
    b.appendChild(inputB);
    group.append(a, b);
    document.body.appendChild(group);
    await tick();
    const root = group.shadowRoot!.querySelector("[role='group']") as HTMLElement;
    expect(root.getAttribute("aria-label")).toBe("Card");
    inputA.focus();
    inputA.value = "4242";
    inputA.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    inputA.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    expect(document.activeElement).toBe(inputA);
    expect(inputA.value).toBe("4242");
    expect(inputB.value).toBe("");
    expect(a.firstElementChild).toBe(inputA);
    expect(b.firstElementChild).toBe(inputB);
  });
});

describe("<m-text-field-group> review cases: upgrade waits and SSR nonce", () => {
  test("waits once per group for the field tag when a defined child has no open shadow root", async () => {
    class BareField extends dom.window.HTMLElement {}
    dom.window.customElements.define("spin-text-field", BareField);
    const registry = dom.window.customElements;
    const original = registry.whenDefined.bind(registry);
    let waits = 0;
    registry.whenDefined = (name: string) => {
      if (name === "spin-text-field") {
        waits += 1;
        if (waits > 1) return new Promise<CustomElementConstructor>(() => {});
      }
      return original(name);
    };
    try {
      defineTextFieldGroup({ prefix: "spin" });
      const group = document.createElement("spin-text-field-group");
      const field = document.createElement("spin-text-field");
      group.appendChild(field);
      document.body.appendChild(group);
      await tick();
      await tick();
      expect(waits).toBeLessThanOrEqual(1);
    } finally {
      registry.whenDefined = original;
    }
  });

  test("keeps the SSR rows style nonce through the upgrade", async () => {
    const tag = "ssr-text-field-group";
    const fieldTag = "ssr-text-field";
    const group = document.createElement(tag);
    group.setAttribute("rows", "1,2");
    group.setAttribute("aria-label", "Card");
    for (let i = 0; i < 3; i++) {
      const field = document.createElement(fieldTag);
      field.setAttribute("label", `Field ${i + 1}`);
      group.appendChild(field);
    }
    document.body.appendChild(group);
    const root = group.attachShadow({ mode: "open" });
    const serverStyle = document.createElement("style");
    serverStyle.setAttribute("data-mtrl-rows", "");
    serverStyle.setAttribute("nonce", "ssr-nonce-123");
    serverStyle.textContent = "/* server rows style */";
    root.append(serverStyle, document.createElement("slot"));
    Object.defineProperty(group, "attachShadow", {
      configurable: true,
      value: () => { root.replaceChildren(); return root; },
    });
    expect(root.querySelector("style[data-mtrl-rows]")?.getAttribute("nonce")).toBe("ssr-nonce-123");
    defineTextFieldGroup({ prefix: "ssr" });
    await tick();
    const rowsStyles = root.querySelectorAll("style[data-mtrl-rows]");
    expect(rowsStyles.length).toBe(1);
    expect(rowsStyles[0]!.getAttribute("nonce")).toBe("ssr-nonce-123");
    expect(rowsStyles[0]!.textContent).toContain("@supports selector(:nth-child(1 of *))");
  });
});

describe("<m-text-field-group> Leander review cases: corners, SSR adoption, text edits", () => {
  const serverCorner = "var(--mtrl-sys-shape-corner-extra-small, 4px)";
  const cornerProp = (name: string): string => `--mtrl-text-field-corner-${name}`;

  test("waits once for a named custom child without an open shadow root and without rows", async () => {
    class NamedExtra extends dom.window.HTMLElement {}
    dom.window.customElements.define("extra-text-field", NamedExtra);
    const registry = dom.window.customElements;
    const original = registry.whenDefined.bind(registry);
    let waits = 0;
    registry.whenDefined = (name: string) => {
      if (name === "extra-text-field") {
        waits += 1;
        if (waits > 1) return new Promise<CustomElementConstructor>(() => {});
      }
      return original(name);
    };
    try {
      defineTextFieldGroup({ prefix: "extra" });
      const group = document.createElement("extra-text-field-group");
      const field = document.createElement("extra-text-field");
      field.setAttribute("slot", "extra");
      group.appendChild(field);
      document.body.appendChild(group);
      await tick();
      await tick();
      expect(waits).toBeLessThanOrEqual(1);
    } finally {
      registry.whenDefined = original;
    }
  });

  test("waits once for a hidden field whose definition loads after the group, and keeps it out of rows", async () => {
    const registry = dom.window.customElements;
    const original = registry.whenDefined.bind(registry);
    let waits = 0;
    registry.whenDefined = (name: string) => {
      if (name === "mute-text-field") {
        waits += 1;
        if (waits > 1) return new Promise<CustomElementConstructor>(() => {});
        return original(name);
      }
      return original(name);
    };
    try {
      defineTextFieldGroup({ prefix: "mute" });
      const group = document.createElement("mute-text-field-group");
      group.setAttribute("rows", "1,1");
      const a = document.createElement("mute-text-field");
      const hidden = document.createElement("mute-text-field");
      hidden.setAttribute("hidden", "");
      const c = document.createElement("mute-text-field");
      group.append(a, hidden, c);
      document.body.appendChild(group);
      await tick();
      const before = rowsCss(group);
      expect(nthRule(before, 1)).toBeDefined();
      expect(nthRule(before, 2)).toBeDefined();
      expect(() => nthRule(before, 3)).toThrow();
      expect(norm(before)).toContain("mute-text-field:is([hidden],[type=\"hidden\"i])");
      class LaterField extends dom.window.HTMLElement {}
      registry.define("mute-text-field", LaterField);
      await tick();
      await tick();
      expect(waits).toBeLessThanOrEqual(1);
      expect(rowsCss(group)).toContain("@supports selector(:nth-child(1 of *))");
      expect(nthRule(rowsCss(group), 2)).toBeDefined();
    } finally {
      registry.whenDefined = original;
    }
  });

  test("takes over server-written corners and clears them on an error while keeping the caller's own", async () => {
    defineTextFieldGroup({ prefix: "srv" });
    const group = document.createElement("srv-text-field-group");
    group.setAttribute("data-mtrl-ssr", "");
    const a = document.createElement("srv-text-field");
    const b = document.createElement("srv-text-field");
    const c = document.createElement("srv-text-field");
    a.style.setProperty(cornerProp("ss"), "7px"); // caller's own
    a.style.setProperty(cornerProp("es"), serverCorner);
    a.style.setProperty(cornerProp("ee"), serverCorner);
    for (const name of ["ss", "se", "es", "ee"]) b.style.setProperty(cornerProp(name), serverCorner);
    c.style.setProperty(cornerProp("ss"), serverCorner);
    c.style.setProperty(cornerProp("se"), serverCorner);
    group.append(a, b, c);
    document.body.appendChild(group);
    await tick();
    b.classList.add("mtrl-text-field--error");
    await tick();
    expect(a.style.getPropertyValue(cornerProp("ss"))).toBe("7px");
    for (const name of ["se", "es", "ee"]) expect(a.style.getPropertyValue(cornerProp(name)), `a ${name}`).toBe("");
    for (const name of ["ss", "se", "es", "ee"]) expect(b.style.getPropertyValue(cornerProp(name)), `b ${name}`).toBe("");
    for (const name of ["ss", "se", "es", "ee"]) expect(c.style.getPropertyValue(cornerProp(name)), `c ${name}`).toBe("");
  });

  test("releases server vertical corners when four fields recover into rows=1,2", async () => {
    defineTextFieldGroup({ prefix: "four" });
    const group = document.createElement("four-text-field-group");
    group.setAttribute("data-mtrl-ssr", "");
    group.setAttribute("rows", "1,2");
    const fields = ["A", "B", "C", "D"].map((label) => {
      const el = document.createElement("four-text-field");
      el.setAttribute("label", label);
      return el;
    });
    // What SSR wrote for the initial mismatch fallback: vertical corners.
    for (const name of ["es", "ee"]) fields[0]!.style.setProperty(cornerProp(name), serverCorner);
    for (const name of ["ss", "se", "es", "ee"]) {
      fields[1]!.style.setProperty(cornerProp(name), serverCorner);
      fields[2]!.style.setProperty(cornerProp(name), serverCorner);
    }
    for (const name of ["ss", "se"]) fields[3]!.style.setProperty(cornerProp(name), serverCorner);
    group.append(...fields);
    document.body.appendChild(group);
    await tick();
    fields[3]!.remove();
    await tick();
    expect(rowsCss(group)).toContain("@supports selector(:nth-child(1 of *))");
    for (const field of fields.slice(0, 3)) {
      expect(field.getAttribute("style") ?? "").toBe("");
    }
  });

  test("row corners follow overlapping clean neighbours, not any clean field in the next row", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "2,2");
    const fields = ["A", "B", "C", "D"].map((label) => makeField("m", { label }));
    group.append(...fields);
    document.body.appendChild(group);
    fields[0]!.setAttribute("error", "");
    await tick();
    const css = rowsCss(group);
    const c = nthRule(css, 3).body;
    expect(c).toContain(corner("se"));
    expect(c).toContain(corner("ee"));
    expect(c).not.toContain(corner("ss"));
    expect(c).not.toContain(corner("es"));
    const d = nthRule(css, 4).body;
    expect(d).toContain(corner("ss"));
    expect(d).toContain(corner("se"));
    expect(d).toContain(corner("es"));
    expect(d).not.toContain(corner("ee"));

    const mixed = document.createElement("m-text-field-group");
    mixed.setAttribute("rows", "2,3");
    const five = ["A", "B", "C", "D", "E"].map((label) => makeField("m", { label }));
    mixed.append(...five);
    document.body.appendChild(mixed);
    five[0]!.setAttribute("error", "");
    await tick();
    const mixedCss = rowsCss(mixed);
    const firstLower = nthRule(mixedCss, 3).body;
    expect(firstLower).not.toContain(corner("ss"));
    expect(firstLower).toContain(corner("se"));
    expect(firstLower).toContain(corner("ee"));
    const middleLower = nthRule(mixedCss, 4).body;
    expect(middleLower).toContain(corner("ss"));
    expect(middleLower).toContain(corner("se"));
  });

  test("leaves the grid when a direct blank text node becomes nonblank through .data", async () => {
    const group = document.createElement("m-text-field-group");
    group.setAttribute("rows", "1,1");
    const blank = document.createTextNode(" \t ");
    group.append(makeField("m", { label: "A" }), blank, makeField("m", { label: "B" }));
    document.body.appendChild(group);
    await tick();
    expect(rowsCss(group)).toContain("@supports selector(:nth-child(1 of *))");
    blank.data = "Label";
    await tick();
    expect(rowsCss(group)).toBe("");
    const fields = Array.from(group.children).filter((el) => el.localName === "m-text-field") as HTMLElement[];
    expect(fields[0]!.style.getPropertyValue("--mtrl-text-field-corner-es")).toContain("extra-small");
  });
});

describe("<m-text-field-group> second round review cases: CSP nonce and late-fit SSR corners", () => {
  test("reads a server nonce held only by style.nonce through the upgrade", async () => {
    const tag = "csp-text-field-group";
    const fieldTag = "csp-text-field";
    const group = document.createElement(tag);
    group.setAttribute("rows", "1,2");
    for (let i = 0; i < 3; i++) {
      const field = document.createElement(fieldTag);
      field.setAttribute("label", `Field ${i + 1}`);
      group.appendChild(field);
    }
    document.body.appendChild(group);
    const root = group.attachShadow({ mode: "open" });
    const serverStyle = document.createElement("style");
    serverStyle.setAttribute("data-mtrl-rows", "");
    Object.defineProperty(serverStyle, "nonce", { configurable: true, value: "ssr-nonce-321" });
    expect(serverStyle.getAttribute("nonce")).toBeNull();
    serverStyle.textContent = "/* server rows style */";
    root.append(serverStyle, document.createElement("slot"));
    Object.defineProperty(group, "attachShadow", {
      configurable: true,
      value: () => { root.replaceChildren(); return root; },
    });
    defineTextFieldGroup({ prefix: "csp" });
    await tick();
    const rowsStyle = root.querySelector("style[data-mtrl-rows]") as HTMLStyleElement;
    expect(rowsStyle.nonce).toBe("ssr-nonce-321");
    expect(rowsStyle.textContent).toContain("@supports selector(:nth-child(1 of *))");
  });

  test.each(["", "app-nonce"])("keeps an authored inner corner on upgrade of valid server rows (nonce %j)", async (nonce) => {
    const prefix = nonce ? "rows-with-nonce" : "rows-without-nonce";
    const group = document.createElement(`${prefix}-text-field-group`);
    group.setAttribute("data-mtrl-ssr", "");
    group.setAttribute("rows", "1,2");
    const fields = ["A", "B", "C"].map(label => {
      const field = document.createElement(`${prefix}-text-field`);
      field.setAttribute("label", label);
      return field;
    });
    const corner = "--mtrl-text-field-corner-es";
    const inner = "var(--mtrl-sys-shape-corner-extra-small, 4px)";
    fields[0]!.style.setProperty(corner, inner);
    group.append(...fields);
    document.body.appendChild(group);

    const root = group.attachShadow({ mode: "open" });
    const serverStyle = document.createElement("style");
    serverStyle.setAttribute("data-mtrl-rows", "");
    if (nonce) serverStyle.nonce = nonce;
    root.append(serverStyle, document.createElement("slot"));
    Object.defineProperty(group, "attachShadow", {
      configurable: true,
      value: () => { root.replaceChildren(); return root; },
    });

    defineTextFieldGroup({ prefix });
    await tick();
    expect(rowsCss(group)).toContain("@supports selector(:nth-child(1 of *))");
    expect(fields[0]!.style.getPropertyValue(corner)).toBe(inner);
  });

  test("adopts the server's vertical corners even when the group fits rows before upgrade", async () => {
    const innerToken = "var(--mtrl-sys-shape-corner-extra-small, 4px)";
    const group = document.createElement("latefit-text-field-group");
    group.setAttribute("data-mtrl-ssr", "");
    group.setAttribute("rows", "1,2");
    const fields = ["A", "B", "C", "D"].map((label) => {
      const field = document.createElement("latefit-text-field");
      field.setAttribute("label", label);
      return field;
    });
    const setStyle = (field: HTMLElement, names: string[]) => {
      for (const name of names) field.style.setProperty(`--mtrl-text-field-corner-${name}`, innerToken);
    };
    setStyle(fields[0]!, ["es", "ee"]);
    setStyle(fields[1]!, ["ss", "se", "es", "ee"]);
    setStyle(fields[2]!, ["ss", "se", "es", "ee"]);
    setStyle(fields[3]!, ["ss", "se"]);
    group.append(...fields);
    document.body.appendChild(group);
    fields[3]!.remove();
    defineTextFieldGroup({ prefix: "latefit" });
    await tick();
    expect(rowsCss(group)).toContain("@supports selector(:nth-child(1 of *))");
    for (const field of fields.slice(0, 3)) {
      expect(field.getAttribute("style") ?? "").toBe("");
    }
  });
});
