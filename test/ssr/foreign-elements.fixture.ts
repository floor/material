// test/ssr/foreign-elements.fixture.ts
//
// Per-render foreign elements in `renderElement` (#2708, step 1: linked styles).
// Exercises a small Skeleton-like definition mirroring material-addons's
// `src/elements/skeleton.ts`, without loading scaffold or segmented-button
// server entries so reserved-name checks are proved without them.
import { expect, test } from "bun:test";
import "./css.fixture";
import { parseHTML } from "linkedom";
import { buttonElement, cardElement, elements } from "../../src/elements";
import { RENDERED_HOST_ATTRIBUTE } from "../../src/elements/styles";
import type { ElementComponent, ElementSpec } from "../../src/elements/define";
import { renderElement, type RenderOptions, type ServerElement } from "../../src/ssr";

interface SkeletonConfig {
  variant?: string;
  size?: string;
  lines?: number;
  motion?: string;
  busy?: boolean;
}

interface SkeletonComponent extends ElementComponent {
  getVariant: () => string;
  setVariant: (value: string) => void;
  getSize: () => string;
  setSize: (value: string) => void;
  getLines: () => number;
  setLines: (value: number) => void;
  getMotion: () => string;
  setMotion: (value: string) => void;
  isBusy: () => boolean;
  setBusy: (value: boolean) => void;
}

const createSkeleton = (config: SkeletonConfig = {}, hooks?: { onCreate?: () => void; onDestroy?: () => void }): SkeletonComponent => {
  hooks?.onCreate?.();
  let variant = config.variant ?? "text";
  let size = config.size ?? "medium";
  let lines = Number.isFinite(config.lines) && (config.lines ?? 0) > 0 ? Math.floor(config.lines!) : 1;
  let motion = config.motion ?? "wave";
  let busy = config.busy !== false;

  const root = document.createElement("div");
  const sync = (): void => {
    root.className = `mtrl-skeleton mtrl-skeleton--${variant} mtrl-skeleton--${size} mtrl-skeleton--motion-${motion}`;
    if (busy) root.setAttribute("aria-busy", "true");
    else root.removeAttribute("aria-busy");
    root.innerHTML = "";
    if (variant === "text") {
      for (let i = 0; i < lines; i++) {
        const line = document.createElement("span");
        line.className = "mtrl-skeleton__line";
        root.append(line);
      }
    } else {
      const shape = document.createElement("div");
      shape.className = "mtrl-skeleton__shape";
      root.append(shape);
    }
    root.append(document.createElement("slot"));
  };
  sync();

  return {
    element: root,
    getVariant: () => variant,
    setVariant: (value) => { variant = value; sync(); },
    getSize: () => size,
    setSize: (value) => { size = value; sync(); },
    getLines: () => lines,
    setLines: (value) => { lines = value; sync(); },
    getMotion: () => motion,
    setMotion: (value) => { motion = value; sync(); },
    isBusy: () => busy,
    setBusy: (value) => { busy = value; sync(); },
    destroy: () => {
      hooks?.onDestroy?.();
      root.innerHTML = "";
    },
  };
};

