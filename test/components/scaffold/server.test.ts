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

test("importing the scaffold server entry registers its own root writer", () => {
  const globals = globalThis as unknown as Record<symbol, { root?: typeof scaffoldRoot } | undefined>;
  const writer = globals[Symbol.for("mtrl.scaffold.ssr")];
  expect(writer?.root).toBe(scaffoldRoot);
});

test("the writer wraps only the requested framework and prefix", () => {
  type Render = (tag: string, props?: unknown, children?: unknown, prefix?: unknown) => unknown;
  const globals = globalThis as unknown as Record<symbol, unknown>;
  const key = Symbol.for("mtrl.ssr");
  const previous = globals[key];
  const writer = globals[Symbol.for("mtrl.scaffold.ssr")] as {
    install(framework: "react" | "vue" | "solid", tag: string): void;
  };
  const base: Render = (tag, props, children, prefix) => [tag, props, children, prefix];
  const bridge = { shadow: base, react: base, vue: base, solid: base };
  globals[key] = bridge;
  try {
    writer.install("react", "m-scaffold");
    const answer = bridge.react;
    writer.install("react", "x-scaffold");
    expect(bridge.react).toBe(answer);
    expect(bridge.react("m-scaffold")).toBeUndefined();
    expect(bridge.react("x-scaffold")).toBeUndefined();
    expect(bridge.react("x-button", { id: "save" }, "Save", "x"))
      .toEqual(base("x-button", { id: "save" }, "Save", "x"));
    expect(bridge.shadow).toBe(base);
    expect(bridge.vue).toBe(base);
    expect(bridge.solid).toBe(base);

    const replacement: Render = () => "replacement";
    bridge.react = replacement;
    writer.install("react", "m-scaffold");
    expect(bridge.react("m-scaffold")).toBeUndefined();
    expect(bridge.react("m-button")).toBe("replacement");

    writer.install("vue", "m-scaffold");
    writer.install("solid", "m-scaffold");
    const children = { t: "<div>children</div>" };
    expect(bridge.vue("m-scaffold", {}, children, "m")).toBe("");
    expect(bridge.solid("m-scaffold", {}, children, "m")).toBe(children);
    expect(bridge.shadow).toBe(base);
  } finally {
    if (previous === undefined) delete globals[key];
    else globals[key] = previous;
  }
});

