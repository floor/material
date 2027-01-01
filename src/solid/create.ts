// src/solid/create.ts
/**
 * Solid components over the elements.
 *
 * `createComponent` renders the element's tag with `Dynamic`. Attributes are
 * props, rendered as attributes so server markup carries them; live-state
 * properties (`checked`, `value`) are props the component writes to the
 * element whenever they change; the attribute a live property shadows is its
 * `default*` prop. Element events are `on<Event>` callbacks. Props stay
 * reactive: every host attribute is a getter over the component's props. The
 * element registers on mount, never at import.
 *
 * Written without JSX, so it compiles with the rest of the library.
 *
 * When `material/ssr/solid` is loaded, a server render prepends the declarative
 * shadow template. The client renders nothing in its place: the HTML parser
 * has already moved that template into the shadow root. Without the import
 * the markup is unchanged.
 *
 * @module solid
 */

import { $PROXY, createEffect, createMemo, mergeProps, onCleanup, onMount, splitProps, type Component, type JSX } from "solid-js";
import { Dynamic, isServer } from "solid-js/web";
import type { AttributeType, DefineOptions, ElementEvents, ElementProps, ElementSlotProp } from "../elements";
import {
  booleanSeed,
  camel,
  describe,
  describeDeclaration,
  editedProperties,
  excludingEdits,
  getPrefix,
  pascal,
  toAttribute,
  writeDefaults,
  writeLive,
  type ComponentSpec,
  type DeclarationSpec,
  type DefaultProps,
  type FormProps,
  type Pascal,
  type RetiredEvents,
} from "../elements/adapter";
import { RENDERED_HOST_ATTRIBUTE } from "../elements/styles";
import { shadow } from "./shadow";

export { configure } from "../elements/adapter";
export type { DefaultProps, FormProps } from "../elements/adapter";

/** `change` → `onChange`, typed with the element's event. */
export type EventProps<S> = {
  [K in keyof ElementEvents<S> & string as `on${Pascal<K>}`]?: (event: ElementEvents<S>[K]) => void;
};

type SolidFormProps<S> = FormProps<S> & (S extends { form: unknown } ? { form?: string } : Record<never, never>);

type BaseProps<S> = ElementProps<S> & DefaultProps<S> & SolidFormProps<S> & EventProps<S>;

/**
 * Each named slot as a prop taking JSX (`actions={<Button />}`), rendered
 * into a `<span slot="…">` the adapter owns; a text prop of the same name
 * (`headline`) takes its text or JSX.
 */
type SlotProps<S> = { [K in ElementSlotProp<S>]?: JSX.Element };

type OwnProps<S> = Omit<BaseProps<S>, ElementSlotProp<S>> & SlotProps<S>;

/**
 * Globals solid-js 1.8 leaves off `JSX.HTMLAttributes`: `popover` until 1.8.15,
 * `enterkeyhint` (typed on input and textarea only), and `nonce` (script and style
 * only; on `DOMAttributes` from 1.9). `enterKeyHint` is not a Solid prop name.
 * A release that already declares a key keeps its own type, including `popover`'s boolean.
 */
type SolidHostGaps = {
  popover?: "" | "auto" | "manual" | "hint";
  enterkeyhint?: "enter" | "done" | "go" | "next" | "previous" | "search" | "send";
  nonce?: string;
};

type Missing<Base, Extra> = {
  [K in Exclude<keyof Extra, keyof Base>]?: K extends keyof Extra ? Extra[K] : never;
};

/** `JSX.HTMLAttributes` for the host, plus globals a supported Solid 1.8 type omits. */
export type SolidHostAttributes<E extends HTMLElement = HTMLElement> =
  JSX.HTMLAttributes<E> & Missing<JSX.HTMLAttributes<E>, SolidHostGaps>;

/**
 * Props of a generated component: the element's own, plus any HTML attribute for the host.
 * `OwnProps` includes the element's `on*` handlers, so those names keep the component's event.
 */
export type SolidProps<S, E extends HTMLElement> = OwnProps<S> &
  Omit<SolidHostAttributes, keyof OwnProps<S> | "ref" | RetiredProps<S>> &
  { [K in RetiredProps<S>]?: `${K} was removed in material 3.0.0: use onChange` } & {
    ref?: E | ((element: E) => void);
  };

/** The handler props of events material 3.0.0 removed (`onToggle` on the icon button): refused, see `RetiredEvents`. */
type RetiredProps<S> = `on${Pascal<RetiredEvents<S>>}`;

export type DeclarationProps<A> = A & Omit<SolidHostAttributes, keyof A>;