const makeSkeletonSpec = (
  name = "skeleton",
  overrides: Partial<Pick<ElementSpec<SkeletonComponent>, "ssr" | "setup" | "create" | "hostStyles" | "marker">> = {},
  hooks?: { onCreate?: () => void; onDestroy?: () => void },
): ElementSpec<SkeletonComponent> => ({
  name,
  styles: [name],
  hostStyles: overrides.hostStyles ?? ":host{display:block}",
  ...(overrides.ssr !== undefined ? { ssr: overrides.ssr } : {}),
  ...(overrides.setup !== undefined ? { setup: overrides.setup } : {}),
  ...(overrides.marker !== undefined ? { marker: overrides.marker } : {}),
  create: overrides.create ?? ((config: Record<string, unknown>) => createSkeleton(config as SkeletonConfig, hooks)),
  attributes: {
    variant: { type: "string", config: "variant", update: (c, value) => c.setVariant(value == null ? "text" : String(value)) },
    size: { type: "string", config: "size", update: (c, value) => c.setSize(value == null ? "medium" : String(value)) },
    lines: { type: "number", config: "lines", update: (c, value) => c.setLines(Number(value ?? 1)) },
    motion: { type: "string", config: "motion", update: (c, value) => c.setMotion(value == null ? "wave" : String(value)) },
    "no-busy": { type: "boolean", update: (c, value) => c.setBusy(!value) },
  },
  properties: {
    variant: { get: (c) => c.getVariant(), set: (c, value) => c.setVariant(String(value)), config: "variant" },
    size: { get: (c) => c.getSize(), set: (c, value) => c.setSize(String(value)), config: "size" },
    lines: { get: (c) => c.getLines(), set: (c, value) => c.setLines(Number(value ?? 1)), config: "lines" },
    motion: { get: (c) => c.getMotion(), set: (c, value) => c.setMotion(String(value)), config: "motion" },
    busy: { get: (c) => c.isBusy(), set: (c, value) => c.setBusy(Boolean(value)), config: "busy" },
  },
  config: (host: HTMLElement) => ({ busy: !host.hasAttribute("no-busy") }),
  methods: [
    "getVariant", "setVariant", "getSize", "setSize",
    "getLines", "setLines", "getMotion", "setMotion", "isBusy", "setBusy",
  ] as const,
  events: {},
});

const skeletonSpec = makeSkeletonSpec();
const skeletonEntry: ServerElement = { spec: skeletonSpec, cssBase: "/addons" };

const parsed = (html: string) => parseHTML(`<html><body>${html}</body></html>`).document.body.firstElementChild!;
const shadowTemplate = (host: Element) =>
  Array.from(host.children).find(child => child.localName === "template" && child.hasAttribute("shadowrootmode")) as HTMLTemplateElement | undefined;
const linkHrefs = (root: DocumentFragment) =>
  Array.from(root.querySelectorAll('link[rel="stylesheet"]'), link => link.getAttribute("href"));

test("renders a foreign element alone with its own linked stylesheet and same cssBase as core", () => {
  // Pass an object carrying throwing client-only .element/.define to verify the server never touches them.
  const entryWithClientHooks = {
    spec: skeletonSpec,
    cssBase: "/addons",
    get element(): never { throw new Error("server must not read .element"); },
    define(): never { throw new Error("server must not call .define()"); },
  };

  const html = renderElement("m-skeleton", { variant: "text", lines: 3, size: "large" }, "", {
    styles: "link",
    cssBase: "/css",
    elements: [entryWithClientHooks],
  });
  const host = parsed(html);
  expect(host.localName, "host tag").toBe("m-skeleton");
  expect(host.hasAttribute(RENDERED_HOST_ATTRIBUTE), "rendered foreign host carries data-mtrl-ssr").toBe(true);
  const template = shadowTemplate(host);
  expect(template, "foreign element emits declarative shadow template").toBeDefined();
  expect(template!.getAttribute("shadowrootdelegatesfocus")).toBe("");
  const shadow = template!.content;
  expect(linkHrefs(shadow), "foreign element emits exactly one complete stylesheet link").toEqual(["/addons/skeleton.css"]);
  expect(shadow.querySelectorAll("style"), "link mode emits no <style>").toHaveLength(0);
  const root = shadow.querySelector('[part="skeleton"]')!;
  expect(root, "root exposes part=skeleton").not.toBeNull();
  expect(root.getAttribute("aria-busy"), "busy is true by default").toBe("true");
  expect(root.classList.contains("mtrl-skeleton--large"), "size attribute reaches factory").toBe(true);
  expect(shadow.querySelectorAll('[part="line"]'), "lines=3 renders three line parts").toHaveLength(3);

  // no-busy opt-out attribute reaches spec.config(host).
  const quiet = parsed(renderElement("m-skeleton", { "no-busy": true, variant: "circular" }, "", {
    styles: "link",
    cssBase: "/css",
    elements: [skeletonEntry],
  }));
  const quietRoot = shadowTemplate(quiet)!.content.querySelector('[part="skeleton"]')!;
  expect(quietRoot.hasAttribute("aria-busy"), "no-busy clears aria-busy").toBe(false);
  expect(shadowTemplate(quiet)!.content.querySelectorAll('[part="shape"]'), "non-text variant renders shape").toHaveLength(1);

  // Same cssBase as core, trailing slash, and root "/" all resolve cleanly.
  const sameBase = parsed(renderElement("m-skeleton", {}, "", {
    styles: "link",
    cssBase: "/css",
    elements: [{ spec: skeletonSpec, cssBase: "/css" }],
  }));
  expect(linkHrefs(shadowTemplate(sameBase)!.content), "same cssBase as core works").toEqual(["/css/skeleton.css"]);

  const trailingSlash = parsed(renderElement("m-skeleton", {}, "", {
    styles: "link",
    cssBase: "/css/",
    elements: [{ spec: skeletonSpec, cssBase: "/addons/" }],
  }));
  expect(linkHrefs(shadowTemplate(trailingSlash)!.content), "trailing slash is normalized").toEqual(["/addons/skeleton.css"]);

  const rootBase = parsed(renderElement("m-skeleton", {}, "", {
    styles: "link",
    cssBase: "/css",
    elements: [{ spec: skeletonSpec, cssBase: "/" }],
  }));
  expect(linkHrefs(shadowTemplate(rootBase)!.content), "root cssBase '/' emits '/skeleton.css'").toEqual(["/skeleton.css"]);
});