describe("the registered stylesheet is raw text", () => {
  test("only automatic navigation adds the direct rail pair rule", () => {
    const pair = "--mtrl-navigation-rail-pair:yes";
    expect(renderScaffold()).not.toContain(pair);
    expect(renderScaffold({ navigation: "auto" })).toContain(pair);
    const options = { styles: "link", cssBase: "/css" } as const;
    for (const attributes of [{}, { navigation: "auto" }]) {
      expect(renderScaffold(attributes, "", options)).toContain('href="/css/scaffold-page.css"');
    }
  });

  test("linked roots share the stock sheets and keep layout-specific rules", () => {
    const published: string[] = [];
    const options = { styles: "link", cssBase: "/assets/elements/css/", stylesheetUrl: (css: string) => {
      published.push(css);
      return "/generated.css";
    } } as const;
    const links = '<link rel="stylesheet" href="/assets/elements/css/hosts/scaffold.css"><link rel="stylesheet" href="/assets/elements/css/scaffold.css">';
    const attributes = { layout: '{"panes":[{"name":"inbox","width":216},{"name":"message","width":"flex"}]}' };
    const inline = scaffoldRoot(attributes);
    const linked = scaffoldRoot(attributes, options);
    expect(linked).toBe(inline.replace(/^<style>[^]*?<\/style>/, links)
      .replace(/<style (data-scaffold-layout="[^"]+")>[^]*?<\/style>/, '<link rel="stylesheet" $1 href="/generated.css">'));
    expect(published[0]).toBe(inline.match(/<style data-scaffold-layout="[^"]+">([^]*?)<\/style>/)![1]);
    expect(scaffoldTemplate(attributes, options)).toBe(`<template shadowrootmode="open">${scaffoldRoot(attributes, options)}</template>`);
    const markup = renderScaffold(attributes, "", options);
    expect(markup).toContain(scaffoldTemplate(attributes, options));
    expect(markup).toContain('href="/assets/elements/css/scaffold-page.css"');
    expect(markup).not.toContain("<style");
    expect(scaffoldRoot({}, options)).not.toContain("<style");
    expect(scaffoldRoot({ layout: "list-detail", "fixed-pane-width": 216 }, options)).toContain('<link rel="stylesheet" data-scaffold-widths=');
    const resize = scaffoldRoot({ layout: "split-pane", resizable: true, "pane-width": 350 }, options);
    expect(resize).toContain('data-scaffold-initial-widths=""');
    expect(resize).not.toContain(' style=');
    expect(published.at(-1)).toBe('[data-scaffold-initial-widths]{--mtrl-scaffold-user-width:350px}');
    expect(() => scaffoldRoot(attributes, { styles: "link", cssBase: "/css" })).toThrow("require stylesheetUrl");
    expect(scaffoldRoot(attributes, { styles: "inline" })).toBe(inline);
  });

  test("linked roots reject invalid stylesheet options", () => {
    for (const options of [
      { styles: "other" }, { styles: "link" }, { styles: "inline", cssBase: "/css" },
      { styles: "link", cssBase: "//example.test/css" }, { styles: "link", cssBase: 'bad"url' },
      { styles: "link", cssBase: "https://user:pass@example.test/css" },
      { styles: "inline", stylesheetUrl: () => "/css" }, { styles: "link", cssBase: "/css", stylesheetUrl: false },
    ]) expect(() => scaffoldRoot({}, options as never)).toThrow(TypeError);
  });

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
  test("numeric pane widths reach the served queries and the scoped tree", () => {
    let reads = 0;
    const markup = renderScaffold({
      layout: "supporting-pane",
      get "two-pane-min-width"() { reads++; return 560; },
      "fixed-pane-width": "216",
    });
    expect(reads).toBe(1);
    expect(markup).toContain('two-pane-min-width="560" fixed-pane-width="216"');
    const marker = 'data-scaffold-widths="560-216:0,600,840,1200,1600"';
    expect(markup).toContain(`<style ${marker}>`);
    expect(markup).toContain(`data-supporting="trailing" ${marker}`);
    expect(markup).toContain(`.mtrl-scaffold[${marker}]`);
    expect(markup.match(/@container mtrl-scaffold-frame \(width>=560px\)/g)).toHaveLength(1);
    expect(markup.match(/@container mtrl-scaffold-panes \(width>=560px\)/g)).toHaveLength(1);
  });

  test("invalid dimensions use the stock layout", () => {
    const markup = renderScaffold({ "two-pane-min-width": 10_001, "fixed-pane-width": "216px" });
    expect(markup).toBe(renderScaffold());
  });

  test("the single pane has no name by default and accepts a text label", () => {
    const plain = scaffoldRoot({ layout: "single-pane", "fixed-pane-width": 216 });
    expect(plain).toContain('data-layout="single-pane" data-pane="main"');
    expect(plain).toContain('tabindex="-1"><slot name="main"></slot>');
    expect(plain).not.toContain("data-scaffold-widths");
    expect(plain).not.toContain('role="group"');
    const named = scaffoldRoot({ layout: "single-pane", "main-label": "Account settings" });
    expect(named).toContain('role="group" aria-label="Account settings"');
  });

  test("supporting-position reaches every server entry", () => {
    const position = (markup: string) => /data-supporting="([^"]+)"/.exec(markup)?.[1];
    const renderers = [renderScaffold, scaffoldRoot, scaffoldTemplate];
    expect(renderers.map(render => [
      position(render({ layout: "supporting-pane", "supporting-position": "leading" })),
      position(render({ layout: "supporting-pane", supporting: "leading" })),
    ])).toEqual([["leading", "trailing"], ["leading", "trailing"], ["leading", "trailing"]]);
  });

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

  // A getter that changes between reads: the host and the tree must agree, and
  // each entry reads the property once.
  const changing = (name: string, first: string, second: string) => {
    let reads = 0;
    const record: Record<string, string> = {};
    Object.defineProperty(record, name, {
      enumerable: true,
      get() {
        reads += 1;
        return reads === 1 ? first : second;
      },
    });
    return { record, get reads() { return reads; } };
  };

  test("a layout getter is read once, and the host and the tree agree", () => {
    const agree = (markup: string) => {
      expect(markup).toContain('data-layout="feed"');
      expect(markup).not.toContain('data-layout="list-detail"');
    };
    const rendered = changing("layout", "feed", "list-detail");
    const markup = renderScaffold(rendered.record);
    expect(rendered.reads).toBe(1);
    expect(markup).toContain('<m-scaffold layout="feed">');
    agree(markup);
    const rooted = changing("layout", "feed", "list-detail");
    agree(scaffoldRoot(rooted.record));
    expect(rooted.reads).toBe(1);
    const templated = changing("layout", "feed", "list-detail");
    agree(scaffoldTemplate(templated.record));
    expect(templated.reads).toBe(1);
  });

  test("a pane getter and a label getter are read once, and the host and the tree agree", () => {
    const pane = changing("pane", "detail", "list");
    const paneMarkup = renderScaffold(pane.record);
    expect(pane.reads).toBe(1);
    expect(paneMarkup).toContain('pane="detail"');
    expect(paneMarkup).toContain('data-pane="detail"');
    expect(paneMarkup).not.toContain('data-pane="list"');
    const paneRoot = changing("pane", "detail", "list");
    expect(scaffoldRoot(paneRoot.record)).toContain('data-pane="detail"');
    expect(paneRoot.reads).toBe(1);
    const paneTemplate = changing("pane", "detail", "list");
    expect(scaffoldTemplate(paneTemplate.record)).toContain('data-pane="detail"');
    expect(paneTemplate.reads).toBe(1);

    const label = changing("list-label", "Alpha", "Beta");
    const labelMarkup = renderScaffold(label.record);
    expect(label.reads).toBe(1);
    expect(labelMarkup).toContain('list-label="Alpha"');
    expect(labelMarkup).toContain('aria-label="Alpha"');
    expect(labelMarkup).not.toContain("Beta");
    const labelRoot = changing("list-label", "Alpha", "Beta");
    const rooted = scaffoldRoot(labelRoot.record);
    expect(labelRoot.reads).toBe(1);
    expect(rooted).toContain('aria-label="Alpha"');
    expect(rooted).not.toContain("Beta");
    const labelTemplate = changing("list-label", "Alpha", "Beta");
    const templated = scaffoldTemplate(labelTemplate.record);
    expect(labelTemplate.reads).toBe(1);
    expect(templated).toContain('aria-label="Alpha"');
    expect(templated).not.toContain("Beta");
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

  test("a trustedChildren getter is read once", () => {
    let reads = 0;
    const options: { trustedChildren?: string } = {};
    Object.defineProperty(options, "trustedChildren", {
      enumerable: true,
      get() {
        reads += 1;
        return reads === 1 ? "<b>one</b>" : "<b>two</b>";
      },
    });
    const markup = renderScaffold({}, "", options);
    expect(reads).toBe(1);
    expect(markup).toContain("<b>one</b>");
    expect(markup).not.toContain("<b>two</b>");
  });

  test("invalid trustedChildren and an unknown option never call the policy", () => {
    const calls: string[] = [];
    configureHTML({ sanitize: (html) => { calls.push(html); return html; } });
    const child = "<div>child</div>";
    for (const value of [[child], { toString: () => child }, 5, null]) {
      calls.length = 0;
      expect(() => renderScaffold({}, child, { trustedChildren: value as unknown as string })).toThrow(TypeError);
      expect(calls).toEqual([]);
    }
    calls.length = 0;
    expect(() => renderScaffold({}, child, { trusted: child } as unknown as object)).toThrow(TypeError);
    expect(calls).toEqual([]);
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

test("pane reflow is opt-in in the server markup and tree", () => {
  const layout = "supporting-pane";
  const standard = renderScaffold({ layout });
  expect(renderScaffold({ layout, reflow: false })).toBe(standard);
  expect(standard).not.toContain("data-reflow");
  expect(renderScaffold({ layout, reflow: true })).toContain(`<m-scaffold layout="${layout}" reflow="">`);
  expect(scaffoldRoot({ layout, reflow: true })).toContain('data-reflow=""');
});
