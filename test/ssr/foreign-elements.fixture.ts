// test/ssr/foreign-elements.fixture.ts
//
// Per-render foreign elements in `renderElement` (#2708, step 1: linked styles).
// Exercises a small Skeleton-like definition mirroring material-addons's
// `src/elements/skeleton.ts`, without loading scaffold or segmented-button
// server entries so reserved-name checks are proved without them.
import { expect, test } from "bun:test";
import "./css.fixture";
import { parseHTML } from "linkedom";
import { badgeElement, buttonElement, cardElement, elements } from "../../src/elements";
import { registerStyles, RENDERED_HOST_ATTRIBUTE, styleText } from "../../src/elements/styles";
import { hostStyleText, type ElementComponent, type ElementSpec } from "../../src/elements/define";
import { renderElement, serverStylesheet, type RenderOptions, type ServerElement } from "../../src/ssr";
import { serverStylesheet as browserServerStylesheet } from "../../src/ssr/browser";
import { pruneStyles } from "../../src/ssr/prune-styles";
import { renderStyles } from "../../src/ssr/styles";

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

// ---------------------------------------------------------------------------
// Step 2: direct light-DOM children whose `slot` is assigned during mount
// (modeled on material-addons's `src/elements/stepper.ts`).

interface DeclaredStep {
  readonly value: string;
  readonly label: string;
  readonly slot: string;
}

const stepTagOf = (host: HTMLElement): string => host.localName.replace(/stepper$/, "step");

const readDeclaredSteps = (host: HTMLElement): DeclaredStep[] => {
  const stepTag = stepTagOf(host);
  const steps: DeclaredStep[] = [];
  for (const child of Array.from(host.children) as HTMLElement[]) {
    if (child.localName !== stepTag) continue;
    const slot = `step-${steps.length}`;
    if (child.getAttribute("slot") !== slot) child.setAttribute("slot", slot);
    steps.push({
      value: child.getAttribute("value") ?? String(steps.length),
      label: child.getAttribute("label") ?? "",
      slot,
    });
  }
  return steps;
};

const stepperSpec: ElementSpec<ElementComponent> = {
  name: "stepper",
  styles: ["stepper"],
  hostStyles: ":host{display:block;contain:layout}",
  attributes: {
    value: { type: "string", config: "value" },
    orientation: { type: "string", config: "orientation" },
  },
  config: (host: HTMLElement) => ({ steps: readDeclaredSteps(host) }),
  create: (config: Record<string, unknown>) => {
    const steps = (config.steps as DeclaredStep[] | undefined) ?? [];
    const orientation = typeof config.orientation === "string" ? config.orientation : "horizontal";
    const requested = typeof config.value === "string" ? config.value : undefined;
    const active = steps.some(step => step.value === requested) ? requested : steps[0]?.value;

    const root = document.createElement("div");
    root.className = `mtrl-stepper mtrl-stepper--${orientation}`;
    const list = document.createElement("ol");
    list.className = "mtrl-stepper__list";
    root.append(list);

    for (const step of steps) {
      const isActive = step.value === active;
      const item = document.createElement("li");
      item.className = isActive ? "mtrl-stepper__item mtrl-stepper__item--active" : "mtrl-stepper__item";
      const button = document.createElement("button");
      button.className = "mtrl-stepper__header";
      button.type = "button";
      if (isActive) button.setAttribute("aria-current", "step");
      button.textContent = step.label;
      item.append(button);
      list.append(item);

      const panel = document.createElement("div");
      panel.className = "mtrl-stepper__panel";
      panel.setAttribute("data-step", step.value);
      if (!isActive) panel.setAttribute("hidden", "");
      const target = document.createElement("slot");
      target.setAttribute("name", step.slot);
      panel.append(target);
      root.append(panel);
    }

    return {
      element: root,
      destroy: () => { root.innerHTML = ""; },
    };
  },
};

const stepperEntry: ServerElement = { spec: stepperSpec, cssBase: "/addons" };

