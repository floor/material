// test/ssr/foreign-svelte.fixture.ts
// Spawned by render-element.test.ts. No DOM shim: this process is the server.
import "./css.fixture";
import { expect, test } from "bun:test";
import type { Component } from "svelte";
import { render } from "svelte/server";
import { buttonElement, cardElement, sliderElement, switchElement, tabsElement } from "../../src/elements";
import { adapter, shadowMarkup } from "../../src/svelte/runtime";
import { renderSvelteHost } from "../../src/ssr/host";
import { renderSvelteHost as renderSvelteHostBrowser } from "../../src/ssr/host-browser";
import { serverStylesheet, type ServerElement } from "../../src/ssr";
import { stripRunningCounters } from "./normalize-counters";

interface MarkupRenderer {
  push(html: string): void;
  component(renderBody: (renderer: MarkupRenderer) => void, owner?: unknown): void;
}

type ServerSnippet = (renderer: MarkupRenderer) => void;
type ServerSlot = readonly [string, ServerSnippet];

const escapeAttr = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const serializeAttributes = (attributes: Readonly<Record<string, unknown>>): string => {
  let out = "";
  for (const [name, value] of Object.entries(attributes)) {
    if (typeof value === "string") out += ` ${name}="${escapeAttr(value)}"`;
    else if (typeof value === "number" && Number.isFinite(value)) out += ` ${name}="${value}"`;
    else if (value === true) out += ` ${name}=""`;
  }
  return out;
};

/** Simulates a compiled Svelte 5 server component for a foreign element using `renderSvelteHost`. */
const renderForeignHostToTarget = (
  target: MarkupRenderer,
  options: {
    element: ServerElement;
    dependencies?: readonly ServerElement[];
    attributes: Readonly<Record<string, unknown>>;
    children?: ServerSnippet;
    slots?: readonly ServerSlot[];
    prefix?: string;
    browser?: boolean;
  },
): void => {
  const fn = options.browser ? renderSvelteHostBrowser : renderSvelteHost;
  const result = fn({
    element: options.element,
    dependencies: options.dependencies,
    attributes: options.attributes,
    children: options.children,
    slots: options.slots,
    prefix: options.prefix,
  });
  target.push(`<${result.tag}${serializeAttributes(result.attributes)}>`);
  if (result.rendered && result.shadow) target.push(result.shadow);
  result.children?.(target);
  for (const [slot, snippet] of result.slots) {
    target.push(`<span style="display: contents" slot="${slot}">`);
    snippet(target);
    target.push("</span>");
  }
  target.push(`</${result.tag}>`);
};

/** Renders a Svelte 5 server component body with `svelte/server`. */
const renderSvelteTree = (body: (target: MarkupRenderer) => void): string => {
  const Root = (renderer: MarkupRenderer): void => {
    renderer.component(body, Root);
  };
  return render(Root as unknown as Component<Record<string, never>>, { props: {} }).body;
};

/** Renders a library Svelte component (using `adapter` + `shadowMarkup`) into a Svelte 5 server tree. */
const renderCoreAdapterToTarget = (
  target: MarkupRenderer,
  component: ReturnType<typeof adapter>,
  props: Record<string, unknown>,
  children?: ServerSnippet,
  live: Record<string, unknown> = {},
): void => {
  const shadow = shadowMarkup(component, props, children as never, live);
  const attrs = component.attributes(props, live, shadow);
  target.push(`<${component.tag}${serializeAttributes(attrs)}>`);
  if (shadow) target.push(shadow);
  children?.(target);
  target.push(`</${component.tag}>`);
};

