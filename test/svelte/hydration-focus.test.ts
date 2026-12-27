import { afterAll, afterEach, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { cardElement } from "../../src/elements/card";
import { defineElement } from "../../src/elements/define";
import { registerStyles } from "../../src/elements/styles";
import { adapter } from "../../src/svelte/runtime";
import { installGlobals } from "../dom-globals";

const dom = new JSDOM("", { url: "http://localhost/", pretendToBeVisual: true });
const w = dom.window;
// jsdom provides ElementInternals but lacks these form methods.
Object.defineProperty(w.HTMLElement.prototype, "attachInternals", {
  value: () => ({ setFormValue() {}, setValidity() {}, validity: { valid: true } }),
});
let restore: () => void;

function setup(markup: string): Document {
  restore = installGlobals({
    window: w, document: w.document, HTMLElement: w.HTMLElement, Element: w.Element,
    Node: w.Node, Event: w.Event, MouseEvent: w.MouseEvent, KeyboardEvent: w.KeyboardEvent,
    FocusEvent: w.FocusEvent, CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
    customElements: w.customElements, getComputedStyle: w.getComputedStyle.bind(w),
  });
  w.document.body.innerHTML = markup;
  registerStyles({ ripple: "", card: "" });
  return w.document;
}

afterEach(async () => {
  dom.window.document.body.replaceChildren();
  await Promise.resolve();
  restore();
});

afterAll(() => w.close());

const binding = { props: {}, live: {}, set: {} };
// Build the real element classes against this suite's DOM realm.
const defineCard = defineElement(cardElement.spec).define;
const cardAdapter = () => adapter(cardElement.spec, defineCard);

test.each([true, false])("uses later focus and restores it only if its container moved (%p)", (moved) => {
  const doc = setup('<m-card><button>One</button></m-card><m-card><button>Two</button></m-card>');
  defineCard();
  const [a, b] = doc.querySelectorAll("m-card");
  const one = a.querySelector("button")!;
  const two = b.querySelector("button")!;
  one.focus();
  const first = cardAdapter();
  const second = cardAdapter();
  doc.body.append(a);
  two.focus();
  if (moved) doc.body.append(b);
  else two.blur();
  expect(doc.activeElement === doc.body).toBe(true);
  first.action(a, binding);
  second.action(b, binding);
  expect(doc.activeElement === (moved ? two : doc.body)).toBe(true);
});

test.each([true, false])("restores a moved control only if it stayed enabled (disabled=%p)", (disabled) => {
  const doc = setup('<m-card><button>Go</button></m-card>');
  defineCard();
  const host = doc.querySelector("m-card")!;
  const button = host.querySelector("button")!;
  button.focus();
  const runtime = cardAdapter();
  if (disabled) button.setAttribute("aria-disabled", "true");
  doc.body.append(host);
  expect(doc.activeElement === doc.body).toBe(true);
  runtime.action(host, binding);
  expect(doc.activeElement === (disabled ? doc.body : button)).toBe(true);
});

test.each([true, false])("restores a moved control only if its dialog stayed open (closed=%p)", (closed) => {
  const doc = setup('<m-card><dialog open><button>OK</button></dialog></m-card>');
  defineCard();
  const host = doc.querySelector("m-card")!;
  const dialog = host.querySelector("dialog")!;
  const button = dialog.querySelector("button")!;
  button.focus();
  const runtime = cardAdapter();
  if (closed) dialog.removeAttribute("open");
  doc.body.append(host);
  expect(doc.activeElement === doc.body).toBe(true);
  runtime.action(host, binding);
  expect(doc.activeElement === (closed ? doc.body : button)).toBe(true);
});

test("keeps the original snapshot through an adapter created while focus is on body", () => {
  const doc = setup('<m-card><button>Go</button></m-card><m-card></m-card>');
  defineCard();
  const [host, unused] = doc.querySelectorAll("m-card");
  const button = host.querySelector("button")!;
  button.focus();
  const runtime = cardAdapter();
  doc.body.append(host);
  expect(doc.activeElement === doc.body).toBe(true);
  cardAdapter().action(unused, binding);
  runtime.action(host, binding);
  expect(doc.activeElement === button).toBe(true);
});

test("clears the snapshot when the hydration turn ends", async () => {
  const doc = setup('<m-card><button>Go</button></m-card>');
  defineCard();
  const host = doc.querySelector("m-card")!;
  host.querySelector("button")!.focus();
  const runtime = cardAdapter();
  doc.body.append(host);
  await Promise.resolve();
  runtime.action(host, binding);
  expect(doc.activeElement === doc.body).toBe(true);
});
