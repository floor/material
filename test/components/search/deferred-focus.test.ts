// test/components/search/deferred-focus.test.ts

import { installGlobals } from "../../dom-globals";
import { expect, test } from "bun:test";
import createSearch from "../../../src/components/search";
import { callbacksFixture, wait } from "../callbacks.fixture";

const mount = callbacksFixture();

for (const viewMode of ["docked", "fullscreen"] as const) {
  for (const opening of ["input", "closed root", "leading icon", "initial view"] as const) {
    test(`${viewMode}: deferred focus after opening via ${opening}`, async () => {
      const frames: FrameRequestCallback[] = [];
      const restoreDOM = installGlobals({
        requestAnimationFrame: (callback: FrameRequestCallback) => frames.push(callback),
      });
      try {
        const search = mount(createSearch({ viewMode, initialState: opening === "initial view" ? "view" : "bar" }));
        const root = opening === "closed root"
          ? document.body.appendChild(document.createElement("div")).attachShadow({ mode: "closed" })
          : document;
        if (root !== document) root.append(search.element);
        const fromInput = opening === "input" || opening === "closed root";
        const input = search.element.querySelector<HTMLInputElement>("input")!;
        const back = search.element.querySelector<HTMLButtonElement>(".mtrl-search__leading-icon")!;
        const surface = search.element.querySelector("dialog")!;
        // JSDOM lacks native top-layer focus. Model the browser focusing
        // the first control synchronously, before openSurface returns.
        const show = () => back.focus();
        if (viewMode === "fullscreen") surface.showModal = show;
        else {
          const matches = surface.matches.bind(surface);
          surface.matches = selector => selector !== ":popover-open" && matches(selector);
          surface.showPopover = show;
        }
        await wait();
        if (fromInput) input.focus();
        if (opening === "leading icon") back.click();
        expect(search.isExpanded()).toBe(true);
        expect(back.getAttribute("aria-label")).toBe("Go back");
        expect(frames).toHaveLength(1);
        if (fromInput) {
          expect(root.activeElement).toBe(input);
          back.focus();
        }
        expect(root.activeElement).toBe(back);
        frames[0]!(0);
        expect(root.activeElement === (fromInput ? back : input)).toBe(true);
      } finally {
        restoreDOM();
      }
    });
  }
}

for (const collapseOnBlur of [true, false]) {
  for (const opening of ["input", "outside"] as const) {
    test(`docked: ${opening} to outside before the frame, collapseOnBlur=${collapseOnBlur}`, async () => {
      const search = mount(createSearch({ collapseOnBlur, collapseDelay: 0 }));
      const root = document.body.appendChild(document.createElement("div")).attachShadow({ mode: "open" });
      root.append(search.element);
      const buttons = document.body.appendChild(document.createElement("div")).attachShadow({ mode: "open" });
      const opener = buttons.appendChild(document.createElement("button"));
      const other = buttons.appendChild(document.createElement("button"));
      await wait(0);
      const frames: FrameRequestCallback[] = [];
      const restoreDOM = installGlobals({
        requestAnimationFrame: (callback: FrameRequestCallback) => frames.push(callback),
      });
      try {
        if (opening === "input") search.element.querySelector("input")!.focus();
        else {
          opener.focus();
          search.expand();
        }
        expect(frames).toHaveLength(1);
        other.focus();
        expect(buttons.activeElement).toBe(other);
        frames[0]!(0);
        expect(buttons.activeElement === other).toBe(true);
        await wait(0);
        expect(search.isExpanded()).toBe(opening === "outside" || !collapseOnBlur);
        expect(buttons.activeElement === other).toBe(true);
      } finally {
        restoreDOM();
      }
    });
  }
}

for (const move of ["unchanged opener", "body", "second modal"] as const) {
  test(`opening focus with ${move}`, async () => {
    const search = mount(createSearch({ viewMode: move === "second modal" ? "fullscreen" : "docked" }));
    const opener = document.body.appendChild(document.createElement("button"));
    const input = search.element.querySelector("input")!;
    const frames: FrameRequestCallback[] = [];
    const restoreDOM = installGlobals({
      requestAnimationFrame: (callback: FrameRequestCallback) => frames.push(callback),
    });
    try {
      await wait(0);
      opener.focus();
      search.expand();
      expect(frames).toHaveLength(1);
      if (move === "body") opener.blur();
      if (move === "second modal") {
        const modal = document.body.appendChild(document.createElement("dialog"));
        const button = modal.appendChild(document.createElement("button"));
        modal.showModal = () => { modal.open = true; button.focus(); };
        modal.showModal();
        expect(document.activeElement).toBe(button);
        frames[0]!(0);
        expect(document.activeElement === button).toBe(true);
      } else {
        expect(document.activeElement).toBe(move === "body" ? document.body : opener);
        frames[0]!(0);
        expect(document.activeElement).toBe(input);
      }
    } finally {
      restoreDOM();
    }
  });
}

test("dismissing a view before its opening frame leaves it closed", async () => {
  const search = mount(createSearch({ collapseOnBlur: false }));
  await wait(); // Install the input's focus handler.

  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  const restoreDOM = installGlobals({
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    },
    cancelAnimationFrame: (frame: number) => { frames.delete(frame); },
  });
  try {
    search.expand();
    expect(frames.size).toBe(1);
    search.collapse();
    expect(search.isExpanded()).toBe(false);
    expect(frames.size).toBe(0);
    for (const callback of frames.values()) callback(0);
    expect(search.isExpanded()).toBe(false);
  } finally {
    restoreDOM();
  }
});

test("destroy cancels a search view's pending focus frame", () => {
  const search = mount(createSearch());
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  const restoreDOM = installGlobals({
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    },
    cancelAnimationFrame: (frame: number) => { frames.delete(frame); },
  });
  try {
    search.expand();
    expect(frames.size).toBe(1);
    search.destroy();
    expect(frames.size).toBe(0);
  } finally {
    restoreDOM();
  }
});