/** Builds a realistic Skeleton-like foreign element definition with optional slots and marker. */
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
    slots: ["header", "actions"],
    config: ((host: HTMLElement) => ({
      variant: host.getAttribute("variant") ?? "text",
      lines: Number(host.getAttribute("lines") ?? "1"),
      hasHeaderSlot: host.querySelector('[slot="header"]') !== null,
      hasActionsSlot: host.querySelector('[slot="actions"]') !== null,
      lightText: host.textContent?.trim() ?? "",
    })) as never,
    create: (config: Record<string, unknown>) => {
      options.onCreate?.();
      const doc = (globalThis as { document: Document }).document;
      const root = doc.createElement("div");
      root.className = `mtrl-${name} mtrl-${name}--${String(config.variant ?? "text")}`;
      if (options.tagText) root.setAttribute("data-origin", options.tagText);
      const count = Number(config.lines ?? 1);
      for (let i = 0; i < count; i++) {
        const line = doc.createElement("span");
        line.className = `mtrl-${name}-line`;
        root.appendChild(line);
      }
      if (config.hasHeaderSlot) {
        const header = doc.createElement("div");
        header.className = `mtrl-${name}-header`;
        const headerSlot = doc.createElement("slot");
        headerSlot.setAttribute("name", "header");
        header.appendChild(headerSlot);
        root.appendChild(header);
      }
      const bodySlot = doc.createElement("slot");
      root.appendChild(bodySlot);
      if (config.hasActionsSlot) {
        const actions = doc.createElement("div");
        actions.className = `mtrl-${name}-actions`;
        const actionsSlot = doc.createElement("slot");
        actionsSlot.setAttribute("name", "actions");
        actions.appendChild(actionsSlot);
        root.appendChild(actions);
      }
      return { element: root, destroy() {} };
    },
  };
  const css = serverStylesheet(spec, {
    [name]: options.cssText ?? `.mtrl-${name}{display:block}.mtrl-${name}-line{height:12px}.mtrl-${name}-unused{color:purple}`,
  });
  return { spec, css };
};

const skeletonEntry = makeSkeletonElement({ marker: "data-mtrl-skeleton" });

test("without material/ssr/svelte loaded and via browser entry, renderSvelteHost is an inert pass-through", () => {
  const attachSymbol = Symbol("svelte-attach");
  const attrs: Record<string | symbol, unknown> = { variant: "card", lines: 3, [attachSymbol]: () => {} };
  const children: ServerSnippet = (t) => { t.push("<span>Inner</span>"); };
  const slots: readonly ServerSlot[] = [["actions", (t) => { t.push("<button>Go</button>"); }]];

  const serverResult = renderSvelteHost({ element: skeletonEntry, attributes: attrs as Record<string, unknown>, children, slots });
  expect(serverResult.rendered, "no Svelte bridge installed yet").toBe(false);
  expect(serverResult.tag).toBe("m-skeleton");
  expect(serverResult.attributes, "attributes returned unchanged by reference").toBe(attrs as Record<string, unknown>);
  expect(Reflect.get(serverResult.attributes, attachSymbol), "symbol attachment kept").toBe(attrs[attachSymbol]);
  expect(serverResult.attributes["data-mtrl-ssr"]).toBeUndefined();
  expect(serverResult.attributes["data-mtrl-skeleton"]).toBeUndefined();
  expect(serverResult.children).toBe(children);
  expect(serverResult.slots).toBe(slots);
  expect(serverResult.shadow).toBeUndefined();

  const omittedSlots = renderSvelteHost({ element: skeletonEntry, attributes: attrs as Record<string, unknown> });
  expect(omittedSlots.rendered).toBe(false);
  expect(omittedSlots.slots).toEqual([]);

  const browserResult = renderSvelteHostBrowser({ element: skeletonEntry, attributes: attrs as Record<string, unknown>, children, slots, prefix: "ui" });
  expect(browserResult.rendered).toBe(false);
  expect(browserResult.tag).toBe("ui-skeleton");
  expect(browserResult.attributes).toBe(attrs as Record<string, unknown>);
  expect(browserResult.children).toBe(children);
  expect(browserResult.slots).toBe(slots);
  expect(browserResult.shadow).toBeUndefined();
});

// Capture core Svelte server output before any foreign renders.
const coreBaseline: Record<string, string> = {};
const coreButton = adapter(buttonElement.spec, () => "m-button");
const coreCard = adapter(cardElement.spec, () => "m-card");
const coreSwitch = adapter(switchElement.spec, () => "m-switch");
const coreTabs = adapter(tabsElement.spec, () => "m-tabs");
const coreSlider = adapter(sliderElement.spec, () => "m-slider");

