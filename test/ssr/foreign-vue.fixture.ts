// test/ssr/foreign-vue.fixture.ts
// Spawned by render-element.test.ts. No DOM shim until the hydration test at the end.
import "./css.fixture";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { PassThrough } from "node:stream";
import { JSDOM } from "jsdom";
import {
  createSSRApp,
  createStaticVNode,
  defineComponent,
  Fragment,
  h,
  inject,
  popScopeId,
  provide,
  pushScopeId,
  Suspense,
  type App,
  type VNode,
} from "vue";
import { pipeToNodeWritable, renderToString, renderToWebStream } from "@vue/server-renderer";
import { buttonElement, cardElement, sliderElement, switchElement, tabsElement } from "../../src/elements";
import { createComponent } from "../../src/vue/create";
import { renderVueHost } from "../../src/ssr/host";
import { renderVueHost as renderVueHostBrowser } from "../../src/ssr/host-browser";
import { serverStylesheet, type ServerElement } from "../../src/ssr";
import { stripRunningCounters } from "./normalize-counters";

const warnings: string[] = [];
const originalWarn = console.warn;
beforeEach(() => {
  warnings.length = 0;
  console.warn = (...args) => { warnings.push(args.map(String).join(" ")); };
});
afterEach(() => {
  console.warn = originalWarn;
  expect(warnings).toEqual([]);
});

const readStream = async (app: App): Promise<string> => {
  const stream = renderToWebStream(app);
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let html = "";
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const remaining = deadline - Date.now();
    const next = await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Vue SSR stream did not finish")), remaining)),
    ]);
    if (next.done) return html + decoder.decode();
    html += decoder.decode(next.value, { stream: true });
  }
  throw new Error("Vue SSR stream did not finish");
};

const readNode = (app: App): Promise<string> => new Promise((resolve, reject) => {
  const writable = new PassThrough();
  const chunks: Buffer[] = [];
  const timer = setTimeout(() => reject(new Error("Vue SSR node stream did not finish")), 3000);
  writable.on("data", (chunk: Buffer | string) => chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk));
  writable.on("error", (error) => {
    clearTimeout(timer);
    reject(error);
  });
  writable.on("end", () => {
    clearTimeout(timer);
    resolve(Buffer.concat(chunks).toString());
  });
  pipeToNodeWritable(app, {}, writable);
});

const installGlobals = (entries: Record<string, unknown>): (() => void) => {
  const previous = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries(entries)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  return () => {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  };
};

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

/** Minimal foreign Vue wrapper delegating server shadow rendering to `renderVueHost`. */
const makeVueWrapper = (
  entry: ServerElement,
  options: {
    dependencies?: readonly ServerElement[];
    prefix?: string;
    browser?: boolean;
    ownAttributes?: Readonly<Record<string, unknown>>;
    inheritAttrs?: boolean;
  } = {},
) => {
  const fn = options.browser ? renderVueHostBrowser : renderVueHost;
  return defineComponent({
    name: `Foreign-${entry.spec.name}`,
    ...(options.inheritAttrs === false ? { inheritAttrs: false } : {}),
    props: {
      variant: String,
      lines: Number,
      busy: Boolean,
    },
    setup(props, { slots, attrs }) {
      return () => {
        const attributes: Record<string, unknown> = { ...(options.ownAttributes ?? {}) };
        if (props.variant !== undefined) attributes.variant = props.variant;
        if (props.lines !== undefined) attributes.lines = props.lines;
        if (props.busy) attributes.busy = "";
        const nodes = slots.default?.() ?? [];
        const result = fn({
          element: entry,
          dependencies: options.dependencies,
          attributes,
          children: () => nodes,
          prefix: options.prefix,
        });
        if (result.pending) {
          // Vue tracks reads from the setup proxy, not the instance's raw attrs.
          Object.values(attrs);
          const held = createStaticVNode("", 1);
          held.children = result.pending as unknown as string;
          return held;
        }
        if (result.html !== undefined) {
          const held = result.html ? createStaticVNode(result.html, 1) : null;
          return h(result.tag, result.attributes, held ? [held] : []);
        }
        return h(result.tag, result.attributes, nodes);
      };
    },
  });
};

const skeletonEntry = makeSkeletonElement({ marker: "data-mtrl-skeleton" });

