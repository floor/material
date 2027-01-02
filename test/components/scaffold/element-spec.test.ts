// test/components/scaffold/element-spec.test.ts
//
// What an adapter reads of `<m-scaffold>`. The spec is given to the adapters'
// own `describe()`: a list of names would be read as numbered keys there, a
// read-only property listed as live would be written to, and a property with
// no attribute would be offered as an input.
import { describe as suite, test, expect } from "bun:test";
import { camel, describe, type ComponentSpec } from "../../../src/elements/adapter";
import { elements } from "../../../src/elements";
import { PANES } from "../../../src/core/layout/scaffold/controller";
import { scaffoldPageRules, scaffoldSpec, scaffoldTree } from "../../../src/components/scaffold/element";

suite("the scaffold's spec, as the adapters read it", () => {
  const read = describe(scaffoldSpec);

  test("pane is the one live property, driven by two-way binding, with its attribute as its default", () => {
    expect(read.properties).toEqual(["pane"]);
    expect(read.model).toBe("pane");
    expect(read.attributes.get("defaultPane")).toEqual({ name: "pane", type: "string", shadowed: true });
    expect(read.attributes.has("pane")).toBe(false);
    expect([...read.shadowedBy.keys()]).toEqual(["pane"]);
  });

  test("the layout, the side, the widths, the rulers and the labels are plain attribute props", () => {
    const plain = [...read.attributes].filter(([, attribute]) => !attribute.shadowed).map(([prop, attribute]) => `${prop}=${attribute.name}:${attribute.type}`);
    expect(plain).toEqual([
      "layout=layout:string", "supportingPosition=supporting-position:string",
      "twoPaneMinWidth=two-pane-min-width:number", "fixedPaneWidth=fixed-pane-width:number",
      "resizable=resizable:boolean", "resizeMode=resize-mode:string",
      "paneWidth=pane-width:number", "snapAnchors=snap-anchors:string",
      "resizeToggle=resize-toggle:string", "handleLabel=handle-label:string",
      "alignPaneBars=align-pane-bars:boolean", "paneBars=pane-bars:tokens",
      "extraOpen=extra-open:boolean", "extraWidth=extra-width:number", "extraLabel=extra-label:string",
      "margins=margins:string", "safeAreas=safe-areas:boolean", "reflow=reflow:boolean", "measureRulers=measure-rulers:boolean",
      "navigation=navigation:string",
      "listLabel=list-label:string", "detailLabel=detail-label:string", "mainLabel=main-label:string",
      "supportingLabel=supporting-label:string", "feedLabel=feed-label:string",
      "primaryLabel=primary-label:string", "secondaryLabel=secondary-label:string",
    ]);
  });

  test("what the element says itself is not an input: no size, no visible, no rulers", () => {
    const names = [...read.attributes.keys(), ...read.properties];
    expect(names.filter((name) => /^(size|visible|rulers)$/.test(name))).toEqual([]);
  });

  test("the four events and the twenty-eight slots, by name", () => {
    expect(read.events).toEqual(["panerequest", "panechange", "sizechange", "paneresize"]);
    expect([...read.slots]).toEqual([
      "leading", "top", "top-rail", "trailing", "bottom-rail", "bottom",
      "list", "detail", "main", "supporting", "feed", "primary", "secondary", "extra",
      "list-top", "list-bottom", "detail-top", "detail-bottom",
      "main-top", "main-bottom", "supporting-top", "supporting-bottom",
      "feed-top", "feed-bottom", "primary-top", "primary-bottom", "secondary-top", "secondary-bottom",
    ]);
    expect(read.form).toBe(false);
  });

  test("every slot of the spec is a slot of some layout's tree, and every slot of a tree is in the spec", () => {
    const inTrees = new Set(Object.keys(PANES).flatMap((layout) =>
      [...scaffoldTree({ layout, extraOpen: true, paneBars: new Set(read.slots) }).matchAll(/<slot name="([\w-]+)">/g)].map((match) => match[1]!)));
    expect([...inTrees].sort()).toEqual([...read.slots].sort());
  });

  test("a default scaffoldTree without paneBars emits no unused pane-bar slots", () => {
    const inDefaultTrees = new Set(Object.keys(PANES).flatMap((layout) =>
      [...scaffoldTree({ layout }).matchAll(/<slot name="([\w-]+)">/g)].map((match) => match[1]!)));
    expect([...inDefaultTrees].sort()).toEqual(["bottom", "bottom-rail", "detail", "feed", "leading", "list", "main", "primary", "secondary", "supporting", "top", "top-rail", "trailing"]);
  });
});

