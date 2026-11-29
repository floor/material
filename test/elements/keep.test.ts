// test/elements/keep.test.ts
//
// The capture and restore of src/elements/keep.ts on plain shadow roots in a
// JSDOM document: what is noted, what is refused, and that nothing captured
// outlives the task. JSDOM lays nothing out, so a control is made to look
// rendered where the code asks; scripts/check-upgrade-focus.ts runs the real
// elements in real browsers.
import { describe, test, expect, beforeEach } from "bun:test";
import { JSDOM } from "jsdom";
const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/" });
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.FocusEvent = dom.window.FocusEvent;

import { capture, restore, type KeepSpec } from "../../src/elements/keep";

const keep: KeepSpec = {
  focus: (node) => (node.localName === "button" ? ((node as HTMLElement).dataset.id ?? null) : null),
  scroll: (root) => ({ list: root.querySelector(".list") }),
};

// A host with an open shadow root holding buttons with these ids.
const host = (ids: string[]): { root: ShadowRoot; button: (id: string) => HTMLButtonElement } => {
  const element = document.createElement("div");
  document.body.append(element);
  const root = element.attachShadow({ mode: "open" });
  root.innerHTML = `<div class="list">${ids.map((id) => `<button data-id="${id}">${id}</button>`).join("")}</div>`;
  // JSDOM has no layout: every button counts as rendered.
  root.querySelectorAll("button").forEach((button) => {
    (button as any).getClientRects = () => [{}];
  });
  return { root, button: (id) => root.querySelector(`[data-id="${id}"]`) as HTMLButtonElement };
};
// The build: the old tree goes, a new one with these ids comes.
const rebuild = (root: ShadowRoot, ids: string[], disabled: string[] = []): void => {
  root.innerHTML = `<div class="list">${ids.map((id) => `<button data-id="${id}"${disabled.includes(id) ? " disabled" : ""}>${id}</button>`).join("")}</div>`;
  root.querySelectorAll("button").forEach((button) => {
    (button as any).getClientRects = () => [{}];
  });
};

beforeEach(() => document.body.replaceChildren());

describe("capture", () => {
  test("nothing focused and nothing scrolled: nothing is kept", () => {
    const { root } = host(["a", "b"]);
    expect(capture(root, keep)).toBeNull();
  });

  test("a focused control with a key is noted by its key, tag and role", () => {
    const { root, button } = host(["a", "b"]);
    button("b").focus();
    const kept = capture(root, keep);
    expect(kept?.focus).toEqual({ key: "b", tag: "button", role: null });
    kept?.release();
  });

  test("a focused control with no key is not noted", () => {
    const { root, button } = host(["a", "b"]);
    button("b").removeAttribute("data-id");
    button("a"); // still keyed, not focused
    (root.querySelector("button:not([data-id])") as HTMLElement).focus();
    expect(capture(root, keep)).toBeNull();
  });

  test("a key two controls share names neither", () => {
    const { root, button } = host(["a", "b", "c"]);
    button("c").dataset.id = "b";
    (root.querySelector('[data-id="b"]') as HTMLElement).focus();
    expect(capture(root, keep)).toBeNull();
  });

  test("nothing captured outlives the task", async () => {
    const { root, button } = host(["a", "b"]);
    button("b").focus();
    const kept = capture(root, keep);
    expect(kept?.focus).not.toBeNull();
    await Promise.resolve();
    expect(kept?.focus).toBeNull();
    expect(kept?.scroll.size).toBe(0);
  });
});

describe("restore", () => {
  test("focus goes back to the control with the same key", () => {
    const { root, button } = host(["a", "b"]);
    button("b").focus();
    const kept = capture(root, keep)!;
    rebuild(root, ["a", "b"]);
    restore(root, keep, kept);
    expect(root.activeElement).toBe(button("b"));
  });

  test("by key, not by position", () => {
    const { root, button } = host(["a", "b", "c"]);
    button("a").focus();
    const kept = capture(root, keep)!;
    rebuild(root, ["b", "c", "a"]);
    restore(root, keep, kept);
    expect(root.activeElement).toBe(button("a"));
  });

  test("a key the new tree does not have, or has twice, restores nothing", () => {
    for (const next of [["a", "c"], ["a", "b", "b"]]) {
      const { root, button } = host(["a", "b"]);
      button("b").focus();
      const kept = capture(root, keep)!;
      rebuild(root, next);
      restore(root, keep, kept);
      expect(root.activeElement).toBeNull();
    }
  });

  test("a control whose role changed is another control", () => {
    const { root, button } = host(["a", "b"]);
    button("b").focus();
    const kept = capture(root, keep)!;
    rebuild(root, ["a", "b"]);
    button("b").setAttribute("role", "link");
    restore(root, keep, kept);
    expect(root.activeElement).toBeNull();
  });

  test("a control disabled for assistive technology does not take focus back", () => {
    const { root, button } = host(["a", "b"]);
    button("b").focus();
    const kept = capture(root, keep)!;
    rebuild(root, ["a", "b"]);
    button("b").setAttribute("aria-disabled", "true");
    restore(root, keep, kept);
    expect(root.activeElement).toBeNull();
  });

  test("a focusin a script made up does not drop the handoff", () => {
    const { root, button } = host(["a", "b"]);
    button("b").focus();
    const kept = capture(root, keep)!;
    rebuild(root, ["a", "b"]);
    window.dispatchEvent(new FocusEvent("focusin"));
    expect(kept.stale).toBe(false);
    restore(root, keep, kept);
    expect(root.activeElement).toBe(button("b"));
  });

  test("a focus taken in between is honoured, even one that is gone again", () => {
    const { root, button } = host(["a", "b"]);
    button("b").focus();
    const kept = capture(root, keep)!;
    rebuild(root, ["a", "b"]);
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    field.remove();
    expect(document.activeElement).toBe(document.body);
    restore(root, keep, kept);
    expect(root.activeElement).toBeNull();
  });

  test("focus held elsewhere is not taken", () => {
    const { root, button } = host(["a", "b"]);
    button("b").focus();
    const kept = capture(root, keep)!;
    rebuild(root, ["a", "b"]);
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    restore(root, keep, kept);
    expect(document.activeElement).toBe(field);
  });

  test("after the restore nothing listens for focus any more", () => {
    const { root, button } = host(["a", "b"]);
    button("b").focus();
    const kept = capture(root, keep)!;
    rebuild(root, ["a", "b"]);
    restore(root, keep, kept);
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    expect(kept.stale).toBe(false);
  });

  test("a scroller that cannot scroll that far is left alone", () => {
    const { root } = host(["a"]);
    const list = root.querySelector(".list") as HTMLElement;
    list.scrollTop = 40;
    const kept = capture(root, keep);
    // JSDOM keeps the assigned offset; the rebuilt scroller has no range.
    expect(kept?.scroll.get("list")).toEqual([40, 0]);
    rebuild(root, ["a"]);
    restore(root, keep, kept!);
    expect((root.querySelector(".list") as HTMLElement).scrollTop).toBe(0);
  });
});