test("nests foreign and core elements both ways and resolves factory-created children", () => {
  // Core outer -> foreign authored child
  const coreOuter = renderElement("m-card", {}, '<m-skeleton variant="text" lines="2"></m-skeleton>', {
    styles: "link",
    cssBase: "/css",
    elements: [skeletonEntry],
  });
  const cardHost = parsed(coreOuter);
  expect(linkHrefs(shadowTemplate(cardHost)!.content), "outer core card keeps core cssBase").toEqual([
    "/css/hosts/card.css", "/css/ripple.css", "/css/card.css",
  ]);
  const innerSkeleton = cardHost.querySelector("m-skeleton")!;
  expect(innerSkeleton, "nested foreign child stays in light DOM").not.toBeNull();
  expect(linkHrefs(shadowTemplate(innerSkeleton)!.content), "nested foreign child gets its own stylesheet").toEqual(["/addons/skeleton.css"]);
  expect(shadowTemplate(innerSkeleton)!.content.querySelectorAll('[part="line"]')).toHaveLength(2);

  // Foreign outer -> core authored child
  const foreignOuter = renderElement("m-skeleton", { variant: "card" }, '<m-button label="Save"></m-button>', {
    styles: "link",
    cssBase: "/css",
    elements: [skeletonEntry],
  });
  const skHost = parsed(foreignOuter);
  expect(linkHrefs(shadowTemplate(skHost)!.content), "outer foreign host gets its own stylesheet").toEqual(["/addons/skeleton.css"]);
  const innerButton = skHost.querySelector("m-button")!;
  expect(innerButton, "nested core child stays in light DOM").not.toBeNull();
  expect(linkHrefs(shadowTemplate(innerButton)!.content), "nested core button gets core stylesheets").toEqual([
    "/css/hosts/button.css", "/css/ripple.css", "/css/progress.css", "/css/button.css",
  ]);
  expect(foreignOuter).toContain("<slot>Save</slot>");

  // Foreign factory creates both a core child and another foreign child inside its shadow DOM.
  const compositeSpec: ElementSpec<ElementComponent> = {
    name: "composite-box",
    styles: ["composite-box"],
    create: () => {
      const box = document.createElement("div");
      box.className = "mtrl-composite-box";
      const nestedSk = document.createElement("m-skeleton");
      nestedSk.setAttribute("lines", "2");
      const nestedBtn = document.createElement("m-button");
      nestedBtn.setAttribute("label", "Retry");
      box.append(nestedSk, nestedBtn);
      return { element: box, destroy: () => { box.innerHTML = ""; } };
    },
  };
  const compositeHtml = renderElement("m-composite-box", {}, "", {
    styles: "link",
    cssBase: "/css",
    elements: [skeletonEntry, { spec: compositeSpec, cssBase: "/addons" }],
  });
  expect(compositeHtml.match(/shadowrootmode="open"/g), "outer + factory-created foreign + factory-created core").toHaveLength(3);
  expect(compositeHtml).toContain('href="/addons/composite-box.css"');
  expect(compositeHtml).toContain('href="/addons/skeleton.css"');
  expect(compositeHtml).toContain('href="/css/button.css"');
  expect(compositeHtml).toContain("<slot>Retry</slot>");

  // Core factory creates a foreign child inside its shadow DOM.
  const containerSpec = cardElement.spec as ElementSpec<ElementComponent>;
  const originalSetup = containerSpec.setup;
  containerSpec.setup = (host, component) => {
    const cleanup = originalSetup?.(host, component);
    const created = document.createElement("m-skeleton");
    created.setAttribute("lines", "4");
    component.element.append(created);
    return cleanup;
  };
  try {
    const coreCreated = renderElement("m-card", {}, "", {
      styles: "link",
      cssBase: "/css",
      elements: [skeletonEntry],
    });
    expect(coreCreated.match(/shadowrootmode="open"/g), "core card + factory-created foreign child").toHaveLength(2);
    expect(coreCreated).toContain('href="/addons/skeleton.css"');
    const generatedSk = shadowTemplate(parsed(coreCreated))!.content.querySelector("m-skeleton")!;
    expect(shadowTemplate(generatedSk)!.content.querySelectorAll('[part="line"]')).toHaveLength(4);
  } finally {
    containerSpec.setup = originalSetup;
  }

  // Authored foreign child still undergoes attribute audit.
  expect(() => renderElement("m-card", {}, '<m-skeleton onclick="bad()"></m-skeleton>', {
    styles: "link",
    cssBase: "/css",
    elements: [skeletonEntry],
  })).toThrow(/Invalid host attribute: onclick/);
});