test("propagates slot attributes assigned during mount for a Stepper-like foreign element", () => {
  const children =
    '<m-step value="one" label="Account"><p>Account form</p></m-step>' +
    '<m-step value="two" label="Shipping"><p>Shipping address</p><m-button label="Continue"></m-button></m-step>' +
    '<m-step value="three" label="Review"><p>Order summary</p></m-step>';
  const html = renderElement("m-stepper", { value: "two", orientation: "horizontal" }, children, {
    styles: "link",
    cssBase: "/css",
    elements: [stepperEntry],
  });
  const host = parsed(html);
  expect(host.hasAttribute(RENDERED_HOST_ATTRIBUTE), "rendered stepper carries data-mtrl-ssr").toBe(true);
  const shadow = shadowTemplate(host)!.content;
  expect(linkHrefs(shadow), "stepper links its own stylesheet").toEqual(["/addons/stepper.css"]);

  // Direct <m-step> children stay in place in light DOM and carry the slots the panels ask for.
  const lightSteps = Array.from(host.children).filter(child => child.localName === "m-step");
  expect(lightSteps.map(step => step.getAttribute("value")), "steps stay in authored order").toEqual(["one", "two", "three"]);
  expect(lightSteps.map(step => step.getAttribute("slot")), "each step carries its assigned slot").toEqual(["step-0", "step-1", "step-2"]);

  // Second step is active and its panel is visible (not hidden) with the matching slot before JS.
  const panels = Array.from(shadow.querySelectorAll(".mtrl-stepper__panel"));
  expect(panels.map(panel => [
    panel.getAttribute("data-step"),
    panel.hasAttribute("hidden"),
    panel.querySelector("slot")?.getAttribute("name"),
  ]), "only the second step panel is visible and matches step-1").toEqual([
    ["one", true, "step-0"],
    ["two", false, "step-1"],
    ["three", true, "step-2"],
  ]);
  expect(shadow.querySelector('button[aria-current="step"]')?.textContent, "second header is active").toBe("Shipping");

  // Nested core element inside the active step still renders its own shadow root.
  const innerButton = lightSteps[1]!.querySelector("m-button")!;
  expect(shadowTemplate(innerButton), "nested core button inside step renders shadow root").toBeDefined();
  expect(html).toContain("<slot>Continue</slot>");

  // Custom prefix works the same way.
  const prefixed = parsed(renderElement("ui-stepper", { value: "two" },
    '<ui-step value="one" label="A">One</ui-step><ui-step value="two" label="B">Two</ui-step>', {
      prefix: "ui",
      styles: "link",
      cssBase: "/css",
      elements: [stepperEntry],
    }));
  const uiSteps = Array.from(prefixed.children).filter(child => child.localName === "ui-step");
  expect(uiSteps.map(step => step.getAttribute("slot")), "prefixed steps carry assigned slots").toEqual(["step-0", "step-1"]);
});

test("copies only slot and leaves tabindex, style, class, data-*, text and grandchildren untouched", () => {
  const mutatorSpec: ElementSpec<ElementComponent> = {
    name: "slot-mutator",
    styles: ["slot-mutator"],
    create: () => {
      const root = document.createElement("div");
      root.className = "mtrl-slot-mutator";
      const target = document.createElement("slot");
      target.setAttribute("name", "panel-0");
      root.append(target);
      return { element: root, destroy: () => { root.innerHTML = ""; } };
    },
    setup: (host) => {
      const child = host.firstElementChild as HTMLElement | null;
      if (!child) return;
      child.setAttribute("slot", "panel-0");
      child.setAttribute("tabindex", "-1");
      child.setAttribute("style", "color:red");
      child.setAttribute("class", "mutated");
      child.setAttribute("data-mutated", "yes");
      child.setAttribute("data-keep", "changed");
      const grand = child.querySelector("span");
      grand?.setAttribute("slot", "deep-slot");
      child.append(" extra-text");
    },
  };

  const html = renderElement(
    "m-slot-mutator",
    {},
    '<div id="item" tabindex="0" style="margin:4px" class="authored" data-keep="orig"><span>Original</span></div>',
    {
      styles: "link",
      cssBase: "/css",
      elements: [{ spec: mutatorSpec, cssBase: "/addons" }],
    },
  );
  const item = parsed(html).querySelector("#item")!;
  expect(item.getAttribute("slot"), "assigned slot is propagated").toBe("panel-0");
  expect(item.getAttribute("tabindex"), "authored tabindex stays unchanged").toBe("0");
  expect(item.getAttribute("style"), "authored style stays unchanged").toBe("margin:4px");
  expect(item.getAttribute("class"), "authored class stays unchanged").toBe("authored");
  expect(item.getAttribute("data-keep"), "authored data-* stays unchanged").toBe("orig");
  expect(item.hasAttribute("data-mutated"), "injected data-* is not copied").toBe(false);
  expect(item.textContent, "authored text stays unchanged").toBe("Original");
  expect(item.querySelector("span")?.hasAttribute("slot"), "grandchild slot is not propagated").toBe(false);
});