test("renders a foreign Svelte host alone with children, named slots, marker, symbol attachments, and explicit rendered flag", async () => {
  await import("../../src/ssr/svelte");

  coreBaseline.button = shadowMarkup(coreButton, { label: "Save", variant: "filled" }, undefined, {});
  coreBaseline.card = shadowMarkup(coreCard, { id: "c1" }, ((t: MarkupRenderer) => { t.push("Body"); }) as never, {});
  coreBaseline.switch = shadowMarkup(coreSwitch, { checked: true }, undefined, {});
  coreBaseline.tabs = shadowMarkup(coreTabs, { value: "a" }, ((t: MarkupRenderer) => { t.push('<m-tab value="a">A</m-tab>'); }) as never, {});
  coreBaseline.slider = shadowMarkup(coreSlider, { range: true }, undefined, { secondValue: 75 });

  // Browser stub remains inert even after material/ssr/svelte is loaded.
  const browserAttrs = { variant: "card", lines: 2 };
  const browserAfter = renderSvelteHostBrowser({ element: skeletonEntry, attributes: browserAttrs });
  expect(browserAfter.rendered).toBe(false);
  expect(browserAfter.attributes).toBe(browserAttrs);
  expect(browserAfter.shadow).toBeUndefined();

  const attachSymbol = Symbol("svelte-attach");
  const attachFn = () => {};
  const attrs: Record<string | symbol, unknown> = { variant: "card", lines: 3, [attachSymbol]: attachFn };
  const children: ServerSnippet = (t) => { t.push("<span>Loading body</span>"); };
  const slots: readonly ServerSlot[] = [
    ["header", (t) => { t.push("<strong>Title</strong>"); }],
    ["actions", (t) => { t.push("<button>Retry</button>"); }],
  ];

  const result = renderSvelteHost({ element: skeletonEntry, attributes: attrs as Record<string, unknown>, children, slots });
  expect(result.rendered, "explicit rendered flag is true").toBe(true);
  expect(result.tag).toBe("m-skeleton");
  expect(result.attributes["data-mtrl-ssr"]).toBe("");
  expect(result.attributes["data-mtrl-skeleton"]).toBe("");
  expect(result.attributes.variant).toBe("card");
  expect(result.attributes.lines).toBe(3);
  expect(Reflect.get(result.attributes, attachSymbol), "symbol attachment preserved when marked").toBe(attachFn);
  expect(result.children).toBe(children);
  expect(result.slots).toBe(slots);
  expect(result.shadow?.startsWith('<template shadowrootmode="open" shadowrootdelegatesfocus="">')).toBe(true);
  expect(result.shadow?.endsWith("</template>")).toBe(true);
  expect(result.shadow).toContain("mtrl-skeleton--card");
  expect(result.shadow?.match(/<span\b[^>]*\sclass="mtrl-skeleton-line"[^>]*>/g)?.length).toBe(3);
  expect(result.shadow, "header named slot reached factory").toContain('name="header"');
  expect(result.shadow, "actions named slot reached factory").toContain('name="actions"');
  expect(result.shadow, "used CSS kept").toContain(".mtrl-skeleton");
  expect(result.shadow, "unused CSS pruned").not.toContain("mtrl-skeleton-unused");

  // Direct bridge.svelteHost returns explicit { rendered, shadow } without string sniffing.
  const bridge = (globalThis as unknown as Record<symbol, {
    svelteHost: (
      tag: string,
      attributes: Readonly<Record<string, unknown>>,
      children: ServerSnippet | undefined,
      slots: readonly ServerSlot[],
      optionsOrPrefix: unknown,
      maybePrefix?: string,
    ) => { shadow?: string; rendered: boolean };
  }>)[Symbol.for("mtrl.ssr")];
  const direct = bridge.svelteHost("m-skeleton", { variant: "text", lines: 1 }, undefined, [], { elements: [skeletonEntry] }, "m");
  expect(direct.rendered).toBe(true);
  expect(direct.shadow).toContain('<template shadowrootmode="open"');

  // Invalid slot name escapes cleanly without warning.
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args) => { warnings.push(args.map(String).join(" ")); };
  try {
    expect(() => renderSvelteHost({
      element: skeletonEntry,
      attributes: {},
      slots: [["bad slot", (t) => { t.push("x"); }]],
    })).toThrow("Invalid slot: bad slot");
    expect(warnings).toEqual([]);
  } finally {
    console.warn = originalWarn;
  }
});