/** A generated component. */
export type MComponent<S, E extends HTMLElement> = Component<SolidProps<S, E>>;

/** A generated declaration component. */
export type MDeclaration<A> = Component<DeclarationProps<A>>;

type Props = Record<string, unknown>;

/**
 * Solid's browser spread writes a prop on a hyphenated custom element as a
 * property (`data-cancel` → `dataCancel`), not an attribute. Keep hyphenated
 * host names as reactive `attr:` attributes; leave the component's own props,
 * server rendering, class, id, events and ref alone.
 */
const hostSpread = (others: Props, own: ReadonlySet<string>): Props => {
  if (isServer) return others;
  const mapped: Props = {};
  for (const key of Object.keys(others)) {
    const attribute = key.includes("-") && !key.includes(":") && !own.has(key) && !key.startsWith("on");
    Object.defineProperty(mapped, attribute ? `attr:${key}` : key, {
      enumerable: true,
      get: () => others[key],
    });
  }
  return mapped;
};

/**
 * Plain props keep the static map; a reactive spread proxy can gain or lose
 * keys later, so mergeProps reads its mapped keys live through a function source.
 */
const spreadSource = (others: Props, own: ReadonlySet<string>): Props | (() => Props) =>
  isServer || !($PROXY in others) ? hostSpread(others, own) : () => hostSpread(others, own);

/**
 * A value as Solid should render it on the host. Solid's server renderer
 * treats `checked`, `disabled` and the like as boolean attributes and drops a
 * falsy value, so a present boolean is `true` here, not the `""` other
 * adapters use.
 */
const toHost = (type: AttributeType, value: unknown): unknown => {
  const attribute = toAttribute(type, value);
  return isServer && type === "boolean" && attribute !== undefined ? true : attribute;
};

/**
 * The Solid component for an element.
 * @param spec - The element's spec (`switchElement.spec`)
 * @param define - Registers the element and anything it needs (`defineSwitch`)
 * @param _name - Unused: Solid components have no display name. Kept so every
 *   adapter's generated list has the same shape.
 */
