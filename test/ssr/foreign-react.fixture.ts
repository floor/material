// test/ssr/foreign-react.fixture.ts
//
// Foreign elements through React SSR and hydration (#2708, step 4 part 1).
// Runs in an isolated realm with no browser globals at import time so
// `src/react` and `src/ssr/react` run in true server mode.
import { expect, test } from "bun:test";
import * as React from "react";
import * as ReactDOMServer from "react-dom/server";
import { JSDOM } from "jsdom";
import { parseHTML } from "linkedom";
import { Badge, Button, Card, Checkbox, Switch, Tab, Tabs, configure } from "../../src/react";
import { getPrefix } from "../../src/elements/adapter";
import type { ElementComponent, ElementSpec } from "../../src/elements/define";
import { serverStylesheet, type ServerElement } from "../../src/ssr";
import { renderReactHost } from "../../src/ssr/host";
import { renderReactHost as browserRenderReactHost } from "../../src/ssr/host-browser";
import { installGlobals } from "../dom-globals";
import { stripRunningCounters } from "./normalize-counters";

const parsed = (html: string) => parseHTML(`<html><body>${html}</body></html>`).document.body.firstElementChild!;
const shadowTemplate = (host: Element) =>
  Array.from(host.children).find(child => child.localName === "template" && child.hasAttribute("shadowrootmode")) as HTMLTemplateElement | undefined;

const renderStream = async (element: React.ReactElement): Promise<string> => {
  const stream = await ReactDOMServer.renderToReadableStream(element);
  await stream.allReady;
  return new Response(stream).text();
};

const skeletonOwnCss =
  ".mtrl-skeleton{display:block}" +
  ".mtrl-skeleton__line{display:block;height:12px}" +
  ".mtrl-skeleton--unused{color:purple}";

const makeSkeletonSpec = (
  name = "skeleton",
  overrides: Partial<Pick<ElementSpec<ElementComponent>, "ssr" | "marker" | "create" | "config">> = {},
  options?: { tagText?: string; onCreate?: () => void },
): ElementSpec<ElementComponent> => ({
  name,
  styles: [name],
  hostStyles: ":host{display:block}",
  ...(overrides.ssr !== undefined ? { ssr: overrides.ssr } : {}),
  ...(overrides.marker !== undefined ? { marker: overrides.marker } : {}),
  attributes: {
    variant: { type: "string", config: "variant" },
    size: { type: "string", config: "size" },
    lines: { type: "number", config: "lines" },
    "no-busy": { type: "boolean" },
  },
  config: overrides.config ?? ((host: HTMLElement) => ({ busy: !host.hasAttribute("no-busy") })),
  create: overrides.create ?? ((config: Record<string, unknown>) => {
    options?.onCreate?.();
    const variant = typeof config.variant === "string" ? config.variant : "text";
    const size = typeof config.size === "string" ? config.size : "medium";
    const lines = Number.isFinite(config.lines) && Number(config.lines) > 0 ? Math.floor(Number(config.lines)) : 1;
    const busy = config.busy !== false;
    const root = document.createElement("div");
    root.className = `mtrl-skeleton mtrl-skeleton--${variant} mtrl-skeleton--${size}`;
    if (busy) root.setAttribute("aria-busy", "true");
    if (options?.tagText) {
      const marker = document.createElement("span");
      marker.className = "mtrl-skeleton__tag";
      marker.textContent = options.tagText;
      root.append(marker);
    }
    if (variant === "text") {
      for (let i = 0; i < lines; i++) {
        const line = document.createElement("span");
        line.className = "mtrl-skeleton__line";
        root.append(line);
      }
    }
    root.append(document.createElement("slot"));
    return { element: root, destroy: () => { root.innerHTML = ""; } };
  }),
});

interface SkeletonWrapperProps {
  variant?: string;
  size?: string;
  lines?: number;
  noBusy?: boolean;
  id?: string;
  children?: React.ReactNode;
}