test("leaves moved or removed children as the author wrote them", () => {
  const moverSpec: ElementSpec<ElementComponent> = {
    name: "child-mover",
    styles: ["child-mover"],
    create: () => {
      const root = document.createElement("div");
      root.className = "mtrl-child-mover";
      return { element: root, destroy: () => { root.innerHTML = ""; } };
    },
    setup: (host, component) => {
      const removed = host.querySelector("#removed") as HTMLElement | null;
      const movedOut = host.querySelector("#moved-out") as HTMLElement | null;
      const kept = host.querySelector("#kept") as HTMLElement | null;
      if (removed) {
        removed.setAttribute("slot", "should-not-stick-removed");
        removed.remove();
      }
      if (movedOut) {
        movedOut.setAttribute("slot", "should-not-stick-moved");
        component.element.append(movedOut);
      }
      if (kept) {
        kept.setAttribute("slot", "kept-slot");
      }
    },
  };

  const html = renderElement(
    "m-child-mover",
    {},
    '<div id="removed" data-role="a">Removed</div><div id="moved-out" data-role="b">Moved</div><div id="kept" data-role="c">Kept</div>',
    {
      styles: "link",
      cssBase: "/css",
      elements: [{ spec: moverSpec, cssBase: "/addons" }],
    },
  );
  const host = parsed(html);
  const direct = Array.from(host.children).filter(child => child.localName === "div");
  expect(direct.map(el => el.id), "all authored children stay in authored order").toEqual(["removed", "moved-out", "kept"]);
  expect(direct[0]!.hasAttribute("slot"), "removed child does not receive slot").toBe(false);
  expect(direct[0]!.textContent).toBe("Removed");
  expect(direct[1]!.hasAttribute("slot"), "moved-out child does not receive slot").toBe(false);
  expect(direct[1]!.textContent).toBe("Moved");
  expect(direct[2]!.getAttribute("slot"), "unmoved direct child still receives assigned slot").toBe("kept-slot");

  // Reordering children inside the host still keeps authored order in light DOM.
  const reorderSpec: ElementSpec<ElementComponent> = {
    name: "child-reorder",
    styles: ["child-reorder"],
    create: () => {
      const root = document.createElement("div");
      root.className = "mtrl-child-reorder";
      return { element: root, destroy: () => { root.innerHTML = ""; } };
    },
    setup: (host) => {
      const first = host.firstElementChild;
      if (first) host.append(first);
    },
  };
  const reordered = parsed(renderElement("m-child-reorder", {}, '<div id="first">1</div><div id="second">2</div>', {
    styles: "link",
    cssBase: "/css",
    elements: [{ spec: reorderSpec, cssBase: "/addons" }],
  }));
  const reorderedIds = Array.from(reordered.children).filter(child => child.localName === "div").map(el => el.id);
  expect(reorderedIds, "light DOM keeps authored order even when setup reorders children").toEqual(["first", "second"]);
});

test("keeps a child's own slot when unchanged or removed, and updates it when changed", () => {
  const slotKeeperSpec: ElementSpec<ElementComponent> = {
    name: "slot-keeper",
    styles: ["slot-keeper"],
    create: () => {
      const root = document.createElement("div");
      root.className = "mtrl-slot-keeper";
      return { element: root, destroy: () => { root.innerHTML = ""; } };
    },
    setup: (host) => {
      // Leave #own untouched; remove slot on #cleared; change slot on #changed.
      host.querySelector("#cleared")?.removeAttribute("slot");
      host.querySelector("#changed")?.setAttribute("slot", "step-0");
    },
  };

  const html = renderElement(
    "m-slot-keeper",
    {},
    '<div id="own" slot="footer">Footer</div><div id="cleared" slot="header">Header</div><div id="changed" slot="stale">Changed</div>',
    {
      styles: "link",
      cssBase: "/css",
      elements: [{ spec: slotKeeperSpec, cssBase: "/addons" }],
    },
  );
  const host = parsed(html);
  expect(host.querySelector("#own")?.getAttribute("slot"), "unchanged authored slot stays").toBe("footer");
  expect(host.querySelector("#cleared")?.getAttribute("slot"), "removed slot does not strip authored slot").toBe("header");
  expect(host.querySelector("#changed")?.getAttribute("slot"), "changed slot updates to new value").toBe("step-0");
});

