// test/ssr/foreign-solid.fixture.ts
// Spawned by render-element.test.ts. No DOM shim: this process is the server.
import "./css.fixture";
import { expect, test } from "bun:test";
import { createComponent as createSolid, createContext, getOwner, mergeProps, useContext, type JSX } from "solid-js";
import { Dynamic, renderToString, ssrElement } from "solid-js/web";
import {
  buttonElement,
  cardElement,
  sliderElement,
  switchElement,
  tabsElement,
  type ButtonElement,
  type ButtonSpec,
  type CardElement,
  type CardSpec,
  type SliderElement,
  type SliderSpec,
  type SwitchElement,
  type SwitchSpec,
  type TabsElement,
  type TabsSpec,
} from "../../src/elements";
import { createComponent } from "../../src/solid/create";
import { renderSolidHost } from "../../src/ssr/host";
import { renderSolidHost as renderSolidHostBrowser } from "../../src/ssr/host-browser";
import { serverStylesheet, type ServerElement } from "../../src/ssr";
import { stripRunningCounters } from "./normalize-counters";

/** Builds a realistic Skeleton-like foreign element definition. */
const makeSkeletonElement = (options: {
  name?: string;
  marker?: string;
  ssr?: boolean | ((host: HTMLElement) => boolean);
  cssText?: string;
  tagText?: string;
  onCreate?: () => void;
} = {}): ServerElement => {
  const name = options.name ?? "skeleton";
  const spec: ServerElement["spec"] = {
    name,
    styles: [name],
    ...(options.marker ? { marker: options.marker } : {}),
    ...(options.ssr !== undefined ? { ssr: options.ssr as never } : {}),
    attributes: {
      variant: { type: "string" },
      lines: { type: "number" },
      busy: { type: "boolean" },
    },
    config: ((host: HTMLElement) => ({
      variant: host.getAttribute("variant") ?? "text",
      lines: Number(host.getAttribute("lines") ?? "1"),
      lightText: host.textContent?.trim() ?? "",
    })) as never,
    create: (config: Record<string, unknown>) => {
      options.onCreate?.();
      const doc = (globalThis as { document: Document }).document;
      const root = doc.createElement("div");
      root.className = `mtrl-${name} mtrl-${name}--${String(config.variant ?? "text")}`;
      if (options.tagText) root.setAttribute("data-origin", options.tagText);
      const lightText = String(config.lightText ?? "");
      if (lightText) root.setAttribute("data-seen-light", lightText);
      const count = Number(config.lines ?? 1);
      for (let i = 0; i < count; i++) {
        const line = doc.createElement("span");
        line.className = `mtrl-${name}-line`;
        root.appendChild(line);
      }
      root.appendChild(doc.createElement("slot"));
      return { element: root, destroy() {} };
    },
  };
  const css = serverStylesheet(spec, {
    [name]: options.cssText ?? `.mtrl-${name}{display:block}.mtrl-${name}-line{height:12px}.mtrl-${name}-unused{color:purple}`,
  });
  return { spec, css };
};

/** Minimal foreign Solid wrapper delegating server shadow rendering to `renderSolidHost`. */
const makeSolidWrapper = (
  entry: ServerElement,
  options: { dependencies?: readonly ServerElement[]; prefix?: string; browser?: boolean } = {},
) => {
  const fn = options.browser ? renderSolidHostBrowser : renderSolidHost;
  return (props: Record<string, unknown>): JSX.Element => {
    const attributes: Record<string, unknown> = {};
    for (const key of Object.keys(props)) {
      if (key === "children" || key === "ref" || key === "component") continue;
      const value = props[key];
      if (value === undefined || typeof value === "function") continue;
      attributes[key] = value;
    }
    const prefix = options.prefix ?? "m";
    const tag = `${prefix}-${entry.spec.name}`;
    const host: Record<string, unknown> = { ...attributes };
    let rendered = false;
    let markedAttributes: Readonly<Record<string, unknown>> = attributes;
    Object.defineProperty(host, "children", {
      enumerable: true,
      get: () => {
        const result = fn({
          element: entry,
          dependencies: options.dependencies,
          attributes,
          children: props.children as JSX.Element,
          prefix: options.prefix,
        });
        rendered = result.rendered;
        markedAttributes = result.attributes;
        return result.children;
      },
    });
    for (const name of ["data-mtrl-ssr", ...(entry.spec.marker ? [entry.spec.marker] : [])]) {
      Object.defineProperty(host, name, {
        enumerable: true,
        get: () => rendered ? markedAttributes[name] : undefined,
      });
    }
    return Dynamic(mergeProps(host, { component: tag }) as never);
  };
};

