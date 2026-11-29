// test/components/scaffold/server.test.ts
//
// The scaffold's server entry as strings, with no DOM: the stylesheet text it
// writes, and one normalised attribute snapshot for the host and the tree.
// What the served markup does in a page (first paint, upgrade, focus) is
// scripts/check-scaffold-server.ts in real browsers.
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { registerStyles } from "../../../src/elements/styles";
import { configureHTML } from "../../../src/core/dom/html";
import { renderScaffold, scaffoldRoot, scaffoldTemplate } from "../../../src/components/scaffold/server";

const SAFE = "m-scaffold{display:grid}";
beforeEach(() => registerStyles({ scaffold: SAFE }));
afterEach(() => {
  registerStyles({ scaffold: SAFE });
  configureHTML(null);
});

describe("the registered stylesheet is raw text", () => {
  test("a replacement sheet is written as the root's style, unchanged", () => {
    registerStyles({ scaffold: "x{y:z}" });
    expect(scaffoldRoot()).toContain("<style>:host{display:block");
    expect(scaffoldRoot()).toContain("x{y:z}</style>");
  });

  for (const [what, css] of [
    ["a style end delimiter", "a{}</style><script>alert(1)</script>"],
    ["a style end delimiter in another case", "a{}</STYLE b"],
    ["NUL", "a{}\0b"],
  ] as const) {
    test(`${what} in the sheet is refused by every path`, () => {
      registerStyles({ scaffold: css });
      expect(() => scaffoldRoot()).toThrow(TypeError);
      expect(() => renderScaffold()).toThrow(TypeError);
    });
  }
});

describe("one attribute snapshot for the host and the tree", () => {
  test("a non-enumerable layout reaches the tree as it reaches the host", () => {
    const attributes: Record<string, string> = {};
    Object.defineProperty(attributes, "layout", { value: "feed", enumerable: false });
    const markup = renderScaffold(attributes);
    expect(markup).toContain('<m-scaffold layout="feed">');
    expect(markup).toContain('data-layout="feed"');
  });

  test("a numeric label is the same text on the host and on the pane", () => {
    const markup = renderScaffold({ "list-label": 5 });
    expect(markup).toContain('list-label="5"');
    expect(markup).toContain('aria-label="5"');
  });

  test("an empty (true) label is empty on the host and on the pane", () => {
    const markup = renderScaffold({ "list-label": true });
    expect(markup).toContain('list-label=""');
    expect(markup).toContain('aria-label=""');
  });

  test("scaffoldRoot and scaffoldTemplate refuse what renderScaffold refuses", () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ["a name that is not an attribute name", { "Bad Name": "x" }],
      ["the same name twice in another case", { ID: "a", id: "b" }],
      ["NUL in a value", { id: "a\0b" }],
      ["a value that is not text", { id: {} }],
    ];
    for (const [what, attributes] of cases) {
      expect(() => scaffoldRoot(attributes as never), `scaffoldRoot: ${what}`).toThrow(TypeError);
      expect(() => scaffoldTemplate(attributes as never), `scaffoldTemplate: ${what}`).toThrow(TypeError);
      expect(() => renderScaffold(attributes as never), `renderScaffold: ${what}`).toThrow(TypeError);
    }
    // A template needs no prefix option to validate its attributes the same way.
    expect(() => scaffoldRoot({ layout: "feed" })).not.toThrow();
  });

  test("a carriage return is kept in both, as the default renderer keeps it", () => {
    const markup = renderScaffold({ "list-label": "a\rb" });
    expect(markup).toContain('list-label="a&#13;b"');
    expect(markup).toContain('aria-label="a&#13;b"');
  });
});

describe("children and the HTML policy", () => {
  const CHILDREN = '<div slot="list">List</div>';
  const TRUSTED = '<div slot="detail">Detail</div>';
  const strip = (html: string): string => html.replace(/<template[\s\S]*?<\/template>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "");

  test("children go through the policy: the sanitizer is called with them", () => {
    const calls: string[] = [];
    configureHTML({ sanitize: (html) => { calls.push(html); return strip(html); } });
    renderScaffold({}, CHILDREN);
    expect(calls).toEqual([CHILDREN]);
  });

  test("a policy that removes everything leaves the template, the page style and the host byte-identical", () => {
    const plain = renderScaffold({ layout: "list-detail", pane: "detail" }, CHILDREN, { trustedChildren: "" });
    configureHTML({ sanitize: () => "" });
    const empty = renderScaffold({ layout: "list-detail", pane: "detail" }, CHILDREN);
    expect(empty).toBe(plain.replace(CHILDREN, ""));
  });

  test("an empty children string skips the policy, as the default renderer's sink does", () => {
    const calls: string[] = [];
    configureHTML({ sanitize: (html) => { calls.push(html); return html; } });
    const empty = renderScaffold({}, "");
    renderScaffold({}, "<div slot=\"list\">List</div>");
    expect(calls).toEqual(["<div slot=\"list\">List</div>"]);
    expect(empty).toBe(renderScaffold({}, "", { trustedChildren: "" }));
  });

  test("trustedChildren is written as given, byte for byte, and never through the policy", () => {
    const calls: string[] = [];
    configureHTML({ sanitize: (html) => { calls.push(html); return strip(html); } });
    const markup = renderScaffold({}, CHILDREN, { trustedChildren: TRUSTED });
    expect(calls).toEqual([CHILDREN]);
    expect(markup).toContain(`${strip(CHILDREN)}${TRUSTED}</m-scaffold>`);
  });

  test("the policy's object returns are written by their text; null and undefined are refused", () => {
    configureHTML({ sanitize: () => ({ toString: () => '<b slot="list">From an object</b>' }) });
    expect(renderScaffold({}, CHILDREN)).toContain('<b slot="list">From an object</b>');
    for (const returned of [null, undefined]) {
      configureHTML({ sanitize: () => returned as unknown as string });
      expect(() => renderScaffold({}, CHILDREN)).toThrow(TypeError);
    }
  });

  test("a non-string is refused in both inputs: array, object, number and null", () => {
    for (const value of [[CHILDREN], { toString: () => CHILDREN }, 5, null]) {
      expect(() => renderScaffold({}, value as unknown as string)).toThrow(TypeError);
      expect(() => renderScaffold({}, "", { trustedChildren: value as unknown as string })).toThrow(TypeError);
    }
  });

  test("an unknown option key is refused", () => {
    expect(() => renderScaffold({}, "", { trusted: CHILDREN } as unknown as object)).toThrow(TypeError);
  });

  test("the children come out the same through the default renderer's setHTML policy path", async () => {
    // The stand-in sanitiser and a host: renderElement applies the same policy
    // through setHTML; its children markup and the entry's agree for authored
    // markup, and disagree for composed markup (case 4 of the ruling).
    const { renderElement } = await import("../../../src/ssr/render-element");
    registerStyles({ ripple: "", progress: "", button: ".mtrl-button{}" });
    configureHTML({ sanitize: (html) => strip(html) });
    const composed = '<div slot="list">List</div><template><style>removed</style></template>';
    const throughElement = renderElement("m-button", {}, composed);
    const throughScaffold = renderScaffold({}, composed);
    expect(throughScaffold).toContain(strip(composed));
    expect(throughElement).toContain(strip(composed));
    expect(throughScaffold).not.toContain("<template><style>");
    expect(throughElement).not.toContain("<template><style>");
  });
});