test("never propagates slot mutations for library elements (byte-for-byte unchanged)", () => {
  const markup = '<p id="a">Body</p><button id="b" slot="actions">Ok</button>';
  const baseline = renderElement("m-card", {}, markup, { styles: "link", cssBase: "/css" });

  const containerSpec = cardElement.spec as ElementSpec<ElementComponent>;
  const originalSetup = containerSpec.setup;
  containerSpec.setup = (host, component) => {
    const cleanup = originalSetup?.(host, component);
    host.querySelector("#a")?.setAttribute("slot", "core-should-not-leak");
    return cleanup;
  };
  try {
    const rendered = renderElement("m-card", {}, markup, { styles: "link", cssBase: "/css" });
    expect(rendered, "core element output stays byte-for-byte identical").toBe(baseline);
    expect(parsed(rendered).querySelector("#a")?.hasAttribute("slot"), "core child does not receive setup slot").toBe(false);
  } finally {
    containerSpec.setup = originalSetup;
  }
});

test("repeated slot-assigning renders and a throwing render in between leave no trace", () => {
  const children = '<m-step value="one" label="First">One</m-step><m-step value="two" label="Second">Two</m-step>';
  const opts: RenderOptions = { styles: "link", cssBase: "/css", elements: [stepperEntry] };

  const first = renderElement("m-stepper", { value: "two" }, children, opts);

  const throwingAssigner: ElementSpec<ElementComponent> = {
    name: "throwing-assigner",
    styles: ["throwing-assigner"],
    create: () => {
      const root = document.createElement("div");
      root.className = "mtrl-throwing-assigner";
      return { element: root, destroy: () => { root.innerHTML = ""; } };
    },
    setup: (host) => {
      host.firstElementChild?.setAttribute("slot", "partial-0");
      throw new Error("boom after assigning slot");
    },
  };

  const beforeDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  expect(() => renderElement("m-throwing-assigner", {}, '<div id="x">X</div>', {
    styles: "link",
    cssBase: "/css",
    elements: [stepperEntry, { spec: throwingAssigner, cssBase: "/addons" }],
  })).toThrow(/boom after assigning slot/);
  expect(Object.getOwnPropertyDescriptor(globalThis, "document"), "globals restored after throwing slot assigner").toEqual(beforeDoc);

  const second = renderElement("m-stepper", { value: "two" }, children, opts);
  expect(second, "second stepper render matches first byte for byte after a throwing render").toBe(first);

  const switched = parsed(renderElement("m-stepper", { value: "one" }, children, opts));
  const panels = Array.from(shadowTemplate(switched)!.content.querySelectorAll(".mtrl-stepper__panel"));
  expect(panels.map(panel => [panel.getAttribute("data-step"), panel.hasAttribute("hidden")]), "active panel switches cleanly").toEqual([
    ["one", false],
    ["two", true],
  ]);
});

// ---------------------------------------------------------------------------
// Step 3: inline styles (`ServerElement.css`) and `serverStylesheet(spec, sheets)`
// (modeled on material-addons's `src/elements/avatar.ts` depending on `badge`).

const avatarSpec: ElementSpec<ElementComponent> = {
  name: "avatar",
  styles: ["badge", "avatar"],
  hostStyles: ":host{display:inline-flex}",
  attributes: {
    text: { type: "string", config: "text" },
    size: { type: "string", config: "size" },
    shape: { type: "string", config: "shape" },
    badge: { type: "boolean", config: "badge" },
    "badge-label": { type: "string", config: "badgeLabel" },
    "aria-label": { type: "string", config: "ariaLabel" },
  },
  create: (config: Record<string, unknown>) => {
    const text = typeof config.text === "string" ? config.text : "";
    const size = typeof config.size === "string" ? config.size : "medium";
    const shape = typeof config.shape === "string" ? config.shape : "circle";
    const root = document.createElement("span");
    root.className = `mtrl-avatar mtrl-avatar--${size} mtrl-avatar--${shape}`;
    if (typeof config.ariaLabel === "string" && config.ariaLabel) {
      root.setAttribute("role", "img");
      root.setAttribute("aria-label", config.ariaLabel);
    }
    const initials = document.createElement("span");
    initials.className = "mtrl-avatar__initials";
    initials.textContent = text;
    root.append(initials);
    if (config.badge) {
      const badge = document.createElement("span");
      badge.className = "mtrl-badge";
      if (typeof config.badgeLabel === "string") badge.textContent = config.badgeLabel;
      root.append(badge);
    }
    return {
      element: root,
      destroy: () => { root.innerHTML = ""; },
    };
  },
};