const skeletonEntry = makeSkeletonElement({ marker: "data-mtrl-skeleton" });

test("without material/ssr/solid loaded and via browser entry, renderSolidHost is an inert pass-through", () => {
  const attrs = { variant: "card", lines: 3 };
  const child = "Loading";
  const serverResult = renderSolidHost({ element: skeletonEntry, attributes: attrs, children: child });
  expect(serverResult.rendered, "no Solid bridge installed yet").toBe(false);
  expect(serverResult.tag).toBe("m-skeleton");
  expect(serverResult.attributes, "attributes returned unchanged by reference").toBe(attrs);
  expect(serverResult.attributes["data-mtrl-ssr"]).toBeUndefined();
  expect(serverResult.attributes["data-mtrl-skeleton"]).toBeUndefined();
  expect(serverResult.children).toBe(child);
  expect("shadow" in serverResult).toBe(false);

  const Skeleton = makeSolidWrapper(skeletonEntry);
  const plain = renderToString(() => createSolid(Skeleton, { variant: "card", lines: 3, children: "Loading" }));
  expect(plain).toContain("<m-skeleton");
  expect(plain).toContain('variant="card"');
  expect(plain).toContain("Loading");
  expect(plain).not.toContain("shadowrootmode");
  expect(plain).not.toContain("data-mtrl-ssr");
  expect(plain).not.toContain("data-mtrl-skeleton");

  const browserResult = renderSolidHostBrowser({ element: skeletonEntry, attributes: attrs, children: child, prefix: "ui" });
  expect(browserResult.rendered).toBe(false);
  expect(browserResult.tag).toBe("ui-skeleton");
  expect(browserResult.attributes).toBe(attrs);
  expect(browserResult.children).toBe(child);
});

const Button = createComponent<ButtonSpec, ButtonElement>(buttonElement.spec, () => "m-button");
const Card = createComponent<CardSpec, CardElement>(cardElement.spec, () => "m-card");
const Switch = createComponent<SwitchSpec, SwitchElement>(switchElement.spec, () => "m-switch");
const Tabs = createComponent<TabsSpec, TabsElement>(tabsElement.spec, () => "m-tabs");
const Slider = createComponent<SliderSpec, SliderElement>(sliderElement.spec, () => "m-slider");
const coreBaseline: Record<string, string> = {};

