// test/ssr/app-bar-scroll-target.fixture.ts
// Run in its own process by app-bar-scroll-target.test.ts: the server scope
// installs a DOM on the globals while it runs.
import { expect, test } from "bun:test";
import { withServerScope } from "../../src/ssr/server-dom";
import { createAppBar } from "../../src/components/top-app-bar";

const SCROLLED = "mtrl-top-app-bar--scrolled";

test("importing the app bar installs no DOM", () => {
  expect(typeof document).toBe("undefined");
  expect(typeof window).toBe("undefined");
});

test("on the server a bar takes a scroll target, reads no scroll position, and leaves no listener", () => {
  withServerScope(({ document, resources }) => {
    const list = document.createElement("div");
    list.id = "list";
    document.body.append(list);
    const before = resources.snapshot().listeners;

    // The element, a selector that matches, and one whose element is not rendered yet.
    for (const scrollTarget of [list, "#list", "#later"]) {
      const bar = createAppBar({ title: "Inbox", type: "medium", scrollTarget });
      expect(bar.element.classList.contains(SCROLLED)).toBe(false);
      expect(resources.snapshot().listeners).toBe(before + 1);
      bar.destroy();
      expect(resources.snapshot().listeners).toBe(before);
    }

    // The window, as before the option.
    const bar = createAppBar({ title: "Inbox" });
    expect(resources.snapshot().listeners).toBe(before + 1);
    bar.destroy();
    expect(resources.snapshot().listeners).toBe(before);
  });
});
