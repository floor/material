// src/ssr/render-element.ts
import { DOMParser } from "linkedom";
import { elements } from "../elements";
import { segmentedButtonElement } from "../components/segmented-button/element";
import { renderFabMenu } from "./fab-menu";
import { stampDeclaredFocus } from "../elements/keep-declarations";
import { createElementClass, type ElementSpec, type ElementComponent } from "../elements/define";
import { isFallbackStyle, RENDERED_HOST_ATTRIBUTE } from "../elements/styles";
import { DEFAULT_CLASS_PREFIX, PREFIX } from "../core/config";
import { getComponentDefaults } from "../core/config/global";
import { setHTML } from "../core/dom/html";
import { renderOpenMenu } from "./menu";
import { withServerScope } from "./server-dom";
import { attributesText, escapeAttribute, serializeNode } from "./serialize";
import { renderedClasses } from "./prune-styles";
import { renderStyles } from "./styles";
import { openingPreview, serverCarouselSize } from "../components/carousel/engine/preview";
import { circularFirstFrame, linearFirstFrame } from "../components/progress/features/first-frame";
import { loadingFirstFrame } from "../components/loading-indicator/features/first-frame";

/** true emits an empty attribute; false, null and undefined omit it. Numbers must be finite. */
export type RenderAttributes = Readonly<Record<string, string | number | boolean | null | undefined>>;
/**
 * Tag prefix defaults to "m".
 *
 * `styles: "inline"` (the default) writes each root's CSS as a `<style>`,
 * without the rules its rendered markup can never match: styled at first paint
 * in every engine, at two costs. Every root repeats its sheets, and gzip only
 * reaches back its 32 KB window: 30 select roots of 16.4 KB each measure 7.1 KB
 * gzip against 2.6 KB brotli, and roots of different types push each other out
 * of the window. So serve brotli, or use link mode for pages that mix many
 * large roots (text fields, dialogs) in turn. And the HTML is about 0.25 MB
 * uncompressed for the checked 44-root page.
 *
 * `styles: "link"` writes `<link>` tags to the stylesheets under `cssBase`
 * (`dist/elements/css`). WebKit paints the roots unstyled until they arrive
 * (about 470 ms with each sheet 300 ms away; a preload does not help);
 * Chromium and Firefox wait for them. Measured on Playwright's engines.
 * The linked stylesheets use the default `mtrl-` prefix; `styles: "link"`
 * throws when `PREFIX` is set to another prefix. Use `styles: "inline"` with
 * `setPrefix("m")`.
 */
export type RenderOptions = {
  prefix?: string;
  /**
   * Optional CSP nonce applied to every emitted `<style>` element (and to
   * `<link rel="stylesheet">` elements when `styles: "link"` is used).
   * Must be a non-empty string without control characters.
   */
  nonce?: string;
} & (
  | { styles?: "inline" }
  | { styles: "link"; cssBase: string }
);
let renderingDocument: Document | undefined;

const specs = new Map<string, ElementSpec<ElementComponent>>(
  Object.values(elements).map(({ spec }) => [spec.name, spec as unknown as ElementSpec<ElementComponent>]),
);
const globals = new Set(("id class style title slot part exportparts role tabindex hidden inert lang dir draggable " +
  "accesskey contenteditable spellcheck translate autocapitalize autofocus name form").split(" "));

const validateAttributes = (attributes: RenderAttributes, spec: ElementSpec<ElementComponent>, skipUnknown = false): Map<string, string> => {
  if (!attributes || typeof attributes !== "object" || Array.isArray(attributes)) throw new TypeError("Attributes must be a record");
  const result = new Map<string, string>();
  const seen = new Set<string>();
  for (const key of Reflect.ownKeys(attributes)) {
    if (typeof key !== "string") throw new TypeError("Attribute names must be strings");
    const name = key.toLowerCase();
    const allowed = /^[a-z][a-z0-9_.:-]*$/.test(name) && !/^on/.test(name) && name !== "srcdoc" &&
      (globals.has(name) || /^(data|aria)-[a-z0-9_.:-]+$/.test(name) ||
        Object.prototype.hasOwnProperty.call(spec.attributes ?? {}, name) || spec.slot?.attribute === name);
    // A bridge host is the framework's element, which already emits every
    // attribute. Names this factory does not read stay off this detached copy
    // so they cannot be serialized into the shadow markup. Duplicates of a
    // name the factory does read, and bad values of those names, still throw.
    // renderElement (skipUnknown false) rejects the unknown name itself.
    if (seen.has(name) || !allowed) {
      if (skipUnknown && !seen.has(name)) continue;
      throw new TypeError(`Invalid host attribute: ${key}`);
    }
    seen.add(name);
    const value = attributes[key];
    if (value === null || value === undefined) continue;
    if (value === false && spec.attributes?.[name]?.type !== "boolean-value") continue;
    if (!["string", "number", "boolean"].includes(typeof value) || (typeof value === "number" && !Number.isFinite(value))) {
      throw new TypeError(`Invalid value for attribute: ${key}`);
    }
    const text = value === true ? "" : String(value);
    if (text.includes("\0")) throw new TypeError(`NUL in attribute: ${key}`);
    result.set(name, text);
  }
  return result;
};