const makeReactWrapper = (
  entry: ServerElement,
  options: { dependencies?: readonly ServerElement[]; browser?: boolean } = {},
) => {
  const renderHost = options.browser ? browserRenderReactHost : renderReactHost;
  return function ForeignSkeleton(props: SkeletonWrapperProps): React.ReactElement {
    const attrs: Record<string, unknown> = {};
    if (props.variant !== undefined) attrs.variant = props.variant;
    if (props.size !== undefined) attrs.size = props.size;
    if (props.lines !== undefined) attrs.lines = String(props.lines);
    if (props.noBusy) attrs["no-busy"] = "";
    if (props.id !== undefined) attrs.id = props.id;

    const host = renderHost({
      element: entry,
      ...(options.dependencies ? { dependencies: options.dependencies } : {}),
      attributes: attrs,
      children: props.children,
      prefix: getPrefix(),
    });
    const template = host.rendered
      ? React.createElement("template", {
          shadowrootmode: "open",
          shadowrootdelegatesfocus: "",
          dangerouslySetInnerHTML: { __html: host.shadow! },
        })
      : null;
    const hostProps: Record<string, unknown> = { ...host.attributes };
    if (options.browser && entry.spec.ssr !== false) hostProps.suppressHydrationWarning = true;
    return React.createElement(host.tag, hostProps, template, host.children);
  };
};

const skeletonSpec = makeSkeletonSpec();

// Test 1 MUST run before `src/ssr/react` is imported so it proves behaviour without the server bridge.
test("without material/ssr/react and in the browser entry, returns host and children unchanged", () => {
  const plainEntry: ServerElement = { spec: skeletonSpec, css: skeletonOwnCss };
  const Skeleton = makeReactWrapper(plainEntry);
  const html = ReactDOMServer.renderToString(
    React.createElement(Skeleton, { variant: "text", lines: 3 }, React.createElement("span", null, "Light")),
  );
  expect(html, "no server bridge emits plain host without template or data-mtrl-ssr").toBe(
    '<m-skeleton variant="text" lines="3"><span>Light</span></m-skeleton>',
  );

  // Browser condition entry is an inert pass-through preserving exact references.
  const attrs = { variant: "text", lines: "2" };
  const child = React.createElement("span", null, "Same");
  const browserHost = browserRenderReactHost({ element: plainEntry, attributes: attrs, children: child, prefix: "m" });
  expect(browserHost.rendered).toBe(false);
  expect(browserHost.shadow).toBeUndefined();
  expect(browserHost.tag).toBe("m-skeleton");
  expect(browserHost.attributes).toBe(attrs);
  expect(browserHost.children).toBe(child);
});

// Shared server fixtures populated once the React SSR bridge is installed in test 2.
let skeletonEntry: ServerElement;
let coreBaseline: Record<string, string>;

test("renders a foreign React wrapper alone with declarative shadow, data-mtrl-ssr and spec marker", async () => {
  await import("./css.fixture");
  await import("../../src/ssr/react");

  // Capture library React component output before any foreign host renders.
  coreBaseline = {
    button: ReactDOMServer.renderToString(React.createElement(Button, { label: "Save", variant: "filled" })),
    card: ReactDOMServer.renderToString(React.createElement(Card, { headline: "Title" }, "Body")),
    switch: ReactDOMServer.renderToString(React.createElement(Switch, { checked: true })),
    checkbox: ReactDOMServer.renderToString(React.createElement(Checkbox, { checked: true })),
    badge: ReactDOMServer.renderToString(React.createElement(Badge, { label: "4" })),
    tabs: ReactDOMServer.renderToString(
      React.createElement(Tabs, { value: "a" },
        React.createElement(Tab, { value: "a", label: "A" }),
        React.createElement(Tab, { value: "b", label: "B" })),
    ),
  };

  skeletonEntry = { spec: skeletonSpec, css: serverStylesheet(skeletonSpec, { skeleton: skeletonOwnCss }) };
  const Skeleton = makeReactWrapper(skeletonEntry);

  const html = ReactDOMServer.renderToString(React.createElement(Skeleton, { variant: "text", lines: 3, size: "large" }));
  const host = parsed(html);
  expect(host.localName).toBe("m-skeleton");
  expect(host.hasAttribute("data-mtrl-ssr"), "rendered foreign host carries data-mtrl-ssr").toBe(true);
  const template = shadowTemplate(host);
  expect(template, "emits declarative shadow template").toBeDefined();
  const shadow = template!.content;
  expect(shadow.querySelectorAll('[part="line"]'), "renders 3 skeleton lines").toHaveLength(3);
  const styleText = shadow.querySelector("style")?.textContent ?? "";
  expect(styleText, "includes host styles").toContain(":host{display:block}");
  expect(styleText, "includes active skeleton CSS").toContain(".mtrl-skeleton__line");
  expect(styleText, "prunes unused CSS").not.toContain(".mtrl-skeleton--unused");

  // Spec marker is stamped on the host only when rendered.
  const markedSpec = makeSkeletonSpec("marked-skeleton", { marker: "data-mtrl-foreign-mark" });
  const markedEntry: ServerElement = { spec: markedSpec, css: serverStylesheet(markedSpec, { "marked-skeleton": skeletonOwnCss }) };
  const Marked = makeReactWrapper(markedEntry);
  const markedHost = parsed(ReactDOMServer.renderToString(React.createElement(Marked, { lines: 1 })));
  expect(markedHost.hasAttribute("data-mtrl-ssr")).toBe(true);
  expect(markedHost.hasAttribute("data-mtrl-foreign-mark"), "spec marker stamped on rendered host").toBe(true);
});