test("without material/ssr/vue loaded and via browser entry, renderVueHost is an inert pass-through", async () => {
  const attrs = { variant: "card", lines: 3 };
  const slotFn = () => [] as VNode[];
  const serverResult = renderVueHost({ element: skeletonEntry, attributes: attrs, children: slotFn });
  expect(serverResult.rendered, "no Vue bridge installed yet").toBe(false);
  expect(serverResult.tag).toBe("m-skeleton");
  expect(serverResult.attributes, "attributes returned unchanged by reference").toBe(attrs);
  expect(serverResult.attributes["data-mtrl-ssr"]).toBeUndefined();
  expect(serverResult.attributes["data-mtrl-skeleton"]).toBeUndefined();
  expect(serverResult.children).toBe(slotFn);
  expect(serverResult.html).toBeUndefined();
  expect(serverResult.pending).toBeUndefined();

  const Skeleton = makeVueWrapper(skeletonEntry);
  const plain = await renderToString(createSSRApp({
    render: () => h(Skeleton, { variant: "card", lines: 3 }, () => "Loading"),
  }));
  expect(plain).toContain("<m-skeleton");
  expect(plain).toContain('variant="card"');
  expect(plain).toContain("Loading");
  expect(plain).not.toContain("shadowrootmode");
  expect(plain).not.toContain("data-mtrl-ssr");
  expect(plain).not.toContain("data-mtrl-skeleton");

  const browserResult = renderVueHostBrowser({ element: skeletonEntry, attributes: attrs, children: slotFn, prefix: "ui" });
  expect(browserResult.rendered).toBe(false);
  expect(browserResult.tag).toBe("ui-skeleton");
  expect(browserResult.attributes).toBe(attrs);
  expect(browserResult.children).toBe(slotFn);
  expect(browserResult.html).toBeUndefined();
  expect(browserResult.pending).toBeUndefined();
});

const Button = createComponent(buttonElement.spec, () => "m-button", "MButton");
const Card = createComponent(cardElement.spec, () => "m-card", "MCard");
const Switch = createComponent(switchElement.spec, () => "m-switch", "MSwitch");
const Tabs = createComponent(tabsElement.spec, () => "m-tabs", "MTabs");
const Slider = createComponent(sliderElement.spec, () => "m-slider", "MSlider");
const coreBaseline: Record<string, string> = {};

test("renders a foreign Vue host alone with marker, provide/inject context, fragments, and explicit rendered flag", async () => {
  await import("../../src/ssr/vue");

  coreBaseline.button = await renderToString(createSSRApp({ render: () => h(Button, { label: "Save", variant: "filled" }) }));
  coreBaseline.card = await renderToString(createSSRApp({ render: () => h(Card, { id: "c1" }, () => "Body") }));
  coreBaseline.switch = await renderToString(createSSRApp({ render: () => h(Switch, { checked: true }) }));
  coreBaseline.tabs = await renderToString(createSSRApp({
    render: () => h(Tabs, { value: "a" }, () => [h("m-tab", { value: "a" }, "A")]),
  }));
  coreBaseline.slider = await renderToString(createSSRApp({ render: () => h(Slider, { range: true, secondValue: 75 }) }));

  // Browser stub remains inert even after material/ssr/vue is loaded.
  const browserAttrs = { variant: "card", lines: 2 };
  const browserAfter = renderVueHostBrowser({ element: skeletonEntry, attributes: browserAttrs, children: () => [] });
  expect(browserAfter.rendered).toBe(false);
  expect(browserAfter.attributes).toBe(browserAttrs);
  expect(browserAfter.html).toBeUndefined();
  expect(browserAfter.pending).toBeUndefined();

  // Provide/inject context + Vue Fragment preserved + single child render.
  const ThemeKey = Symbol("theme");
  const Skeleton = makeVueWrapper(skeletonEntry);
  let childRenders = 0;
  const Child = defineComponent({
    setup() {
      const theme = inject(ThemeKey, "default");
      return () => {
        childRenders += 1;
        return h(Fragment, null, [
          h("span", { id: "frag-a", "data-theme": theme }, `Theme:${theme}`),
          h("span", { id: "frag-b" }, "Second"),
        ]);
      };
    },
  });
  const html = await renderToString(createSSRApp({
    setup() {
      provide(ThemeKey, "expressive");
      return () => h(Skeleton, { id: "sk", variant: "card", lines: 3 }, () => h(Child));
    },
  }));
  expect(childRenders, "slot child rendered exactly once").toBe(1);
  expect(html).toMatch(/<m-skeleton\b[^>]*\sdata-mtrl-ssr(?:=""|(?=[\s>]))/);
  expect(html).toMatch(/<m-skeleton\b[^>]*\sdata-mtrl-skeleton(?:=""|(?=[\s>]))/);
  expect(html).toContain('<template shadowrootmode="open" shadowrootdelegatesfocus="">');
  expect(html).toContain("mtrl-skeleton--card");
  expect(html.match(/<span\b[^>]*\sclass="mtrl-skeleton-line"[^>]*>/g)?.length).toBe(3);
  expect(html, "shadow saw injected value").toContain('data-seen-light="Theme:expressiveSecond"');
  expect(html, "Vue fragment markers preserved").toContain("<!--[-->");
  expect(html, "Vue fragment closing marker preserved").toContain("<!--]-->");
  expect(html, "used CSS kept").toContain(".mtrl-skeleton");
  expect(html, "unused CSS pruned").not.toContain("mtrl-skeleton-unused");

  // Direct bridge.vueHost returns explicit { rendered, html }.
  const bridge = (globalThis as unknown as Record<symbol, {
    vueHost: (
      tag: string,
      props: Readonly<Record<string, unknown>>,
      children: unknown,
      marker: string | undefined,
      optionsOrPrefix: unknown,
      maybePrefix?: string,
    ) => { html?: string; pending?: Promise<string>; rendered: boolean };
  }>)[Symbol.for("mtrl.ssr")];
  const direct = bridge.vueHost("m-skeleton", { variant: "text", lines: 1 }, () => [h("span", "Hi")], undefined, { elements: [skeletonEntry] }, "m");
  expect(direct.rendered).toBe(true);
  expect(direct.pending).toBeUndefined();
  expect(direct.html).toContain('<template shadowrootmode="open"');
  expect(direct.html).toContain("<span>Hi</span>");
});

