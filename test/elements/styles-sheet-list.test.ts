// test/elements/styles-sheet-list.test.ts
//
// The constructable path of applyStyles memoizes the sheet list per entry
// set and document, and registerStyles drops that memo: a re-registration of
// the same names (a prefix retag, a theme swap) must not keep serving the
// previous sheets. jsdom has no adoptedStyleSheets, so the constructable
// environment is faked here; the fallback path is covered by the element
// suites.
import { afterAll, describe, expect, test } from "bun:test";

class FakeSheet {
  text: string;
  constructor(text: string) {
    this.text = text;
  }
  replaceSync(text: string): void {
    this.text = text;
  }
}
class FakeShadowRoot {
  adoptedStyleSheets: FakeSheet[] = [];
}
Object.defineProperty(FakeShadowRoot.prototype, "adoptedStyleSheets", { configurable: true, writable: true, value: [] });

const savedCSSStyleSheet = (globalThis as { CSSStyleSheet?: unknown }).CSSStyleSheet;
const savedShadowRoot = (globalThis as { ShadowRoot?: unknown }).ShadowRoot;
(globalThis as { CSSStyleSheet?: unknown }).CSSStyleSheet = FakeSheet;
(globalThis as { ShadowRoot?: unknown }).ShadowRoot = FakeShadowRoot;

const { applyStyles, registerStyles } = await import("../../src/elements/styles");

const apply = (root: FakeShadowRoot, names: readonly string[]): void =>
  applyStyles(root as unknown as ShadowRoot, names);

afterAll(() => {
  (globalThis as { CSSStyleSheet?: unknown }).CSSStyleSheet = savedCSSStyleSheet;
  (globalThis as { ShadowRoot?: unknown }).ShadowRoot = savedShadowRoot;
});

describe("applyStyles sheet list memo", () => {
  test("re-registered names serve the new sheets to fresh and reassigned roots", () => {
    registerStyles({ probe: "a{color:red}" });
    const first = new FakeShadowRoot();
    apply(first, ["probe"]);
    expect(first.adoptedStyleSheets).toHaveLength(1);
    expect((first.adoptedStyleSheets[0] as FakeSheet).text).toBe("a{color:red}");

    // The same entry set shares one list: the setter copies it per root.
    const second = new FakeShadowRoot();
    apply(second, ["probe"]);
    expect(second.adoptedStyleSheets).toBe(first.adoptedStyleSheets);

    // A re-registration of the same names invalidates the memo.
    registerStyles({ probe: "a{color:blue}" });
    const fresh = new FakeShadowRoot();
    apply(fresh, ["probe"]);
    expect((fresh.adoptedStyleSheets[0] as FakeSheet).text).toBe("a{color:blue}");
    expect(fresh.adoptedStyleSheets).not.toBe(first.adoptedStyleSheets);

    // A root that asks again after the re-registration gets the new sheets.
    apply(first, ["probe"]);
    expect((first.adoptedStyleSheets[0] as FakeSheet).text).toBe("a{color:blue}");
  });

  test("each document gets sheets its own constructor made, shared within that document", () => {
    class FirstSheet extends FakeSheet {}
    class SecondSheet extends FakeSheet {}
    class FirstRoot extends FakeShadowRoot {}
    class SecondRoot extends FakeShadowRoot {}
    const firstDocument = { defaultView: { CSSStyleSheet: FirstSheet, ShadowRoot: FirstRoot } } as unknown as Document;
    const secondDocument = { defaultView: { CSSStyleSheet: SecondSheet, ShadowRoot: SecondRoot } } as unknown as Document;
    const first = Object.assign(new FirstRoot(), { ownerDocument: firstDocument });
    const firstPeer = Object.assign(new FirstRoot(), { ownerDocument: firstDocument });
    const second = Object.assign(new SecondRoot(), { ownerDocument: secondDocument });

    registerStyles({ probe: "a{color:red}" });
    apply(first, ["probe"]);
    apply(firstPeer, ["probe"]);
    apply(second, ["probe"]);
    expect(first.adoptedStyleSheets[0]).toBeInstanceOf(FirstSheet);
    expect(second.adoptedStyleSheets[0]).toBeInstanceOf(SecondSheet);
    expect(firstPeer.adoptedStyleSheets).toBe(first.adoptedStyleSheets);
    expect(second.adoptedStyleSheets).not.toBe(first.adoptedStyleSheets);

    registerStyles({ probe: "a{color:blue}" });
    apply(second, ["probe"]);
    expect(second.adoptedStyleSheets[0]).toBeInstanceOf(SecondSheet);
    expect((second.adoptedStyleSheets[0] as FakeSheet).text).toBe("a{color:blue}");
  });

  test("a name containing a newline never aliases two names", () => {
    registerStyles({ "a\nb": "x{color:red}", a: "x{color:blue}", b: "y{color:green}" });
    const one = new FakeShadowRoot();
    apply(one, ["a\nb"]);
    expect(one.adoptedStyleSheets).toHaveLength(1);
    expect((one.adoptedStyleSheets[0] as FakeSheet).text).toBe("x{color:red}");

    const two = new FakeShadowRoot();
    apply(two, ["a", "b"]);
    expect(two.adoptedStyleSheets).toHaveLength(2);
    expect((two.adoptedStyleSheets[0] as FakeSheet).text).toBe("x{color:blue}");
    expect((two.adoptedStyleSheets[1] as FakeSheet).text).toBe("y{color:green}");
  });
});
