// src/ssr/host.ts
/**
 * Lightweight server-shadow helper for wrappers of foreign elements.
 * Looks up the framework renderer installed by `material/ssr/*` at call time;
 * in the browser or when no renderer is installed, returns the host attributes
 * and children unchanged with `rendered: false`.
 *
 * @module ssr/host
 */
import type { RenderOptions, ServerElement } from "./index";

const BRIDGE_KEY = Symbol.for("mtrl.ssr");
const RENDERED_HOST_ATTRIBUTE = "data-mtrl-ssr";
const DEFAULT_PREFIX = "m";
const EMPTY_SLOTS: ReadonlyArray<readonly [string, never]> = [];

interface SvelteBridgeResult {
  readonly shadow?: string;
  readonly rendered: boolean;
}

interface SolidBridgeResult {
  readonly children: unknown;
  readonly rendered: boolean;
}

interface VueBridgeResult {
  readonly html?: string;
  readonly pending?: Promise<string>;
  readonly rendered: boolean;
}

interface HostBridge {
  react?: (
    tag: string,
    props: Readonly<Record<string, unknown>>,
    children: unknown,
    optionsOrPrefix: RenderOptions | string,
    maybePrefix?: string,
  ) => string | undefined;
  svelteHost?: (
    tag: string,
    attributes: Readonly<Record<string, unknown>>,
    children: unknown,
    slots: ReadonlyArray<readonly [string, unknown]>,
    optionsOrPrefix: RenderOptions | string,
    maybePrefix?: string,
  ) => SvelteBridgeResult;
  solidHost?: (
    tag: string,
    props: Readonly<Record<string, unknown>>,
    children: unknown,
    optionsOrPrefix: RenderOptions | string,
    maybePrefix?: string,
  ) => SolidBridgeResult;
  vueHost?: (
    tag: string,
    props: Readonly<Record<string, unknown>>,
    children: unknown,
    marker: string | undefined,
    optionsOrPrefix: RenderOptions | string,
    maybePrefix?: string,
  ) => VueBridgeResult;
}

const hostTag = (element: ServerElement, prefix?: string): { prefix: string; tag: string } => {
  const resolved = prefix ?? DEFAULT_PREFIX;
  return { prefix: resolved, tag: `${resolved}-${element.spec.name}` };
};

const hostElements = (element: ServerElement, dependencies?: readonly ServerElement[]): readonly ServerElement[] =>
  dependencies?.length ? [element, ...dependencies] : [element];

const markAttributes = (
  attributes: Readonly<Record<string, unknown>>,
  marker?: string,
): Record<string, unknown> => ({
  ...attributes,
  ...(marker ? { [marker]: "" } : {}),
  [RENDERED_HOST_ATTRIBUTE]: "",
});

const readBridge = (): HostBridge | undefined =>
  (globalThis as unknown as Record<symbol, HostBridge | undefined>)[BRIDGE_KEY];

/** One host's server-rendering input from a framework wrapper. */
export interface ServerHostInput<Children = unknown> {
  /** The host element's server definition (its `.spec` and finished stylesheet). */
  readonly element: ServerElement;
  /** Additional foreign definitions the host's factory may create inside its shadow root. */
  readonly dependencies?: readonly ServerElement[];
  /** Mapped host attributes to serialize on the host element. */
  readonly attributes: Readonly<Record<string, unknown>>;
  /** Framework children passed to the host element. */
  readonly children?: Children;
  /** Tag prefix without the dash (defaults to `"m"`). */
  readonly prefix?: string;
}

/** What `renderReactHost` returns for one foreign host element. */
export interface ReactHostResult<Children = unknown> {
  /** Prefixed custom element tag (`<prefix>-<spec.name>`). */
  readonly tag: string;
  /** Host attributes, carrying `data-mtrl-ssr` (and `spec.marker`) only when `rendered` is `true`. */
  readonly attributes: Readonly<Record<string, unknown>>;
  /** The original framework children, unchanged. */
  readonly children: Children;
  /** Inner HTML for the declarative shadow `<template>`, present only when `rendered` is `true`. */
  readonly shadow?: string;
  /** Explicit flag: `true` only when a declarative shadow root was emitted. */
  readonly rendered: boolean;
}