test("renders a foreign Solid host alone with marker, explicit rendered flag, active owner context, single child pass, and preserved hydration keys", async () => {
  await import("../../src/ssr/solid");

  coreBaseline.button = renderToString(() => createSolid(Button, { label: "Save", variant: "filled" }));
  coreBaseline.card = renderToString(() => createSolid(Card, { id: "c1", children: "Body" }));
  coreBaseline.switch = renderToString(() => createSolid(Switch, { checked: true }));
  coreBaseline.tabs = renderToString(() => createSolid(Tabs, { value: "a", children: '<m-tab value="a">A</m-tab>' }));
  coreBaseline.slider = renderToString(() => createSolid(Slider, { range: true, secondValue: 75 }));

  // Browser stub remains inert even after material/ssr/solid is loaded.
  const browserAttrs = { variant: "card", lines: 2 };
  const browserAfter = renderSolidHostBrowser({ element: skeletonEntry, attributes: browserAttrs, children: "Hi" });
  expect(browserAfter.rendered).toBe(false);
  expect(browserAfter.attributes).toBe(browserAttrs);
  expect(browserAfter.children).toBe("Hi");

  // Active owner + context + single child evaluation + hydration keys.
  const ThemeContext = createContext("default-theme");
  const Skeleton = makeSolidWrapper(skeletonEntry);
  const BrowserSkeleton = makeSolidWrapper(skeletonEntry, { browser: true });
  let childCalls = 0;
  let sawOwner = false;

  const Child = (): JSX.Element => {
    childCalls += 1;
    sawOwner = getOwner() !== null;
    const theme = useContext(ThemeContext);
    return ssrElement("span", { id: "child-node", "data-theme": theme }, `Theme:${theme}`, true) as unknown as JSX.Element;
  };

  const serverHtml = renderToString(() =>
    createSolid(ThemeContext.Provider, {
      value: "expressive",
      get children() {
        return createSolid(Skeleton, {
          id: "sk",
          variant: "card",
          lines: 3,
          children: () => createSolid(Child, {}),
        });
      },
    }),
  );

  expect(childCalls, "child resolved exactly once under active owner").toBe(1);
  expect(sawOwner, "child resolved inside an active Solid owner").toBe(true);
  expect(serverHtml).toContain('data-mtrl-ssr=""');
  expect(serverHtml).toContain('data-mtrl-skeleton=""');
  expect(serverHtml).toContain('<template shadowrootmode="open" shadowrootdelegatesfocus="">');
  expect(serverHtml).toContain("mtrl-skeleton--card");
  expect(serverHtml.match(/<span\b[^>]*\sclass="mtrl-skeleton-line"[^>]*>/g)?.length).toBe(3);
  expect(serverHtml, "shadow saw real context-resolved light text").toContain('data-seen-light="Theme:expressive"');
  expect(serverHtml, "light DOM kept real context-resolved content").toContain('data-theme="expressive"');
  expect(serverHtml, "used CSS kept").toContain(".mtrl-skeleton");
  expect(serverHtml, "unused CSS pruned").not.toContain("mtrl-skeleton-unused");

  // Hydration keys on the host and child must match an unrendered (browser-pass) render identically.
  const plainHtml = renderToString(() =>
    createSolid(ThemeContext.Provider, {
      value: "expressive",
      get children() {
        return createSolid(BrowserSkeleton, {
          id: "sk",
          variant: "card",
          lines: 3,
          children: () => createSolid(Child, {}),
        });
      },
    }),
  );
  const hostHkServer = serverHtml.match(/<m-skeleton[^>]*data-hk="([^"]+)"/)?.[1];
  const hostHkPlain = plainHtml.match(/<m-skeleton[^>]*data-hk="([^"]+)"/)?.[1];
  expect(hostHkServer, "host has a Solid hydration key").toBeTruthy();
  expect(hostHkServer, "host hydration key matches plain render exactly").toBe(hostHkPlain);
  const childHkServer = serverHtml.match(/<span[^>]*data-hk="([^"]+)"[^>]*id="child-node"/)?.[1]
    ?? serverHtml.match(/<span[^>]*id="child-node"[^>]*data-hk="([^"]+)"/)?.[1];
  const childHkPlain = plainHtml.match(/<span[^>]*data-hk="([^"]+)"[^>]*id="child-node"/)?.[1]
    ?? plainHtml.match(/<span[^>]*id="child-node"[^>]*data-hk="([^"]+)"/)?.[1];
  expect(childHkServer, "child has a Solid hydration key").toBeTruthy();
  expect(childHkServer, "child hydration key matches plain render exactly").toBe(childHkPlain);

  // Direct bridge.solidHost returns explicit { rendered, children }.
  const bridge = (globalThis as unknown as Record<symbol, {
    solidHost: (
      tag: string,
      props: Readonly<Record<string, unknown>>,
      children: JSX.Element,
      optionsOrPrefix: unknown,
      maybePrefix?: string,
    ) => { children: JSX.Element; rendered: boolean };
  }>)[Symbol.for("mtrl.ssr")];
  const direct = bridge.solidHost("m-skeleton", { variant: "text", lines: 1 }, "Hi", { elements: [skeletonEntry] }, "m");
  expect(direct.rendered).toBe(true);
  expect((direct.children as unknown as { t: string }).t).toContain('<template shadowrootmode="open"');
  expect((direct.children as unknown as { t: string }).t).toContain("Hi");
});