test("nests foreign inside core, core inside foreign, and foreign factory dependencies inside shadow root", async () => {
  const Skeleton = makeVueWrapper(skeletonEntry);

  const foreignInCore = await renderToString(createSSRApp({
    render: () => h(Card, { id: "outer-card" }, () =>
      h(Skeleton, { id: "inner-skeleton", variant: "card", lines: 2 }, () => h("em", "Wait")),
    ),
  }));
  expect(foreignInCore).toContain('id="outer-card"');
  expect(foreignInCore).toContain('id="inner-skeleton"');
  expect(foreignInCore.match(/<template shadowrootmode="open"/g)?.length, "exactly two shadow roots (Card + Skeleton)").toBe(2);
  expect(foreignInCore.match(/\bdata-mtrl-ssr(?:=""|(?=[\s>]))/g)?.length).toBe(2);
  expect(foreignInCore).toContain("mtrl-card");
  expect(foreignInCore).toContain("mtrl-skeleton--card");
  expect(foreignInCore).toContain("<em>Wait</em>");

  const coreInForeign = await renderToString(createSSRApp({
    render: () => h(Skeleton, { id: "outer-skeleton", variant: "card", lines: 1 }, () =>
      h(Button, { id: "inner-btn", label: "Retry", variant: "filled" }, () => "Retry"),
    ),
  }));
  expect(coreInForeign.match(/<template shadowrootmode="open"/g)?.length, "exactly two shadow roots (Skeleton + Button)").toBe(2);
  expect(coreInForeign.match(/\bdata-mtrl-ssr(?:=""|(?=[\s>]))/g)?.length).toBe(2);
  expect(coreInForeign).toContain("mtrl-skeleton--card");
  expect(coreInForeign).toContain("mtrl-button");

  // Foreign factory creating another foreign element inside its shadow root via `dependencies`.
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
  const OuterPanel = makeVueWrapper(outerPanel, { dependencies: [innerChip] });
  const withDeps = await renderToString(createSSRApp({ render: () => h(OuterPanel, { id: "panel" }) }));
  expect(withDeps).toContain("mtrl-outer-panel");
  expect(withDeps).toContain("mtrl-inner-chip--pill");
  expect(withDeps.match(/<template shadowrootmode="open"/g)?.length, "outer + inner dependency roots").toBe(2);
});

test("async setup children buffer the whole foreign host across string, web stream, and node stream — without false markers on predicate opt-out", async () => {
  const conditional = makeSkeletonElement({
    name: "async-skeleton",
    marker: "data-mtrl-async",
    ssr: (host) => !host.hasAttribute("busy"),
  });
  const AsyncSkeleton = makeVueWrapper(conditional);

  let renderedSetups = 0;
  let skippedSetups = 0;
  const AsyncChild = defineComponent({
    props: { tag: { type: String, required: true } },
    async setup(props) {
      if (props.tag === "ok") renderedSetups += 1;
      else skippedSetups += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return () => h("i", { id: `async-${props.tag}` }, `loaded-${props.tag}`);
    },
  });

  const makeApp = (): App => createSSRApp({
    render: () => h("main", null, [
      h(Suspense, null, {
        default: () => h(AsyncSkeleton, { id: "host-ok", class: "fallthrough", variant: "card", lines: 2 }, () => h(AsyncChild, { tag: "ok" })),
        fallback: () => h("em", "pending-ok"),
      }),
      h(Suspense, null, {
        default: () => h(AsyncSkeleton, { id: "host-busy", class: "fallthrough", variant: "card", busy: true }, () => h(AsyncChild, { tag: "busy" })),
        fallback: () => h("em", "pending-busy"),
      }),
    ]),
  });

  const html = await renderToString(makeApp());
  expect(renderedSetups, "async child ran once on rendered host").toBe(1);
  expect(skippedSetups, "async child ran once on opted-out host").toBe(1);
  expect(html).not.toContain("pending-");

  // Rendered async host has fallthrough attrs, both markers, template, and resolved light DOM.
  const okStart = html.lastIndexOf("<m-async-skeleton", html.indexOf('id="host-ok"'));
  const busyStart = html.lastIndexOf("<m-async-skeleton", html.indexOf('id="host-busy"'));
  expect(okStart).toBeGreaterThanOrEqual(0);
  expect(busyStart).toBeGreaterThan(okStart);
  const okHost = html.slice(okStart, busyStart);
  expect(okHost).toContain('class="fallthrough"');
  expect(okHost).toMatch(/\bdata-mtrl-ssr(?:=""|(?=[\s>]))/);
  expect(okHost).toMatch(/\bdata-mtrl-async(?:=""|(?=[\s>]))/);
  expect(okHost).toContain('<template shadowrootmode="open" shadowrootdelegatesfocus="">');
  expect(okHost).toContain('data-seen-light="loaded-ok"');
  expect(okHost).toContain('<i id="async-ok">loaded-ok</i>');

  // Predicate-opted-out async host buffered the whole host and omitted BOTH template AND markers.
  const busyHost = html.slice(busyStart);
  expect(busyHost).toContain('class="fallthrough"');
  expect(busyHost).not.toContain("shadowrootmode");
  expect(busyHost).not.toContain("data-mtrl-ssr");
  expect(busyHost).not.toContain("data-mtrl-async");
  expect(busyHost).toContain('<i id="async-busy">loaded-busy</i>');

  // Web stream and Node stream produce byte-for-byte identical output.
  expect(await readStream(makeApp())).toBe(html);
  expect(await readNode(makeApp())).toBe(html);
});

