// test/svelte/empty-slot-label.test.ts
//
// <Checkbox label="Accept terms" /> and the other label-slot elements from
// Svelte render empty text node anchors into the host's light DOM. The label
// attribute must stay visible and keep naming the control.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JSDOM } from "jsdom";
import { compile } from "svelte/compiler";
import { buttonElement } from "../../src/elements/button";
import { checkboxElement } from "../../src/elements/checkbox";
import { extendedFabElement } from "../../src/elements/extended-fab";
import { switchElement } from "../../src/elements/switch";
import { scrollFieldElement } from "../../src/elements/scroll-field";
import { navigationRailElement } from "../../src/elements/navigation-rail";
import { toolbarElement } from "../../src/elements/toolbar";
import { cardElement } from "../../src/elements/card";
import { dialogElement } from "../../src/elements/dialog";
import type { ComponentSpec } from "../../src/elements/adapter";
import { componentSource } from "../../scripts/svelte-package";
import { configuredProps } from "../../scripts/element-modules";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const w = dom.window;
const previous = new Map<string, PropertyDescriptor | undefined>();
const globals: Record<string, unknown> = {
  window: w,
  document: w.document,
  navigator: w.navigator,
  HTMLElement: w.HTMLElement,
  HTMLInputElement: w.HTMLInputElement,
  HTMLButtonElement: w.HTMLButtonElement,
  SVGElement: w.SVGElement,
  Element: w.Element,
  Node: w.Node,
  Text: w.Text,
  Comment: w.Comment,
  DocumentFragment: w.DocumentFragment,
  Event: w.Event,
  CustomEvent: w.CustomEvent,
  MouseEvent: w.MouseEvent,
  KeyboardEvent: w.KeyboardEvent,
  FocusEvent: w.FocusEvent,
  MutationObserver: w.MutationObserver,
  NodeFilter: w.NodeFilter,
  customElements: w.customElements,
  getComputedStyle: w.getComputedStyle.bind(w),
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
  cancelAnimationFrame: () => {},
  ResizeObserver: class { observe() {} disconnect() {} unobserve() {} },
};

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
});

afterAll(() => w.close());

afterEach(() => {
  w.document.body.replaceChildren();
});

const flatText = (node: Node): string => {
  if (node.nodeType === 3) return (node as Text).data;
  if (node.nodeType !== 1 && node.nodeType !== 11) return "";
  if (node.nodeType === 1 && ((node as Element).localName === "style" || (node as Element).localName === "script")) return "";
  if (node.nodeType === 1 && (node as Element).localName === "slot") {
    const slot = node as HTMLSlotElement;
    const assigned = typeof slot.assignedNodes === "function" ? slot.assignedNodes() : [];
    const nodes = assigned.length > 0 ? assigned : Array.from(slot.childNodes);
    return nodes.map(flatText).join("");
  }
  return Array.from(node.childNodes).map(flatText).join("");
};

const root = process.cwd();
const components = [
  ["checkbox", checkboxElement.spec],
  ["switch", switchElement.spec],
  ["button", buttonElement.spec],
  ["extended-fab", extendedFabElement.spec],
] as const;