test("nests foreign and core React components both ways and supports shadow dependencies", () => {
  const Skeleton = makeReactWrapper(skeletonEntry);

  // Foreign inside core Card.
  const insideCore = ReactDOMServer.renderToString(
    React.createElement(Card, null, React.createElement(Skeleton, { lines: 2 })),
  );
  const cardHost = parsed(insideCore);
  expect(insideCore.match(/shadowrootmode="open"/g), "card + nested foreign skeleton").toHaveLength(2);
  expect(cardHost.hasAttribute("data-mtrl-ssr")).toBe(true);
  const innerSk = cardHost.querySelector("m-skeleton")!;
  expect(innerSk.hasAttribute("data-mtrl-ssr")).toBe(true);
  expect(shadowTemplate(innerSk)!.content.querySelectorAll('[part="line"]')).toHaveLength(2);

  // Core Button inside foreign Skeleton.
  const coreInsideForeign = ReactDOMServer.renderToString(
    React.createElement(Skeleton, { variant: "card" }, React.createElement(Button, { label: "Save" })),
  );
  const skHost = parsed(coreInsideForeign);
  expect(coreInsideForeign.match(/shadowrootmode="open"/g), "foreign skeleton + nested core button").toHaveLength(2);
  expect(skHost.hasAttribute("data-mtrl-ssr")).toBe(true);
  const innerBtn = skHost.querySelector("m-button")!;
  expect(innerBtn.hasAttribute("data-mtrl-ssr")).toBe(true);
  expect(coreInsideForeign).toContain("<slot>Save</slot>");

  // Foreign factory creates another foreign element inside its shadow root via `dependencies`.
  const compositeSpec: ElementSpec<ElementComponent> = {
    name: "composite-panel",
    styles: ["composite-panel"],
    hostStyles: ":host{display:block}",
    create: () => {
      const box = document.createElement("div");
      box.className = "mtrl-composite-panel";
      const childSk = document.createElement("m-skeleton");
      childSk.setAttribute("lines", "2");
      box.append(childSk);
      return { element: box, destroy: () => { box.innerHTML = ""; } };
    },
  };
  const compositeEntry: ServerElement = {
    spec: compositeSpec,
    css: serverStylesheet(compositeSpec, { "composite-panel": ".mtrl-composite-panel{display:block}" }),
  };
  const Composite = makeReactWrapper(compositeEntry, { dependencies: [skeletonEntry] });
  const compositeHtml = ReactDOMServer.renderToString(React.createElement(Composite));
  expect(compositeHtml.match(/shadowrootmode="open"/g), "outer composite + factory-created inner skeleton").toHaveLength(2);
  expect(compositeHtml).toContain('part="line"');
});

