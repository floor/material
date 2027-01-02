// src/ssr/vue.ts
/**
 * Enable declarative shadow DOM for material/vue in this server process.
 * The identity HTML policy is not a sanitizer; configure a synchronous sanitizer for untrusted markup.
 * @module ssr/vue
 */
import { getCurrentInstance, h, type ComponentInternalInstance, type VNode } from "vue";
import { ssrRenderVNode } from "vue/server-renderer";
import type { RenderOptions } from "./render-element";
import "./index";

const RENDERED_HOST_ATTRIBUTE = "data-mtrl-ssr";

interface VueShadowResult {
  readonly html?: string;
  readonly pending?: Promise<string>;
  readonly rendered: boolean;
}

const bridge = (globalThis as unknown as Record<symbol, {
  shadow: (tag: string, markup: string, prefix: string, renderedChildren?: boolean, options?: RenderOptions) => string;
  vue?: (
    tag: string,
    props: Readonly<Record<string, unknown>>,
    children: () => VNode[],
    optionsOrPrefix: RenderOptions | string,
    maybePrefix?: string,
  ) => string | Promise<string>;
  vueHost?: (
    tag: string,
    props: Readonly<Record<string, unknown>>,
    children: unknown,
    marker: string | undefined,
    optionsOrPrefix: RenderOptions | string,
    maybePrefix?: string,
  ) => VueShadowResult;
}>)[Symbol.for("mtrl.ssr")];

const TAG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

const isThenable = (value: unknown): value is Promise<unknown> =>
  typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function";

/**
 * Vue pushes promises into the buffer when a child `setup` is async. They
 * resolve to strings or nested buffers, in order. Anything else is not markup.
 */
const flatten = (item: unknown): string | Promise<string> => {
  if (typeof item === "string") return item;
  if (isThenable(item)) return Promise.resolve(item).then((value) => Promise.resolve(flatten(value)));
  if (Array.isArray(item)) {
    let html = "";
    let chain: Promise<string> | null = null;
    for (const part of item) {
      const next = flatten(part);
      if (chain) {
        const step = next;
        chain = chain.then((soFar) => typeof step === "string" ? soFar + step : step.then((value) => soFar + value));
      } else if (typeof next === "string") {
        html += next;
      } else {
        const soFar = html;
        chain = next.then((value) => soFar + value);
      }
    }
    return chain ?? html;
  }
  throw new TypeError("Vue SSR shadow markup must be HTML");
};

/** Slot nodes, once. A second pass would run `async setup` again under the page's Suspense. */
const renderNodes = (nodes: VNode[], parent: ComponentInternalInstance | null): string | Promise<string> => {
  const parts: unknown[] = [];
  const push = (item: unknown): void => {
    parts.push(item);
  };
  // The public vnode type omits the scope ids Vue's renderer copies onto slot content.
  const scope = (parent?.vnode as { slotScopeIds?: string[] | null } | undefined)?.slotScopeIds?.join(" ") || undefined;
  const instance = parent ?? (null as unknown as ComponentInternalInstance);
  for (const node of nodes) ssrRenderVNode(push as Parameters<typeof ssrRenderVNode>[0], node, instance, scope);
  return flatten(parts);
};

/** Opening tag, so the shadow renderer can read the host attributes. Children stay separate. */
const openTag = (
  tag: string,
  props: Readonly<Record<string, unknown>>,
  parent: ComponentInternalInstance | null,
  scope?: string,
): string => {
  const parts: unknown[] = [];
  const push = (item: unknown): void => {
    parts.push(item);
  };
  const instance = parent ?? (null as unknown as ComponentInternalInstance);
  ssrRenderVNode(push as Parameters<typeof ssrRenderVNode>[0], h(tag, props), instance, scope);
  const html = flatten(parts);
  if (typeof html !== "string") throw new TypeError("Vue SSR host attributes must be synchronous");
  const closing = `</${tag}>`;
  if (!html.endsWith(closing)) throw new TypeError(`Vue SSR host did not close <${tag}>`);
  return html.slice(0, -closing.length);
};