test("async buffered host opening tag matches Vue's sync opening tag for merged class/style, walked scope ids, and inheritAttrs: false", async () => {
  const conditional = makeSkeletonElement({
    name: "parity-skeleton",
    marker: "data-mtrl-parity",
    ssr: (host) => !host.hasAttribute("busy"),
  });
  const ownAttributes = { class: "from-wrapper", style: "color: red; padding: 4px" };
  const InheritHost = makeVueWrapper(conditional, { ownAttributes });
  const NoInheritHost = makeVueWrapper(conditional, { ownAttributes, inheritAttrs: false });

  const SyncChild = defineComponent({
    setup: () => () => h("i", "same-body"),
  });
  const AsyncChild = defineComponent({
    async setup() {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return () => h("i", "same-body");
    },
  });

  const extractOpenTag = (html: string): string => {
    const match = html.match(/<m-parity-skeleton\b[^>]*>/);
    expect(match, `expected <m-parity-skeleton> in ${html}`).not.toBeNull();
    return match![0];
  };

  const renderInScopedAncestors = async (
    HostComponent: ReturnType<typeof makeVueWrapper>,
    child: typeof SyncChild | typeof AsyncChild,
    busy: boolean,
  ): Promise<string> => {
    const Middle = defineComponent({
      name: "ScopedMiddle",
      render() {
        pushScopeId("data-v-mid");
        const vnode = h(
          HostComponent,
          {
            id: "host-eq",
            class: "from-parent",
            style: { background: "blue", color: "green" },
            "data-extra": "yes",
            variant: "card",
            lines: 2,
            busy,
          },
          () => h(child),
        );
        popScopeId();
        return vnode;
      },
    });
    const Grandparent = defineComponent({
      name: "ScopedGrandparent",
      render() {
        pushScopeId("data-v-grand");
        const vnode = h(Middle);
        popScopeId();
        return vnode;
      },
    });
    return renderToString(createSSRApp({
      render: () => h(Suspense, null, {
        default: () => h(Grandparent),
        fallback: () => h("em", "wait"),
      }),
    }));
  };

  // 1. Rendered host with default inheritAttrs: sync and async opening tags match byte for byte.
  const syncRendered = extractOpenTag(await renderInScopedAncestors(InheritHost, SyncChild, false));
  const asyncRendered = extractOpenTag(await renderInScopedAncestors(InheritHost, AsyncChild, false));
  expect(asyncRendered, "async rendered opening tag matches Vue's sync opening tag").toBe(syncRendered);
  expect(asyncRendered).toContain('class="from-wrapper from-parent"');
  expect(asyncRendered).toContain("padding:4px");
  expect(asyncRendered).toContain("background:blue");
  expect(asyncRendered).toContain("color:green");
  expect(asyncRendered).toContain('id="host-eq"');
  expect(asyncRendered).toContain('data-extra="yes"');
  expect(asyncRendered).toContain("data-v-mid");
  expect(asyncRendered).toContain("data-v-grand");
  expect(asyncRendered).toMatch(/\bdata-mtrl-ssr(?:=""|(?=[\s>]))/);
  expect(asyncRendered).toMatch(/\bdata-mtrl-parity(?:=""|(?=[\s>]))/);

  // 2. Predicate-opted-out host with default inheritAttrs: sync and async opening tags match byte for byte without markers.
  const syncBusy = extractOpenTag(await renderInScopedAncestors(InheritHost, SyncChild, true));
  const asyncBusy = extractOpenTag(await renderInScopedAncestors(InheritHost, AsyncChild, true));
  expect(asyncBusy, "async opted-out opening tag matches Vue's sync opening tag").toBe(syncBusy);
  expect(asyncBusy).toContain('class="from-wrapper from-parent"');
  expect(asyncBusy).toContain("data-v-mid");
  expect(asyncBusy).toContain("data-v-grand");
  expect(asyncBusy).not.toContain("data-mtrl-ssr");
  expect(asyncBusy).not.toContain("data-mtrl-parity");

  // 3. inheritAttrs: false — fallthrough attrs stay off the page's host tag on both sync and async paths.
  const syncNoInherit = extractOpenTag(await renderInScopedAncestors(NoInheritHost, SyncChild, false));
  const asyncNoInherit = extractOpenTag(await renderInScopedAncestors(NoInheritHost, AsyncChild, false));
  expect(asyncNoInherit, "async inheritAttrs: false opening tag matches Vue's sync opening tag").toBe(syncNoInherit);
  expect(asyncNoInherit).toContain('class="from-wrapper"');
  expect(asyncNoInherit).toContain('style="color: red; padding: 4px"');
  expect(asyncNoInherit).not.toContain("from-parent");
  expect(asyncNoInherit).not.toContain("host-eq");
  expect(asyncNoInherit).not.toContain("background");
  expect(asyncNoInherit).not.toContain("data-extra");
  expect(asyncNoInherit).toContain("data-v-mid");
  expect(asyncNoInherit).toContain("data-v-grand");
});