/** One host's server-rendering input from a Svelte wrapper. */
export interface SvelteHostInput<Children = unknown, Slot = Children> {
  /** The host element's server definition (its `.spec` and finished stylesheet). */
  readonly element: ServerElement;
  /** Additional foreign definitions the host's factory may create inside its shadow root. */
  readonly dependencies?: readonly ServerElement[];
  /** Mapped host attributes to serialize on the host element. */
  readonly attributes: Readonly<Record<string, unknown>>;
  /** Default Svelte snippet passed to the host element. */
  readonly children?: Children;
  /** Named Svelte slot snippets paired with their target `slot` attribute name. */
  readonly slots?: ReadonlyArray<readonly [slot: string, snippet: Slot]>;
  /** Tag prefix without the dash (defaults to `"m"`). */
  readonly prefix?: string;
}

/** What `renderSvelteHost` returns for one foreign host element. */
export interface SvelteHostResult<Children = unknown, Slot = Children> {
  /** Prefixed custom element tag (`<prefix>-<spec.name>`). */
  readonly tag: string;
  /** Host attributes, carrying `data-mtrl-ssr` (and `spec.marker`) only when `rendered` is `true`. */
  readonly attributes: Readonly<Record<string, unknown>>;
  /** The original default snippet, unchanged. */
  readonly children: Children;
  /** The original named slot snippets, unchanged. */
  readonly slots: ReadonlyArray<readonly [slot: string, snippet: Slot]>;
  /** Declarative shadow `<template>` markup for `{@html shadow}`, present only when `rendered` is `true`. */
  readonly shadow?: string;
  /** Explicit flag: `true` only when a declarative shadow root was emitted. */
  readonly rendered: boolean;
}

/** What `renderSolidHost` returns for one foreign host element. */
export interface SolidHostResult<Children = unknown> {
  /** Prefixed custom element tag (`<prefix>-<spec.name>`). */
  readonly tag: string;
  /** Host attributes, carrying `data-mtrl-ssr` (and `spec.marker`) only when `rendered` is `true`. */
  readonly attributes: Readonly<Record<string, unknown>>;
  /** Replaced Solid children carrying the shadow template plus resolved light markup, or the original children unchanged. */
  readonly children: Children;
  /** Explicit flag: `true` only when a declarative shadow root was emitted. */
  readonly rendered: boolean;
}

/** What `renderVueHost` returns for one foreign host element. */
export interface VueHostResult<Children = unknown> {
  /** Prefixed custom element tag (`<prefix>-<spec.name>`). */
  readonly tag: string;
  /** Host attributes, carrying `data-mtrl-ssr` (and `spec.marker`) only when `rendered` is `true`. */
  readonly attributes: Readonly<Record<string, unknown>>;
  /** The original slot nodes, unchanged. */
  readonly children: Children;
  /** Synchronous inner HTML (shadow template plus resolved light markup) when slot nodes resolved synchronously. */
  readonly html?: string;
  /**
   * When an async child defers rendering, return a static vnode with this whole-host HTML promise as its children.
   * Read the setup context's attribute values during render so Vue knows the wrapper handles fallthrough attributes.
   */
  readonly pending?: Promise<string>;
  /** Explicit flag: `true` only when a synchronous declarative shadow root was emitted. */
  readonly rendered: boolean;
}

/**
 * Renders the declarative shadow root for a foreign React wrapper when
 * `material/ssr/react` is loaded, passing the wrapper's definition as that
 * call's `elements`. Returns `rendered: false` with the original attributes
 * and children unchanged in the browser or when no renderer is installed.
 */
export function renderReactHost<Children = unknown>(
  input: ServerHostInput<Children>,
): ReactHostResult<Children> {
  const { prefix, tag } = hostTag(input.element, input.prefix);
  const unchanged: ReactHostResult<Children> = {
    tag,
    attributes: input.attributes,
    children: input.children as Children,
    rendered: false,
  };
  if (input.element.spec.ssr === false) return unchanged;
  const render = readBridge()?.react;
  if (typeof render !== "function") return unchanged;
  const shadow = render(tag, input.attributes, input.children, { elements: hostElements(input.element, input.dependencies) }, prefix);
  if (shadow === undefined) return unchanged;
  return {
    tag,
    attributes: markAttributes(input.attributes, input.element.spec.marker),
    children: input.children as Children,
    shadow,
    rendered: true,
  };
}