suite("the scaffold's tree, as a server writes it", () => {
  test("is written with no browser, with the pane of the layout and the side asked for", () => {
    const tree = scaffoldTree({ layout: "supporting-pane", supportingPosition: "leading", pane: "supporting" });
    expect(tree.startsWith('<div class="mtrl-scaffold" data-layout="supporting-pane" data-pane="supporting" data-supporting="leading">')).toBe(true);
    expect(tree.indexOf("pane--supporting")).toBeLessThan(tree.indexOf("pane--main"));
  });

  test("a pane that is not one of the layout's is the first pane; a layout that is not one is list-detail", () => {
    expect(scaffoldTree({ pane: "feed" })).toContain('data-layout="list-detail" data-pane="list"');
    expect(scaffoldTree({ layout: "grid", pane: "detail" })).toContain('data-layout="list-detail" data-pane="detail"');
  });

  test("a name is text, whatever it holds", () => {
    expect(scaffoldTree({ labels: { list: 'a"b<c&d' } })).toContain('aria-label="a&#34;b&#60;c&#38;d"');
  });

  test("the page rules target direct rail pairs and declarations add only the named top bars", () => {
    const defaultRules = ":where(m-scaffold>m-app-bar[slot=top])::part(top-app-bar)," +
      ":where(m-scaffold>:not(m-app-bar)[slot=top]>m-app-bar)::part(top-app-bar){position:relative;z-index:auto}" +
      "m-scaffold>m-app-bar[slot=top]:not(:defined),m-scaffold>:not(m-app-bar)[slot=top]>m-app-bar:not(:defined){position:static}";
    const pair = "m-scaffold[navigation=auto]:has(>[slot=bottom])>m-navigation-rail[slot=leading]{--mtrl-navigation-rail-pair:yes}";
    expect(scaffoldPageRules()).toBe(defaultRules);
    expect(scaffoldPageRules("m", "list-bottom")).toBe(defaultRules);
    expect(scaffoldPageRules("m", undefined, true)).toBe(defaultRules + pair);
    const declared = scaffoldPageRules("m", ["detail-top"]);
    expect(declared).toContain("[slot=detail-top]");
    expect(declared).not.toContain("[slot=list-top]");
  });

  test("default margins and safe-areas emit no extra attributes; non-default values do", () => {
    const plain = scaffoldTree({});
    expect(plain).toBe(scaffoldTree({ margins: "standard", safeAreas: false }));
    expect(plain).not.toContain("data-margins");
    expect(plain).not.toContain("data-safe-areas");
    expect(scaffoldTree({ margins: "compact" })).toContain('data-margins="compact"');
    expect(scaffoldTree({ margins: "wide" })).toContain('data-margins="wide"');
    expect(scaffoldTree({ safeAreas: true })).toContain("data-safe-areas");
  });
});

/** A key an adapter would use for an attribute or a property that is also a slot. */
const sharedWithASlot = (spec: ComponentSpec): string[] => {
  const read = describe(spec);
  const keys = new Set([...read.attributes.keys(), ...read.properties]);
  return [...read.slots].map((slot) => camel(slot)).filter((slot) => keys.has(slot)).sort();
};

suite("an attribute or a property is not also a slot", () => {
  test("the scaffold's side and its supporting slot are different keys", () => {
    expect(sharedWithASlot(scaffoldSpec)).toEqual([]);
  });

  test("the other registered elements", () => {
    const found = Object.entries(elements).flatMap(([name, entry]) => {
      const hits = sharedWithASlot(entry.spec as ComponentSpec);
      return hits.length ? [`${name}: ${hits.join(", ")}`] : [];
    }).sort();
    // One concept, a string or a node. Left unchanged.
    const kept = [
      "bottomSheet: headline",
      "card: headline, subhead",
      "dialog: headline",
      "sideSheet: headline",
    ];
    expect(found).toEqual(kept);
  });
});