test("handles Suspense children with retry on a foreign React wrapper", async () => {
  const Skeleton = makeReactWrapper(skeletonEntry);
  let resolved: string | undefined;
  let pending: Promise<void> | undefined;
  const Delayed = (): React.ReactElement => {
    if (resolved !== undefined) return React.createElement("span", { id: "ready" }, resolved);
    pending ??= new Promise<void>(resolve => setTimeout(() => { resolved = "Loaded after wait"; resolve(); }, 15));
    throw pending;
  };

  const html = await renderStream(
    React.createElement(
      Skeleton,
      { variant: "card" },
      React.createElement(React.Suspense, { fallback: React.createElement("span", { id: "fb" }, "Loading") },
        React.createElement(Delayed)),
    ),
  );
  const host = parsed(html);
  expect(host.hasAttribute("data-mtrl-ssr"), "host marked after Suspense retry succeeds").toBe(true);
  expect(shadowTemplate(host), "host has declarative shadow root after retry").toBeDefined();
  expect(html, "resolved child content is present").toContain("Loaded after wait");
  expect(html, "fallback is replaced by resolved content").not.toContain('id="fb"');
});

test("honours static and predicate ssr opt-outs with no root and no mark", () => {
  let staticCreated = 0;
  const staticSpec = makeSkeletonSpec("static-react-skeleton", { ssr: false, marker: "data-mtrl-static-mark" }, { onCreate: () => { staticCreated++; } });
  const staticEntry: ServerElement = { spec: staticSpec, css: serverStylesheet(staticSpec, { "static-react-skeleton": skeletonOwnCss }) };
  const StaticSkeleton = makeReactWrapper(staticEntry);

  const staticHtml = ReactDOMServer.renderToString(
    React.createElement(StaticSkeleton, { id: "s1" }, React.createElement("span", null, "Light")),
  );
  expect(staticCreated, "ssr: false factory must not run").toBe(0);
  expect(staticHtml, "ssr: false emits no template, no data-mtrl-ssr, no marker").toBe(
    '<m-static-react-skeleton id="s1"><span>Light</span></m-static-react-skeleton>',
  );

  let predCreated = 0;
  const predSpec = makeSkeletonSpec(
    "pred-react-skeleton",
    { ssr: (host: HTMLElement) => !host.hasAttribute("no-busy"), marker: "data-mtrl-pred-mark" },
    { onCreate: () => { predCreated++; } },
  );
  const predEntry: ServerElement = { spec: predSpec, css: serverStylesheet(predSpec, { "pred-react-skeleton": skeletonOwnCss }) };
  const PredSkeleton = makeReactWrapper(predEntry);

  const optedOut = ReactDOMServer.renderToString(
    React.createElement(PredSkeleton, { noBusy: true }, React.createElement("span", null, "Fallback")),
  );
  expect(predCreated, "predicate false must not run factory").toBe(0);
  expect(optedOut, "predicate false emits no template, no data-mtrl-ssr, no marker").toBe(
    '<m-pred-react-skeleton no-busy=""><span>Fallback</span></m-pred-react-skeleton>',
  );

  const rendered = ReactDOMServer.renderToString(React.createElement(PredSkeleton, { lines: 2 }));
  expect(predCreated, "predicate true runs factory once").toBe(1);
  const renderedHost = parsed(rendered);
  expect(renderedHost.hasAttribute("data-mtrl-ssr")).toBe(true);
  expect(renderedHost.hasAttribute("data-mtrl-pred-mark")).toBe(true);
  expect(shadowTemplate(renderedHost)).toBeDefined();
});