test("nests foreign inside core, core inside foreign, and foreign factory dependencies inside shadow root", () => {
  // 1. Foreign Skeleton inside core Card (real svelte/server render).
  const foreignInCore = renderSvelteTree((target) => {
    renderCoreAdapterToTarget(target, coreCard, { id: "outer-card" }, (inner) => {
      renderForeignHostToTarget(inner, {
        element: skeletonEntry,
        attributes: { id: "inner-skeleton", variant: "card", lines: 2 },
        children: (body) => { body.push("<em>Wait</em>"); },
        slots: [["actions", (a) => { a.push("<span>Skip</span>"); }]],
      });
    });
  });
  expect(foreignInCore).toContain('id="outer-card"');
  expect(foreignInCore).toContain('id="inner-skeleton"');
  expect(foreignInCore.match(/<template shadowrootmode="open"/g)?.length, "exactly two shadow roots (Card + Skeleton)").toBe(2);
  expect(foreignInCore.match(/data-mtrl-ssr=""/g)?.length, "both hosts marked").toBe(2);
  expect(foreignInCore).toContain("mtrl-card");
  expect(foreignInCore).toContain("mtrl-skeleton--card");
  expect(foreignInCore).toContain('<span style="display: contents" slot="actions"><span>Skip</span></span>');

  // 2. Core Button inside foreign Skeleton.
  const coreInForeign = renderSvelteTree((target) => {
    renderForeignHostToTarget(target, {
      element: skeletonEntry,
      attributes: { id: "outer-skeleton", variant: "card", lines: 1 },
      children: (inner) => {
        renderCoreAdapterToTarget(inner, coreButton, { id: "inner-btn", label: "Retry", variant: "filled" }, (b) => {
          b.push("Retry");
        });
      },
    });
  });
  expect(coreInForeign.match(/<template shadowrootmode="open"/g)?.length, "exactly two shadow roots (Skeleton + Button)").toBe(2);
  expect(coreInForeign.match(/data-mtrl-ssr=""/g)?.length).toBe(2);
  expect(coreInForeign).toContain("mtrl-skeleton--card");
  expect(coreInForeign).toContain("mtrl-button");

  // 3. Foreign factory creating another foreign element inside its own shadow root via `dependencies`.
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

  const withDeps = renderSvelteTree((target) => {
    renderForeignHostToTarget(target, {
      element: outerPanel,
      dependencies: [innerChip],
      attributes: { id: "panel" },
    });
  });
  expect(withDeps, "outer panel shadow rendered").toContain("mtrl-outer-panel");
  expect(withDeps, "inner foreign dependency rendered inside outer shadow").toContain("mtrl-inner-chip--pill");
  expect(withDeps.match(/<template shadowrootmode="open"/g)?.length, "outer + nested inner dependency roots").toBe(2);
});

test("static and predicate ssr opt-outs emit no template and no server markers", () => {
  let staticCreates = 0;
  const staticOptOut = makeSkeletonElement({
    name: "static-off",
    marker: "data-mtrl-static-off",
    ssr: false,
    onCreate: () => { staticCreates += 1; },
  });
  const staticAttrs = { variant: "card" };
  const staticResult = renderSvelteHost({ element: staticOptOut, attributes: staticAttrs });
  expect(staticResult.rendered).toBe(false);
  expect(staticResult.shadow).toBeUndefined();
  expect(staticResult.attributes).toBe(staticAttrs);
  expect(staticResult.attributes["data-mtrl-ssr"]).toBeUndefined();
  expect(staticResult.attributes["data-mtrl-static-off"]).toBeUndefined();
  expect(staticCreates, "factory not invoked when statically opted out").toBe(0);

  const conditional = makeSkeletonElement({
    name: "busy-skeleton",
    marker: "data-mtrl-busy",
    ssr: (host) => !host.hasAttribute("busy"),
  });
  const busyAttrs = { variant: "card", busy: true };
  const skipped = renderSvelteHost({ element: conditional, attributes: busyAttrs });
  expect(skipped.rendered, "predicate opt-out returns rendered: false").toBe(false);
  expect(skipped.shadow).toBeUndefined();
  expect(skipped.attributes).toBe(busyAttrs);
  expect(skipped.attributes["data-mtrl-ssr"]).toBeUndefined();
  expect(skipped.attributes["data-mtrl-busy"]).toBeUndefined();

  const ready = renderSvelteHost({ element: conditional, attributes: { variant: "card", lines: 2 } });
  expect(ready.rendered, "predicate opt-in returns rendered: true").toBe(true);
  expect(ready.shadow).toContain("mtrl-busy-skeleton--card");
  expect(ready.attributes["data-mtrl-ssr"]).toBe("");
  expect(ready.attributes["data-mtrl-busy"]).toBe("");
});