const renderComponent = async (
  name: string,
  spec: ComponentSpec & { styles?: readonly string[] },
  props: Record<string, unknown> = { label: "Accept terms" },
  exercise?: (host: HTMLElement, update: () => void) => void,
  hydrating = false,
): Promise<HTMLElement> => {
  const live = Object.keys(spec.properties ?? {});
  let source = componentSource(name, live, name, [...(spec.styles ?? [])], configuredProps(spec), spec.slots);
  source = source
    .replace(/^\s*import\s+"material\/elements\/css\/[^"]+";\s*$/gm, "")
    .replaceAll(`from "../elements/${name}.js"`, `from ${JSON.stringify(join(root, "src/elements", `${name}.ts`))}`)
    .replaceAll('from "../elements/adapter.js"', `from ${JSON.stringify(join(root, "src/elements/adapter.ts"))}`)
    .replaceAll('from "./slots.js"', `from ${JSON.stringify(join(root, "src/svelte/slots.ts"))}`)
    .replaceAll('from "./runtime.js"', `from ${JSON.stringify(join(root, "src/svelte/runtime.ts"))}`);
  const compiled = compile(source, { filename: `${name}.svelte`, generate: "client", dev: true });
  // Each bundle has its own factory, so give each counted button a fresh tag.
  const counted = name === "button" && props.toggle === true;
  const cardHydration = name === "card" && hydrating;
  const prefix = cardHydration ? "hydrated-card" : counted ? (hydrating ? "hydrated" : "mounted") : "m";
  const server = hydrating ? compile(source, { filename: `${name}.svelte`, generate: "server" }) : undefined;
  const Pascal = name.split("-").map((part) => part[0]!.toUpperCase() + part.slice(1)).join("");
  const entry = `
import Component from "virtual:${Pascal}.svelte";
import { mount, hydrate, unmount, flushSync, createRawSnippet } from ${JSON.stringify(join(root, "node_modules/svelte/src/index-client.js"))};
import { get, set, state } from "svelte/internal/client";
${hydrating ? `
import ServerComponent from "virtual:server";
import { render as renderServer } from "svelte/server";
` : ""}
${counted ? `
import { configure } from ${JSON.stringify(join(root, "src/elements/adapter.ts"))};
import { buttonElement, defineButton } from ${JSON.stringify(join(root, "src/elements/button.ts"))};
` : ""}
${cardHydration ? `
import { configure } from ${JSON.stringify(join(root, "src/elements/adapter.ts"))};
import { setComponentDefaults } from ${JSON.stringify(join(root, "src/core/config/global.ts"))};
` : ""}
${exercise && name === "navigation-rail" ? `import { defineNavigationRail } from ${JSON.stringify(join(root, "src/elements/navigation-rail.ts"))};` : ""}
import { registerStyles } from ${JSON.stringify(join(root, "src/elements/styles.ts"))};
export function render(target, props) {
  registerStyles({
    ripple: "", checkbox: "", switch: "", button: "", "extended-fab": "", progress: "", "text-field": "", "scroll-field": "", "navigation-rail": "",
    toolbar: "", card: "", dialog: "", "icon-button": "", divider: "",
  });
  ${exercise && name === "navigation-rail" ? "defineNavigationRail();" : ""}
  const id = state("before");
  ${name === "toolbar" ? `
  props.overflow = createRawSnippet(() => ({ render: () => "<span>More</span>" }));
  props.onhide = () => flushSync(() => set(id, "hidden"));
  ` : ""}
  ${name === "card" ? `
  props.headline = createRawSnippet(() => ({ render: () => "<strong>Title</strong>" }));
  props.children = createRawSnippet(() => ({ render: () => "<p>Body</p>" }));
  ` : ""}
  ${name === "dialog" ? `
  const open = state(true);
  props = { get open() { return get(open); }, onclose: () => flushSync(() => set(open, false)) };
  ` : ""}
  ${counted ? `
  let builds = 0;
  const create = buttonElement.spec.create;
  buttonElement.spec.create = config => { builds++; return create(config); };
  configure({ prefix: "${prefix}" });
  defineButton({ prefix: "${prefix}" });
  ` : ""}
  ${cardHydration ? `
  configure({ prefix: "${prefix}" });
  setComponentDefaults("card", { fullWidth: true });
  const fullWidth = state(false);
  props = { ...props, get fullWidth() { return get(fullWidth); } };
  target.innerHTML = renderServer(ServerComponent, { props: {
    fullWidth: false,
    headline: renderer => renderer.push("<strong>Title</strong>"),
    children: renderer => renderer.push("<p>Body</p>"),
  } }).body;
  const host = target.querySelector("${prefix}-card");
  const app = hydrate(Component, { target, props, recover: false });
  return { host, update: () => flushSync(() => set(fullWidth, undefined)), dispose: () => unmount(app) };
  ` : hydrating ? `
  target.innerHTML = renderServer(ServerComponent, { props }).body;
  const host = target.querySelector("${prefix}-button");
  const initial = host.component;
  const initialToggle = host.hasAttribute("toggle");
  const app = hydrate(Component, { target, props, recover: false });
  return { host, initial, initialToggle, get builds() { return builds; }, dispose: () => unmount(app) };
  ` : `
  const app = mount(Component, { target, props: ${exercise && name !== "dialog" ? "{ ...props, get id() { return get(id); } }" : "props"} });
  return { ${counted ? "get builds() { return builds; }," : ""} update: () => flushSync(() => ${name === "dialog" ? "set(open, true)" : 'set(id, "after")'}), dispose: () => unmount(app) };
  `}
}
`;
  const built = await Bun.build({
    entrypoints: ["virtual:entry"], target: "browser", format: "esm",
    plugins: [{
      name: "svelte-empty-slot",
      setup(build) {
        build.onResolve({ filter: /^virtual:entry$/ }, () => ({ path: "entry", namespace: "v" }));
        build.onResolve({ filter: /^virtual:server$/ }, () => ({ path: "server", namespace: "v" }));
        build.onResolve({ filter: new RegExp(`^virtual:${Pascal}\\.svelte$`) }, () => ({ path: `${Pascal}.svelte`, namespace: "v" }));
        build.onResolve({ filter: /^svelte\/internal\/client$/ }, () => ({ path: join(root, "node_modules/svelte/src/internal/client/index.js") }));
        build.onResolve({ filter: /^svelte\/internal\/disclose-version$/ }, () => ({ path: join(root, "node_modules/svelte/src/internal/disclose-version.js") }));
        build.onLoad({ filter: /.*/, namespace: "v" }, (args) => ({
          contents: args.path === "entry" ? entry : args.path === "server" ? server!.js.code : compiled.js.code,
          loader: "js",
          resolveDir: root,
        }));
      },
    }],
  });
  expect(built.success).toBe(true);
  const dir = await mkdtemp(join(tmpdir(), "svelte-empty-slot-"));
  try {
    const file = join(dir, "bundle.mjs");
    await writeFile(file, await built.outputs[0]!.text());
    const mod = await import(file);
    const target = w.document.createElement("div");
    w.document.body.append(target);
    const app = mod.render(target, props);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const host = target.querySelector<HTMLElement>(`${prefix}-${name}`)!;
    if (counted) {
      try {
        if (hydrating) {
          expect(host).toBe(app.host);
          expect(app.initialToggle).toBe(true);
          expect(Reflect.get(host, "component")).toBe(app.initial);
        }
        expect(host.hasAttribute("toggle")).toBe(true);
        expect(app.builds).toBe(1);
      } finally { await app.dispose(); }
    }
    if (exercise) {
      try {
        if (cardHydration) expect(host).toBe(app.host);
        exercise(host, app.update);
      }
      finally { await app.dispose(); }
    }
    return host;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

test("the generated toolbar forwards hide to a prop update and anchors its overflow slot", async () => {
  await renderComponent("toolbar", toolbarElement.spec, {}, host => {
    const toolbar = host as HTMLElementTagNameMap["m-toolbar"];
    const overflow = toolbar.querySelector("[slot=overflow]") as HTMLElement & { anchor: HTMLElement };
    expect(overflow.textContent).toBe("More");
    expect(overflow.anchor).toBe(toolbar.component!.overflowButton);
    toolbar.hide();
    expect(toolbar.id).toBe("hidden");
    expect(overflow.anchor).toBe(toolbar.component!.overflowButton);
  });
});

test("the generated card renders named and default snippets", async () => {
  await renderComponent("card", cardElement.spec, {}, host => {
    expect(host.querySelector("[slot=headline]")?.textContent).toBe("Title");
    expect(host.querySelector("p")?.textContent).toBe("Body");
    expect(flatText(host.shadowRoot!)).toContain("Title");
    expect(flatText(host.shadowRoot!)).toContain("Body");
  });
});

test("the generated card hydrates explicit false and releases it to the app default", async () => {
  await renderComponent("card", cardElement.spec, {}, (host, release) => {
    const card = host as HTMLElementTagNameMap["m-card"];
    expect(card.fullWidth).toBe(false);
    expect(card.hasAttribute("full-width")).toBe(false);
    expect(card.querySelector("[slot=headline]")?.textContent).toBe("Title");
    release();
    expect(card.fullWidth).toBe(true);
    expect(card.hasAttribute("full-width")).toBe(false);
  }, true);
});

test("the generated dialog closes on Escape and reopens from its open attribute", async () => {
  await renderComponent("dialog", dialogElement.spec, {}, (host, reopen) => {
    const dialog = host as HTMLElementTagNameMap["m-dialog"];
    expect(dialog.component!.isOpen()).toBe(true);
    dialog.component!.element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    expect(dialog.hasAttribute("open")).toBe(false);
    reopen();
    expect(dialog.component!.isOpen()).toBe(true);
  });
});

test("the plain Svelte action keeps the same host contract and current listener as the live action", async () => {
  const { createAdapter, createPlainAdapter } = await import("../../src/svelte/runtime");
  const { configure, writeOrdinaryLive } = await import("../../src/elements/adapter");
  const { namedSlots } = await import("../../src/svelte/slots");
  const { dialogElement, defineDialog } = await import("../../src/elements/dialog");
  const { registerStyles } = await import("../../src/elements/styles");
  registerStyles({ dialog: "", progress: "", button: "", "icon-button": "", divider: "", ripple: "" });
  configure({ prefix: "parity-dialog" });
  const slots = namedSlots(dialogElement.spec.slots);
  const exercise = (plain: boolean) => {
    const runtime = plain ? createPlainAdapter(dialogElement.spec, defineDialog, slots) :
      createAdapter(dialogElement.spec, defineDialog, writeOrdinaryLive, slots);
    const attachment = Symbol("attachment");
    const headline = () => "Title";
    const calls: string[] = [];
    const props = { headline, open: true, closeButton: true, onclose: () => calls.push("old"), [attachment]: headline };
    const attrs = runtime.attributes(props, {}, "shadow");
    expect(attrs[attachment as unknown as string]).toBe(headline);
    expect(attrs).not.toHaveProperty("headline");
    expect(attrs).not.toHaveProperty("onclose");
    expect(runtime.snippets(props)).toEqual([["headline", headline]]);
    const host = document.createElement(runtime.tag) as import("../../src/elements/dialog").DialogElement;
    for (const [key, value] of Object.entries(attrs)) host.setAttribute(key, String(value));
    document.body.append(host);
    const binding = { props, live: {}, set: {} };
    const action = runtime.action(host, binding);
    if (!action) throw new Error("Missing action");
    try {
      action.update?.({ ...binding, props: { ...props, onclose: () => calls.push("new") } });
      host.component!.element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
      action.update?.({ ...binding, props: { ...props, id: "after" } });
      expect(host.component!.isOpen()).toBe(false);
      expect(host.hasAttribute("open")).toBe(false);
    } finally {
      action.destroy?.();
      host.remove();
    }
    host.dispatchEvent(new CustomEvent("close"));
    return { attrs: Object.entries(attrs), calls };
  };
  try {
    const live = exercise(false);
    expect(live.calls).toEqual(["new"]);
    expect(exercise(true)).toEqual(live);
  } finally {
    configure({ prefix: "m" });
  }
});

test("the generated button hydrates a true toggle on the server host with one build", async () => {
  await renderComponent("button", buttonElement.spec, { toggle: true }, undefined, true);
});

test("the generated button mounts a true toggle on a defined tag with one build", async () => {
  await renderComponent("button", buttonElement.spec, { toggle: true });
});

test.each([null, undefined, true])("a generated rail keeps the user's choice on an unrelated update (expanded=%p)", async initial => {
  const props = initial === undefined ? {} : { expanded: initial };
  await renderComponent("navigation-rail", navigationRailElement.spec, props, (host, update) => {
    const rail = host as HTMLElementTagNameMap["m-navigation-rail"];
    expect(rail.hasAttribute("expanded")).toBe(initial === true);
    if (initial) rail.collapse();
    else rail.expand();
    expect(rail.hasAttribute("expanded")).toBe(!initial);
    update();
    expect(rail.id).toBe("after");
    expect(rail.hasAttribute("expanded")).toBe(!initial);
    expect(rail.component!.isExpanded()).toBe(!initial);
  });
});

test("the generated ScrollField writes the choices before selecting a value", async () => {
  const host = await renderComponent("scroll-field", scrollFieldElement.spec, {
    value: 2, values: [{ value: 1, label: "One" }, { value: 2, label: "Two" }],
  });
  expect(Reflect.get(host, "value")).toBe(2);
});

describe("Svelte label-slot elements with an empty text node anchor", () => {
  for (const [name, spec] of components) {
    test(`<${name.split("-").map((p) => p[0]!.toUpperCase() + p.slice(1)).join("")} label="Accept terms"> shows its label`, async () => {
      const host = await renderComponent(name, spec);
      expect(host).not.toBeNull();
      expect(host.shadowRoot).not.toBeNull();
      expect(flatText(host.shadowRoot!).trim()).toBe("Accept terms");
    });
  }

  test("Svelte's empty text node stays in the host, later fills the label, and clearing restores the attribute", async () => {
    const host = await renderComponent("checkbox", checkboxElement.spec);
    const node = Array.from(host.childNodes).find((child) => child.nodeType === 3);
    expect(node).toBeDefined();
    expect((node as Text).data).toBe("");
    expect(host.firstElementChild).toBeNull();
    expect(flatText(host.shadowRoot!).trim()).toBe("Accept terms");
    expect(host.contains(node!)).toBe(true);

    (node as Text).data = "Typed";
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(flatText(host.shadowRoot!).trim()).toBe("Typed");
    expect(host.contains(node!)).toBe(true);

    (node as Text).data = "";
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(flatText(host.shadowRoot!).trim()).toBe("Accept terms");
    expect(host.contains(node!)).toBe(true);
  });
});
