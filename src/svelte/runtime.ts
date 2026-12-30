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
import { finishHydration, hydrationEdits, sameModelValue } from "../elements/define";
import {
  camel,
  describe,
  describeDeclaration,
  getPrefix,
  isBrowser,
  serverDefaults,
  toAttribute,
  writeDefaults,
  writeLive,
  type ComponentSpec,
  type DeclarationSpec,
  type DefaultProps,
  type Described,
  type FormProps,
  type RetiredEvents,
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
  /** The bindable props' current values, read through a getter during events. */
  live: Record<string, unknown>;
  /** Writes a bindable prop back, for `bind:`. */
  set: Record<string, (value: unknown) => void>;
}

export interface Adapter {
  tag: string;
  /** What to spread on the element. `shadow` is the server template, or "". */
  attributes: (props: Record<string, unknown>, live: Record<string, unknown>, shadow?: string) => Record<string, unknown>;
  /** Reads the reflected defaults in the action's reactive context. */
  actionProps: (props: Record<string, unknown>) => Record<string, unknown>;
  /** The named snippets, each with the slot it renders into (`headerAction` → `header-action`). */
  snippets: (props: Record<string, unknown>) => Array<[slot: string, snippet: Snippet]>;
  action: Action<HTMLElement, Binding>;
}

type PrepareDefaults = (node: HTMLElement, attributes: Described["attributes"]) => (props: Binding["props"]) => void;

/** Write slider bounds before live values, since changing range rebuilds the handles. */
export const prepareSliderDefaults: PrepareDefaults = (node, attributes) => {
  const written = new Set<string>();
  return props => {
    for (const key of ["min", "max", "step", "range"]) {
      const value = toAttribute(attributes.get(key)!.type, props[key]);
      if (value !== undefined) {
        written.add(key);
        if (node.getAttribute(key) !== value) node.setAttribute(key, value);
      } else if (written.delete(key)) node.removeAttribute(key);
    }
  };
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
  prepareDefaults?: PrepareDefaults,
): Adapter => {
  const described = describe(spec);
  const { attributes, properties, events, form } = described;
  const booleanProps = [...attributes].filter(([, attribute]) => attribute.configuredBoolean).map(([key]) => key);
  const actionProps = (props: Record<string, unknown>): Record<string, unknown> => {
    // The rest-props proxy itself is stable. Read the keys the client attribute
    // spread omits so the action runs again when one of them changes.
    for (const key of booleanProps) void props[key];
    return props;
  };
  // A named snippet is a function prop named after a slot the element
  // declares (`headerAction` for `header-action`); any other function, a
  // handler or a spread callback, is not rendered.
  const slots = new Map(described.slots.map((slot) => [camel(slot), slot]));
  const isSnippet = (key: string, value: unknown): boolean => typeof value === "function" && slots.has(key);

  const hostAttributes = (props: Record<string, unknown>, live: Record<string, unknown>, shadow = ""): Record<string, unknown> => {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(props)) {
      const attribute = attributes.get(key);
      if (key.startsWith("on") && events.includes(key.slice(2))) continue; // the action listens
      if (isSnippet(key, value)) continue; // rendered into its slot
      if (attribute) {
        // The client applies these through writeDefaults, including explicit false.
        if ((attribute.shadowed || attribute.configuredBoolean) && isBrowser) continue;
        result[attribute.name] = toAttribute(attribute.type, value);
      } else if (key !== "name" || form) {
        result[key] = value;
      }
    }
    if (!isBrowser) for (const [name, value] of serverDefaults(described, (p) => live[p])) result[name] ??= value;
    // The spread is the opening tag. Svelte does not remove an attribute the
    // client spread omits, so the server-only value stays through hydration.
    // The marker is server HTML of the same kind: styles match the host
    // before upgrade where the sheet cannot spell its tag.
    if (shadow) {
      result[RENDERED_HOST_ATTRIBUTE] = "";
      if (spec.marker) result[spec.marker] = "";
    }
    // Attachments (`{@attach}`) are symbol-keyed props: Svelte applies them
    // from the spread, which `Object.entries` does not see.
    for (const symbol of Object.getOwnPropertySymbols(props)) result[symbol as unknown as string] = props[symbol as unknown as string];
    return result;
  };

  const snippets = (props: Record<string, unknown>): Array<[string, Snippet]> =>
    Object.entries(props)
      .filter(([key, value]) => isSnippet(key, value))
      .map(([key, value]) => [slots.get(key) as string, value as Snippet]);

  const action: Action<HTMLElement, Binding> = (node, binding) => {
    const target = node as unknown as Record<string, unknown>;

    const applyPreparedDefaults = prepareDefaults?.(node, attributes);
    const sync = (live: Binding["live"]): void => {
      const { props } = binding;
      applyPreparedDefaults?.(props);
      writeDefaults(node, described, (key) => props[key]);
      writeLive(node, described, (property) => live[property]);
    };

    const released: Record<string, unknown> = {};
    const publish = (live: Binding["live"], edited?: readonly string[]): void => {
      for (const key of edited ?? properties) {
        const value = target[key];
        if (value === live[key] || (live[key] === undefined && sameModelValue(released[key], value))) continue;
        delete released[key];
        if (edited) live[key] = value;
        binding.set[key]?.(value);
      }
    };
    const forwardLive = (event: Event): void => {
      if (ownEventsOnly && event.target !== node) return;
      publish(binding.live);
      const handler = binding.props[`on${event.type}`];
      if (typeof handler !== "function") return;
      const before = binding.live;
      handler(event);
      // A handler can restore the old binding in the same Svelte batch, so
      // write its override even when the action update would see no change.
      const after = binding.live;
      writeLive(node, described, (key) => {
        if (after[key] === before[key]) return;
        // Undefined leaves the host edit in place. Do not republish that edit
        // through a following event (such as a text field's change on blur).
        if (after[key] === undefined) released[key] = target[key];
        return after[key];
      });
      publish(after);
    };
    const live = { ...binding.live };
    publish(live, hydrationEdits.get(node) ?? []);
    sync(live);
    define({ prefix: getPrefix() });
    publish(live, hydrationEdits.get(node) ?? []);
    finishHydration(node);
    sync(live);

    for (const event of events) node.addEventListener(event, forwardLive);

    return {
      update(next: Binding) {
        binding = next;
        sync(next.live);
      },
      destroy() {
        for (const event of events) node.removeEventListener(event, forwardLive);
      },
    };
  };

  return { tag: `${getPrefix()}-${spec.name}`, attributes: hostAttributes, actionProps, snippets, action };
};

/** The runtime of the Svelte component for a declaration child; its parent registers the tag. */
export const declaration = (
  spec: DeclarationSpec
): { tag: string; attributes: (props: Record<string, unknown>) => Record<string, unknown> } => {
  const attributes = describeDeclaration(spec);
  return {
    tag: `${getPrefix()}-${spec.name}`,
    attributes: (props) => {
      const result: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(props)) {
        const attribute = attributes.get(key);
        result[attribute ? attribute.name : key] = attribute ? toAttribute(attribute.type, value) : value;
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