test("static and sync predicate opt-outs emit no template, no markers, and evaluate children once", async () => {
  let staticCreates = 0;
  const staticOptOut = makeSkeletonElement({
    name: "static-off",
    marker: "data-mtrl-static-off",
    ssr: false,
    onCreate: () => { staticCreates += 1; },
  });
  const StaticOff = makeVueWrapper(staticOptOut);
  const staticHtml = await renderToString(createSSRApp({
    render: () => h(StaticOff, { variant: "card" }, () => h("span", "Plain")),
  }));
  expect(staticCreates).toBe(0);
  expect(staticHtml).not.toContain("shadowrootmode");
  expect(staticHtml).not.toContain("data-mtrl-ssr");
  expect(staticHtml).not.toContain("data-mtrl-static-off");
  expect(staticHtml).toContain("<span>Plain</span>");

  const conditional = makeSkeletonElement({
    name: "sync-busy",
    marker: "data-mtrl-sync-busy",
    ssr: (host) => !host.hasAttribute("busy"),
  });
  const SyncBusy = makeVueWrapper(conditional);
  let childCount = 0;
  const SyncChild = defineComponent({
    setup() {
      return () => {
        childCount += 1;
        return h("span", "Once");
      };
    },
  });
  const skipped = await renderToString(createSSRApp({
    render: () => h(SyncBusy, { variant: "card", busy: true }, () => h(SyncChild)),
  }));
  expect(childCount, "sync predicate opt-out renders slot child only once").toBe(1);
  expect(skipped).not.toContain("shadowrootmode");
  expect(skipped).not.toContain("data-mtrl-ssr");
  expect(skipped).not.toContain("data-mtrl-sync-busy");
  expect(skipped).toContain("<span>Once</span>");
});

