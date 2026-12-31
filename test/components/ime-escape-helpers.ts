// Shared JSDOM helpers for the IME Escape tests in dialog and sheets.
import { JSDOM } from "jsdom";
import { installGlobals } from "../dom-globals";

export const flush = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

export async function withDom(run: (w: JSDOM["window"]) => Promise<void>): Promise<void> {
  const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
  const w = dom.window;
  const restore = installGlobals({
    window: w, document: w.document, customElements: w.customElements,
    HTMLElement: w.HTMLElement, HTMLInputElement: w.HTMLInputElement, HTMLButtonElement: w.HTMLButtonElement,
    HTMLDialogElement: w.HTMLDialogElement,
    Element: w.Element, Node: w.Node, Event: w.Event, KeyboardEvent: w.KeyboardEvent,
    MouseEvent: w.MouseEvent, FocusEvent: w.FocusEvent, CompositionEvent: w.CompositionEvent,
    InputEvent: w.InputEvent, CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w), cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  const dialogProto = w.HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dialogProto.showModal = function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
  dialogProto.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    setTimeout(() => this.dispatchEvent(new w.Event("close")), 0);
  };
  try {
    await run(w);
  } finally {
    w.document.body.replaceChildren();
    await flush(10);
    restore();
    w.close();
  }
}

export function keyEvent(w: JSDOM["window"], key: string, keyCode: number, isComposing: boolean): KeyboardEvent {
  const event = new w.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  Object.defineProperty(event, "keyCode", { get: () => keyCode });
  Object.defineProperty(event, "which", { get: () => keyCode });
  Object.defineProperty(event, "isComposing", { get: () => isComposing });
  return event;
}

export function startComposition(w: JSDOM["window"], input: HTMLInputElement): void {
  input.dispatchEvent(new w.CompositionEvent("compositionstart", { bubbles: true, data: "" }));
  input.dispatchEvent(new w.CompositionEvent("compositionupdate", { bubbles: true, data: "にほん" }));
  input.value = "にほん";
  input.dispatchEvent(new w.InputEvent("input", { bubbles: true, data: "にほん", inputType: "insertCompositionText", isComposing: true }));
}

export function endComposition(w: JSDOM["window"], input: HTMLInputElement): void {
  input.dispatchEvent(new w.CompositionEvent("compositionend", { bubbles: true, data: "にほん" }));
}
