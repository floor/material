// src/svelte/runtime.ts
/**
 * What every generated Svelte component (`dist/svelte/*.svelte`) runs.
 *
 * A component renders its tag with `<svelte:element>`, spreads
 * `attributes(...)` on it and attaches `action`. Attributes are rendered as
 * attributes, so server markup carries them; live-state properties
 * (`checked`, `value`) are `$bindable()` props the action writes to the
 * element and writes back after each element event, so `bind:checked` works;
 * the attribute a live property shadows is its `default*` prop. Element
 * events are `on<event>` callback props, as Svelte 5 names them. The element
 * registers when the action first runs, never at import.
 *
 * Each component can also emit a declarative shadow root on the server
 * `shadowMarkup` reads the renderer `material/ssr/svelte` installs on
 * `Symbol.for("mtrl.ssr")` — the same bridge as React — and returns the
 * `<template shadowrootmode>` string there, or `""` in the browser, when no
 * renderer is registered, and when the element opts out of SSR. The client
 * renders nothing where the parser already consumed the template. Nothing
 * here imports the server renderer.
 *
 * @module svelte
 */

import type { Snippet } from "svelte";
import type { Action } from "svelte/action";
import type { HTMLAttributes } from "svelte/elements";
import type { DefineOptions, ElementEvents, ElementProperties, ElementProps, ElementSlotProp } from "../elements";
import { RENDERED_HOST_ATTRIBUTE } from "../elements/styles";
import { getPrefix, isBrowser } from "../elements/adapter";
import type { AttributeType } from "../elements/define";
import type {
  ComponentSpec,
  DeclarationSpec,
  DefaultProps,
  FormProps,
  RetiredEvents,
} from "../elements/adapter";

export { configure } from "../elements/adapter";

/** `change` → `onchange`, as Svelte 5 names event props, typed with the element's event. */
export type EventProps<S> = {
  [K in keyof ElementEvents<S> & string as `on${K}`]?: (event: ElementEvents<S>[K]) => void;
};

type BaseProps<S> = ElementProps<S> & DefaultProps<S> & FormProps<S> & EventProps<S>;

/**
 * Each named slot as a snippet prop (`{#snippet actions()}`); a text prop of
 * the same name (`headline`) takes its text or a snippet.
 */
type SnippetProps<S, P> = {
  [K in ElementSlotProp<S>]?: (K extends keyof P ? Exclude<P[K], undefined> : never) | Snippet;
};

type OwnProps<S> = Omit<BaseProps<S>, ElementSlotProp<S>> & SnippetProps<S, BaseProps<S>>;

/**
 * `nonce` is global; Svelte types it on script and style only. `popover`,
 * `inputmode`, `enterkeyhint` and `itemprop` are already on `HTMLAttributes`
 * (`inputMode`, `enterKeyHint` and `itemProp` are not Svelte prop names).
 * A release that already declares a key keeps its own type.
 */
type SvelteHostGaps = {
  nonce?: string;
};

type Missing<Base, Extra> = {
  [K in Exclude<keyof Extra, keyof Base>]?: K extends keyof Extra ? Extra[K] : never;
};

type SvelteHostAttributes = HTMLAttributes<HTMLElement> & Missing<HTMLAttributes<HTMLElement>, SvelteHostGaps>;

/**
 * Props of a generated component: the element's own, plus any HTML attribute for the host.
 * `OwnProps` includes the element's `on<event>` handlers (`onchange`), so those names keep the component's event.
 */
export type SvelteProps<S> = OwnProps<S> &
  Omit<SvelteHostAttributes, keyof OwnProps<S> | "children" | RetiredProps<S>> &
  { [K in RetiredProps<S>]?: `${K} was removed in material 3.0.0: use onchange` } & { children?: Snippet };

/** The handler props of events material 3.0.0 removed (`ontoggle` on the icon button): refused, see `RetiredEvents`. */
type RetiredProps<S> = `on${RetiredEvents<S>}`;

