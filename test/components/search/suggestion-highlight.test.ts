// test/components/search/suggestion-highlight.test.ts
import { describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createSearch from "../../../src/components/search";
import { defineSearch, type SearchElement } from "../../../src/elements/search";
import { registerStyles } from "../../../src/elements/styles";
import { installGlobals } from "../../dom-globals";

const flush = () => new Promise((resolve) => setTimeout(resolve, 10));

const boldTexts = (root: ParentNode): (string | null)[] =>
  Array.from(root.querySelectorAll(".mtrl-search__suggestion-item")).map(
    (item) => item.querySelector(".mtrl-search__suggestion-text strong")?.textContent ?? null,
  );

const labelTexts = (root: ParentNode): string[] =>
  Array.from(root.querySelectorAll(".mtrl-search__suggestion-item")).map(
    (item) => item.querySelector(".mtrl-search__suggestion-text")?.textContent ?? "",
  );

async function withDom(run: (w: JSDOM["window"]) => Promise<void>): Promise<void> {
  const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
  const w = dom.window;
  const restore = installGlobals({
    window: w, document: w.document, customElements: w.customElements,
    HTMLElement: w.HTMLElement, Element: w.Element, Node: w.Node, Event: w.Event,
    KeyboardEvent: w.KeyboardEvent, CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w), cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  registerStyles({ search: "", ripple: "" });
  try {
    await run(w);
  } finally {
    w.document.body.replaceChildren();
    await flush();
    restore();
    w.close();
  }
}

describe("search suggestion highlight updates in place", () => {
  test("factory: typing with unchanged suggestions updates bold match and preserves highlightedIndex, aria-activedescendant, and supportingText", () =>
    withDom(async (w) => {
      const search = createSearch({
        value: "Lis",
        suggestions: [
          { text: "Lisbon", value: "lisbon", supportingText: "Portugal" },
          { text: "Lisboa", value: "lisboa" },
          { text: "Lyon", value: "lyon" },
        ],
      });
      w.document.body.append(search.element);
      await flush();

      search.expand();
      const input = search.element.querySelector("input") as HTMLInputElement;
      expect(boldTexts(search.element)).toEqual(["Lis", "Lis", null]);

      // Move keyboard highlight to the second row ("Lisboa")
      input.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
      input.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
      const activeBefore = input.getAttribute("aria-activedescendant");
      expect(activeBefore).toBeTruthy();
      const row1Before = search.element.querySelectorAll(".mtrl-search__suggestion-item")[1];
      expect(row1Before.getAttribute("aria-selected")).toBe("true");

      // Type "Lisbon" with unchanged suggestions list
      input.value = "Lisbon";
      input.dispatchEvent(new w.Event("input", { bubbles: true }));

      expect(boldTexts(search.element)).toEqual(["Lisbon", null, null]);
      expect(labelTexts(search.element)).toEqual(["LisbonPortugal", "Lisboa", "Lyon"]);
      expect(search.element.querySelector(".mtrl-search__suggestion-supporting")?.textContent).toBe("Portugal");

      // Highlighted row and aria-activedescendant must survive (no redraw)
      expect(input.getAttribute("aria-activedescendant")).toBe(activeBefore);
      const row1After = search.element.querySelectorAll(".mtrl-search__suggestion-item")[1];
      expect(row1After).toBe(row1Before);
      expect(row1After.getAttribute("aria-selected")).toBe("true");

      // Different case preserves suggestion casing
      input.value = "lIsBo";
      input.dispatchEvent(new w.Event("input", { bubbles: true }));
      expect(boldTexts(search.element)).toEqual(["Lisbo", "Lisbo", null]);

      // No match clears bold text
      input.value = "xyz";
      input.dispatchEvent(new w.Event("input", { bubbles: true }));
      expect(boldTexts(search.element)).toEqual([null, null, null]);

      // Programmatic setValue (triggerEvent = false) updates highlight
      search.setValue("lyo", false);
      expect(boldTexts(search.element)).toEqual([null, null, "Lyo"]);

      // Query cleared removes all bold matches
      search.clear(false);
      expect(boldTexts(search.element)).toEqual([null, null, null]);

      // IME composition updates highlight during compositionupdate and compositionend
      input.dispatchEvent(new w.Event("compositionstart", { bubbles: true }));
      input.value = "lisb";
      input.dispatchEvent(new w.Event("compositionupdate", { bubbles: true }));
      expect(boldTexts(search.element)).toEqual(["Lisb", "Lisb", null]);
      input.value = "lisbon";
      input.dispatchEvent(new w.Event("compositionend", { bubbles: true }));
      expect(boldTexts(search.element)).toEqual(["Lisbon", null, null]);

      search.destroy();
    }));

  test("element (<m-search>): typing with unchanged suggestions updates bold match and preserves highlighted row, case, clear, no match, programmatic value, and IME", () =>
    withDom(async (w) => {
      defineSearch();
      const el = w.document.createElement("m-search") as SearchElement;
      el.setAttribute("value", "Lis");
      for (const [value, text] of [["lisbon", "Lisbon"], ["lisboa", "Lisboa"], ["lyon", "Lyon"]]) {
        const item = w.document.createElement("m-search-suggestion");
        item.setAttribute("value", value);
        item.textContent = text;
        el.append(item);
      }
      w.document.body.append(el);
      await flush();

      el.show();
      const root = el.shadowRoot!;
      const input = root.querySelector("input") as HTMLInputElement;
      expect(boldTexts(root)).toEqual(["Lis", "Lis", null]);

      // Highlight first row with ArrowDown
      input.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
      const activeBefore = input.getAttribute("aria-activedescendant");
      expect(activeBefore).toBeTruthy();

      // Typing "lisbon" without changing <m-search-suggestion> children
      input.value = "lisbon";
      input.dispatchEvent(new w.Event("input", { bubbles: true }));
      expect(boldTexts(root)).toEqual(["Lisbon", null, null]);
      expect(input.getAttribute("aria-activedescendant")).toBe(activeBefore);

      // Different case
      input.value = "LISB";
      input.dispatchEvent(new w.Event("input", { bubbles: true }));
      expect(boldTexts(root)).toEqual(["Lisb", "Lisb", null]);

      // No match
      input.value = "zzz";
      input.dispatchEvent(new w.Event("input", { bubbles: true }));
      expect(boldTexts(root)).toEqual([null, null, null]);

      // Value set by code
      el.value = "lyon";
      expect(boldTexts(root)).toEqual([null, null, "Lyon"]);

      // Query cleared
      el.value = "";
      expect(boldTexts(root)).toEqual([null, null, null]);

      // IME commit
      input.dispatchEvent(new w.Event("compositionstart", { bubbles: true }));
      input.value = "lis";
      input.dispatchEvent(new w.Event("compositionupdate", { bubbles: true }));
      expect(boldTexts(root)).toEqual(["Lis", "Lis", null]);
      input.value = "lisboa";
      input.dispatchEvent(new w.Event("compositionend", { bubbles: true }));
      expect(boldTexts(root)).toEqual([null, "Lisboa", null]);
    }));
});