test("skips root and mark with a dev-only warning when mounting changes a direct child's slot", () => {
  const stepperSpec: ElementSpec<ElementComponent> = {
    name: "react-stepper",
    styles: ["react-stepper"],
    hostStyles: ":host{display:block}",
    marker: "data-mtrl-stepper-mark",
    config: (host: HTMLElement) => {
      let i = 0;
      for (const child of Array.from(host.children)) {
        if (child.localName === "m-step") {
          const slot = `step-${i++}`;
          if (child.getAttribute("slot") !== slot) child.setAttribute("slot", slot);
        }
      }
      return { count: i };
    },
    create: () => {
      const root = document.createElement("div");
      root.className = "mtrl-react-stepper";
      const slot = document.createElement("slot");
      slot.setAttribute("name", "step-0");
      root.append(slot);
      return { element: root, destroy: () => { root.innerHTML = ""; } };
    },
  };
  const stepperEntry: ServerElement = {
    spec: stepperSpec,
    css: serverStylesheet(stepperSpec, { "react-stepper": ".mtrl-react-stepper{display:block}" }),
  };
  const Stepper = makeReactWrapper(stepperEntry);

  const warnings: string[] = [];
  const originalWarn = console.warn;
  const originalEnv = process.env.NODE_ENV;
  console.warn = (...args: unknown[]) => { warnings.push(args.map(String).join(" ")); };
  try {
    process.env.NODE_ENV = "development";
    const skipped = ReactDOMServer.renderToString(
      React.createElement(Stepper, null, React.createElement("m-step", { label: "One" }, "Body")),
    );
    expect(skipped, "slot-mutating mount emits no template, no data-mtrl-ssr, no marker").toBe(
      '<m-react-stepper><m-step label="One">Body</m-step></m-react-stepper>',
    );
    expect(warnings.some(w => w.includes("[mtrl]") && w.includes("<m-react-stepper>")), "dev warning names host").toBe(true);

    // Silent in production, still skipped.
    warnings.length = 0;
    process.env.NODE_ENV = "production";
    const prodSkipped = ReactDOMServer.renderToString(
      React.createElement(Stepper, null, React.createElement("m-step", { label: "One" }, "Body")),
    );
    expect(prodSkipped).toBe('<m-react-stepper><m-step label="One">Body</m-step></m-react-stepper>');
    expect(warnings, "no warning in production").toEqual([]);

    // When the child already carries the matching slot, no slot changes during mount so the root renders cleanly.
    process.env.NODE_ENV = "development";
    const preSlotted = ReactDOMServer.renderToString(
      React.createElement(Stepper, null, React.createElement("m-step", { label: "One", slot: "step-0" }, "Body")),
    );
    const preHost = parsed(preSlotted);
    expect(preHost.hasAttribute("data-mtrl-ssr"), "pre-slotted host renders root and mark").toBe(true);
    expect(shadowTemplate(preHost)).toBeDefined();
    expect(warnings, "no warning when child already has the slot").toEqual([]);
  } finally {
    console.warn = originalWarn;
    process.env.NODE_ENV = originalEnv;
  }
});

test("supports custom tag prefix on foreign and nested core React wrappers", () => {
  const Skeleton = makeReactWrapper(skeletonEntry);
  configure({ prefix: "ui" });
  try {
    const html = ReactDOMServer.renderToString(
      React.createElement(Skeleton, { lines: 2 }, React.createElement(Button, { label: "Go" })),
    );
    const host = parsed(html);
    expect(host.localName).toBe("ui-skeleton");
    expect(host.hasAttribute("data-mtrl-ssr")).toBe(true);
    expect(shadowTemplate(host)!.content.querySelectorAll('[part="line"]')).toHaveLength(2);
    const inner = host.querySelector("ui-button")!;
    expect(inner.hasAttribute("data-mtrl-ssr")).toBe(true);
    expect(html).toContain("<slot>Go</slot>");
  } finally {
    configure({ prefix: "m" });
  }
});