test("nests foreign inside core, core inside foreign, and foreign factory dependencies inside shadow root", () => {
  const Skeleton = makeSolidWrapper(skeletonEntry);

  // 1. Foreign Skeleton inside core Card.
  const foreignInCore = renderToString(() =>
    createSolid(Card, {
      id: "outer-card",
      get children() {
        return createSolid(Skeleton, { id: "inner-skeleton", variant: "card", lines: 2, children: "Wait" });
      },
    }),
  );
  expect(foreignInCore).toContain('id="outer-card"');
  expect(foreignInCore).toContain('id="inner-skeleton"');
  expect(foreignInCore.match(/<template shadowrootmode="open"/g)?.length, "exactly two shadow roots (Card + Skeleton)").toBe(2);
  expect(foreignInCore.match(/data-mtrl-ssr=""/g)?.length).toBe(2);
  expect(foreignInCore).toContain("mtrl-card");
  expect(foreignInCore).toContain("mtrl-skeleton--card");
  expect(foreignInCore).toContain("Wait");

  // 2. Core Button inside foreign Skeleton.
  const coreInForeign = renderToString(() =>
    createSolid(Skeleton, {
      id: "outer-skeleton",
      variant: "card",
      lines: 1,
      get children() {
        return createSolid(Button, { id: "inner-btn", label: "Retry", variant: "filled", children: "Retry" });
      },
    }),
  );
  expect(coreInForeign.match(/<template shadowrootmode="open"/g)?.length, "exactly two shadow roots (Skeleton + Button)").toBe(2);
  expect(coreInForeign.match(/data-mtrl-ssr=""/g)?.length).toBe(2);
  expect(coreInForeign).toContain("mtrl-skeleton--card");
  expect(coreInForeign).toContain("mtrl-button");

  // 3. Foreign factory creating another foreign element inside its shadow root via `dependencies`.
  const innerChip = makeSkeletonElement({ name: "inner-chip", cssText: ".mtrl-inner-chip{display:inline-flex}" });
  const outerSpec: ServerElement["spec"] = {
    name: "outer-panel",
    styles: ["outer-panel"],
    create: () => {
      const doc = (globalThis as { document: Document }).document;
      const root = doc.createElement("section");
      root.className = "mtrl-outer-panel";
      const chip = doc.createElement("m-inner-chip");
      chip.setAttribute("variant", "pill");
      chip.setAttribute("lines", "1");
      root.appendChild(chip);
      return { element: root, destroy() {} };
    },
  };
  const outerPanel: ServerElement = {
    spec: outerSpec,
    css: serverStylesheet(outerSpec, { "outer-panel": ".mtrl-outer-panel{display:grid}" }),
  };
  const OuterPanel = makeSolidWrapper(outerPanel, { dependencies: [innerChip] });
  const withDeps = renderToString(() => createSolid(OuterPanel, { id: "panel" }));
  expect(withDeps).toContain("mtrl-outer-panel");
  expect(withDeps).toContain("mtrl-inner-chip--pill");
  expect(withDeps.match(/<template shadowrootmode="open"/g)?.length, "outer + inner dependency roots").toBe(2);
});

test("static and predicate ssr opt-outs emit no template, no markers, and still evaluate children only once", () => {
  let staticCreates = 0;
  const staticOptOut = makeSkeletonElement({
    name: "static-off",
    marker: "data-mtrl-static-off",
    ssr: false,
    onCreate: () => { staticCreates += 1; },
  });
  const StaticOff = makeSolidWrapper(staticOptOut);
  let staticChildCalls = 0;
  const staticHtml = renderToString(() =>
    createSolid(StaticOff, {
      variant: "card",
      children: () => {
        staticChildCalls += 1;
        return ssrElement("span", { id: "static-child" }, "Plain", true);
      },
    }),
  );
  expect(staticCreates, "factory not called when statically opted out").toBe(0);
  expect(staticChildCalls, "child resolved once when statically opted out").toBe(1);
  expect(staticHtml).not.toContain("shadowrootmode");
  expect(staticHtml).not.toContain("data-mtrl-ssr");
  expect(staticHtml).not.toContain("data-mtrl-static-off");
  expect(staticHtml).toContain("Plain");

  const conditional = makeSkeletonElement({
    name: "busy-skeleton",
    marker: "data-mtrl-busy",
    ssr: (host) => !host.hasAttribute("busy"),
  });
  const Conditional = makeSolidWrapper(conditional);
  let predicateChildCalls = 0;
  const skippedHtml = renderToString(() =>
    createSolid(Conditional, {
      variant: "card",
      busy: true,
      children: () => {
        predicateChildCalls += 1;
        return ssrElement("span", { id: "pred-child" }, "Still once", true);
      },
    }),
  );
  expect(predicateChildCalls, "child resolved ONLY ONCE even when predicate opts out").toBe(1);
  expect(skippedHtml).not.toContain("shadowrootmode");
  expect(skippedHtml).not.toContain("data-mtrl-ssr");
  expect(skippedHtml).not.toContain("data-mtrl-busy");
  expect(skippedHtml).toContain("Still once");
  expect(skippedHtml, "child hydration key kept on predicate opt-out").toContain('data-hk="');

  const readyHtml = renderToString(() => createSolid(Conditional, { variant: "card", lines: 2, children: "Ready" }));
  expect(readyHtml).toContain('<template shadowrootmode="open"');
  expect(readyHtml).toContain('data-mtrl-ssr=""');
  expect(readyHtml).toContain('data-mtrl-busy=""');
  expect(readyHtml).toContain("Ready");
});