export const createComponent = <S, E extends HTMLElement>(
  spec: ComponentSpec,
  define: (options?: DefineOptions) => string,
  _name?: string,
  ownEventsOnly = false
): MComponent<S, E> => {
  const described = describe(spec);
  const { attributes, properties, events, form } = described;
  const eventProps = events.map((event) => `on${pascal(event)}`);
  const slots = described.slots.map((slot) => [camel(slot), slot] as const);
  const slotKeys = new Set(slots.map(([key]) => key));
  const formKeys = !form ? [] : isServer ? ["name"] : ["name", "form"];
  const own = [...new Set([...attributes.keys(), ...properties, ...eventProps, ...slotKeys, ...formKeys, "ref", "children"])];
  const ownSet = new Set(own);

  const component = (props: Props): JSX.Element => {
    const [, others] = splitProps(props, own);
    let element: E | undefined;
    // Each slot prop read once: reading JSX creates its nodes, and the
    // attribute and the children both look at it (hydration keys must match).
    const slotted = new Map(slots.map(([key]) => [key, createMemo(() => props[key])]));

    // Every host attribute is a getter, so Solid keeps it reactive.
    const host: Props = {};
    const seed = booleanSeed(attributes, props);
    for (const name of Object.keys(seed)) {
      if (isServer) host[name] = true;
      else host[`attr:${name}`] = "";
    }
    for (const [key, attribute] of attributes) {
      if (attribute.written || (!isServer && attribute.shadowed)) continue;
      Object.defineProperty(host, isServer ? attribute.name : `attr:${attribute.name}`, {
        enumerable: true,
        get: () => {
          const value = slotted.get(key)?.() ?? props[key];
          // Nodes for the same-named slot are not the attribute's text.
          if (slotKeys.has(key) && value != null && typeof value !== "string") return undefined;
          if (value === undefined && attribute.shadowed) {
            // On the server a live value is the markup's default, so the page
            // renders in that state before it hydrates.
            return toHost(attribute.type, props[camel(attribute.name)]);
          }
          return toHost(attribute.type, value);
        },
      });
    }
    // The browser reads these attributes to name and associate the control.
    // Solid's client spread would otherwise assign them to the host as properties.
    for (const key of formKeys) {
      Object.defineProperty(host, isServer ? key : `attr:${key}`, { enumerable: true, get: () => props[key] });
    }
    // The default slot's children, then a `<span slot="…">` per named slot
    // given nodes (text for a same-named attribute stays the attribute).
    // Each wrapper is its own memo, rebuilt only when its slot's prop
    // changes, not when the default slot's children do.
    const wrappers = slots.map(([key, slot]) =>
      createMemo(() => {
        const value = slotted.get(key)?.();
        if (value == null || value === false || (attributes.has(key) && typeof value === "string")) return null;
        return Dynamic({ component: "span", slot, style: "display: contents", children: value } as never);
      }));
    // Attributes the shadow renderer reads. Slot nodes stay out: a component
    // in a slot is not the attribute's text.
    const shadowAttributes = (): Record<string, unknown> => {
      const snapshot: Record<string, unknown> = {};
      const take = (source: object): void => {
        for (const key of Object.keys(source)) {
          if (key === "children" || key === "ref" || key === "component") continue;
          const value = (source as Props)[key];
          if (typeof value === "function" || value === undefined) continue;
          snapshot[key] = value;
        }
      };
      take(host);
      take(others);
      return snapshot;
    };
    const tag = `${getPrefix()}-${spec.name}`;
    // Solid writes the opening tag's attributes before it appends children, and
    // `children` is defined above this property, so the getter below runs
    // first and this one then sees whether a template was emitted. On the
    // client the key is absent: hydration of a custom element does not remove
    // an attribute the client render never sets.
    let rendered = false;
    Object.defineProperty(host, "children", {
      enumerable: true,
      get: () => {
        const named = wrappers.map((wrapper) => wrapper()).filter((wrapper) => wrapper !== null);
        const body = (named.length ? [props.children, ...named] : props.children) as JSX.Element;
        // Render children once in the page's owner and hydration context. The
        // server hook serializes this same body for both light and shadow DOM.
        if (!isServer) return body;
        const inner = shadow(tag, shadowAttributes(), body);
        const text = typeof inner === "object" && inner !== null && "t" in inner ? String((inner as { t: unknown }).t) : "";
        rendered = text.startsWith("<template shadowrootmode=");
        return inner;
      },
    });
    if (isServer) {
      for (const name of [RENDERED_HOST_ATTRIBUTE, ...(spec.marker ? [spec.marker] : [])]) {
        Object.defineProperty(host, name, {
          enumerable: true,
          get: () => rendered ? "" : undefined,
        });
      }
    }

    const ref = (node: E): void => {
      element = node;
      const forwarded = props.ref;
      if (typeof forwarded === "function") (forwarded as (el: E) => void)(node);
    };

    const sync = (edited?: readonly string[] | null): void => {
      if (!element) return;
      writeDefaults(element, described, props);
      writeLive(element, described, excludingEdits(property => props[property], edited));
    };

    let edited: readonly string[] | null | undefined;
    onMount(() => {
      const el = element;
      if (!el) return;
      // An upgraded host may already reflect a user's dismissal before hydration.
      if ("component" in el && el.component) {
        for (const name in seed) attributes.get(camel(name))?.written?.set(el, true);
      }
      sync(editedProperties(el, false));
      define({ prefix: getPrefix() });
      edited = editedProperties(el);
      sync(edited);
      for (const event of events) {
        const listener = (e: Event): void => {
          if (ownEventsOnly && e.target !== el) return;
          const handler = props[`on${pascal(event)}`];
          if (typeof handler === "function") (handler as (e: Event) => void)(e);
        };
        el.addEventListener(event, listener);
        onCleanup(() => el.removeEventListener(event, listener));
      }
    });
    // Reads every live prop and default, so it reruns when one changes.
    createEffect(() => {
      sync(edited);
      edited = undefined;
    });

    return Dynamic(mergeProps(spreadSource(others, ownSet), host, { component: `${getPrefix()}-${spec.name}`, ref }) as never);
  };
  return component as unknown as MComponent<S, E>;
};

/** The Solid component for a declaration child; its parent registers the tag. */
export const createDeclaration = <A>(spec: DeclarationSpec, _name?: string): MDeclaration<A> => {
  const attributes = describeDeclaration(spec);
  const own = new Set(attributes.keys());
  const component = (props: Props): JSX.Element => {
    const [, others] = splitProps(props, [...own]);
    const host: Props = {};
    for (const [key, attribute] of attributes) {
      Object.defineProperty(host, attribute.name, {
        enumerable: true,
        get: () => toHost(attribute.type, props[key]),
      });
    }
    return Dynamic(mergeProps(spreadSource(others, own), host, { component: `${getPrefix()}-${spec.name}` }) as never);
  };
  return component as unknown as MDeclaration<A>;
};