const validateOptions = (options: RenderOptions): string => {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new TypeError("Invalid render options");
  const prefix = options.prefix ?? "m";
  if (typeof prefix !== "string" || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(prefix)) throw new TypeError("Invalid tag prefix");
  for (const key of Reflect.ownKeys(options)) {
    if (!["prefix", "styles", "cssBase", "nonce"].includes(String(key))) throw new TypeError(`Invalid render option: ${String(key)}`);
  }
  if (options.nonce !== undefined) {
    // eslint-disable-next-line no-control-regex
    if (typeof options.nonce !== "string" || !options.nonce || /[\u0000-\u001f\u007f]/.test(options.nonce)) {
      throw new TypeError("nonce must be a non-empty string without control characters");
    }
  }
  if (options.styles !== undefined && options.styles !== "inline" && options.styles !== "link") throw new TypeError("Invalid styles mode");
  if (options.styles === "link" && PREFIX !== DEFAULT_CLASS_PREFIX) {
    throw new TypeError(`styles: "link" serves the default ${DEFAULT_CLASS_PREFIX}- stylesheets; use styles: "inline" with the "${PREFIX}" prefix`);
  }
  if (options.styles === "link") {
    const base = options.cssBase;
    // eslint-disable-next-line no-control-regex
    if (typeof base !== "string" || !base || /[\s\u0000-\u001f\u007f\\<>"'?#]/.test(base) || base.startsWith("//") ||
        (/^[^/]*:/.test(base) && !/^https?:\/\/[^/]+/i.test(base))) throw new TypeError("cssBase must be a relative or HTTP(S) URL base");
    if (/^https?:/i.test(base)) {
      const url = new URL(base);
      if (url.username || url.password) throw new TypeError("cssBase must not contain credentials");
    }
  } else if ("cssBase" in options) throw new TypeError("cssBase requires styles: link");
  return prefix;
};

/**
 * Render a registered tag to declarative shadow DOM, synchronously and detached.
 * Children are HTML processed by setHTML/configureHTML. The default policy is
 * identity: this function is NOT a sanitizer. Configure a synchronous sanitizer
 * for untrusted children or HTML-valued attributes. Which attributes take markup
 * is listed in the README under Markup and sanitizing.
 *
 * Each call owns a temporary DOM realm (zero layout, 1024×768 viewport).
 * The published material/ssr entry registers element CSS automatically.
 * Hooks must be synchronous and must not reenter the renderer. Base/theme CSS belongs
 * in the page head. Every shadow root receives its own styles.
 * Specs may opt out with `ssr: false` or a synchronous `(host) => boolean`.
 * An opted-out element emits its authored host and light DOM without a
 * declarative root or shadow styles. Eligible light-DOM descendants still
 * render their own roots. Load material/elements/preupgrade.css in the page to
 * preserve an opted-out host's box until normal browser upgrade. A host this
 * function renders with a shadow root carries `data-mtrl-ssr`. The pre-upgrade
 * sheet's last rule rolls that layer back for the attribute, on the host, its
 * `::before` and `::after`, and its direct children that are not themselves
 * elements waiting to upgrade, so the stylesheet does not style a host the
 * server already rendered or those children.
 * An opted-out host does not carry it, and the link still reserves its box.
 *
 * `<m-scaffold>` renders through the writer `material/components/scaffold/server`
 * registers when it is imported, with the same root as its `renderScaffold`.
 * Menu and split-button opt out when
 * they declare nested submenus. Nested submenus start closed. Async button `showProgress` or card `buttons`
 * global defaults conservatively opt out every element in the call, since
 * those factories can also be created inside other components.
 * Invalid attributes/options, an existing declarative root, ambiguous HTML,
 * excessive nesting, missing CSS, reentrant rendering and failing synchronous
 * hooks still throw: returning markup for those inputs would be incorrect.
 */
export function renderElement(
  tag: string,
  attributes: RenderAttributes = {},
  children = "",
  options: RenderOptions = {},
): string {
  return render(tag, attributes, children, options).html;
}

/** Internal adapter entry: returns just the root shadow, before serializing light DOM. */
function renderShadow(tag: string, markup: string, prefix: string, renderedChildren = false): string {
  const host = new DOMParser().parseFromString(markup, "text/html").querySelector(tag) as unknown as Element;
  // Solid and Vue reuse the page's rendered children, including nested
  // adapters' templates. Remove those only from this detached copy before the
  // regular renderer audits it. Public renderElement still rejects authored roots.
  if (renderedChildren) {
    for (const template of Array.from(host.querySelectorAll("template[shadowrootmode]"))) template.remove();
  }
  const attributes = Object.fromEntries(Array.from(host.attributes, a => [a.name, a.value]));
  return render(tag, attributes, host.innerHTML, { prefix }, true).shadow;
}

/**
 * The scaffold's writer, registered by `material/components/scaffold/server`.
 * The scaffold is an opt-in entry, outside `material/elements`: this module
 * never imports it, so the SSR entry does not carry the scaffold's code.
 */
/**
 * The scaffold host's attributes, validated by the writer itself (it refuses
 * what `renderScaffold` refuses), then written as `renderScaffold` writes
 * them: `true` empty, `false`, `null` and `undefined` omitted.
 */
const scaffoldAttributes = (attributes: RenderAttributes, writer: ScaffoldWriter): Map<string, string> => {
  writer.root(attributes as Readonly<Record<string, string | number | boolean | null | undefined>>);
  const values = new Map<string, string>();
  for (const key of Object.keys(attributes)) {
    const value = (attributes as Record<string, unknown>)[key];
    if (value === false || value === null || value === undefined) continue;
    values.set(key.toLowerCase(), value === true ? "" : String(value));
  }
  return values;
};

interface ScaffoldWriter {
  readonly root: (
    attributes: Readonly<Record<string, string | number | boolean | null | undefined>>,
  ) => string;
  readonly pageStyle: (prefix: string, paneBars?: string) => string;
}
const scaffoldWriter = (): ScaffoldWriter | undefined => {
  const writer = (globalThis as unknown as Record<symbol, Partial<ScaffoldWriter> | undefined>)[Symbol.for("mtrl.scaffold.ssr")];
  return typeof writer?.root === "function" && typeof writer.pageStyle === "function" ? writer as ScaffoldWriter : undefined;
};

function render(tag: string, attributes: RenderAttributes, children: string, options: RenderOptions, shadowOnly = false): { html: string; shadow: string } {
  const prefix = validateOptions(options);
  const scaffold = scaffoldWriter();
  const scaffoldTag = `${prefix}-scaffold`;
  // Global defaults also reach factories created inside another component.
  // These paths start native promises/imports, outside the inert scheduler.
  const defaultsFor = getComponentDefaults as (name: string) => {
    showProgress?: boolean; buttons?: readonly unknown[];
  } | undefined;
  const asyncDefaults = !!(defaultsFor("button")?.showProgress || defaultsFor("card")?.buttons?.length);
  const resolve = (name: string): ElementSpec<ElementComponent> | undefined => {
    if (!name.startsWith(`${prefix}-`)) return undefined;
    const component = name.slice(prefix.length + 1);
    // Segmented-button adapters use their own server entry, so the shadow-only
    // path still refuses that tag until its entry answers.
    return !shadowOnly && component === segmentedButtonElement.spec.name
      ? segmentedButtonElement.spec as unknown as ElementSpec<ElementComponent>
      : specs.get(component);
  };
  const spec = typeof tag === "string" ? resolve(tag) : undefined;
  // The scaffold renders through its own writer, once its server entry is loaded.
  const scaffoldHost = !spec && !shadowOnly && tag === scaffoldTag && scaffold !== undefined;
  if (!spec && !scaffoldHost) {
    const hint = tag === scaffoldTag ? " (import material/components/scaffold/server)" : "";
    throw new TypeError(`Unknown renderable tag: ${String(tag)}${hint}`);
  }
  const attrs = spec ? validateAttributes(attributes, spec, shadowOnly) : scaffoldAttributes(attributes, scaffold!);
  if (typeof children !== "string") throw new TypeError("Children must be an HTML string");
  try {
    return withServerScope(scope => {
      const define = (entry: ElementSpec<ElementComponent>): void => {
        const name = `${prefix}-${entry.name}`;
        if (!customElements.get(name)) customElements.define(name, createElementClass(entry));
      };
      if (spec) define(spec);
      const host = scope.document.createElement(tag);
      for (const [name, value] of attrs) host.setAttribute(name, value);
      setHTML(host, children);
      // linkedom parses textarea as raw text and keeps HTML's ignored first
      // newline. Repair only authored nodes, after the HTML policy has run.
      const normalize = (node: Element): void => {
        if (node.localName === "textarea") {
          const raw = (node.textContent ?? "").replace(/</g, "&lt;");
          const decoded = new DOMParser().parseFromString(`<span>${raw}</span>`, "text/html").firstElementChild!.textContent ?? "";
          node.textContent = decoded;
        }
        if (["textarea", "pre", "listing"].includes(node.localName) && node.firstChild?.nodeType === 3) {
          node.firstChild.textContent = (node.firstChild.textContent ?? "").replace(/^\n/, "");
        }
        const container = node.localName === "template" ? (node as HTMLTemplateElement).content : node;
        for (const child of Array.from(container.children)) normalize(child);
      };
      normalize(host);
      // Audit the entire authored tree before the first factory runs. Templates
      // are inert; their declarations are never mounted or interpreted here.
      const audit = (element: Element, depth: number): void => {
        if (element.localName === "template") return;
        const entry = resolve(element.localName);
        if (entry) {
          if (depth >= 64) throw new RangeError("SSR element nesting exceeds 64 levels");
          const raw = Object.fromEntries(Array.from(element.attributes, a => [a.name, a.value]));
          const kept = validateAttributes(raw, entry, shadowOnly);
          if (shadowOnly) {
            for (const attr of Array.from(element.attributes)) {
              if (!kept.has(attr.name.toLowerCase())) element.removeAttribute(attr.name);
            }
          }
          if (Array.from(element.children).some(child => child.localName === "template" && child.hasAttribute("shadowrootmode"))) {
            throw new TypeError("SSR host already declares a shadow root");
          }
          define(entry);
          // Parsed, detached and factory-generated hosts may predate their
          // definition. Upgrade only the audited node; templates stay inert.
          customElements.upgrade(element);
          depth++;
        }
        for (const child of Array.from(element.children)) audit(child, depth);
      };
      audit(host, 0);
      let rootShadow = "";
      // Server DOM has no slot assignment, so a toolbar's setup cannot reach
      // its slotted overflow menu the way the browser's anchorMenus() does.
      // Pass the toolbar's overflow button through to the cloned light child
      // so the menu anchors to it on the server just as it does on upgrade.
      const anchors = new WeakMap<Node, HTMLElement>();
      const expand = (element: HTMLElement, depth: number): string | undefined => {
        if (scaffold && element.localName === scaffoldTag) {
          // The writer's root and page rule, as renderScaffold writes them;
          // the light children go through this renderer like any other host's.
          if (depth >= 64) throw new RangeError("SSR element nesting exceeds 64 levels");
          if (Array.from(element.children).some(child => child.localName === "template" && child.hasAttribute("shadowrootmode"))) {
            throw new TypeError("SSR host already declares a shadow root");
          }
          // The outer host keeps the order it was given, as renderScaffold writes it.
          const authored = scaffoldHost && depth === 0
            ? Array.from(attrs)
            : Array.from(element.attributes, a => [a.name, a.value] as const);
          const content = Array.from(element.childNodes, node => serializeNode(node, expand, depth + 1)).join("");
          const attributes = Object.fromEntries(authored);
          const nonceAttr = options.nonce ? ` nonce="${escapeAttribute(options.nonce)}"` : "";
          const stampNonce = (markup: string) => nonceAttr ? markup.replace(/<style(?=[\s>])/g, `<style${nonceAttr}`) : markup;
          const root = stampNonce(scaffold.root(attributes));
          return `<${element.localName}${attributesText(authored)}><template shadowrootmode="open">${root}</template>` +
            `${stampNonce(scaffold.pageStyle(prefix, attributes["pane-bars"]))}${content}</${element.localName}>`;
        }
        const entry = resolve(element.localName);
        if (!entry) return undefined;
        audit(element, depth);
        const authored = Array.from(element.attributes, a => [a.name, a.value] as const);
        const light = Array.from(element.childNodes, node => node.cloneNode(true));
        const ssr = !asyncDefaults && (typeof entry.ssr === "function" ? entry.ssr(element) : entry.ssr !== false);
        // The sheet matches the attribute, not the shadow. An opted-out host
        // keeps the reserved box; a rendered one must not be painted over.
        // A spec's marker is serialized beside it: the connected host carries
        // it (define.ts), and the declarative markup must carry it too, or a
        // prefix-independent selector would first match only after upgrade.
        const hostAttributes = ssr
          ? [
              ...authored.filter(([name]) => name !== RENDERED_HOST_ATTRIBUTE && name !== entry.marker),
              ...(entry.marker ? ([[entry.marker, ""]] as const) : []),
              [RENDERED_HOST_ATTRIBUTE, ""] as const,
            ]
          : authored;
        if (!ssr) {
          const content = light.map(node => serializeNode(node, expand, depth + 1)).join("");
          return `<${element.localName}${attributesText(hostAttributes)}>${content}</${element.localName}>`;
        }
        renderingDocument = scope.document;
        try {
          scope.mount(element);
          const anchor = anchors.get(element);
          if (anchor && "anchor" in element) (element as HTMLElement & { anchor?: unknown }).anchor = anchor;
        }
        finally { renderingDocument = undefined; }
        const overflowButton = entry.name === "toolbar"
          ? (element as HTMLElement & { component?: { overflowButton?: HTMLElement | null } }).component?.overflowButton ?? null
          : null;
        if (overflowButton) {
          for (const node of light) {
            if (node.nodeType === 1 && (node as Element).getAttribute("slot") === "overflow") {
              anchors.set(node, overflowButton);
            }
          }
        }
        if (entry.name === "text-field-group") {
          // Propagate connected-corner custom properties and rows slot names set
          // by setup() onto the cloned light-DOM children so SSR markup matches
          // upgraded DOM (#2064).
          const lightElements = light.filter((node): node is Element => node.nodeType === 1);
          const mountedElements = Array.from(element.children);
          for (let i = 0; i < lightElements.length && i < mountedElements.length; i++) {
            const style = mountedElements[i]!.getAttribute("style");
            if (style) lightElements[i]!.setAttribute("style", style);
            const slot = mountedElements[i]!.getAttribute("slot");
            if (slot) lightElements[i]!.setAttribute("slot", slot);
          }
        }
        stampDeclaredFocus(element, entry.name);
        const anchorStyle = entry.name === "menu" ? renderOpenMenu(element, options.nonce) : "";
        if (options.nonce) {
          for (const styleEl of Array.from(element.shadowRoot!.querySelectorAll("style"))) {
            if (!isFallbackStyle(styleEl)) styleEl.setAttribute("nonce", options.nonce);
          }
        }
        const shadow = Array.from(element.shadowRoot!.childNodes)
          .filter(node => !isFallbackStyle(node))
          .map(node => serializeNode(node, expand, depth + 1)).join("");
        // The mounted markup decides which rules the inline sheet can drop.
        const styles = renderStyles(entry, options,
          options.styles === "link" ? undefined : renderedClasses(element.shadowRoot!));
        if (depth === 0) rootShadow = styles + shadow;
        const content = shadowOnly && depth === 0 ? "" : light.map(node => serializeNode(node, expand, depth + 1)).join("");
        return `<${element.localName}${attributesText(hostAttributes)}><template shadowrootmode="open" shadowrootdelegatesfocus="">` +
          `${styles}${shadow}</template>${anchorStyle}${content}</${element.localName}>`;
      };
      const html = expand(host, 0)!;
      return { html, shadow: rootShadow };
    });
  } catch (cause) {
    const Failure = cause instanceof RangeError ? RangeError : cause instanceof TypeError ? TypeError : Error;
    const error = new Failure(`SSR <${tag}>: ${cause instanceof Error ? cause.message : String(cause)}`);
    Object.defineProperty(error, "cause", { value: cause, configurable: true });
    throw error;
  }
}

// Internal cross-bundle bridge, installed only when the server entry is loaded.
// The canvas components, FAB menu and carousel ask it for their server-only
// builders, so that code is not part of a browser bundle.
Object.assign(globalThis, {
  [Symbol.for("mtrl.ssr")]: {
    shadow: renderShadow,
    firstFrame: { linear: linearFirstFrame, circular: circularFirstFrame, loading: loadingFirstFrame },
    fabMenu: (host: HTMLElement, config: Parameters<typeof renderFabMenu>[1]) =>
      host.ownerDocument === renderingDocument ? renderFabMenu(host, config) : undefined,
    carousel: { preview: openingPreview, size: serverCarouselSize },
  },
});