test("foreign host assigning a direct child's slot skips root (sync and async) with dev-only warning, while pre-slotted children render", async () => {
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
  const Stepper = makeVueWrapper(stepperEntry);
  const AsyncStep = defineComponent({
    async setup() {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return () => h("m-step", null, "AsyncOne");
    },
  });

  const warnings: string[] = [];
  const originalWarn = console.warn;
  const originalEnv = process.env.NODE_ENV;
  console.warn = (...args) => { warnings.push(args.map(String).join(" ")); };
  try {
    process.env.NODE_ENV = "development";
    const skipped = await renderToString(createSSRApp({
      render: () => h(Stepper, { id: "s1" }, () => h("m-step", null, "One")),
    }));
    expect(skipped).not.toContain("shadowrootmode");
    expect(skipped).not.toContain("data-mtrl-ssr");
    expect(skipped).not.toContain("data-mtrl-stepper");
    expect(skipped).toContain("<m-step>One</m-step>");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("[mtrl]");
    expect(warnings[0]).toContain("<m-stepper>");

    // Async child triggering slot mutation also drops both template and markers cleanly.
    warnings.length = 0;
    const asyncSkipped = await renderToString(createSSRApp({
      render: () => h(Suspense, null, {
        default: () => h(Stepper, { id: "s-async" }, () => h(AsyncStep)),
        fallback: () => h("em", "wait"),
      }),
    }));
    expect(asyncSkipped).not.toContain("shadowrootmode");
    expect(asyncSkipped).not.toContain("data-mtrl-ssr");
    expect(asyncSkipped).not.toContain("data-mtrl-stepper");
    expect(asyncSkipped).toContain("<m-step>AsyncOne</m-step>");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("[mtrl] <m-stepper>");

    warnings.length = 0;
    process.env.NODE_ENV = "production";
    const prodSkipped = await renderToString(createSSRApp({
      render: () => h(Stepper, { id: "s1" }, () => h("m-step", null, "One")),
    }));
    expect(prodSkipped).not.toContain("shadowrootmode");
    expect(warnings, "no warning in production").toEqual([]);

    process.env.NODE_ENV = "development";
    const preSlotted = await renderToString(createSSRApp({
      render: () => h(Stepper, { id: "s2" }, () => h("m-step", { slot: "step-0" }, "One")),
    }));
    expect(preSlotted).toContain('<template shadowrootmode="open"');
    expect(preSlotted).toMatch(/\bdata-mtrl-ssr(?:=""|(?=[\s>]))/);
    expect(preSlotted).toMatch(/\bdata-mtrl-stepper(?:=""|(?=[\s>]))/);
    expect(preSlotted).toContain("mtrl-stepper");
    expect(warnings).toEqual([]);
  } finally {
    console.warn = originalWarn;
    process.env.NODE_ENV = originalEnv;
  }
});

test("custom prefix and two concurrent interleaved requests with different definitions for m-skeleton do not leak", async () => {
  const Prefixed = makeVueWrapper(skeletonEntry, { prefix: "ui" });
  const prefixedHtml = await renderToString(createSSRApp({
    render: () => h(Prefixed, { variant: "card", lines: 2 }, () => "Hi"),
  }));
  expect(prefixedHtml).toContain("<ui-skeleton");
  expect(prefixedHtml).toMatch(/\bdata-mtrl-ssr(?:=""|(?=[\s>]))/);
  expect(prefixedHtml).toContain("mtrl-skeleton--card");
  expect(prefixedHtml).not.toContain("m-skeleton");

  const entryA = makeSkeletonElement({ name: "skeleton", tagText: "from-app-A", cssText: ".mtrl-skeleton{color:red}" });
  const entryB = makeSkeletonElement({ name: "skeleton", tagText: "from-app-B", cssText: ".mtrl-skeleton{color:blue}" });
  const SkeletonA = makeVueWrapper(entryA);
  const SkeletonB = makeVueWrapper(entryB);

  const SlowLabel = defineComponent({
    props: { text: { type: String, required: true }, delay: { type: Number, required: true } },
    async setup(props) {
      await new Promise((resolve) => setTimeout(resolve, props.delay));
      return () => h("span", props.text);
    },
  });

  const [htmlA, htmlB] = await Promise.all([
    renderToString(createSSRApp({
      render: () => h(Suspense, null, {
        default: () => h(SkeletonA, { variant: "card" }, () => h(SlowLabel, { text: "child-A", delay: 15 })),
        fallback: () => "wait-A",
      }),
    })),
    renderToString(createSSRApp({
      render: () => h(Suspense, null, {
        default: () => h(SkeletonB, { variant: "card" }, () => h(SlowLabel, { text: "child-B", delay: 5 })),
        fallback: () => "wait-B",
      }),
    })),
  ]);

  expect(htmlA).toContain("from-app-A");
  expect(htmlA).toContain("color:red");
  expect(htmlA).not.toContain("from-app-B");
  expect(htmlA).toContain("child-A");

  expect(htmlB).toContain("from-app-B");
  expect(htmlB).toContain("color:blue");
  expect(htmlB).not.toContain("from-app-A");
  expect(htmlB).toContain("child-B");
});