test("keeps two interleaved requests with different definitions of the same name isolated", async () => {
  const specA = makeSkeletonSpec("skeleton", {}, { tagText: "from-app-A" });
  const specB = makeSkeletonSpec("skeleton", {}, { tagText: "from-app-B" });
  const entryA: ServerElement = {
    spec: specA,
    css: serverStylesheet(specA, { skeleton: ".mtrl-skeleton{color:red}" }),
  };
  const entryB: ServerElement = {
    spec: specB,
    css: serverStylesheet(specB, { skeleton: ".mtrl-skeleton{color:blue}" }),
  };
  const SkeletonA = makeReactWrapper(entryA);
  const SkeletonB = makeReactWrapper(entryB);

  const makeDelayed = (label: string, delayMs: number) => {
    let value: string | undefined;
    let promise: Promise<void> | undefined;
    return function DelayedNode(): React.ReactElement {
      if (value !== undefined) return React.createElement("span", null, value);
      promise ??= new Promise<void>(resolve => setTimeout(() => { value = label; resolve(); }, delayMs));
      throw promise;
    };
  };
  const DelayedA = makeDelayed("child-A", 20);
  const DelayedB = makeDelayed("child-B", 5);

  const [htmlA, htmlB] = await Promise.all([
    renderStream(React.createElement(SkeletonA, { variant: "card" },
      React.createElement(React.Suspense, { fallback: "wait-A" }, React.createElement(DelayedA)))),
    renderStream(React.createElement(SkeletonB, { variant: "card" },
      React.createElement(React.Suspense, { fallback: "wait-B" }, React.createElement(DelayedB)))),
  ]);

  expect(htmlA, "request A uses definition A").toContain("from-app-A");
  expect(htmlA, "request A uses CSS A").toContain("color:red");
  expect(htmlA, "request A never sees definition B").not.toContain("from-app-B");
  expect(htmlA, "request A never sees CSS B").not.toContain("color:blue");
  expect(htmlA).toContain("child-A");

  expect(htmlB, "request B uses definition B").toContain("from-app-B");
  expect(htmlB, "request B uses CSS B").toContain("color:blue");
  expect(htmlB, "request B never sees definition A").not.toContain("from-app-A");
  expect(htmlB, "request B never sees CSS A").not.toContain("color:red");
  expect(htmlB).toContain("child-B");
});