/** Include Vue's fallthrough attributes in the detached host used to render the shadow root. */
const shadowProps = (props: Readonly<Record<string, unknown>>, attrs: Readonly<Record<string, unknown>>): Record<string, unknown> => {
  const result: Record<string, unknown> = {};
  for (const source of [props, attrs]) {
    for (const [key, value] of Object.entries(source)) {
      if (key === "ref" || typeof value === "function" || value === undefined || Object.hasOwn(result, key)) continue;
      result[key] = value;
    }
  }
  return result;
};

const normalizeNodes = (children: unknown): VNode[] => {
  const raw = typeof children === "function" ? (children as () => unknown)() : children;
  if (raw == null) return [];
  return Array.isArray(raw) ? raw as VNode[] : [raw as VNode];
};

bridge.vueHost = (tag, props, children, marker, optionsOrPrefix, maybePrefix) => {
  const options = typeof optionsOrPrefix === "string" ? undefined : optionsOrPrefix;
  const prefix = typeof optionsOrPrefix === "string" ? optionsOrPrefix : maybePrefix ?? "m";
  if (!TAG.test(tag)) throw new TypeError(`Invalid tag: ${tag}`);
  const parent = getCurrentInstance();
  const scope = (parent?.vnode as { slotScopeIds?: string[] | null } | undefined)?.slotScopeIds?.join(" ") || undefined;
  const merged = shadowProps(props, parent?.attrs ?? {});
  const open = openTag(tag, merged, parent, scope);
  // One render of the real slot nodes with the parent and scope ids.
  const light = renderNodes(normalizeNodes(children), parent);
  const buildShadow = (lightHtml: string): string =>
    bridge.shadow(tag, `${open}${lightHtml}</${tag}>`, prefix, true, options);
  if (typeof light === "string") {
    const html = buildShadow(light);
    if (!html) return { html: light, rendered: false };
    return {
      html: `<template shadowrootmode="open" shadowrootdelegatesfocus="">${html}</template>${light}`,
      rendered: true,
    };
  }
  // Async children: buffer the whole foreign host (including its opening tag
  // and conditional markers) until the slot promise settles and bridge.shadow decides.
  const pending = light.then((lightHtml): string => {
    const html = buildShadow(lightHtml);
    if (!html) return `${open}${lightHtml}</${tag}>`;
    const marked = openTag(tag, {
      ...merged,
      ...(marker ? { [marker]: "" } : {}),
      [RENDERED_HOST_ATTRIBUTE]: "",
    }, parent, scope);
    return `${marked}<template shadowrootmode="open" shadowrootdelegatesfocus="">${html}</template>${lightHtml}</${tag}>`;
  });
  return { pending, rendered: false };
};

bridge.vue = (tag, props, children, optionsOrPrefix, maybePrefix) => {
  const options = typeof optionsOrPrefix === "string" ? undefined : optionsOrPrefix;
  const prefix = typeof optionsOrPrefix === "string" ? optionsOrPrefix : maybePrefix ?? "m";
  if (!TAG.test(tag)) throw new TypeError(`Invalid tag: ${tag}`);
  const parent = getCurrentInstance();
  const open = openTag(tag, shadowProps(props, parent?.attrs ?? {}), parent);
  // One render of the real slot nodes. Sync markup stays a string; an async
  // child becomes a promise the page buffer already knows how to await.
  const light = renderNodes(children(), parent);
  const finish = (lightHtml: string): string => {
    // Nested hosts already emitted declarative roots. Strip them only from
    // the renderer's detached copy; the page keeps this light HTML.
    const html = bridge.shadow(tag, `${open}${lightHtml}</${tag}>`, prefix, true, options);
    const template = html ? `<template shadowrootmode="open" shadowrootdelegatesfocus="">${html}</template>` : "";
    return `${template}${lightHtml}`;
  };
  return typeof light === "string" ? finish(light) : light.then(finish);
};