test("foreign host assigning a direct child's slot skips its root with a dev-only warning, keeps single child pass, and renders pre-slotted children", () => {
  const stepperSpec: ServerElement["spec"] = {
    name: "stepper",
    marker: "data-mtrl-stepper",
    styles: ["stepper"],
    create: () => {
      const doc = (globalThis as { document: Document }).document;
      const root = doc.createElement("div");
      root.className = "mtrl-stepper";
      const slot = doc.createElement("slot");
      slot.setAttribute("name", "step-0");
      root.appendChild(slot);
      return { element: root, destroy() {} };
    },
    setup: ((host: HTMLElement) => {
      const steps = Array.from(host.children).filter(child => child.localName === "m-step");
      steps.forEach((step, index) => {
        const expected = `step-${index}`;
        if (step.getAttribute("slot") !== expected) step.setAttribute("slot", expected);
      });
    }) as never,
  };
  const stepperEntry: ServerElement = {
    spec: stepperSpec,
    css: serverStylesheet(stepperSpec, { stepper: ".mtrl-stepper{display:block}" }),
  };
  const Stepper = makeSolidWrapper(stepperEntry);

  const warnings: string[] = [];
  const originalWarn = console.warn;
  const originalEnv = process.env.NODE_ENV;
  console.warn = (...args) => { warnings.push(args.map(String).join(" ")); };
  try {
    process.env.NODE_ENV = "development";
    let stepCalls = 0;
    const skipped = renderToString(() =>
      createSolid(Stepper, {
        id: "s1",
        children: () => {
          stepCalls += 1;
          return ssrElement("m-step", {}, "One", true);
        },
      }),
    );
    expect(stepCalls, "child resolved once on slot-mutation skip").toBe(1);
    expect(skipped).not.toContain("shadowrootmode");
    expect(skipped).not.toContain("data-mtrl-ssr");
    expect(skipped).not.toContain("data-mtrl-stepper");
    expect(skipped).toContain("One");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("[mtrl]");
    expect(warnings[0]).toContain("<m-stepper>");

    warnings.length = 0;
    process.env.NODE_ENV = "production";
    const prodSkipped = renderToString(() =>
      createSolid(Stepper, {
        id: "s1",
        children: () => ssrElement("m-step", {}, "One", true),
      }),
    );
    expect(prodSkipped).not.toContain("shadowrootmode");
    expect(warnings, "no warning in production").toEqual([]);

    process.env.NODE_ENV = "development";
    const preSlotted = renderToString(() =>
      createSolid(Stepper, {
        id: "s2",
        children: () => ssrElement("m-step", { slot: "step-0" }, "One", true),
      }),
    );
    expect(preSlotted).toContain('<template shadowrootmode="open"');
    expect(preSlotted).toContain('data-mtrl-ssr=""');
    expect(preSlotted).toContain('data-mtrl-stepper=""');
    expect(preSlotted).toContain("mtrl-stepper");
    expect(warnings).toEqual([]);
  } finally {
    console.warn = originalWarn;
    process.env.NODE_ENV = originalEnv;
  }
});

test("custom prefix and isolated definitions for the same tag name do not leak", () => {
  const Prefixed = makeSolidWrapper(skeletonEntry, { prefix: "ui" });
  const prefixedHtml = renderToString(() => createSolid(Prefixed, { variant: "card", lines: 2, children: "Hi" }));
  expect(prefixedHtml).toContain("<ui-skeleton");
  expect(prefixedHtml).toContain('data-mtrl-ssr=""');
  expect(prefixedHtml).toContain("mtrl-skeleton--card");
  expect(prefixedHtml).not.toContain("m-skeleton");

  const entryA = makeSkeletonElement({ name: "skeleton", tagText: "from-app-A", cssText: ".mtrl-skeleton{color:red}" });
  const entryB = makeSkeletonElement({ name: "skeleton", tagText: "from-app-B", cssText: ".mtrl-skeleton{color:blue}" });
  const SkeletonA = makeSolidWrapper(entryA);
  const SkeletonB = makeSolidWrapper(entryB);

  const htmlA = renderToString(() => createSolid(SkeletonA, { variant: "card" }));
  const htmlB = renderToString(() => createSolid(SkeletonB, { variant: "card" }));
  const htmlA2 = renderToString(() => createSolid(SkeletonA, { variant: "card" }));

  expect(htmlA).toContain("from-app-A");
  expect(htmlA).toContain("color:red");
  expect(htmlA).not.toContain("from-app-B");
  expect(htmlB).toContain("from-app-B");
  expect(htmlB).toContain("color:blue");
  expect(htmlB).not.toContain("from-app-A");
  expect(htmlA2).toContain("from-app-A");
  expect(htmlA2).not.toContain("from-app-B");
});