const avatarOwnCss =
  ".mtrl-avatar{display:inline-flex;align-items:center;justify-content:center}" +
  ".mtrl-avatar__initials{font-weight:500}" +
  ".mtrl-avatar--unused-variant{color:purple}";

const styleBody = (html: string): string => {
  const match = /<style(?:\s+nonce="[^"]*")?>([^]*)<\/style>/.exec(html);
  expect(match, "expected inline <style> tag").not.toBeNull();
  return match![1]!;
};

test("serverStylesheet matches the library's own inline sheet in rules and order", () => {
  // Proof of cascade order on three built-in elements (with and without bare :host display override).
  for (const spec of [buttonElement.spec, cardElement.spec, badgeElement.spec] as ReadonlyArray<ElementSpec<ElementComponent>>) {
    const helperCss = serverStylesheet(spec);
    const coreUnpruned = styleBody(renderStyles(spec, {}));
    expect(helperCss, `${spec.name}: helper sheet must match core unpruned inline sheet byte for byte`).toBe(coreUnpruned);

    // After pruning against the rendered shadow classes, it matches renderElement()'s emitted <style> byte for byte.
    const rendered = renderElement(`m-${spec.name}`);
    const present = new Set<string>();
    for (const node of Array.from(shadowTemplate(parsed(rendered))!.content.querySelectorAll("*"))) {
      for (const cls of Array.from((node as Element).classList)) present.add(cls);
    }
    expect(pruneStyles(helperCss, present), `${spec.name}: pruned helper sheet must match renderElement() <style>`).toBe(styleBody(rendered));
  }

  // Repeated style names are deduplicated in first-seen cascade order, and unlisted entries in `sheets` are ignored.
  const deduped = serverStylesheet(
    { name: "dup-box", styles: ["ripple", "badge", "badge", "dup-box"], hostStyles: ":host{display:block}" },
    {
      "dup-box": ".mtrl-dup-box{padding:4px}",
      extra: ".mtrl-unlisted-extra{color:red}",
      "compat-3.16": ".mtrl-unregistered-compat{border:0}",
    },
  );
  const rippleCss = styleText("ripple")!;
  const badgeCss = styleText("badge")!;
  expect(deduped.split(rippleCss).length - 1, "ripple appears once").toBe(1);
  expect(deduped.split(badgeCss).length - 1, "badge appears once").toBe(1);
  expect(deduped.indexOf(rippleCss), "ripple before badge").toBeLessThan(deduped.indexOf(badgeCss));
  expect(deduped.indexOf(badgeCss), "badge before own sheet").toBeLessThan(deduped.indexOf(".mtrl-dup-box{padding:4px}"));
  expect(deduped, "unlisted sheet in map is ignored").not.toContain(".mtrl-unlisted-extra");
  expect(deduped, "unregistered compat-3.16 in map has no special meaning and is ignored").not.toContain(".mtrl-unregistered-compat");
});

test("builds Avatar-like sheet with library badge before own CSS and prunes unused rules inline", () => {
  const avatarCss = serverStylesheet(avatarSpec, { avatar: avatarOwnCss });
  const rippleCss = styleText("ripple")!;
  const badgeCss = styleText("badge")!;

  expect(avatarCss.startsWith(hostStyleText(avatarSpec)), "host rules come first").toBe(true);
  expect(avatarCss.indexOf(hostStyleText(avatarSpec)), "host before ripple").toBeLessThan(avatarCss.indexOf(rippleCss));
  expect(avatarCss.indexOf(rippleCss), "ripple before badge").toBeLessThan(avatarCss.indexOf(badgeCss));
  expect(avatarCss.indexOf(badgeCss), "badge before avatar's own CSS").toBeLessThan(avatarCss.indexOf(avatarOwnCss));

  const avatarEntry: ServerElement = { spec: avatarSpec, cssBase: "/addons", css: avatarCss };
  const html = renderElement("m-avatar", { text: "AB", badge: true, "badge-label": "3" }, "", {
    styles: "inline",
    elements: [avatarEntry],
  });
  const sheet = styleBody(html);
  expect(sheet, "host rule survives pruning").toContain(":host{display:inline-flex}");
  expect(sheet, "active avatar rule survives pruning").toContain(".mtrl-avatar{display:inline-flex;align-items:center;justify-content:center}");
  expect(sheet, "active badge rule survives pruning").toContain(".mtrl-badge");
  expect(sheet, "unused avatar rule is pruned").not.toContain(".mtrl-avatar--unused-variant");
});

