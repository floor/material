// test/components/search/deferred-focus.test.ts

import { installGlobals } from "../../dom-globals";
import { expect, test } from "bun:test";
import createSearch from "../../../src/components/search";
import { callbacksFixture, wait } from "../callbacks.fixture";

const mount = callbacksFixture();

test("docked: closing the launching dialog restores its opener before the search takes focus", async () => {
  const search = mount(createSearch({ viewMode: "docked" }));
  const opener = document.body.appendChild(document.createElement("button"));
  const dialog = document.body.appendChild(document.createElement("dialog"));
  const launch = dialog.appendChild(document.createElement("button"));
  await wait();
  const frames: FrameRequestCallback[] = [];
  const restoreDOM = installGlobals({
    requestAnimationFrame: (callback: FrameRequestCallback) => frames.push(callback),
  });
  try {
    opener.focus();
    dialog.open = true;
    launch.focus();
    // Model native focus restoration on close, which JSDOM lacks.
    dialog.close = () => {
      dialog.open = false;
      opener.focus();
    };
    launch.onclick = () => {
      search.expand();
      dialog.close();
    };
    launch.click();
    expect(search.isExpanded()).toBe(true);
    expect(document.activeElement).toBe(opener);
    expect(frames).toHaveLength(1);
    frames[0]!(0);
    expect(document.activeElement).toBe(search.element.querySelector("input"));
  } finally {
    restoreDOM();
  }
});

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