/** The live properties a generated component binds (`bind:checked`). */
export type Bindable<S> = keyof ElementProperties<S> & string;

export type DeclarationProps<A> = A & Omit<SvelteHostAttributes, keyof A | "children"> & { children?: Snippet };

/** What a generated component passes its action on every update. */
export interface Binding {
  /** The component's props other than the bindable ones and `children`. */
  props: Record<string, unknown>;
  /** The bindable props' current values. */
  live: Record<string, unknown>;
  /** Writes a bindable prop back, for `bind:`. */
  set: Record<string, (value: unknown) => void>;
}

export interface Adapter {
  tag: string;
  /** What to spread on the element. `shadow` is the server template, or "". */
  attributes: (props: Record<string, unknown>, live: Record<string, unknown>, shadow?: string) => Record<string, unknown>;
  /** The named snippets, each with the slot it renders into (`headerAction` → `header-action`). */
  snippets: (props: Record<string, unknown>) => Array<[slot: string, snippet: Snippet]>;
  action: Action<HTMLElement, Binding>;
}

/** Element-specific sync steps, imported only by the wrappers that need them. */
export interface AdapterHooks {
  attrs?: (node: HTMLElement, props: Record<string, unknown>) => void;
  /** Return true when it wrote all live values itself. */
  live?: (target: Record<string, unknown>, binding: Binding, properties: string[]) => boolean | void;
}
export type AdapterFeature = () => AdapterHooks;

/** Slider writes its bounds/handle count before live values and moves the upper handle first. */
export const sliderFeature: AdapterFeature = () => {
  const seen = new Set<string>();
  return {
    attrs(node, props) {
      for (const key of ["min", "max", "step", "range"]) {
        const raw = props[key];
        const value = raw === undefined || raw === null || (key === "range" && (raw === false || raw === "false"))
          ? undefined
          : key === "range" ? "" : String(raw);
        if (value !== undefined) {
          seen.add(key);
          if (node.getAttribute(key) !== value) node.setAttribute(key, value);
        } else if (seen.delete(key)) node.removeAttribute(key);
      }
    },
    live(target, binding) {
      if (typeof target.secondValue === "number") {
        const low = binding.live.value;
        const high = binding.live.secondValue;
        if (typeof low === "number" && typeof high === "number" && low > target.secondValue && low <= high) {
          target.secondValue = high;
          target.value = low;
          return true;
        }
      }
    },
  };
};

/** ScrollField validates value against its current choices, so values is written first. */
export const scrollFieldFeature: AdapterFeature = () => ({
  live(target, binding, properties) {
    const values = binding.live.values;
    if (values !== undefined && target.values !== values) target.values = values;
    for (const property of properties) {
      if (property === "values") continue;
      const value = binding.live[property];
      if (value !== undefined && target[property] !== value) target[property] = value;
    }
    return true;
  },
});

interface Attr {
  name: string;
  type: AttributeType;
  shadowed: boolean;
}

interface Described {
  attributes: Map<string, Attr>;
  properties: string[];
  events: string[];
  form: boolean;
  slots: readonly string[];
  shadowed: Map<string, Attr>;
}

const camel = (name: string): string => name.replace(/-([a-z])/g, (_: string, c: string) => c.toUpperCase());

const attrValue = (type: AttributeType, value: unknown): string | undefined => {
  if (value === undefined || value === null) return undefined;
  if (type === "boolean") return value === false || value === "false" ? undefined : "";
  if (type === "boolean-value") return value === false || value === "false" ? "false" : "";
  if (type === "tokens" && Array.isArray(value)) return value.join(" ");
  return String(value);
};

const read = (spec: ComponentSpec): Described => {
  const properties = Object.keys(spec.properties ?? {});
  const attributes = new Map<string, Attr>();
  const shadowed = new Map<string, Attr>();
  for (const [name, a] of Object.entries(spec.attributes ?? {})) {
    const key = camel(name);
    const isShadowed = properties.includes(key);
    const attr: Attr = { name, type: a.type, shadowed: isShadowed };
    attributes.set(isShadowed ? `default${key[0].toUpperCase()}${key.slice(1)}` : key, attr);
    if (isShadowed) shadowed.set(name, attr);
  }
  if (spec.slot) attributes.set(spec.slot.attribute, { name: spec.slot.attribute, type: "string", shadowed: false });
  return { attributes, properties, events: Object.keys(spec.events ?? {}), form: !!spec.form, slots: spec.slots ?? [], shadowed };
};

