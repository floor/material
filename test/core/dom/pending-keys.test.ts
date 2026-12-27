import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.KeyboardEvent = dom.window.KeyboardEvent;

import { createPendingMenuKeys } from "../../../src/core/dom/pending-keys";

let opener: HTMLButtonElement;
beforeEach(() => {
  opener = document.createElement("button");
  document.body.append(opener);
});
afterEach(() => {
  opener.remove();
  document.body.replaceChildren();
});

const dispatch = (key: string) => {
  const event = new dom.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  opener.dispatchEvent(event);
  return event;
};

describe("createPendingMenuKeys", () => {
  test("does not swallow queued keys while the menu is not loaded, and replays them after", () => {
    let loaded = false;
    const pending = createPendingMenuKeys(opener, () => {}, { swallow: () => loaded });
    pending.start();
    let reached = 0;
    const onDocument = () => { reached++; };
    document.addEventListener("keydown", onDocument);
    const down = dispatch("ArrowDown");
    const enter = dispatch("Enter");
    document.removeEventListener("keydown", onDocument);
    expect(down.defaultPrevented).toBe(false);
    expect(enter.defaultPrevented).toBe(false);
    expect(reached).toBe(2);
    const keys = pending.take();
    expect(keys?.map((event) => event.key)).toEqual(["ArrowDown", "Enter"]);

    pending.start();
    loaded = true;
    document.addEventListener("keydown", onDocument);
    reached = 0;
    const claimed = dispatch("ArrowDown");
    document.removeEventListener("keydown", onDocument);
    expect(claimed.defaultPrevented).toBe(true);
    expect(reached).toBe(0);
    expect(pending.take()?.map((event) => event.key)).toEqual(["ArrowDown"]);
  });
});