test("supports custom tag prefix and rejects default prefix when overridden", () => {
  const html = renderElement("ui-skeleton", { lines: 2 }, '<ui-button label="Go"></ui-button>', {
    prefix: "ui",
    styles: "link",
    cssBase: "/css",
    elements: [skeletonEntry],
  });
  const host = parsed(html);
  expect(host.localName).toBe("ui-skeleton");
  expect(host.hasAttribute(RENDERED_HOST_ATTRIBUTE)).toBe(true);
  expect(linkHrefs(shadowTemplate(host)!.content)).toEqual(["/addons/skeleton.css"]);
  expect(shadowTemplate(host)!.content.querySelectorAll('[part="line"]')).toHaveLength(2);
  const button = host.querySelector("ui-button")!;
  expect(shadowTemplate(button)).toBeDefined();
  expect(html).toContain("<slot>Go</slot>");

  expect(() => renderElement("m-skeleton", {}, "", {
    prefix: "ui",
    styles: "link",
    cssBase: "/css",
    elements: [skeletonEntry],
  })).toThrow(/Unknown renderable tag: m-skeleton/);
});

test("applies CSP nonce to foreign stylesheet links and factory styles", () => {
  const styledSpec = makeSkeletonSpec("styled-skeleton", {
    setup: (_host, component) => {
      const style = document.createElement("style");
      style.textContent = ".local{opacity:.5}";
      component.element.append(style);
    },
  });
  const html = renderElement("m-card", {}, "<m-styled-skeleton></m-styled-skeleton>", {
    styles: "link",
    cssBase: "/css",
    nonce: "csp-token-42",
    elements: [{ spec: styledSpec, cssBase: "/addons" }],
  });
  const inner = parsed(html).querySelector("m-styled-skeleton")!;
  const shadow = shadowTemplate(inner)!.content;
  const link = shadow.querySelector('link[rel="stylesheet"]')!;
  expect(link.getAttribute("nonce"), "foreign <link> carries nonce").toBe("csp-token-42");
  expect(link.getAttribute("href")).toBe("/addons/styled-skeleton.css");
  const factoryStyle = shadow.querySelector("style")!;
  expect(factoryStyle.getAttribute("nonce"), "factory <style> in foreign root carries nonce").toBe("csp-token-42");
});

