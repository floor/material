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

interface HostBridge {
  react?: (
    tag: string,
    props: Readonly<Record<string, unknown>>,
    children: unknown,
    optionsOrPrefix: RenderOptions | string,
    maybePrefix?: string,
  ) => string | undefined;
}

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

/**
 * Renders the declarative shadow root for a foreign React wrapper when
 * `material/ssr/react` is loaded, passing the wrapper's definition as that
 * call's `elements`. Returns `rendered: false` with the original attributes
 * and children unchanged in the browser or when no renderer is installed.
 */
export function renderReactHost<Children = unknown>(
  input: ServerHostInput<Children>,
): ReactHostResult<Children> {
  const prefix = input.prefix ?? DEFAULT_PREFIX;
  const tag = `${prefix}-${input.element.spec.name}`;
  const unchanged: ReactHostResult<Children> = {
    tag,
    attributes: input.attributes,
    children: input.children as Children,
    rendered: false,
  };
  if (input.element.spec.ssr === false) return unchanged;
  const render = (globalThis as unknown as Record<symbol, HostBridge | undefined>)[BRIDGE_KEY]?.react;
  if (typeof render !== "function") return unchanged;
  const elements: readonly ServerElement[] = input.dependencies?.length
    ? [input.element, ...input.dependencies]
    : [input.element];
  const shadow = render(tag, input.attributes, input.children, { elements }, prefix);
  if (shadow === undefined) return unchanged;
  const marker = input.element.spec.marker;
  const attributes: Record<string, unknown> = {
    ...input.attributes,
    ...(marker ? { [marker]: "" } : {}),
    [RENDERED_HOST_ATTRIBUTE]: "",
  };
  return {
    tag,
    attributes,
    children: input.children as Children,
    shadow,
    rendered: true,
  };
}
