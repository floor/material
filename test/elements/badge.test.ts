import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { badgeElement, type BadgeElement } from "../../src/elements/badge";
import { createElementClass } from "../../src/elements/define";
import { installGlobals } from "../dom-globals";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
let restore: () => void;

beforeAll(() => {
  const w = dom.window;
  restore = installGlobals({
    window: w, document: w.document, HTMLElement: w.HTMLElement,
    Element: w.Element, Node: w.Node, Event: w.Event, CustomEvent: w.CustomEvent,
    MutationObserver: w.MutationObserver, getComputedStyle: w.getComputedStyle.bind(w),
  });
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  w.customElements.define("test-badge", createElementClass(badgeElement.spec));
});

afterEach(async () => {
  dom.window.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  restore();
  dom.window.close();
});

test("changing and removing max reformats the light-DOM label without replacing the badge", () => {
  const host = document.createElement("test-badge") as BadgeElement;
  host.setAttribute("max", "99");
  host.textContent = "150";
  document.body.append(host);
  const badge = host.shadowRoot!.querySelector(".mtrl-badge")!;
  expect(badge).not.toBeNull();
  const check = (label: string, overflowing: boolean) => {
    expect(host.shadowRoot!.querySelector(".mtrl-badge") === badge).toBe(true);
    expect(badge.textContent).toBe(label);
    expect(badge.classList.contains("mtrl-badge--overflow")).toBe(overflowing);
  };

  check("99+", true);
  host.setAttribute("max", "999");
  check("150", false);
  host.removeAttribute("max");
  check("150", false);
  host.setAttribute("max", "0");
  check("0+", true);
  host.setAttribute("max", "invalid");
  check("150", false);
});

test("max changes on a hidden badge keep its live visibility and clear an explicit cap", () => {
  const host = document.createElement("test-badge") as BadgeElement;
  host.setAttribute("label", "1250");
  host.setAttribute("max", "99");
  document.body.append(host);
  const badge = host.shadowRoot!.querySelector(".mtrl-badge")!;
  expect(badge.textContent).toBe("99+");
  host.visible = false;
  expect(host.visible).toBe(false);

  host.setAttribute("max", "999");
  expect(host.shadowRoot!.querySelector(".mtrl-badge") === badge).toBe(true);
  expect(badge.textContent).toBe("999+");
  expect(host.visible).toBe(false);

  host.removeAttribute("max");
  expect(host.shadowRoot!.querySelector(".mtrl-badge") === badge).toBe(true);
  expect(badge.textContent).toBe("1250");
  expect(badge.classList.contains("mtrl-badge--overflow")).toBe(false);
  expect(host.visible).toBe(false);
});
