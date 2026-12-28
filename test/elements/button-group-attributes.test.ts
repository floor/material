import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";
import { defineButtonGroup, type ButtonGroupElement } from "../../src/elements/button-group";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
let restore: (() => void) | undefined;
const setDefaults = setComponentDefaults as (name: string, config: Record<string, unknown>) => void;

beforeAll(() => {
  const w = dom.window;
  restore = installGlobals({
    window: w,
    document: w.document,
    customElements: w.customElements,
    HTMLElement: w.HTMLElement,
    Element: w.Element,
    Node: w.Node,
    Event: w.Event,
    CustomEvent: w.CustomEvent,
    MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  registerStyles({ ripple: "", progress: "", button: "", "icon-button": "", "button-group": "" });
  defineButtonGroup();
});

afterEach(async () => {
  clearGlobalDefaults();
  document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  restore?.();
  dom.window.close();
});

const mount = (attributes: Record<string, string> = {}): ButtonGroupElement => {
  const host = document.createElement("m-button-group") as ButtonGroupElement;
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  host.innerHTML = '<m-button-group-item value="a">A</m-button-group-item><m-button-group-item value="b">B</m-button-group-item>';
  document.body.append(host);
  return host;
};
const rootOf = (host: ButtonGroupElement): HTMLElement => host.shadowRoot!.querySelector<HTMLElement>(".mtrl-button-group")!;
const childButtons = (host: ButtonGroupElement): HTMLElement[] =>
  [...host.shadowRoot!.querySelectorAll<HTMLElement>(".mtrl-button")];

test("normalizes empty and invalid variant and density attributes on initial <m-button-group> markup", () => {
  for (const bad of ["", "bogus"]) {
    const host = mount({ variant: bad });
    const root = rootOf(host);
    expect(root.getAttribute("data-variant")).toBe("outlined");
    expect(root.classList.contains("mtrl-button-group--outlined")).toBe(true);
    expect(root.classList.contains(`mtrl-button-group--${bad}`)).toBe(false);
    expect(host.component?.getVariant()).toBe("outlined");
    for (const button of childButtons(host)) {
      expect(button.classList.contains("mtrl-button--outlined")).toBe(true);
      expect(button.classList.contains(`mtrl-button--${bad}`)).toBe(false);
    }
    host.remove();
  }
  for (const bad of ["", "tiny"]) {
    const host = mount({ density: bad });
    const root = rootOf(host);
    expect(root.getAttribute("data-density")).toBe("default");
    expect(root.classList.contains(`mtrl-button-group--density-${bad}`)).toBe(false);
    expect(root.style.getPropertyValue("--mtrl-density")).toBe("");
    expect(host.component?.getDensity()).toBe("default");
    host.remove();
  }
});

test("normalizes empty and invalid variant and density attributes updated on <m-button-group>", () => {
  const host = mount({ variant: "filled", density: "compact" });
  const root = rootOf(host);
  for (const bad of ["", "bogus"]) {
    host.setAttribute("variant", bad);
    expect(root.getAttribute("data-variant")).toBe("outlined");
    expect(root.classList.contains("mtrl-button-group--outlined")).toBe(true);
    expect(root.classList.contains(`mtrl-button-group--${bad}`)).toBe(false);
    for (const button of childButtons(host)) {
      expect(button.classList.contains("mtrl-button--outlined")).toBe(true);
      expect(button.classList.contains(`mtrl-button--${bad}`)).toBe(false);
    }
  }
  for (const bad of ["", "tiny"]) {
    host.setAttribute("density", bad);
    expect(root.getAttribute("data-density")).toBe("default");
    expect(root.classList.contains(`mtrl-button-group--density-${bad}`)).toBe(false);
    expect(root.style.getPropertyValue("--mtrl-density")).toBe("");
  }
  host.setAttribute("variant", "filled");
  host.removeAttribute("variant");
  expect(root.getAttribute("data-variant")).toBe("outlined");
  host.setAttribute("density", "compact");
  host.removeAttribute("density");
  expect(root.getAttribute("data-density")).toBe("default");
  host.remove();
});

test("fallback respects valid global defaults on <m-button-group> markup and restores them", () => {
  setDefaults("button-group", { variant: "tonal", density: "compact" });
  try {
    for (const attributes of [
      { variant: "bogus", density: "tiny" },
      { variant: "", density: "" },
      {},
    ]) {
      const host = mount(attributes);
      const root = rootOf(host);
      expect(root.getAttribute("data-variant")).toBe("tonal");
      expect(root.classList.contains("mtrl-button-group--tonal")).toBe(true);
      expect(root.getAttribute("data-density")).toBe("compact");
      expect(root.classList.contains("mtrl-button-group--density-compact")).toBe(true);
      expect(root.style.getPropertyValue("--mtrl-density")).toBe("-2");
      for (const button of childButtons(host)) expect(button.classList.contains("mtrl-button--tonal")).toBe(true);
      host.remove();
    }
    const host = mount({ variant: "filled", density: "comfortable" });
    const root = rootOf(host);
    expect(root.getAttribute("data-variant")).toBe("filled");
    expect(root.getAttribute("data-density")).toBe("comfortable");
    host.setAttribute("variant", "");
    host.setAttribute("density", "tiny");
    expect(root.getAttribute("data-variant")).toBe("tonal");
    expect(root.getAttribute("data-density")).toBe("compact");
    for (const button of childButtons(host)) expect(button.classList.contains("mtrl-button--tonal")).toBe(true);
    host.remove();
  } finally {
    clearGlobalDefaults();
  }
});