test("honours static and predicate ssr opt-outs without running the factory", () => {
  let staticCreated = 0;
  const staticOptOut = makeSkeletonSpec("static-skeleton", { ssr: false }, { onCreate: () => { staticCreated++; } });
  const staticHtml = renderElement("m-static-skeleton", { id: "s1" }, '<m-button label="Keep"></m-button>', {
    styles: "link",
    cssBase: "/css",
    elements: [{ spec: staticOptOut }],
  });
  expect(staticCreated, "ssr:false foreign factory must not run").toBe(0);
  const staticHost = parsed(staticHtml);
  expect(shadowTemplate(staticHost), "opted-out foreign host emits no template").toBeUndefined();
  expect(staticHost.hasAttribute(RENDERED_HOST_ATTRIBUTE), "opted-out foreign host omits data-mtrl-ssr").toBe(false);
  expect(staticHost.id).toBe("s1");
  expect(shadowTemplate(staticHost.querySelector("m-button")!), "eligible core child still renders").toBeDefined();

  // ssr: false also works in inline mode without throwing.
  expect(renderElement("m-static-skeleton", {}, "<span>Light</span>", {
    elements: [{ spec: staticOptOut }],
  })).toBe("<m-static-skeleton><span>Light</span></m-static-skeleton>");

  // Predicate ssr opt-out.
  let predicateCreated = 0;
  const predicateSpec = makeSkeletonSpec("maybe-skeleton", {
    ssr: (host: HTMLElement) => !host.hasAttribute("no-busy"),
  }, { onCreate: () => { predicateCreated++; } });
  const predicateEntry: ServerElement = { spec: predicateSpec, cssBase: "/addons" };

  const skipped = renderElement("m-maybe-skeleton", { "no-busy": true }, "<span>Fallback</span>", {
    styles: "link",
    cssBase: "/css",
    elements: [predicateEntry],
  });
  expect(predicateCreated, "predicate returning false skips factory").toBe(0);
  expect(skipped).toBe('<m-maybe-skeleton no-busy=""><span>Fallback</span></m-maybe-skeleton>');

  const rendered = renderElement("m-maybe-skeleton", {}, "", {
    styles: "link",
    cssBase: "/css",
    elements: [predicateEntry],
  });
  expect(predicateCreated, "predicate returning true runs factory once").toBe(1);
  expect(shadowTemplate(parsed(rendered))).toBeDefined();
});

test("refuses every reserved, built-in, alias, declaration, malformed and conflicting name with the tag in the message", () => {
  const linkOpts = (list: readonly ServerElement[]): RenderOptions => ({
    styles: "link",
    cssBase: "/css",
    elements: list,
  });

  // Built-in, aliases, declaration children, opt-in reserved elements (without their server entries loaded).
  const reservedCases: ReadonlyArray<[string, string]> = [
    ["button", "built-in element"],
    ["drawer", "deprecated alias (navigation-drawer)"],
    ["top-app-bar", "deprecated alias (app-bar)"],
    ["tab", "declaration child"],
    ["menu-item", "declaration child"],
    ["drawer-item", "alias declaration child"],
    ["scaffold", "reserved opt-in scaffold"],
    ["segmented-button", "reserved opt-in segmented-button"],
    ["segment", "reserved opt-in segment declaration"],
  ];
  for (const [name, kind] of reservedCases) {
    const fake: ServerElement = { spec: makeSkeletonSpec(name), cssBase: "/addons" };
    expect(
      () => renderElement("m-button", {}, "Save", linkOpts([fake])),
      `must refuse ${kind} "${name}" naming m-${name}`,
    ).toThrow(new RegExp(`m-${name}`));
  }

  // HTML forbidden custom element name under custom prefix (font-face).
  expect(
    () => renderElement("font-button", {}, "Save", {
      prefix: "font",
      styles: "link",
      cssBase: "/css",
      elements: [{ spec: makeSkeletonSpec("face"), cssBase: "/addons" }],
    }),
    "must refuse HTML forbidden tag font-face",
  ).toThrow(/font-face/);

  // Malformed names.
  for (const bad of ["", "Bad", "bad--name", "-bad", "bad-", "bad name", "bad>tag"]) {
    const fake: ServerElement = { spec: makeSkeletonSpec(bad), cssBase: "/addons" };
    expect(
      () => renderElement("m-button", {}, "Save", linkOpts([fake])),
      `must refuse malformed name ${JSON.stringify(bad)}`,
    ).toThrow(TypeError);
  }

  // Same definition twice (and trailing-slash equivalent cssBase) is harmless.
  const dupHtml = renderElement("m-skeleton", {}, "", linkOpts([
    skeletonEntry,
    skeletonEntry,
    { spec: skeletonSpec, cssBase: "/addons/" },
  ]));
  expect(shadowTemplate(parsed(dupHtml))).toBeDefined();

  // Different spec object under same name conflicts and names the tag.
  const otherSkeleton: ServerElement = { spec: makeSkeletonSpec("skeleton"), cssBase: "/addons" };
  expect(
    () => renderElement("m-skeleton", {}, "", linkOpts([skeletonEntry, otherSkeleton])),
    "different spec objects under the same name must conflict",
  ).toThrow(/m-skeleton/);

  // Same spec object with different cssBase conflicts and names the tag.
  expect(
    () => renderElement("m-skeleton", {}, "", linkOpts([skeletonEntry, { spec: skeletonSpec, cssBase: "/other" }])),
    "same spec with different cssBase must conflict",
  ).toThrow(/m-skeleton/);
});