test("propagates sync and async throwing children like a plain element and leaves no state behind", async () => {
  const Skeleton = makeVueWrapper(skeletonEntry);
  const buttonBefore = await renderToString(createSSRApp({ render: () => h(Button, { label: "Save", variant: "filled" }) }));

  const SyncBoom = defineComponent({
    setup() {
      throw new Error("child failed");
    },
  });
  const RejectedSetup = defineComponent({
    async setup() {
      await new Promise((resolve) => setTimeout(resolve, 5));
      throw new Error("child failed");
    },
  });
  const AsyncBoom = defineComponent({
    async setup() {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return () => { throw new Error("child failed"); };
    },
  });
  const captureReject = async (fn: () => Promise<unknown>): Promise<unknown> => {
    try {
      await fn();
    } catch (error) {
      return error;
    }
    throw new Error("Expected async render to reject");
  };

  const originalWarn = console.warn;
  console.warn = () => {};
  let plainSyncErr: unknown;
  let foreignSyncErr: unknown;
  let plainAsyncErr: unknown;
  let foreignAsyncErr: unknown;
  try {
    // 1a. Child throwing synchronously in setup: same error as a plain <section>.
    plainSyncErr = await captureReject(() =>
      renderToString(createSSRApp({ render: () => h("section", null, [h(SyncBoom)]) })),
    );
    foreignSyncErr = await captureReject(() =>
      renderToString(createSSRApp({ render: () => h(Skeleton, { variant: "card", lines: 2 }, () => h(SyncBoom)) })),
    );

    // Vue handles a rejected setup before rendering the subtree. Its empty
    // comment must survive the same pending path as a successful child.
    const plain = await renderToString(createSSRApp({
      render: () => h("section", null, [h(RejectedSetup)]),
    }));
    const foreign = await renderToString(createSSRApp({
      render: () => h(Skeleton, { variant: "card", lines: 2 }, () => h(RejectedSetup)),
    }));
    expect(plain).toBe("<section><!----></section>");
    expect(foreign).toContain("</template><!----></m-skeleton>");

    // 1b. A throw during render after async setup rejects through `pending`.
    plainAsyncErr = await captureReject(() =>
      renderToString(createSSRApp({
        render: () => h(Suspense, null, {
          default: () => h("section", null, [h(AsyncBoom)]),
          fallback: () => h("em", "wait"),
        }),
      })),
    );
    foreignAsyncErr = await captureReject(() =>
      renderToString(createSSRApp({
        render: () => h(Suspense, null, {
          default: () => h(Skeleton, { variant: "card", lines: 2 }, () => h(AsyncBoom)),
          fallback: () => h("em", "wait"),
        }),
      })),
    );
  } finally {
    console.warn = originalWarn;
  }

  expect(plainSyncErr).toBeInstanceOf(Error);
  expect(foreignSyncErr).toBeInstanceOf(Error);
  expect((foreignSyncErr as Error).constructor).toBe((plainSyncErr as Error).constructor);
  expect((foreignSyncErr as Error).message).toBe("child failed");
  expect((foreignSyncErr as Error).message).toBe((plainSyncErr as Error).message);

  expect(plainAsyncErr).toBeInstanceOf(Error);
  expect(foreignAsyncErr).toBeInstanceOf(Error);
  expect((foreignAsyncErr as Error).constructor).toBe((plainAsyncErr as Error).constructor);
  expect((foreignAsyncErr as Error).message).toBe("child failed");
  expect((foreignAsyncErr as Error).message).toBe((plainAsyncErr as Error).message);

  // 2. Nothing stays behind: a healthy foreign host and a healthy core component render cleanly.
  const healthy = await renderToString(createSSRApp({
    render: () => h(Skeleton, { variant: "card", lines: 2 }, () => "OK"),
  }));
  expect(healthy).toContain('<template shadowrootmode="open" shadowrootdelegatesfocus="">');
  expect(healthy).toMatch(/\bdata-mtrl-ssr(?:=""|(?=[\s>]))/);
  expect(healthy).toMatch(/\bdata-mtrl-skeleton(?:=""|(?=[\s>]))/);
  expect(healthy).toContain("mtrl-skeleton--card");
  expect(stripRunningCounters(await renderToString(createSSRApp({ render: () => h(Button, { label: "Save", variant: "filled" }) }))))
    .toBe(stripRunningCounters(buttonBefore));
});

test("library Vue components stay byte-for-byte identical and segmented-button/server stays compatible", async () => {
  expect(stripRunningCounters(await renderToString(createSSRApp({ render: () => h(Button, { label: "Save", variant: "filled" }) })))).toBe(stripRunningCounters(coreBaseline.button));
  expect(stripRunningCounters(await renderToString(createSSRApp({ render: () => h(Card, { id: "c1" }, () => "Body") })))).toBe(stripRunningCounters(coreBaseline.card));
  expect(stripRunningCounters(await renderToString(createSSRApp({ render: () => h(Switch, { checked: true }) })))).toBe(stripRunningCounters(coreBaseline.switch));
  expect(stripRunningCounters(await renderToString(createSSRApp({
    render: () => h(Tabs, { value: "a" }, () => [h("m-tab", { value: "a" }, "A")]),
  })))).toBe(stripRunningCounters(coreBaseline.tabs));
  expect(stripRunningCounters(await renderToString(createSSRApp({ render: () => h(Slider, { range: true, secondValue: 75 }) })))).toBe(stripRunningCounters(coreBaseline.slider));

  await import("../../src/components/segmented-button/server");
  const bridge = (globalThis as unknown as Record<symbol, {
    vue: (
      tag: string,
      props: Readonly<Record<string, unknown>>,
      children: () => VNode[],
      optionsOrPrefix: unknown,
      maybePrefix?: string,
    ) => string | Promise<string>;
  }>)[Symbol.for("mtrl.ssr")];
  // prefix stays the final argument in both 4-arg and 5-arg forms for segmented-button/server.
  expect(bridge.vue("m-segmented-button", {}, () => [], "m")).toBe("");
  expect(bridge.vue("m-segmented-button", {}, () => [], { elements: [skeletonEntry] }, "m")).toBe("");
  expect(bridge.vue("m-skeleton", { variant: "text" }, () => [], { elements: [skeletonEntry] }, "m")).toContain("mtrl-skeleton--text");
  const Skeleton = makeVueWrapper(skeletonEntry);
  const stillWorks = await renderToString(createSSRApp({ render: () => h(Skeleton, { variant: "card", lines: 2 }) }));
  expect(stillWorks).toContain("mtrl-skeleton--card");
});