test("propagates a throwing child like a plain element and leaves no state behind", () => {
  const Skeleton = makeSolidWrapper(skeletonEntry);
  const buttonBefore = renderToString(() => createSolid(Button, { label: "Save", variant: "filled" }));

  const Boom = (): JSX.Element => {
    throw new Error("child failed");
  };
  const captureThrow = (fn: () => unknown): unknown => {
    try {
      fn();
    } catch (error) {
      return error;
    }
    throw new Error("Expected render to throw");
  };

  // 1. Throwing child reaches the app with the same error as a plain <section>.
  const plainErr = captureThrow(() =>
    renderToString(() => Dynamic({ component: "section", children: () => createSolid(Boom, {}) } as never)),
  );
  const foreignErr = captureThrow(() =>
    renderToString(() => createSolid(Skeleton, { variant: "card", lines: 2, children: () => createSolid(Boom, {}) })),
  );
  expect(plainErr).toBeInstanceOf(Error);
  expect(foreignErr).toBeInstanceOf(Error);
  expect((foreignErr as Error).constructor).toBe((plainErr as Error).constructor);
  expect((foreignErr as Error).message).toBe("child failed");
  expect((foreignErr as Error).message).toBe((plainErr as Error).message);

  // 2. Nothing stays behind: a healthy foreign host and a healthy core component render cleanly.
  const healthy = renderToString(() => createSolid(Skeleton, { variant: "card", lines: 2, children: "OK" }));
  expect(healthy).toContain('<template shadowrootmode="open" shadowrootdelegatesfocus="">');
  expect(healthy).toContain('data-mtrl-ssr=""');
  expect(healthy).toContain('data-mtrl-skeleton=""');
  expect(healthy).toContain("mtrl-skeleton--card");
  expect(stripRunningCounters(renderToString(() => createSolid(Button, { label: "Save", variant: "filled" }))))
    .toBe(stripRunningCounters(buttonBefore));
});

test("library Solid components stay byte-for-byte identical and segmented-button/server stays compatible", async () => {
  expect(stripRunningCounters(renderToString(() => createSolid(Button, { label: "Save", variant: "filled" })))).toBe(stripRunningCounters(coreBaseline.button));
  expect(stripRunningCounters(renderToString(() => createSolid(Card, { id: "c1", children: "Body" })))).toBe(stripRunningCounters(coreBaseline.card));
  expect(stripRunningCounters(renderToString(() => createSolid(Switch, { checked: true })))).toBe(stripRunningCounters(coreBaseline.switch));
  expect(stripRunningCounters(renderToString(() => createSolid(Tabs, { value: "a", children: '<m-tab value="a">A</m-tab>' })))).toBe(stripRunningCounters(coreBaseline.tabs));
  expect(stripRunningCounters(renderToString(() => createSolid(Slider, { range: true, secondValue: 75 })))).toBe(stripRunningCounters(coreBaseline.slider));

  await import("../../src/components/segmented-button/server");
  const bridge = (globalThis as unknown as Record<symbol, {
    solid: (
      tag: string,
      props: Readonly<Record<string, unknown>>,
      children: JSX.Element,
      optionsOrPrefix: unknown,
      maybePrefix?: string,
    ) => JSX.Element;
  }>)[Symbol.for("mtrl.ssr")];
  // prefix stays the final argument in both 4-arg and 5-arg forms for segmented-button/server.
  expect(bridge.solid("m-segmented-button", {}, "Keep", "m")).toBe("Keep");
  expect(bridge.solid("m-segmented-button", {}, "Keep", { elements: [skeletonEntry] }, "m")).toBe("Keep");
  const direct = bridge.solid("m-skeleton", { variant: "text" }, "Hi", { elements: [skeletonEntry] }, "m") as unknown as { t: string };
  expect(direct.t).toContain("mtrl-skeleton--text");
  const Skeleton = makeSolidWrapper(skeletonEntry);
  const stillWorks = renderToString(() => createSolid(Skeleton, { variant: "card", lines: 2 }));
  expect(stillWorks).toContain('data-mtrl-ssr=""');
  expect(stillWorks).toContain("mtrl-skeleton--card");
});
