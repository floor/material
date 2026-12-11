import { describe, expect, test, beforeEach } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const g = globalThis as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.HTMLInputElement = dom.window.HTMLInputElement;
g.HTMLButtonElement = dom.window.HTMLButtonElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.CustomEvent = dom.window.CustomEvent;
g.MutationObserver = dom.window.MutationObserver;
g.getComputedStyle = dom.window.getComputedStyle;
if (typeof g.navigator === "undefined") g.navigator = dom.window.navigator;
if (typeof g.requestAnimationFrame === "undefined") {
  g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0);
  g.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const { createSwitch } = await import("../../src/components/switch");
const { createDialog } = await import("../../src/components/dialog");
const { createList, withSingleSelectListbox } = await import("../../src/components/list");

describe("aria-describedby preservation (#1512)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  test("switch preserves application aria-describedby ids across setSupportingText and removeSupportingText", () => {
    const sw = createSwitch({ label: "Alerts" });
    const input = sw.input;
    input.setAttribute("aria-describedby", "app-help-1 app-help-2");

    sw.setSupportingText("Sent daily");
    const helperId = sw.supportingTextElement?.id;
    expect(helperId).toBeTruthy();
    expect(input.getAttribute("aria-describedby")).toBe(`app-help-1 app-help-2 ${helperId}`);

    sw.removeSupportingText();
    expect(input.getAttribute("aria-describedby")).toBe("app-help-1 app-help-2");

    sw.destroy();
  });

  test("dialog preserves application aria-describedby ids across setContent describe and undescribe", () => {
    const dialog = createDialog({ title: "Confirm", content: "Delete this item?" });
    const contentId = dialog.getContentElement().id;
    expect(dialog.element.getAttribute("aria-describedby")).toBe(contentId);

    dialog.element.setAttribute("aria-describedby", `app-note ${contentId}`);
    dialog.setContent("Updated body");
    expect(dialog.element.getAttribute("aria-describedby")).toBe(`app-note ${contentId}`);

    dialog.setContent("");
    expect(dialog.element.getAttribute("aria-describedby")).toBe("app-note");

    dialog.setContent("Restored body");
    expect(dialog.element.getAttribute("aria-describedby")).toBe(`app-note ${contentId}`);

    dialog.destroy();
  });

  test("list preserves application aria-describedby ids on rendered rows in listbox mode", () => {
    const list = withSingleSelectListbox(createList({
      trackSelection: true,
      ariaLabel: "Choices",
      items: [{ id: "a", headline: "Alpha", supportingText: "Details" }],
      renderItem: (item) => {
        const row = document.createElement("div");
        row.setAttribute("aria-describedby", "app-row-help");
        const headline = document.createElement("span");
        headline.className = "mtrl-list__headline";
        headline.id = "mtrl-list-0-headline";
        headline.textContent = item.headline ?? "";
        const supporting = document.createElement("span");
        supporting.className = "mtrl-list__supporting";
        supporting.id = "mtrl-list-0-supporting";
        supporting.textContent = item.supportingText ?? "";
        row.append(headline, supporting);
        return row;
      },
    }));

    const option = list.element.querySelector<HTMLElement>('[role="option"]')!;
    expect(option.getAttribute("aria-describedby")).toBe("app-row-help mtrl-list-0-supporting");

    list.destroy();
  });
});
