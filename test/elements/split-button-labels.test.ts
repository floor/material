import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";
import { defineSplitButton } from "../../src/elements/split-button";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

let restoreDOM: () => void;
beforeAll(() => {
  const { window } = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
  restoreDOM = installGlobals({
    window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element,
    Node: window.Node, Event: window.Event, CustomEvent: window.CustomEvent,
    MutationObserver: window.MutationObserver, customElements: window.customElements,
    getComputedStyle: window.getComputedStyle.bind(window),
  }, () => window.close());
  registerStyles({ ripple: "", progress: "", button: "", menu: "", "split-button": "" });
  defineSplitButton();
});

afterEach(async () => {
  clearGlobalDefaults();
  document.body.replaceChildren();
  await Promise.resolve();
});
afterAll(() => restoreDOM());

for (const attr of ["trailing-label", "group-label"]) {
  test(`changing and removing ${attr} preserves both buttons and focus`, () => {
    const host = document.createElement("m-split-button");
    host.setAttribute("label", "Save");
    host.setAttribute("trailing-label", "More save options");
    host.setAttribute("group-label", "Save actions");
    document.body.append(host);

    const root = host.shadowRoot!;
    const [leading, trailing] = root.querySelectorAll("button");
    const group = root.querySelector('[role="group"]')!;
    trailing.focus();
    const checkLabels = (trailingLabel: string, groupLabel: string | null) => {
      const buttons = root.querySelectorAll("button");
      expect(buttons[0] === leading).toBe(true);
      expect(buttons[1] === trailing).toBe(true);
      expect(root.activeElement).toBe(trailing);
      expect(trailing.getAttribute("aria-label")).toBe(trailingLabel);
      expect(group.getAttribute("aria-label")).toBe(groupLabel);
    };

    checkLabels("More save options", "Save actions");
    host.setAttribute(attr, "Options");
    checkLabels(attr === "trailing-label" ? "Options" : "More save options", attr === "group-label" ? "Options" : "Save actions");
    host.removeAttribute(attr);
    checkLabels(attr === "trailing-label" ? "More options" : "More save options", attr === "group-label" ? null : "Save actions");
  });
}

test("live empty trailing-label matches initial creation", () => {
  const created = document.createElement("m-split-button");
  created.setAttribute("label", "Save");
  created.setAttribute("trailing-label", "");
  document.body.append(created);
  const createdTrailing = created.shadowRoot!.querySelectorAll("button")[1]!;
  expect(createdTrailing.hasAttribute("aria-label")).toBe(false);
  expect(createdTrailing.getAttribute("aria-label")).toBeNull();

  const host = document.createElement("m-split-button");
  host.setAttribute("label", "Save");
  host.setAttribute("trailing-label", "More save options");
  document.body.append(host);
  const trailing = host.shadowRoot!.querySelectorAll("button")[1]!;
  expect(trailing.getAttribute("aria-label")).toBe("More save options");

  host.setAttribute("trailing-label", "");
  expect(trailing.hasAttribute("aria-label")).toBe(false);
  expect(trailing.getAttribute("aria-label")).toBe(createdTrailing.getAttribute("aria-label"));
});

test("removing trailing-label restores a configured default, otherwise the built-in one", () => {
  const setDefaults = setComponentDefaults as (name: string, config: Record<string, unknown>) => void;
  setDefaults("split-button", { trailingLabel: "More actions" });
  try {
    const host = document.createElement("m-split-button");
    host.setAttribute("label", "Save");
    host.setAttribute("trailing-label", "Options");
    document.body.append(host);
    const trailing = host.shadowRoot!.querySelectorAll("button")[1]!;
    expect(trailing.getAttribute("aria-label")).toBe("Options");
    host.removeAttribute("trailing-label");
    expect(trailing.getAttribute("aria-label")).toBe("More actions");
  } finally {
    clearGlobalDefaults();
  }

  const builtIn = document.createElement("m-split-button");
  builtIn.setAttribute("label", "Save");
  builtIn.setAttribute("trailing-label", "Options");
  document.body.append(builtIn);
  const trailing = builtIn.shadowRoot!.querySelectorAll("button")[1]!;
  builtIn.removeAttribute("trailing-label");
  expect(trailing.getAttribute("aria-label")).toBe("More options");
});

test("removing group-label restores a configured default, otherwise removes the attribute", () => {
  const setDefaults = setComponentDefaults as (name: string, config: Record<string, unknown>) => void;
  setDefaults("split-button", { groupLabel: "Split actions" });
  try {
    const host = document.createElement("m-split-button");
    host.setAttribute("label", "Save");
    host.setAttribute("group-label", "Save actions");
    document.body.append(host);
    const group = host.shadowRoot!.querySelector('[role="group"]')!;
    expect(group.getAttribute("aria-label")).toBe("Save actions");
    host.removeAttribute("group-label");
    expect(group.getAttribute("aria-label")).toBe("Split actions");
  } finally {
    clearGlobalDefaults();
  }

  const plain = document.createElement("m-split-button");
  plain.setAttribute("label", "Save");
  plain.setAttribute("group-label", "Save actions");
  document.body.append(plain);
  const group = plain.shadowRoot!.querySelector('[role="group"]')!;
  plain.removeAttribute("group-label");
  expect(group.hasAttribute("aria-label")).toBe(false);
  expect(group.getAttribute("aria-label")).toBeNull();
});
