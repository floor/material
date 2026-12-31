import { describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const g = globalThis as Record<string, unknown>;
for (const key of [
  "window", "document", "navigator", "HTMLElement", "HTMLInputElement",
  "HTMLTextAreaElement", "Element", "Node", "Event", "MouseEvent",
  "KeyboardEvent", "FocusEvent", "CustomEvent", "MutationObserver",
]) {
  g[key] = (dom.window as unknown as Record<string, unknown>)[key];
}
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import createTextField from "../../../src/components/text-field";
import { resolveInputDir } from "../../../src/components/text-field/config";
import { createBase, withElement } from "../../../src/core/compose/component";
import { withTextInput } from "../../../src/core/compose/features/textinput";
import { pipe } from "../../../src/core/compose/pipe";
import { renderElement } from "../../../src/ssr";
import "../../../src/elements/text-field";

describe("TextFieldConfig.inputDir", () => {
  test("resolveInputDir applies type defaults independently of inputMode", () => {
    expect(resolveInputDir()).toBe("auto");
    expect(resolveInputDir("text")).toBe("auto");
    expect(resolveInputDir("search")).toBe("auto");
    expect(resolveInputDir("password")).toBe("auto");
    expect(resolveInputDir("number")).toBe("auto");
    expect(resolveInputDir("multiline")).toBe("auto");

    expect(resolveInputDir("email")).toBe("ltr");
    expect(resolveInputDir("EMAIL")).toBe("ltr");
    expect(resolveInputDir("url")).toBe("ltr");
    expect(resolveInputDir("tel")).toBe("ltr");

    expect(resolveInputDir("text", "ltr")).toBe("ltr");
    expect(resolveInputDir("text", "rtl")).toBe("rtl");
    expect(resolveInputDir("email", "auto")).toBe("auto");
    expect(resolveInputDir("email", "rtl")).toBe("rtl");
    expect(resolveInputDir("text", "inherit")).toBeUndefined();
    expect(resolveInputDir("email", "inherit")).toBeUndefined();
    expect(resolveInputDir("email", null)).toBe("ltr");
    expect(resolveInputDir("text", "")).toBe("auto");
  });

  test("a number from plain JavaScript falls back quietly for type and inputDir", () => {
    expect(resolveInputDir(42 as never)).toBe("auto");
    expect(resolveInputDir("text", 42 as never)).toBe("auto");
    expect(resolveInputDir("email", 42 as never)).toBe("ltr");
    const byDir = createTextField({ label: "Name", inputDir: 42 as never });
    expect(byDir.input.getAttribute("dir")).toBe("auto");
    byDir.destroy();
    const byType = createTextField({ label: "Name", type: 42 as never });
    expect(byType.input.getAttribute("dir")).toBe("auto");
    byType.destroy();
  });

  test("a boolean from plain JavaScript falls back quietly for type and inputDir", () => {
    for (const bad of [true, false]) {
      expect(resolveInputDir(bad as never)).toBe("auto");
      expect(resolveInputDir("text", bad as never)).toBe("auto");
      expect(resolveInputDir("email", bad as never)).toBe("ltr");
      const byDir = createTextField({ label: "Name", inputDir: bad as never });
      expect(byDir.input.getAttribute("dir")).toBe("auto");
      byDir.destroy();
      const byType = createTextField({ label: "Name", type: bad as never });
      expect(byType.input.getAttribute("dir")).toBe("auto");
      byType.destroy();
    }
  });

  test("factory defaults to dir=auto on text/multiline and dir=ltr on email/url/tel", () => {
    const plain = createTextField({ label: "Name", inputMode: "email" });
    expect(plain.input.getAttribute("dir")).toBe("auto");
    expect(plain.element.hasAttribute("dir")).toBe(false);

    const multi = createTextField({ label: "Bio", type: "multiline" });
    expect(multi.input.tagName).toBe("TEXTAREA");
    expect(multi.input.getAttribute("dir")).toBe("auto");

    for (const type of ["email", "url", "tel"] as const) {
      const field = createTextField({ label: type, type });
      expect(field.input.getAttribute("dir")).toBe("ltr");
      expect(field.element.hasAttribute("dir")).toBe(false);
    }
  });

  test("explicit inputDir overrides and inherit omits the native attribute", () => {
    const rtlEmail = createTextField({ type: "email", inputDir: "rtl" });
    expect(rtlEmail.input.getAttribute("dir")).toBe("rtl");

    const autoEmail = createTextField({ type: "email", inputDir: "auto" });
    expect(autoEmail.input.getAttribute("dir")).toBe("auto");

    const inherited = createTextField({ type: "text", inputDir: "inherit" });
    expect(inherited.input.hasAttribute("dir")).toBe(false);

    const inheritedEmail = createTextField({ type: "email", inputDir: "inherit" });
    expect(inheritedEmail.input.hasAttribute("dir")).toBe(false);
  });

  test("direct withTextInput callers without inputDir remain unchanged", () => {
    const bare = pipe(
      createBase,
      withElement({ tag: "div" }),
      withTextInput({ type: "email" }),
    )({});
    expect(bare.input.hasAttribute("dir")).toBe(false);
  });

  test("SSR emits the same native dir attribute as the client", () => {
    const opts = { styles: "link" as const, cssBase: "/css" };
    const htmlText = renderElement("m-text-field", { label: "Name" }, "", opts);
    expect(htmlText).toContain('dir="auto"');

    const htmlEmail = renderElement("m-text-field", { label: "Email", type: "email" }, "", opts);
    expect(htmlEmail).toContain('dir="ltr"');

    const htmlInherit = renderElement(
      "m-text-field",
      { label: "Legacy", type: "email", "input-dir": "inherit" },
      "",
      opts,
    );
    expect(htmlInherit).not.toContain('dir="ltr"');
    expect(htmlInherit).not.toContain('dir="auto"');

    const htmlOverride = renderElement(
      "m-text-field",
      { label: "Override", type: "text", "input-dir": "rtl" },
      "",
      opts,
    );
    expect(htmlOverride).toContain('dir="rtl"');
  });
});