test("detached child context failure omits root, warns once in dev, stays silent in prod, and recovers for next host", () => {
  const failingSnippet: ServerSnippet = () => {
    throw new Error("Required context is missing");
  };
  const originalWarn = console.warn;
  const originalEnv = process.env.NODE_ENV;
  const warnings: string[] = [];
  console.warn = (...args) => { warnings.push(args.map(String).join(" ")); };
  try {
    process.env.NODE_ENV = "development";
    const attrs = { id: "ctx-host", variant: "card" };
    const failed = renderSvelteHost({ element: skeletonEntry, attributes: attrs, children: failingSnippet });
    expect(failed.rendered).toBe(false);
    expect(failed.shadow).toBeUndefined();
    expect(failed.attributes).toBe(attrs);
    expect(failed.attributes["data-mtrl-ssr"]).toBeUndefined();
    expect(failed.attributes["data-mtrl-skeleton"]).toBeUndefined();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/<m-skeleton id="ctx-host">.*no shadow root/i);
    expect(warnings[0]).toContain("Required context is missing");

    warnings.length = 0;
    process.env.NODE_ENV = "production";
    const prodFailed = renderSvelteHost({ element: skeletonEntry, attributes: attrs, children: failingSnippet });
    expect(prodFailed.rendered).toBe(false);
    expect(prodFailed.shadow).toBeUndefined();
    expect(warnings, "no warning in production").toEqual([]);
  } finally {
    console.warn = originalWarn;
    process.env.NODE_ENV = originalEnv;
  }

  // serializingChildren must be reset after the failure so the next host still renders.
  const after = renderSvelteHost({ element: skeletonEntry, attributes: { variant: "text", lines: 1 } });
  expect(after.rendered).toBe(true);
  expect(after.shadow).toContain("mtrl-skeleton--text");
});

test("foreign host assigning a direct child's slot skips its root with a dev-only warning, while pre-slotted children render", () => {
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

  const warnings: string[] = [];
  const originalWarn = console.warn;
  const originalEnv = process.env.NODE_ENV;
  console.warn = (...args) => { warnings.push(args.map(String).join(" ")); };
  try {
    process.env.NODE_ENV = "development";
    const unslottedAttrs = { id: "s1" };
    const skipped = renderSvelteHost({
      element: stepperEntry,
      attributes: unslottedAttrs,
      children: (t) => { t.push("<m-step>One</m-step>"); },
    });
    expect(skipped.rendered, "direct-child slot mutation skips root").toBe(false);
    expect(skipped.shadow).toBeUndefined();
    expect(skipped.attributes).toBe(unslottedAttrs);
    expect(skipped.attributes["data-mtrl-ssr"]).toBeUndefined();
    expect(skipped.attributes["data-mtrl-stepper"]).toBeUndefined();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("[mtrl]");
    expect(warnings[0]).toContain("<m-stepper>");

    warnings.length = 0;
    process.env.NODE_ENV = "production";
    const prodSkipped = renderSvelteHost({
      element: stepperEntry,
      attributes: unslottedAttrs,
      children: (t) => { t.push("<m-step>One</m-step>"); },
    });
    expect(prodSkipped.rendered).toBe(false);
    expect(prodSkipped.shadow).toBeUndefined();
    expect(warnings, "no warning in production").toEqual([]);

    // Pre-slotted direct child does not trigger mutation and renders normally.
    process.env.NODE_ENV = "development";
    const preSlotted = renderSvelteHost({
      element: stepperEntry,
      attributes: { id: "s2" },
      children: (t) => { t.push('<m-step slot="step-0">One</m-step>'); },
    });
    expect(preSlotted.rendered, "pre-slotted child keeps its shadow root").toBe(true);
    expect(preSlotted.shadow).toContain("mtrl-stepper");
    expect(preSlotted.attributes["data-mtrl-ssr"]).toBe("");
    expect(preSlotted.attributes["data-mtrl-stepper"]).toBe("");
    expect(warnings).toEqual([]);
  } finally {
    console.warn = originalWarn;
    process.env.NODE_ENV = originalEnv;
  }
});