test("refuses missing, empty, or invalid stylesheet addresses and inline mode, naming element and file", () => {
  // Missing cssBase in link mode.
  expect(
    () => renderElement("m-skeleton", {}, "", {
      styles: "link",
      cssBase: "/css",
      elements: [{ spec: skeletonSpec }],
    }),
    "missing cssBase must name element and file",
  ).toThrow(/m-skeleton.*skeleton\.css/);

  // Empty cssBase in link mode.
  expect(
    () => renderElement("m-skeleton", {}, "", {
      styles: "link",
      cssBase: "/css",
      elements: [{ spec: skeletonSpec, cssBase: "" }],
    }),
    "empty cssBase must name element and file",
  ).toThrow(/m-skeleton.*skeleton\.css/);

  // Invalid URLs as cssBase.
  for (const badBase of ["javascript:alert(1)", "//evil.example/css", "https://user:pass@cdn.example/css", "/addons?v=1", "/addons#hash"]) {
    expect(
      () => renderElement("m-skeleton", {}, "", {
        styles: "link",
        cssBase: "/css",
        elements: [{ spec: skeletonSpec, cssBase: badBase }],
      }),
      `invalid cssBase ${JSON.stringify(badBase)} must throw naming m-skeleton`,
    ).toThrow(/m-skeleton/);
  }

  // Inline mode (default or explicit) for foreign element names element and file.
  expect(
    () => renderElement("m-skeleton", {}, "", { elements: [skeletonEntry] }),
    "default inline mode on foreign element must name element and file",
  ).toThrow(/m-skeleton.*skeleton\.css/);

  expect(
    () => renderElement("m-card", {}, "<m-skeleton></m-skeleton>", { styles: "inline", elements: [skeletonEntry] }),
    "nested foreign element in inline mode must name element and file",
  ).toThrow(/m-skeleton.*skeleton\.css/);
});