test("link and inline mode draw the same markup when an entry supplies both cssBase and css", () => {
  const avatarCss = serverStylesheet(avatarSpec, { avatar: avatarOwnCss });
  const avatarEntry: ServerElement = { spec: avatarSpec, cssBase: "/addons", css: avatarCss };
  const attrs = { text: "AL", badge: true, "badge-label": "2", "aria-label": "Ada Lovelace" };

  const linked = renderElement("m-avatar", attrs, "", { styles: "link", cssBase: "/css", elements: [avatarEntry] });
  const inlined = renderElement("m-avatar", attrs, "", { styles: "inline", elements: [avatarEntry] });
  const defaulted = renderElement("m-avatar", attrs, "", { elements: [avatarEntry] });

  expect(defaulted, "default mode matches explicit styles: inline").toBe(inlined);
  expect(linked, "link mode emits linked stylesheet").toContain('<link rel="stylesheet" href="/addons/avatar.css">');
  expect(linked, "link mode emits no <style>").not.toContain("<style");
  expect(inlined, "inline mode emits <style>").toContain("<style>");
  expect(inlined, "inline mode emits no <link>").not.toContain("<link");

  const stripStyle = (markup: string): string =>
    markup.replace(/<link rel="stylesheet"[^>]*>/, "").replace(/<style[^>]*>[^]*<\/style>/, "");
  expect(stripStyle(linked), "markup outside styles is byte-for-byte identical between link and inline").toBe(stripStyle(inlined));
});

test("refuses missing CSS, missing dependencies, unsafe </style text and conflicting inline CSS before mounting", () => {
  // Helper rejects missing own sheet and missing dependency naming both element and sheet.
  expect(
    () => serverStylesheet(avatarSpec, {}),
    "missing own sheet must name element and sheet",
  ).toThrow(/avatar.*avatar/);
  expect(
    () => serverStylesheet({ name: "avatar", styles: ["no-such-dep", "avatar"] }, { avatar: avatarOwnCss }),
    "missing dependency must name element and missing dep",
  ).toThrow(/avatar.*no-such-dep/);

  // Track mounts so every refused inline input is proved to reject before mounting.
  let avatarMounts = 0;
  const trackedAvatar: ElementSpec<ElementComponent> = {
    ...avatarSpec,
    name: "tracked-avatar",
    create: (config) => {
      avatarMounts++;
      return avatarSpec.create(config);
    },
  };
  const validCss = serverStylesheet(
    { name: "tracked-avatar", styles: ["badge", "avatar"], hostStyles: avatarSpec.hostStyles },
    { avatar: avatarOwnCss },
  );

  // Missing css in inline mode names tag and file.
  expect(
    () => renderElement("m-tracked-avatar", {}, "", { elements: [{ spec: trackedAvatar, cssBase: "/addons" }] }),
    "missing css in inline mode names element and file",
  ).toThrow(/m-tracked-avatar.*tracked-avatar\.css/);

  // Empty css names tag and file before mounting.
  expect(
    () => renderElement("m-tracked-avatar", {}, "", { elements: [{ spec: trackedAvatar, css: "" }] }),
    "empty css names element and file",
  ).toThrow(/m-tracked-avatar.*tracked-avatar\.css/);

  // Raw-text hazards in css are refused before mounting.
  for (const unsafe of [".x{color:red}</style><script>x</script>", ".x{color:red}</STYLE>", ".x{color:red}\0"]) {
    expect(
      () => renderElement("m-tracked-avatar", {}, "", { elements: [{ spec: trackedAvatar, css: unsafe }] }),
      `unsafe css ${JSON.stringify(unsafe)} must throw`,
    ).toThrow(/Unsafe raw text in <style>/);
  }

  // Conflicting css for the same spec is refused naming the tag.
  expect(
    () => renderElement("m-tracked-avatar", {}, "", {
      elements: [
        { spec: trackedAvatar, css: validCss },
        { spec: trackedAvatar, css: `${validCss}\n.extra{color:blue}` },
      ],
    }),
    "conflicting css for same spec must throw naming tag",
  ).toThrow(/m-tracked-avatar/);

  expect(avatarMounts, "none of the refused inline cases may mount the element").toBe(0);

  // Identical spec + cssBase + css twice is harmless.
  const entry: ServerElement = { spec: trackedAvatar, cssBase: "/addons", css: validCss };
  expect(renderElement("m-tracked-avatar", { text: "OK" }, "", { elements: [entry, entry] })).toContain("OK");
  expect(avatarMounts).toBe(1);

  // Browser stub throws clearly.
  expect(() => browserServerStylesheet(), "browser stub must throw").toThrow("material/ssr is server-only");
});