// Svelte's `<svelte:element>` calls `anchor.before(element)` during hydration,
// moving an already-connected host in the DOM and blurring it before
// `use:action` upgrades the element. Snapshot the focused control when
// `adapter()` runs (before that move) and restore it in the action before
// `define()` so `spec.keep` still sees the focused declarative control (and
// already-upgraded or slotted controls keep focus too).
let savedFocus: readonly [Element, HTMLElement, FocusOptions] | null = null;

const focused = (): Element | null => {
  const el = typeof document === "undefined" ? null : document.activeElement;
  return !el || el === document.body || el === document.documentElement ? null : el;
};

const captureFocus = (): void => {
  const host = focused();
  if (!host) return;
  let target: Element = host;
  while (target.shadowRoot?.activeElement) target = target.shadowRoot.activeElement;
  if (typeof (target as HTMLElement).focus !== "function") return;
  const snap = [host, target as HTMLElement, { preventScroll: true, focusVisible: target.matches(":focus-visible") } as FocusOptions] as const;
  savedFocus = snap;
  queueMicrotask(() => { if (savedFocus === snap) savedFocus = null; });
};

const disabledTarget = (el: Element): boolean => el.matches("[disabled],[aria-disabled='true']");

const restoreFocus = (node: HTMLElement, tag: string, after?: boolean): void => {
  if (!savedFocus || focused()) return;
  const [host, el, options] = savedFocus;
  if (host !== node && !node.contains(host) && (after || host.localName !== tag)) return;
  const target = el.isConnected ? el
    : after && host === node && node.isConnected ? node
    : null;
  if (!target || disabledTarget(target) || disabledTarget(host)) return;
  target.focus(options);
  if (after && focused()) savedFocus = null;
};

/**
 * The runtime of the Svelte component for an element.
 * @param spec - The element's spec (`switchElement.spec`)
 * @param define - Registers the element and anything it needs (`defineSwitch`)
 */