test("keeps two element lists in one process isolated and leaves default rendering untouched", () => {
  const baseline = renderElement("m-button", { variant: "filled" }, "Save", { styles: "link", cssBase: "/css" });

  const makeTaggedSpec = (name: string, markerText: string): ElementSpec<ElementComponent> => ({
    name,
    styles: [name],
    create: () => {
      const el = document.createElement("div");
      el.className = `mtrl-${name}`;
      el.textContent = markerText;
      return { element: el, destroy: () => { el.textContent = ""; } };
    },
  });

  const listA: readonly ServerElement[] = [
    { spec: makeTaggedSpec("skeleton", "app-a-skeleton"), cssBase: "/app-a" },
    { spec: makeTaggedSpec("alpha-only", "only-in-a"), cssBase: "/app-a" },
  ];
  const listB: readonly ServerElement[] = [
    { spec: makeTaggedSpec("skeleton", "app-b-skeleton"), cssBase: "/app-b" },
    { spec: makeTaggedSpec("beta-only", "only-in-b"), cssBase: "/app-b" },
  ];

  const a1 = renderElement("m-skeleton", {}, "", { styles: "link", cssBase: "/css", elements: listA });
  const b1 = renderElement("m-skeleton", {}, "", { styles: "link", cssBase: "/css", elements: listB });
  const a2 = renderElement("m-alpha-only", {}, "", { styles: "link", cssBase: "/css", elements: listA });
  const b2 = renderElement("m-beta-only", {}, "", { styles: "link", cssBase: "/css", elements: listB });

  expect(a1).toContain("app-a-skeleton");
  expect(a1).toContain('href="/app-a/skeleton.css"');
  expect(a1).not.toContain("app-b-skeleton");

  expect(b1).toContain("app-b-skeleton");
  expect(b1).toContain('href="/app-b/skeleton.css"');
  expect(b1).not.toContain("app-a-skeleton");

  expect(a2).toContain("only-in-a");
  expect(b2).toContain("only-in-b");

  // Neither list leaks into the other or into a call with no list.
  expect(() => renderElement("m-beta-only", {}, "", { styles: "link", cssBase: "/css", elements: listA })).toThrow(/Unknown renderable tag: m-beta-only/);
  expect(() => renderElement("m-alpha-only", {}, "", { styles: "link", cssBase: "/css", elements: listB })).toThrow(/Unknown renderable tag: m-alpha-only/);
  expect(() => renderElement("m-skeleton", {}, "", { styles: "link", cssBase: "/css" })).toThrow(/Unknown renderable tag: m-skeleton/);
  expect("skeleton" in elements, "built-in elements map is never mutated").toBe(false);
  expect(renderElement("m-button", { variant: "filled" }, "Save", { styles: "link", cssBase: "/css" })).toBe(baseline);
});

test("list order has no effect on rendered output", () => {
  const pillSpec: ElementSpec<ElementComponent> = {
    name: "addon-pill",
    styles: ["addon-pill"],
    create: () => {
      const el = document.createElement("span");
      el.className = "mtrl-addon-pill";
      el.append(document.createElement("slot"));
      return { element: el, destroy: () => { el.innerHTML = ""; } };
    },
  };
  const pillEntry: ServerElement = { spec: pillSpec, cssBase: "/addons" };

  const first = renderElement("m-addon-pill", {}, '<m-skeleton lines="2"></m-skeleton>', {
    styles: "link",
    cssBase: "/css",
    elements: [skeletonEntry, pillEntry],
  });
  const second = renderElement("m-addon-pill", {}, '<m-skeleton lines="2"></m-skeleton>', {
    styles: "link",
    cssBase: "/css",
    elements: [pillEntry, skeletonEntry],
  });
  expect(first, "rendering must be independent of elements array order").toBe(second);
});