/**
 * Renders the declarative shadow root for a foreign Svelte wrapper when
 * `material/ssr/svelte` is loaded, passing the wrapper's definition as that
 * call's `elements`. Returns `rendered: false` with the original attributes,
 * children and named slots unchanged in the browser or when no renderer is installed.
 */
export function renderSvelteHost<Children = unknown, Slot = Children>(
  input: SvelteHostInput<Children, Slot>,
): SvelteHostResult<Children, Slot> {
  const { prefix, tag } = hostTag(input.element, input.prefix);
  const slots = input.slots ?? EMPTY_SLOTS;
  const unchanged: SvelteHostResult<Children, Slot> = {
    tag,
    attributes: input.attributes,
    children: input.children as Children,
    slots,
    rendered: false,
  };
  if (input.element.spec.ssr === false) return unchanged;
  const render = readBridge()?.svelteHost;
  if (typeof render !== "function") return unchanged;
  const result = render(
    tag,
    input.attributes,
    input.children,
    slots,
    { elements: hostElements(input.element, input.dependencies) },
    prefix,
  );
  if (!result.rendered) return unchanged;
  return {
    tag,
    attributes: markAttributes(input.attributes, input.element.spec.marker),
    children: input.children as Children,
    slots,
    shadow: result.shadow,
    rendered: true,
  };
}

/**
 * Renders the declarative shadow root for a foreign Solid wrapper when
 * `material/ssr/solid` is loaded, passing the wrapper's definition as that
 * call's `elements`. Resolves children once under the active Solid owner,
 * preserving hydration keys, and returns `rendered: false` with the original
 * attributes unchanged in the browser, when no renderer is installed, or when
 * the host opts out.
 */
export function renderSolidHost<Children = unknown>(
  input: ServerHostInput<Children>,
): SolidHostResult<Children> {
  const { prefix, tag } = hostTag(input.element, input.prefix);
  const unchanged: SolidHostResult<Children> = {
    tag,
    attributes: input.attributes,
    children: input.children as Children,
    rendered: false,
  };
  if (input.element.spec.ssr === false) return unchanged;
  const render = readBridge()?.solidHost;
  if (typeof render !== "function") return unchanged;
  const result = render(
    tag,
    input.attributes,
    input.children,
    { elements: hostElements(input.element, input.dependencies) },
    prefix,
  );
  if (!result.rendered) {
    return {
      tag,
      attributes: input.attributes,
      children: result.children as Children,
      rendered: false,
    };
  }
  return {
    tag,
    attributes: markAttributes(input.attributes, input.element.spec.marker),
    children: result.children as Children,
    rendered: true,
  };
}

/**
 * Renders the declarative shadow root for a foreign Vue wrapper when
 * `material/ssr/vue` is loaded, passing the wrapper's definition as that
 * call's `elements`. Renders slots once with the current instance and scope
 * ids; buffers the whole host in `pending` when an async child defers the
 * rendering decision, and returns `rendered: false` with the original
 * attributes and children unchanged in the browser or when no renderer is installed.
 */
export function renderVueHost<Children = unknown>(
  input: ServerHostInput<Children>,
): VueHostResult<Children> {
  const { prefix, tag } = hostTag(input.element, input.prefix);
  const unchanged: VueHostResult<Children> = {
    tag,
    attributes: input.attributes,
    children: input.children as Children,
    rendered: false,
  };
  if (input.element.spec.ssr === false) return unchanged;
  const render = readBridge()?.vueHost;
  if (typeof render !== "function") return unchanged;
  const result = render(
    tag,
    input.attributes,
    input.children,
    input.element.spec.marker,
    { elements: hostElements(input.element, input.dependencies) },
    prefix,
  );
  if (result.pending) {
    return {
      tag,
      attributes: input.attributes,
      children: input.children as Children,
      pending: result.pending,
      rendered: false,
    };
  }
  if (!result.rendered) {
    return {
      tag,
      attributes: input.attributes,
      children: input.children as Children,
      html: result.html,
      rendered: false,
    };
  }
  return {
    tag,
    attributes: markAttributes(input.attributes, input.element.spec.marker),
    children: input.children as Children,
    html: result.html,
    rendered: true,
  };
}