export const adapter = (
  spec: ComponentSpec,
  define: (options?: DefineOptions) => string,
  ownEventsOnly = false,
  feature?: AdapterFeature,
): Adapter => {
  captureFocus();
  const tag = `${getPrefix()}-${spec.name}`;
  const described = read(spec);
  const { attributes, properties, events, form, shadowed } = described;
  const hooks = feature?.();
  const eventProps = new Set(events.map((event) => `on${event}`));
  // A named snippet is a function prop named after a slot the element
  // declares (`headerAction` for `header-action`); any other function, a
  // handler or a spread callback, is not rendered.
  const slots = new Map(described.slots.map((slot) => [camel(slot), slot]));
  const isSnippet = (key: string, value: unknown): boolean => typeof value === "function" && slots.has(key);

  const hostAttributes = (props: Record<string, unknown>, live: Record<string, unknown>, shadow = ""): Record<string, unknown> => {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(props)) {
      const attribute = attributes.get(key);
      if (eventProps.has(key) || isSnippet(key, value)) continue;
      if (attribute) {
        if (attribute.shadowed && isBrowser) continue;
        result[attribute.name] = attrValue(attribute.type, value);
      } else if (key !== "name" || form) {
        result[key] = value;
      }
    }
    if (!isBrowser) for (const property of properties) {
      const attribute = shadowed.get(property);
      const value = attribute ? attrValue(attribute.type, live[property]) : undefined;
      if (attribute && value !== undefined) result[attribute.name] ??= value;
    }
    if (shadow) {
      result[RENDERED_HOST_ATTRIBUTE] = "";
      if (spec.marker) result[spec.marker] = "";
    }
    for (const symbol of Object.getOwnPropertySymbols(props)) result[symbol as unknown as string] = props[symbol as unknown as string];
    return result;
  };

  const snippets = (props: Record<string, unknown>): Array<[string, Snippet]> =>
    Object.entries(props)
      .filter(([key, value]) => isSnippet(key, value))
      .map(([key, value]) => [slots.get(key) as string, value as Snippet]);

  const action: Action<HTMLElement, Binding> = (node, initial) => {
    let binding = initial;
    const target = node as unknown as Record<string, unknown>;

    const sync = (): void => {
      // The action can run before the spread. Element-specific steps run
      // first; then shadowed default attributes; then live values.
      hooks?.attrs?.(node, binding.props);
      for (const [key, attribute] of attributes) {
        if (!attribute.shadowed) continue;
        const raw = binding.props[key];
        if (raw === undefined) continue;
        const value = attrValue(attribute.type, raw);
        if (value === undefined) node.removeAttribute(attribute.name);
        else if (node.getAttribute(attribute.name) !== value) node.setAttribute(attribute.name, value);
      }
      if (!hooks?.live?.(target, binding, properties)) for (const property of properties) {
        const value = binding.live[property];
        if (value !== undefined && target[property] !== value) target[property] = value;
      }
    };

    sync();
    restoreFocus(node, tag);
    define({ prefix: getPrefix() });
    sync();
    restoreFocus(node, tag, true);

    const listeners = events.map((event) => {
      const listener = (e: Event): void => {
        if (ownEventsOnly && e.target !== node) return;
        const handler = binding.props[`on${event}`];
        if (typeof handler === "function") (handler as (e: Event) => void)(e);
        for (const property of properties) {
          const value = target[property];
          if (value !== binding.live[property]) binding.set[property]?.(value);
        }
      };
      node.addEventListener(event, listener);
      return (): void => node.removeEventListener(event, listener);
    });

    return {
      update(next: Binding) {
        binding = next;
        sync();
      },
      destroy() {
        listeners.forEach((remove) => remove());
      },
    };
  };

  return { tag, attributes: hostAttributes, snippets, action };
};

/** The runtime of the Svelte component for a declaration child; its parent registers the tag. */
export const declaration = (
  spec: DeclarationSpec
): { tag: string; attributes: (props: Record<string, unknown>) => Record<string, unknown> } => {
  const attributes = new Map<string, Attr>();
  for (const [name, a] of Object.entries(spec.attributes)) attributes.set(camel(name), { name, type: a.type, shadowed: false });
  return {
    tag: `${getPrefix()}-${spec.name}`,
    attributes: (props) => {
      const result: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(props)) {
        const attribute = attributes.get(key);
        result[attribute ? attribute.name : key] = attribute ? attrValue(attribute.type, value) : value;
      }
      return result;
    },
  };
};

/**
 * Installed only by `material/ssr/svelte` on `Symbol.for("mtrl.ssr")`. Returns the
 * `<template shadowrootmode>` for one host, or `""` when the host opts out.
 */
export type SvelteShadowRenderer = (
  tag: string,
  attributes: Record<string, unknown>,
  children: Snippet | undefined,
  slots: Array<[slot: string, snippet: Snippet]>,
  prefix: string,
) => string;

/**
 * The declarative shadow template for a host, or `""` in the browser, when
 * `material/ssr/svelte` was not imported, and when the element opts out of SSR.
 * Generated components emit it with `{#if shadow}{@html shadow}{/if}`.
 */
export const shadowMarkup = (
  runtime: Adapter,
  props: Record<string, unknown>,
  children: Snippet | undefined,
  live: Record<string, unknown>,
): string => {
  if (isBrowser) return "";
  const render = (globalThis as unknown as Record<symbol, { svelte?: SvelteShadowRenderer } | undefined>)[Symbol.for("mtrl.ssr")]?.svelte;
  if (!render) return "";
  return render(runtime.tag, runtime.attributes(props, live), children, runtime.snippets(props), getPrefix());
};