test("propagates a throwing child like a plain element, never marks a Suspense host without a shadow root, and leaves no state behind", async () => {
  const markedSpec = makeSkeletonSpec("throw-skeleton", { marker: "data-mtrl-foreign-mark" });
  const markedEntry: ServerElement = { spec: markedSpec, css: serverStylesheet(markedSpec, { "throw-skeleton": skeletonOwnCss }) };
  const Marked = makeReactWrapper(markedEntry);

  const buttonBefore = ReactDOMServer.renderToString(React.createElement(Button, { label: "Save", variant: "filled" }));

  const Boom = (): React.ReactElement => {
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

  // 1. Throwing child without Suspense: same error reaches the app as with a plain <section>.
  const originalWarn = console.warn;
  console.warn = () => {};
  let plainErr: unknown;
  let foreignErr: unknown;
  try {
    plainErr = captureThrow(() =>
      ReactDOMServer.renderToString(React.createElement("section", null, React.createElement(Boom))),
    );
    foreignErr = captureThrow(() =>
      ReactDOMServer.renderToString(React.createElement(Marked, { variant: "text", lines: 2 }, React.createElement(Boom))),
    );
  } finally {
    console.warn = originalWarn;
  }
  expect(plainErr).toBeInstanceOf(Error);
  expect(foreignErr).toBeInstanceOf(Error);
  expect((foreignErr as Error).constructor).toBe((plainErr as Error).constructor);
  expect((foreignErr as Error).message).toBe("child failed");
  expect((foreignErr as Error).message).toBe((plainErr as Error).message);

  // 2. With a Suspense boundary around the failing child, the host outside the
  // boundary reports the same error and is never marked without a shadow root.
  const renderStreamWithErrors = async (element: React.ReactElement): Promise<{ html: string; errors: unknown[] }> => {
    const errors: unknown[] = [];
    const stream = await ReactDOMServer.renderToReadableStream(element, {
      onError(error: unknown) {
        errors.push(error);
      },
    });
    await stream.allReady;
    return { html: await new Response(stream).text(), errors };
  };
  const suspenseChild = (): React.ReactElement =>
    React.createElement(
      React.Suspense,
      { fallback: React.createElement("span", null, "fallback") },
      React.createElement(Boom),
    );
  const plainStream = await renderStreamWithErrors(React.createElement("section", null, suspenseChild()));
  const foreignStream = await renderStreamWithErrors(
    React.createElement(Marked, { variant: "text", lines: 2 }, suspenseChild()),
  );
  expect(plainStream.errors.length).toBeGreaterThan(0);
  expect(foreignStream.errors.length).toBeGreaterThan(0);
  expect(foreignStream.errors[0]).toBeInstanceOf(Error);
  expect((foreignStream.errors[0] as Error).constructor).toBe((plainStream.errors[0] as Error).constructor);
  expect((foreignStream.errors[0] as Error).message).toBe((plainStream.errors[0] as Error).message);

  const streamHost = parsed(foreignStream.html);
  expect(streamHost.localName).toBe("m-throw-skeleton");
  const hasTemplate = shadowTemplate(streamHost) !== undefined;
  expect(streamHost.hasAttribute("data-mtrl-ssr"), "host outside Suspense must not carry data-mtrl-ssr without a shadow root").toBe(hasTemplate);
  expect(streamHost.hasAttribute("data-mtrl-foreign-mark"), "host outside Suspense must not carry spec marker without a shadow root").toBe(hasTemplate);

  // 3. Nothing stays behind: a healthy foreign host and a healthy core component render cleanly.
  const healthyHost = parsed(
    ReactDOMServer.renderToString(React.createElement(Marked, { variant: "text", lines: 2 }, React.createElement("span", null, "OK"))),
  );
  expect(shadowTemplate(healthyHost), "healthy foreign host emits declarative shadow root").toBeDefined();
  expect(healthyHost.hasAttribute("data-mtrl-ssr"), "healthy foreign host carries data-mtrl-ssr").toBe(true);
  expect(healthyHost.hasAttribute("data-mtrl-foreign-mark"), "healthy foreign host carries spec marker").toBe(true);
  expect(stripRunningCounters(ReactDOMServer.renderToString(React.createElement(Button, { label: "Save", variant: "filled" }))))
    .toBe(stripRunningCounters(buttonBefore));
});

test("library React components keep byte-for-byte identical server output", () => {
  expect(stripRunningCounters(ReactDOMServer.renderToString(React.createElement(Button, { label: "Save", variant: "filled" })))).toBe(stripRunningCounters(coreBaseline.button));
  expect(stripRunningCounters(ReactDOMServer.renderToString(React.createElement(Card, { headline: "Title" }, "Body")))).toBe(stripRunningCounters(coreBaseline.card));
  expect(stripRunningCounters(ReactDOMServer.renderToString(React.createElement(Switch, { checked: true })))).toBe(stripRunningCounters(coreBaseline.switch));
  expect(stripRunningCounters(ReactDOMServer.renderToString(React.createElement(Checkbox, { checked: true })))).toBe(stripRunningCounters(coreBaseline.checkbox));
  expect(stripRunningCounters(ReactDOMServer.renderToString(React.createElement(Badge, { label: "4" })))).toBe(stripRunningCounters(coreBaseline.badge));
  expect(stripRunningCounters(ReactDOMServer.renderToString(
    React.createElement(Tabs, { value: "a" },
      React.createElement(Tab, { value: "a", label: "A" }),
      React.createElement(Tab, { value: "b", label: "B" })),
  ))).toBe(stripRunningCounters(coreBaseline.tabs));
});

test("hydrates cleanly with identical child nodes and still warns on an added app attribute", async () => {
  const ServerSkeleton = makeReactWrapper(skeletonEntry);
  const ClientSkeleton = makeReactWrapper(skeletonEntry, { browser: true });
  const serverHtml = ReactDOMServer.renderToString(
    React.createElement(
      ServerSkeleton,
      { variant: "card", lines: 2 },
      React.createElement("span", { id: "child", "data-app": "ok" }, "Hello"),
    ),
  );
  expect(serverHtml).toContain('data-mtrl-ssr=""');
  expect(serverHtml).toContain('<template shadowrootmode="open"');

  const dom = new JSDOM("<!doctype html><html><body><div id='clean'></div><div id='mismatch'></div></body></html>", {
    url: "http://localhost",
  });
  const teardown = installGlobals({
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    SVGElement: dom.window.SVGElement,
    DocumentFragment: dom.window.DocumentFragment,
    MutationObserver: dom.window.MutationObserver,
    requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(cb, 0),
    cancelAnimationFrame: clearTimeout,
  });

  const parseDeclarativeShadow = (container: Element): void => {
    for (const template of Array.from(container.querySelectorAll("template[shadowrootmode]"))) {
      const host = template.parentElement!;
      if (!host.shadowRoot) {
        const shadow = host.attachShadow({ mode: "open" });
        shadow.innerHTML = template.innerHTML;
      }
      template.remove();
    }
  };

  const originalError = console.error;
  const originalEnv = process.env.NODE_ENV;
  const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: unknown };
  const hadActEnv = "IS_REACT_ACT_ENVIRONMENT" in actGlobal;
  const previousActEnv = actGlobal.IS_REACT_ACT_ENVIRONMENT;
  let cleanRoot: { unmount: () => void } | undefined;
  let mismatchRoot: { unmount: () => void } | undefined;
  try {
    process.env.NODE_ENV = "development";
    actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
    const { hydrateRoot } = await import("react-dom/client");

    // 1. Clean hydration: zero warnings, same DOM nodes before and after, attributes preserved.
    const cleanContainer = dom.window.document.getElementById("clean")!;
    cleanContainer.innerHTML = serverHtml;
    parseDeclarativeShadow(cleanContainer);
    const hostBefore = cleanContainer.querySelector("m-skeleton")!;
    const childBefore = cleanContainer.querySelector("#child")!;
    expect(hostBefore.shadowRoot, "parsed declarative shadow root exists before hydration").not.toBeNull();

    const cleanErrors: string[] = [];
    const cleanRecoverable: unknown[] = [];
    console.error = (...args: unknown[]) => { cleanErrors.push(args.map(String).join(" ")); };
    await React.act(async () => {
      cleanRoot = hydrateRoot(
        cleanContainer,
        React.createElement(
          ClientSkeleton,
          { variant: "card", lines: 2 },
          React.createElement("span", { id: "child", "data-app": "ok" }, "Hello"),
        ),
        { onRecoverableError: (error) => { cleanRecoverable.push(error); } },
      );
    });
    expect(cleanErrors, "clean hydration logs no console errors").toEqual([]);
    expect(cleanRecoverable, "clean hydration reports no recoverable errors").toEqual([]);
    expect(cleanContainer.querySelector("m-skeleton"), "host DOM node preserved").toBe(hostBefore);
    expect(cleanContainer.querySelector("#child"), "child DOM node preserved").toBe(childBefore);
    expect(hostBefore.hasAttribute("data-mtrl-ssr"), "server mark kept through hydration").toBe(true);
    expect(hostBefore.getAttribute("variant"), "host variant matches").toBe("card");
    expect(hostBefore.getAttribute("lines"), "host lines matches").toBe("2");
    await React.act(async () => {
      cleanRoot?.unmount();
      cleanRoot = undefined;
    });

    // 2. Mismatch: an added attribute from the app on the child still triggers a hydration warning.
    const mismatchContainer = dom.window.document.getElementById("mismatch")!;
    mismatchContainer.innerHTML = serverHtml;
    parseDeclarativeShadow(mismatchContainer);

    const mismatchErrors: string[] = [];
    const mismatchRecoverable: unknown[] = [];
    console.error = (...args: unknown[]) => { mismatchErrors.push(args.map(String).join(" ")); };
    await React.act(async () => {
      mismatchRoot = hydrateRoot(
        mismatchContainer,
        React.createElement(
          ClientSkeleton,
          { variant: "card", lines: 2 },
          React.createElement("span", { id: "child", "data-app": "ok", "data-client-only": "added" }, "Hello"),
        ),
        { onRecoverableError: (error) => { mismatchRecoverable.push(error); } },
      );
    });
    expect(
      mismatchErrors.length + mismatchRecoverable.length,
      "added app attribute on child must still trigger a React hydration warning",
    ).toBeGreaterThan(0);
    await React.act(async () => {
      mismatchRoot?.unmount();
      mismatchRoot = undefined;
    });
  } finally {
    if (cleanRoot || mismatchRoot) {
      await React.act(async () => {
        cleanRoot?.unmount();
        mismatchRoot?.unmount();
      });
    }
    // Wait one scheduler turn so React finishes teardown work while globals are still present.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    if (hadActEnv) actGlobal.IS_REACT_ACT_ENVIRONMENT = previousActEnv;
    else delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
    console.error = originalError;
    process.env.NODE_ENV = originalEnv;
    teardown();
  }
});