test("custom prefix and isolated definitions for the same tag name do not leak", () => {
  const prefixed = renderSvelteHost({
    element: skeletonEntry,
    attributes: { variant: "card", lines: 2 },
    prefix: "ui",
  });
  expect(prefixed.rendered).toBe(true);
  expect(prefixed.tag).toBe("ui-skeleton");
  expect(prefixed.attributes["data-mtrl-ssr"]).toBe("");
  expect(prefixed.shadow).toContain("mtrl-skeleton--card");
  expect(prefixed.shadow).not.toContain("m-skeleton");

  const entryA = makeSkeletonElement({ name: "skeleton", tagText: "from-app-A", cssText: ".mtrl-skeleton{color:red}" });
  const entryB = makeSkeletonElement({ name: "skeleton", tagText: "from-app-B", cssText: ".mtrl-skeleton{color:blue}" });

  const resA = renderSvelteHost({ element: entryA, attributes: { variant: "card" } });
  const resB = renderSvelteHost({ element: entryB, attributes: { variant: "card" } });
  const resA2 = renderSvelteHost({ element: entryA, attributes: { variant: "card" } });

  expect(resA.rendered && resB.rendered && resA2.rendered).toBe(true);
  expect(resA.shadow).toContain("from-app-A");
  expect(resA.shadow).toContain("color:red");
  expect(resA.shadow).not.toContain("from-app-B");
  expect(resB.shadow).toContain("from-app-B");
  expect(resB.shadow).toContain("color:blue");
  expect(resB.shadow).not.toContain("from-app-A");
  expect(resA2.shadow).toContain("from-app-A");
  expect(resA2.shadow).not.toContain("from-app-B");
});

test("library Svelte components stay byte-for-byte identical and segmented-button/server stays compatible", async () => {
  expect(stripRunningCounters(shadowMarkup(coreButton, { label: "Save", variant: "filled" }, undefined, {}))).toBe(stripRunningCounters(coreBaseline.button));
  expect(stripRunningCounters(shadowMarkup(coreCard, { id: "c1" }, ((t: MarkupRenderer) => { t.push("Body"); }) as never, {}))).toBe(stripRunningCounters(coreBaseline.card));
  expect(stripRunningCounters(shadowMarkup(coreSwitch, { checked: true }, undefined, {}))).toBe(stripRunningCounters(coreBaseline.switch));
  expect(stripRunningCounters(shadowMarkup(coreTabs, { value: "a" }, ((t: MarkupRenderer) => { t.push('<m-tab value="a">A</m-tab>'); }) as never, {}))).toBe(stripRunningCounters(coreBaseline.tabs));
  expect(stripRunningCounters(shadowMarkup(coreSlider, { range: true }, undefined, { secondValue: 75 }))).toBe(stripRunningCounters(coreBaseline.slider));

  await import("../../src/components/segmented-button/server");
  const bridge = (globalThis as unknown as Record<symbol, {
    svelte: (
      tag: string,
      attributes: Readonly<Record<string, unknown>>,
      children: ServerSnippet | undefined,
      slots: readonly ServerSlot[],
      optionsOrPrefix: unknown,
      maybePrefix?: string,
    ) => string;
  }>)[Symbol.for("mtrl.ssr")];
  // prefix stays the final argument in both 5-arg and 6-arg forms for segmented-button/server.
  expect(bridge.svelte("m-segmented-button", {}, undefined, [], "m")).toBe("");
  expect(bridge.svelte("m-segmented-button", {}, undefined, [], { elements: [skeletonEntry] }, "m")).toBe("");
  expect(bridge.svelte("m-skeleton", { variant: "text" }, undefined, [], { elements: [skeletonEntry] }, "m")).toContain("mtrl-skeleton--text");
  const stillWorks = renderSvelteHost({ element: skeletonEntry, attributes: { variant: "card", lines: 2 } });
  expect(stillWorks.rendered).toBe(true);
  expect(stillWorks.shadow).toContain("mtrl-skeleton--card");
});