test("refused options reject before anything is mounted and throwing renders leave no trace", () => {
  let foreignMounts = 0;
  let coreMounts = 0;
  const trackedSpec = makeSkeletonSpec("tracked-skeleton", {}, { onCreate: () => { foreignMounts++; } });
  const trackedEntry: ServerElement = { spec: trackedSpec, cssBase: "/addons" };

  const originalCardCreate = cardElement.spec.create;
  const originalButtonCreate = buttonElement.spec.create;
  cardElement.spec.create = (config) => { coreMounts++; return originalCardCreate(config); };
  buttonElement.spec.create = (config) => { coreMounts++; return originalButtonCreate(config); };
  try {
    // Every refused option must throw before any core or foreign factory runs.
    const refusedCalls: ReadonlyArray<[string, () => string]> = [
      ["non-array elements", () => renderElement("m-button", {}, "Save", { styles: "link", cssBase: "/css", elements: null as unknown as readonly ServerElement[] })],
      ["reserved name", () => renderElement("m-button", {}, "Save", { styles: "link", cssBase: "/css", elements: [trackedEntry, { spec: makeSkeletonSpec("button"), cssBase: "/addons" }] })],
      ["conflicting duplicate", () => renderElement("m-tracked-skeleton", {}, "", { styles: "link", cssBase: "/css", elements: [trackedEntry, { spec: makeSkeletonSpec("tracked-skeleton"), cssBase: "/addons" }] })],
      ["missing cssBase", () => renderElement("m-card", {}, "<m-tracked-skeleton></m-tracked-skeleton>", { styles: "link", cssBase: "/css", elements: [{ spec: trackedSpec }] })],
      ["empty cssBase", () => renderElement("m-card", {}, "<m-tracked-skeleton></m-tracked-skeleton>", { styles: "link", cssBase: "/css", elements: [{ spec: trackedSpec, cssBase: "" }] })],
      ["invalid cssBase", () => renderElement("m-card", {}, "<m-tracked-skeleton></m-tracked-skeleton>", { styles: "link", cssBase: "/css", elements: [{ spec: trackedSpec, cssBase: "javascript:bad" }] })],
      ["inline mode on nested foreign element", () => renderElement("m-card", {}, "<m-tracked-skeleton></m-tracked-skeleton>", { styles: "inline", elements: [trackedEntry] })],
    ];
    for (const [label, run] of refusedCalls) {
      expect(run, `${label} must throw`).toThrow(TypeError);
      expect(coreMounts, `${label} must not mount core elements`).toBe(0);
      expect(foreignMounts, `${label} must not mount foreign elements`).toBe(0);
    }
  } finally {
    cardElement.spec.create = originalCardCreate;
    buttonElement.spec.create = originalButtonCreate;
  }

  // A throwing foreign factory cleans up parent mounts, restores globals, and leaves no trace for the next call.
  const beforeDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  let destroyedOuter = 0;
  const outerSpec = makeSkeletonSpec("outer-clean", {}, { onDestroy: () => { destroyedOuter++; } });
  const failingSpec = makeSkeletonSpec("failing-inner", {
    create: () => { throw new Error("boom inside foreign factory"); },
  });
  expect(() => renderElement("m-outer-clean", {}, "<m-failing-inner></m-failing-inner>", {
    styles: "link",
    cssBase: "/css",
    elements: [
      { spec: outerSpec, cssBase: "/addons" },
      { spec: failingSpec, cssBase: "/addons" },
    ],
  })).toThrow(/boom inside foreign factory/);
  expect(destroyedOuter, "outer mounted foreign host was destroyed on inner failure").toBe(1);
  expect(Object.getOwnPropertyDescriptor(globalThis, "document"), "global document descriptor restored").toEqual(beforeDoc);

  // Immediately following renders (both core and foreign) succeed with zero leftover state.
  const afterForeign = renderElement("m-skeleton", { lines: 2 }, "", {
    styles: "link",
    cssBase: "/css",
    elements: [skeletonEntry],
  });
  expect(shadowTemplate(parsed(afterForeign))!.content.querySelectorAll('[part="line"]')).toHaveLength(2);
  expect(renderElement("m-button", { label: "After" })).toContain("<slot>After</slot>");
  expect(() => renderElement("m-outer-clean", {}, "", { styles: "link", cssBase: "/css" })).toThrow(/Unknown renderable tag: m-outer-clean/);
});

test("renderShadow preserves RenderOptions on its way down", () => {
  const bridge = (globalThis as unknown as Record<symbol, {
    shadow: (tag: string, markup: string, prefix: string, renderedChildren?: boolean, options?: RenderOptions) => string;
  }>)[Symbol.for("mtrl.ssr")];

  const shadow = bridge.shadow(
    "m-skeleton",
    '<m-skeleton lines="3"></m-skeleton>',
    "m",
    false,
    { styles: "link", cssBase: "/css", nonce: "shadow-nonce", elements: [skeletonEntry] },
  );
  expect(shadow, "renderShadow emits foreign linked stylesheet with nonce").toContain(
    '<link rel="stylesheet" nonce="shadow-nonce" href="/addons/skeleton.css">',
  );
  expect(shadow.match(/part="line"/g), "renderShadow renders all 3 lines").toHaveLength(3);

  // Existing callers without options continue working unchanged.
  const coreShadow = bridge.shadow("m-button", '<m-button label="Ok"></m-button>', "m");
  expect(coreShadow).toContain("<style>");
  expect(coreShadow).toContain("<slot>Ok</slot>");
});