test("hydrates cleanly with Vue fragments and identical child nodes, and warns on a real mismatch", async () => {
  const ServerSkeleton = makeVueWrapper(skeletonEntry);
  const ClientSkeleton = makeVueWrapper(skeletonEntry, { browser: true });

  const serverHtml = await renderToString(createSSRApp({
    render: () => h(ServerSkeleton, { variant: "card", lines: 2 }, () => [
      h("span", { id: "child", "data-app": "ok" }, "Hello"),
      h(Fragment, null, [
        h("em", { id: "frag-1" }, "One"),
        h("em", { id: "frag-2" }, "Two"),
      ]),
    ]),
  }));
  expect(serverHtml).toMatch(/\bdata-mtrl-ssr(?:=""|(?=[\s>]))/);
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
    Text: dom.window.Text,
    Comment: dom.window.Comment,
    SVGElement: dom.window.SVGElement,
    DocumentFragment: dom.window.DocumentFragment,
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

  const originalWarn = console.warn;
  let cleanApp: App | undefined;
  let mismatchApp: App | undefined;
  try {
    // 1. Clean hydration: zero warnings, same DOM nodes, server marks preserved.
    const cleanContainer = dom.window.document.getElementById("clean")!;
    cleanContainer.innerHTML = serverHtml;
    parseDeclarativeShadow(cleanContainer);
    const hostBefore = cleanContainer.querySelector("m-skeleton")!;
    const childBefore = cleanContainer.querySelector("#child")!;
    const frag1Before = cleanContainer.querySelector("#frag-1")!;
    expect(hostBefore.shadowRoot).not.toBeNull();

    const cleanWarns: string[] = [];
    console.warn = (...args: unknown[]) => { cleanWarns.push(args.map(String).join(" ")); };
    cleanApp = createSSRApp({
      render: () => h(ClientSkeleton, { variant: "card", lines: 2 }, () => [
        h("span", { id: "child", "data-app": "ok" }, "Hello"),
        h(Fragment, null, [
          h("em", { id: "frag-1" }, "One"),
          h("em", { id: "frag-2" }, "Two"),
        ]),
      ]),
    });
    cleanApp.config.warnHandler = (msg) => { cleanWarns.push(msg); };
    cleanApp.mount(cleanContainer);

    expect(cleanWarns, "clean Vue hydration emits zero warnings").toEqual([]);
    expect(cleanContainer.querySelector("m-skeleton"), "host DOM node preserved").toBe(hostBefore);
    expect(cleanContainer.querySelector("#child"), "child DOM node preserved").toBe(childBefore);
    expect(cleanContainer.querySelector("#frag-1"), "fragment child node preserved").toBe(frag1Before);
    expect(hostBefore.hasAttribute("data-mtrl-ssr"), "server mark kept through hydration").toBe(true);
    expect(hostBefore.hasAttribute("data-mtrl-skeleton"), "spec marker kept through hydration").toBe(true);
    cleanApp.unmount();
    cleanApp = undefined;

    // 2. Real mismatch on child text still triggers Vue's hydration warning.
    const mismatchContainer = dom.window.document.getElementById("mismatch")!;
    mismatchContainer.innerHTML = serverHtml;
    parseDeclarativeShadow(mismatchContainer);

    const mismatchWarns: string[] = [];
    console.warn = (...args: unknown[]) => { mismatchWarns.push(args.map(String).join(" ")); };
    mismatchApp = createSSRApp({
      render: () => h(ClientSkeleton, { variant: "card", lines: 2 }, () => [
        h("span", { id: "child", "data-app": "ok" }, "Different"),
        h(Fragment, null, [
          h("em", { id: "frag-1" }, "One"),
          h("em", { id: "frag-2" }, "Two"),
        ]),
      ]),
    });
    mismatchApp.config.warnHandler = (msg) => { mismatchWarns.push(msg); };
    mismatchApp.mount(mismatchContainer);
    expect(mismatchWarns.length, "real child text mismatch still triggers a Vue hydration warning").toBeGreaterThan(0);
    mismatchApp.unmount();
    mismatchApp = undefined;
  } finally {
    cleanApp?.unmount();
    mismatchApp?.unmount();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    console.warn = originalWarn;
    teardown();
  }
});