test("supports nonce, custom prefix, thirty avatars on one page and leaves default output unchanged", () => {
  const baselineInline = renderElement("m-button", { variant: "filled" }, "Save");
  const avatarCss = serverStylesheet(avatarSpec, { avatar: avatarOwnCss });
  const avatarEntry: ServerElement = { spec: avatarSpec, cssBase: "/addons", css: avatarCss };

  // Nonce on inline foreign <style>.
  const nonced = renderElement("m-avatar", { text: "AB" }, "", { nonce: "inline-csp-7", elements: [avatarEntry] });
  const noncedStyle = shadowTemplate(parsed(nonced))!.content.querySelector("style")!;
  expect(noncedStyle.getAttribute("nonce"), "inline foreign <style> carries nonce").toBe("inline-csp-7");

  // Custom prefix in inline mode.
  const prefixed = parsed(renderElement("ui-avatar", { text: "UI", badge: true }, "", { prefix: "ui", elements: [avatarEntry] }));
  expect(prefixed.localName).toBe("ui-avatar");
  expect(prefixed.hasAttribute(RENDERED_HOST_ATTRIBUTE)).toBe(true);
  expect(shadowTemplate(prefixed)!.content.querySelector("style")?.textContent).toContain(".mtrl-badge");

  // Thirty avatars on one page in both inline and link mode.
  const thirtyChildren = Array.from({ length: 30 }, (_, i) =>
    `<m-avatar text="U${i + 1}" badge badge-label="${i + 1}"></m-avatar>`,
  ).join("");
  const thirtyInline = renderElement("m-card", {}, thirtyChildren, { elements: [avatarEntry] });
  expect(thirtyInline.match(/shadowrootmode="open"/g), "card + 30 inline avatars").toHaveLength(31);
  expect(thirtyInline.match(/<style>/g), "each inline root carries its own <style>").toHaveLength(31);
  expect(thirtyInline).toContain("U1");
  expect(thirtyInline).toContain("U30");

  const thirtyLinked = renderElement("m-card", {}, thirtyChildren, { styles: "link", cssBase: "/css", elements: [avatarEntry] });
  expect(thirtyLinked.match(/shadowrootmode="open"/g), "card + 30 linked avatars").toHaveLength(31);
  expect(thirtyLinked.match(/href="\/addons\/avatar\.css"/g), "30 linked avatars each link avatar.css").toHaveLength(30);
  expect(thirtyLinked).not.toContain("<style");

  // App without `elements` stays byte-for-byte identical.
  expect(renderElement("m-button", { variant: "filled" }, "Save")).toBe(baselineInline);
});

// Keep this test last in this isolated realm: registering `compat-3.16` persists in the module's style map.
test("serverStylesheet appends registered compat-3.16 layer last, matching core inline mode", () => {
  registerStyles({ "compat-3.16": ".mtrl-compat-316-marker{border-width:1px}" });
  const buttonHelper = serverStylesheet(buttonElement.spec);
  const buttonCore = styleBody(renderStyles(buttonElement.spec, {}));
  expect(buttonHelper, "with compat-3.16 registered, helper still matches core byte for byte").toBe(buttonCore);
  expect(buttonHelper.endsWith(".mtrl-compat-316-marker{border-width:1px}"), "compat-3.16 sits last for core").toBe(true);

  const avatarWithCompat = serverStylesheet(avatarSpec, { avatar: avatarOwnCss });
  expect(avatarWithCompat.endsWith(".mtrl-compat-316-marker{border-width:1px}"), "compat-3.16 sits last for foreign element").toBe(true);
});
