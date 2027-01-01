// src/elements/define.ts
/**
 * `defineElement` turns a component factory into a custom element.
 *
 * The element owns one factory instance, built inside its shadow root on first
 * connection. Attributes are the component's defaults, as on native controls;
 * properties carry its live state. The model's attribute (`checked`, `value`)
 * moves the live state until the state is dirty: changed by the user or set by
 * script, as a native input's dirty value and checkedness flags. Factory
 * events are re-dispatched from the host under the same names.
 *
 * Every piece of the component is a CSS part named after its BEM class
 * without the prefix: the block by its name (`mtrl-button` is
 * `::part(button)`), an element by its element name (`mtrl-switch__track` is
 * `::part(track)`). The piece holding the slot also takes the slot
 * attribute's name, so `m-button::part(label)` is the button's label.
 *
 * Nothing here touches the DOM at import time: the element class is built on
 * first use, so every element module can be imported on a server.
 *
 * @module elements
 */

import { MOUNT, DISPOSE, hasStaticServerMount, isServerMount } from "./lifecycle";
import { isServerDocument } from "../core/dom/server-document";
import { PREFIX } from "../core/config";
import { getComponentDefaults, type ComponentConfigMap } from "../core/config/global";
import { trackDirection } from "../core/dom/direction";
import { bindSlotHost, syncSlottedIcon } from "../core/compose/features/icon-slot";
import { applyStyles, DEFAULT_PREFIX, hasStyles, registerStyles, RENDERED_HOST_ATTRIBUTE } from "./styles";
import type { Keeping, Upgrade } from "./keep";

/** The part of a component the element relies on. */
export interface ElementComponent {
  element: HTMLElement;
  destroy: () => void;
}

/** Components type `on`/`off` against their own event maps; the element subscribes by name. */
interface Subscribable {
  on?: (event: string, handler: (payload: never) => void) => unknown;
  off?: (event: string, handler: (payload: never) => void) => unknown;
}

export type AttributeType = "string" | "boolean" | "boolean-value" | "number" | "tokens";
export type AttributeValue = string | boolean | number | readonly string[] | null;
export type Config = Record<string, unknown>;

/** Leave the factory default intact until an attribute switches the option off. */
export const offWhenPresent = (host: HTMLElement, key: string, ...attributes: string[]): Config =>
  attributes.some(name => host.hasAttribute(name)) ? { [key]: false } : {};

export interface AttributeSpec<C> {
  type: AttributeType;
  /**
   * @internal Live property superseded by this attribute when its name differs.
   * Use only for attributes with an `update` and never for a model property,
   * since an edited form value is guarded by the attribute's name.
   */
  property?: string;
  /** @internal Value the reflecting getter reports while the attribute is absent. */
  default?: boolean;
  /** Config key the attribute feeds at creation. Omitted: the attribute is not passed to the factory. */
  config?: string;
  /** Applies a change after creation. Omitted, or when it returns false: the component is recreated. */
  update?: (component: C, value: AttributeValue, host: HTMLElement) => unknown;
  /**
   * False: the element itself resolves the attribute, so a new element does
   * not read its configured default and removing the attribute does not either.
   */
  global?: boolean;
}

export interface PropertySpec<C> {
  get: (component: C) => unknown;
  set: (component: C, value: unknown) => void;
  /** Config key a value set before creation feeds. */
  config?: string;
}

export interface EventSpec {
  /** Maps the factory payload to the event's `detail`. Default: the payload. */
  detail?: (payload: unknown) => unknown;
  /**
   * The event reports a change of state beside the model (`open`,
   * `expanded`), not of the model: dispatching it leaves the element clean.
   */
  state?: boolean;
  /** @internal Development diagnostic for a direct application listener. */
  listen?: (host: HTMLElement) => void;
}

export interface SlotSpec<C = unknown> {
  /** Attribute whose text is the slot's fallback content. */
  attribute: string;
  /**
   * The config key that takes the text or a node (`text`, `label`): the
   * element passes its `<slot>` there and the factory places it.
   */
  config: string;
  /**
   * Places a slot into an already-built component without recreating it.
   * Omitted: the element recreates the component when late content or a
   * first fallback attribute arrives.
   */
  place?: (component: C, slot: HTMLSlotElement) => void;
}

export interface FormSpec<C> {
  /**
   * The value submitted with the form under the host's `name`; FormData
   * submits its own entries instead (several values); null submits nothing.
   */
  value: (component: C, host: HTMLElement) => string | FormData | null;
  /** The inner control whose validity the element reports. */
  control?: (component: C) => HTMLInputElement | HTMLTextAreaElement | null;
  /** Events after which the form value is read again. */
  events?: readonly string[];
  /** Called when a `<label for>` or the host itself is clicked. */
  activate?: (component: C) => void;
  /**
   * The state the browser keeps for the control, to hand back through
   * `restore` when it restores the form (history navigation, autofill).
   */
  state?: (component: C, host: HTMLElement) => string | null;
  /** Whether a restoration state may be applied to this host. */
  acceptsState?: (host: HTMLElement, component: C | null, state?: string) => boolean;
  restore?: (component: C, state: string) => void;
  disable?: (component: C, disabled: boolean) => void;
  /**
   * Puts the host back to its reset state before the rebuild from attributes:
   * for a control whose default is an attribute the component changes as the
   * user moves it.
   */
  reset?: (component: C, host: HTMLElement) => void;
}

/** What a spec's `setup` sees of the element. */
export interface ElementHost<C extends ElementComponent> extends HTMLElement {
  /** The factory instance, while connected. */
  readonly component: C | null;
  readonly internals: ElementInternals | null;
  /** The model was changed by the user or by script: its attributes no longer move it. */
  readonly dirty: boolean;
}

/**
 * What `defineElement` builds an element from: its name, the factory, the
 * styles its shadow root adopts, and how attributes, properties, slots,
 * events and the form map onto the component.
 *
 * @experimental The element authoring API (`defineElement`, `ElementSpec`,
 * `registerStyles`, `hasStyles`, `SHADOW_BASE_STYLES`) is outside semantic
 * versioning in 3.x: it may change in a minor release. The elements the
 * library defines, and their attributes, properties and events, are not.
 */
export interface ElementSpec<C extends ElementComponent> {
  /** Name after the prefix: "switch" registers `<m-switch>`. */
  name: string;
  /** The component's key in `setGlobalDefaults`, where it is not `name`. */
  configName?: string;
  create: (config: Config) => C;
  /**
   * Whether renderElement may build this element's shadow root. Defaults to
   * true. False emits only the host and light DOM; a synchronous predicate
   * can opt out based on the authored host. Browser upgrade is unchanged.
   */
  ssr?: boolean | ((host: HTMLElement) => boolean);
  /** Style entries, in cascade order. */
  styles: readonly string[];
  /** CSS for the host, after the shared host rules. */
  hostStyles?: string;
  /**
   * A boolean attribute the host carries from the moment it connects, whatever
   * the tag prefix it was registered under. The library's sheets are built
   * once and cannot know the prefix a page chose, so a compound selector
   * that must recognise one of its own hosts — `::slotted([data-…])` in
   * another element's sheet, which cannot spell the tag — matches this
   * instead. Server rendering writes it into the declarative markup too, so
   * it is there at first paint, before upgrade. The attribute is the
   * library's own, in its reserved `data-mtrl-*` namespace: it is set on
   * connection (and again on reconnect) but not observed, so a consumer that
   * removes it while the host stays connected also removes the matching until
   * the host reconnects. Do not mutate it.
   *
   * @internal Not part of the public API and may change without notice.
   */
  marker?: string;
  attributes?: Record<string, AttributeSpec<C>>;
  properties?: Record<string, PropertySpec<C>>;
  methods?: readonly string[];
  /**
   * The live property two-way binding drives (`v-model`, Svelte's `bind:`).
   * Its attribute (the kebab-cased name) is its default: see `defaults`.
   */
  model?: string;
  /**
   * Live properties beyond `model` whose attribute is their default the same
   * way (the slider's `secondValue` and `second-value`). A change of such an
   * attribute moves the live state until the element is dirty, and a form
   * reset returns to it.
   */
  defaults?: readonly string[];
  events?: Record<string, EventSpec>;
  slot?: SlotSpec<C>;
  /** One direct child position, independent of the default label slot. */
  directSlot?: { name: string; sync: (host: HTMLElement, component: C, labelled: boolean) => void };
  /**
   * The named slots the element reads: a child with `slot="<name>"` goes
   * there. Declared `as const`, so the adapters type them (a Svelte snippet,
   * a Vue slot) and describe() lists them. check-elements proves each is
   * read and none other is.
   */
  slots?: readonly string[];
  form?: FormSpec<C>;
  /** Extra config read from the host, such as children. */
  config?: (host: HTMLElement) => Config;
  /** Wiring that lives as long as one component. Cleanup receives true when a rebuild saves live state. */
  setup?: (host: ElementHost<C>, component: C) => ((rebuilding?: boolean) => void) | void;
  /**
   * React to the host's children changing. `true` recreates the component; a
   * function updates it in place and returns false when it cannot, which
   * falls back to recreating.
   */
  observeChildren?: boolean | ((host: ElementHost<C>, component: C) => boolean);
  /**
   * What the element keeps when it is defined over server-rendered markup a
   * person has already used: focus on a control the component can name by a
   * stable key, offsets of its scrollers, or changes to its checked state.
   */
  keep?: Keeping;
}

export interface DefineOptions {
  /** Tag prefix, without the dash. Default "m". */
  prefix?: string;
}

export { DEFAULT_PREFIX };

/**
 * Global base styles components rely on, which a shadow root does not inherit.
 * Registered under these names like the component entries.
 *
 * @experimental The element authoring API (`defineElement`, `ElementSpec`,
 * `registerStyles`, `hasStyles`, `SHADOW_BASE_STYLES`) is outside semantic
 * versioning in 3.x: it may change in a minor release. The elements the
 * library defines, and their attributes, properties and events, are not.
 */
export const SHADOW_BASE_STYLES = ["ripple"] as const;

/**
 * The sheet every shadow root adopts first. The reduced-motion rule is the
 * document reset's (styles/base/_reset.scss), which does not match inside a
 * shadow tree: transitions are limited to the fades, animations end at once
 * Test/styles/reduced-motion.test.ts keeps the two copies equal.
 * @internal
 */
const BASE_HOST_DISPLAY = ":host{display:inline-block}";
const BASE_HOST_ALWAYS =
  ":host([hidden]){display:none}*,*::before,*::after{box-sizing:border-box}" +
  "@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-property:opacity,color,background-color,border-color,box-shadow,visibility!important;scroll-behavior:auto!important}}";
export const BASE_HOST_STYLES = BASE_HOST_DISPLAY + BASE_HOST_ALWAYS;

/**
 * True when `hostStyles` carries an unconditional top-level rule with the bare
 * `:host` selector whose block declares `display` — the element's own default
 * display. Only such a rule counts: inside an at-rule block the declaration is
 * conditional, and a conditional (`:host([dir])`) or descendant
 * (`:host .label`) selector leaves the base declaration as the element's
 * default elsewhere — neither makes it dead. Nested content inside the host block (an at-rule or a
 * nesting selector) disqualifies it too, conservatively: with nesting present
 * the base stays provably correct for the states the nested rules govern.
 */
const ownsHostDisplay = (hostStyles: string): boolean => {
  // Comments and strings are scanned out first: a comment can carry a
  // `}:host{display:…}` that no rule contains, and a quoted brace or
  // semicolon would skew both the depth count and the declaration match.
  const css = hostStyles
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, "");
  let depth = 0;
  for (let i = 0; i < css.length; i++) {
    const char = css[i]!;
    if (char === "{") { depth++; continue; }
    if (char === "}") { depth--; continue; }
    if (char !== ":" || depth !== 0 || !css.startsWith(":host", i)) continue;
    // The selector must be the bare `:host` (not `:host(…)` or `:host .x`)
    // starting its own top-level rule (not a compound like `x :host`).
    let block = i + 5;
    while (/\s/.test(css[block] ?? "")) block++;
    if (css[block] !== "{") continue;
    let before = i;
    while (before > 0 && /\s/.test(css[before - 1]!)) before--;
    if (before > 0 && css[before - 1] !== "}") continue;
    // Conservative: only a closed, unnested block counts. A nested block —
    // a nested at-rule or a nesting selector like `&[open]` — governs some
    // states and not others, so beside it the base stays provably correct.
    let flat = "";
    let closed = false;
    for (let j = block + 1; j < css.length; j++) {
      const char2 = css[j]!;
      if (char2 === "}") { closed = true; break; }
      if (char2 === "{") { flat = ""; break; }
      flat += char2;
    }
    if (closed && /(?:^|;)\s*display\s*:/.test(flat)) return true;
  }
  return false;
};

/**
 * Internal shared host CSS, in browser cascade order. Beside a bare `:host`
 * display rule the base display declaration is dead (the later rule wins at
 * equal specificity) and would ride in every server-rendered root's inline
 * sheet, so it is not shipped for such an element — today the button (#42)
 * and the switch, whose inline-flex rule has made it dead since it landed.
 */
export const hostStyleText = (spec: { hostStyles?: string }): string => {
  const own = spec.hostStyles ?? "";
  return (ownsHostDisplay(own) ? BASE_HOST_ALWAYS : BASE_HOST_STYLES) + own;
};

// ---------------------------------------------------------------------------
// Types derived from a spec, for the elements and the framework adapters.

type Camel<S extends string> = S extends `${infer H}-${infer T}` ? `${H}${Capitalize<Camel<T>>}` : S;
type ValueOf<T> = T extends "boolean" | "boolean-value" ? boolean : T extends "number" ? number : string;
type Get<S, K extends string> = S extends { [P in K]: infer V } ? V : Record<never, never>;

/** Attributes as properties, camelCased: `supporting-text` is `supportingText`. */
export type ElementAttributes<S> = {
  [K in keyof Get<S, "attributes"> & string as Camel<K>]?: Get<S, "attributes">[K] extends { type: infer T }
    ? T extends "tokens" ? readonly string[] : ValueOf<T>
    : never;
};

/**
 * Attributes as markup writes them (`supporting-text`), for a bare `m-*` tag
 * in JSX (`material/react/jsx`, `material/solid/jsx`).
 */
export type ElementMarkup<S> = {
  [K in keyof Get<S, "attributes"> & string]?: Get<S, "attributes">[K] extends { type: infer T } ? ValueOf<T> : never;
} & ElementSlotText<S>;

/** Live-state properties, typed by their getter. */
export type ElementProperties<S> = {
  [K in keyof Get<S, "properties"> & string]?: Get<S, "properties">[K] extends { get: (c: never) => infer R }
    ? R
    : unknown;
};

/** The slot's fallback-text attribute, when the spec has one. */
export type ElementSlotText<S> = S extends { slot: { attribute: infer A extends string } }
  ? string extends A
    ? Record<never, never> // a widened name would become an index signature: declare it `as const`
    : { [K in A]?: string }
  : Record<never, never>;

/** Event names to their `CustomEvent`, typed by the spec's `detail` mapper. */
export type ElementEvents<S> = {
  [K in keyof Get<S, "events"> & string]: CustomEvent<
    Get<S, "events">[K] extends { detail: (p: never) => infer D } ? D : unknown
  >;
};

/** Methods the element forwards to its component. */
export type ElementMethods<S, C> = S extends { methods: readonly (infer M)[] }
  ? string extends M
    ? Record<never, never> // a widened list names no method in particular: declare it `as const`
    : { [K in M & keyof C & string]: C[K] extends (...args: infer A) => unknown ? (...args: A) => unknown : never }
  : Record<never, never>;

/**
 * Every property an element instance has, beyond HTMLElement's. A live-state
 * property replaces the attribute of the same name: the `checked` property is
 * the switch's current state, the `checked` attribute only its default.
 */
export type ElementProps<S> = Omit<ElementAttributes<S>, keyof ElementProperties<S>> &
  ElementProperties<S> &
  ElementSlotText<S>;

/** The names of the element's named slots, from its spec's `slots`. */
export type ElementSlots<S> = S extends { slots: readonly (infer N extends string)[] } ? N : never;

/** A named slot as a prop name (`header-action` → `headerAction`), for adapters whose slots are props. */
export type ElementSlotProp<S> = Camel<ElementSlots<S>>;

/** An element instance, as a ref or `document.querySelector` returns it. */
export type ElementInstance<S, C extends ElementComponent> = ElementHost<C> & ElementProps<S> & ElementMethods<S, C>;

// ---------------------------------------------------------------------------

/** @internal */
export const camel = (name: string): string => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const read = (host: HTMLElement, name: string, type: AttributeType): AttributeValue => {
  const raw = host.getAttribute(name);
  if (type === "boolean") return raw !== null;
  if (raw === null) return null;
  if (type === "boolean-value") return raw !== "false";
  if (type === "tokens") return raw.match(/[^\t\n\f\r ]+/g) ?? [];
  if (type === "number") {
    const n = Number(raw);
    return Number.isNaN(n) ? null : n;
  }
  return raw;
};

/**
 * The value a removed value-bearing attribute falls back to: the configured default
 * (`setGlobalDefaults`), as for a new element, in the attribute's own type.
 * Undefined when there is none, or none an attribute could carry, and for an
 * on/off attribute, whose absence is a value of its own.
 */
const configured = <C extends ElementComponent>(spec: ElementSpec<C>, { config, type, global }: AttributeSpec<C>): AttributeValue | undefined => {
  // An on/off attribute says off by being absent, whatever the default is.
  if (!config || global === false || type === "boolean") return undefined;
  const value = (getComponentDefaults((spec.configName ?? spec.name) as keyof ComponentConfigMap) as Config)[config];
  if (value === undefined || value === null) return undefined;
  if (type === "boolean-value") return !!value;
  if (type === "tokens" && Array.isArray(value)) return value as string[];
  if (typeof value === "object" || typeof value === "function") return undefined;
  return type === "number" ? Number(value) : type === "tokens" ? String(value).split(/\s+/) : String(value);
};

/**
 * Writes a property to its attribute. A boolean is present for any value but
 * `false`, `null` and `undefined`, so `""` (how server-rendered markup and
 * framework adapters spell a present boolean) reads as true.
 */
const write = (host: HTMLElement, name: string, type: AttributeType, value: unknown): void => {
  if (type === "boolean") host.toggleAttribute(name, value !== false && value !== null && value !== undefined);
  else if (value === null || value === undefined) host.removeAttribute(name);
  else if (type === "boolean-value") host.setAttribute(name, value === false || value === "false" ? "false" : "");
  else if (type === "tokens" && Array.isArray(value)) host.setAttribute(name, value.join(" "));
  else host.setAttribute(name, String(value));
};

const classPrefix = (): string => `${PREFIX}-`;

/** A character the HTML class attribute separates tokens on. */
const isSpaceCode = (code: number): boolean =>
  code === 32 || code === 9 || code === 10 || code === 12 || code === 13;

/** Shared empties: an element that never used them allocates nothing. */
const noop = (): void => {};
const STATE_PREFIX = "\x1em1:";
const STATE_END = "\x1f";
const decodeState = (state: string, tag: string): string | null => {
  const expected = STATE_PREFIX + tag + STATE_END;
  if (state.startsWith(expected)) return state.slice(expected.length);
  return state.startsWith(STATE_PREFIX) ? null : state;
};
const noEntries: ReadonlyArray<readonly [string, unknown]> = [];
const noCleanup: ReadonlyArray<() => void> = [];
const noOffs: ReadonlyArray<[Subscribable, string, (payload: never) => void]> = [];

/**
 * The `part` value a class attribute names: its BEM classes without the
 * prefix, a block class by its block (`mtrl-button` is `button`,
 * `mtrl-ripple` is `ripple`) and an element class by its element
 * (`mtrl-button__icon` is `icon`, `mtrl-switch__track` is `track`). Modifiers
 * (`--`) and unprefixed state classes name no part. The attribute is read in
 * place: the token list `classList` builds for it costs more than this walk.
 */
const classPartValue = (classes: string): string => {
  const prefix = classPrefix();
  const names: string[] = [];
  let i = 0;
  while (i < classes.length) {
    while (i < classes.length && isSpaceCode(classes.charCodeAt(i))) i++;
    const start = i;
    // A modifier names no part: its token holds two consecutive dashes. The
    // loop below already visits every character, so it counts them in place.
    let modifier = false;
    let previous = 0;
    while (i < classes.length) {
      const code = classes.charCodeAt(i);
      if (isSpaceCode(code)) break;
      if (code === 45 && previous === 45) modifier = true;
      previous = code;
      i++;
    }
    if (i === start || modifier || !classes.startsWith(prefix, start)) continue;
    const at = classes.indexOf("__", start + prefix.length);
    const part = at >= 0 && at < i ? classes.slice(at + 2, i) : classes.slice(start + prefix.length, i);
    if (!names.includes(part)) names.push(part);
  }
  return names.join(" ");
};

/**
 * `part` values by class attribute text. Instances of a component repeat the
 * same few attributes, so the walk runs once per distinct text; the key is
 * the current value, so a node whose class changes recomputes. Bounded, so a
 * page writing unique class strings cannot grow it without limit.
 */
const partValues = new Map<string, string>();

const partValueOf = (node: Element): string => {
  const classes = node.getAttribute("class");
  if (classes === null) return "";
  const cached = partValues.get(classes);
  if (cached !== undefined) return cached;
  const value = classPartValue(classes);
  if (partValues.size >= 1024) partValues.clear();
  partValues.set(classes, value);
  return value;
};

/** Whether `value` holds `token` as one of its space-separated parts. */
const hasPartToken = (value: string, token: string): boolean =>
  value === token || value.startsWith(`${token} `) || value.includes(` ${token} `) || value.endsWith(` ${token}`);

const isDeclarativeTemplate = (node: Node): boolean =>
  node.nodeType === 1 && (node as Element).localName === "template" && (node as Element).hasAttribute("shadowrootmode");

const removeDeclarativeTemplates = (host: HTMLElement): void => {
  // Walk the element siblings in place: the snapshot array was allocated on
  // every connection, including hosts that only hold a text label.
  for (let child = host.firstElementChild; child; ) {
    const next = child.nextElementSibling;
    if (isDeclarativeTemplate(child)) child.remove();
    child = next;
  }
};

const hasContent = (host: HTMLElement, directSlot?: string): boolean => {
  // The same test without the childNodes snapshot array.
  for (let node = host.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 1) {
      if (!isDeclarativeTemplate(node) && (!directSlot || (node as Element).getAttribute("slot") !== directSlot)) return true;
    } else if (node.nodeType === 3 && (node.textContent ?? "").trim() !== "") {
      return true;
    }
  }
  return false;
};

/** Whether the host has a text node child, even an empty or whitespace-only one. */
const hasTextNode = (host: HTMLElement): boolean => {
  for (let node = host.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 3) return true;
  }
  return false;
};

/** A default slot takes empty text nodes, which hide its fallback; this name keeps them out. */
const FALLBACK_SLOT_NAME = "__mtrl-fallback";

/** @internal The server-rendered properties edited before the adapter took ownership. */
export const hydrationEdits = new WeakMap<HTMLElement, readonly string[] | null>();
const hydrationDefaults = new WeakMap<HTMLElement, readonly unknown[]>();

/** @internal Ends the handoff so subsequent updates belong to the adapter. */
export const finishHydration = (host: HTMLElement): void => {
  if (hydrationDefaults.delete(host)) hydrationEdits.set(host, null);
};

export const sameModelValue = (previous: unknown, current: unknown): boolean =>
  Object.is(previous, current) ||
  (Array.isArray(previous) && Array.isArray(current) && previous.length === current.length &&
    previous.every((value, i) => Object.is(value, current[i])));

/** A presence attribute whose absent value can come from component defaults. */
export const isConfiguredBoolean = ({ type, config, global }: Pick<AttributeSpec<ElementComponent>, "type" | "config" | "global">): boolean =>
  type === "boolean" && !!config && global !== false;

// Only hosts with an explicit false override need persistent storage.
const booleanOff = new WeakMap<HTMLElement, Set<string>>();
const clearingBoolean = new WeakMap<HTMLElement, string>();

const rememberBooleanOff = (host: HTMLElement, name: string): void => {
  let names = booleanOff.get(host);
  if (!names) booleanOff.set(host, (names = new Set()));
  names.add(name);
};

/** Records a component's own state when reflecting a configured presence attribute. */
export const reflectConfiguredBoolean = (host: HTMLElement, name: string, value: boolean): void => {
  // Removal normally records the override in the attribute callback. If an
  // app default opened the component, there may be no attribute to remove.
  if (!value && !host.hasAttribute(name) && Reflect.get(host, camel(name)) === true) {
    rememberBooleanOff(host, name);
  }
  host.toggleAttribute(name, value);
};

/** The element class for a spec. Called on first use, never at import. */
export const createElementClass = <C extends ElementComponent>(spec: ElementSpec<C>): CustomElementConstructor => {
  const staticServer = hasStaticServerMount(spec);
  // The live properties an attribute is the default of, and those attributes.
  const backed = [...(spec.model ? [spec.model] : []), ...(spec.defaults ?? [])];
  const backing = new Set(backed.map(kebab));
  const configName = (spec.configName ?? spec.name) as keyof ComponentConfigMap;
  const reflectsConfiguredBoolean = (name: string, attribute: AttributeSpec<C>): boolean =>
    isConfiguredBoolean(attribute) && !spec.properties?.[camel(name)];
  const booleanDefault = (attribute: AttributeSpec<C>): boolean | undefined => {
    const value = (getComponentDefaults(configName) as Config)[attribute.config!];
    return typeof value === "boolean" ? value : undefined;
  };
  const forgetBooleanOff = (host: HTMLElement, name: string): boolean => {
    const names = booleanOff.get(host);
    if (!names?.delete(name)) return false;
    if (names.size === 0) booleanOff.delete(host);
    return true;
  };

  class MElement extends HTMLElement implements ElementHost<C> {
    static formAssociated = !!spec.form;
    static observedAttributes = [
      ...Object.keys(spec.attributes ?? {}),
      ...(spec.slot ? [spec.slot.attribute] : []),
    ];

    component: C | null = null;
    readonly internals: ElementInternals | null;

    /** Values set before the component exists; allocated on the first one. */
    #pending: Map<string, unknown> | null = null;
    #restoreState: string | null = null;
    #kept: Upgrade | null = null;
    #silent = 0;
    /** The model was changed by the user or by script: its attributes no longer move it. */
    #dirty = false;
    /** Teardown callbacks, allocated on the first one. */
    #cleanup: Array<(rebuilding?: boolean) => void> | null = null;
    /** Event subscriptions to undo at teardown, without a closure per event. */
    #offs: Array<[Subscribable, string, (payload: never) => void]> | null = null;
    #unfollow: () => void = noop;
    #observer: MutationObserver | null = null;
    #parts: MutationObserver | null = null;
    #slot: HTMLSlotElement | null = null;

    get dirty(): boolean {
      return this.#dirty;
    }

    /** One dirty marker for every instance: the host is the listener's current target. */
    static #userChanged(event: Event): void {
      const host = event.currentTarget as MElement;
      if (event.target === host) {
        host.#dirty = true;
        host.#keepHydrationEdit();
      }
    }

    #keepHydrationEdit(): void {
      const defaults = hydrationDefaults.get(this);
      if (defaults) {
        hydrationEdits.set(this, backed.filter((name, i) => !sameModelValue(defaults[i], this.getProperty(name))));
      }
    }

    /**
     * One children callback for every instance. A record's target is the
     * mutated node — the host itself for root childList, a descendant for
     * characterData and subtree records — so the host is resolved from the
     * observer, which observes exactly this one host; a review asserts no
     * second observe() call is ever added to this observer.
     */
    static #observerHosts = new WeakMap<MutationObserver, MElement>();
    static #childrenChanged(records: MutationRecord[], observer: MutationObserver): void {
      const host = MElement.#observerHosts.get(observer)!;
      if (spec.directSlot && records.every(record => record.type === "attributes" && record.target.parentNode !== host)) return;
      removeDeclarativeTemplates(host);
      const observe = spec.observeChildren;
      // Declarations changing is not the user: what the update makes the
      // factory emit (a removed chip's `remove`) is not re-dispatched.
      let updated = false;
      const component = host.component;
      if (typeof observe === "function" && component) {
        host.#quietly(() => {
          updated = observe(host, component);
        });
      }
      if (updated) {
        host.#syncForm(); // an in-place update can change the form value (a removed selection)
        return;
      }
      if (observe) host.#rebuild(true);
      else if (spec.slot && !host.#slot && hasContent(host, spec.directSlot?.name)) {
        if (!host.#placeSlot(host.getAttribute(spec.slot.attribute) ?? "")) host.#rebuild(true);
      }
      // A slot that already exists is not rebuilt. Light DOM added or
      // removed still changes whether the icon is the control's only name,
      // and whether empty text must not hide the label fallback.
      else if (host.#slot || spec.directSlot) {
        if (host.#slot) host.#syncSlotName();
        host.#syncIcon();
      }
    }

    /** One parts walk for every instance: the host names the nodes it walks. */
    static #nameAll(host: MElement, node: Element): void {
      host.#namePart(node);
      for (let child = node.firstElementChild; child; child = child.nextElementSibling) MElement.#nameAll(host, child);
    }

    /**
     * One parts callback for every instance. A record's target is the parent
     * the nodes were added to, not the observed root, so the host is resolved
     * from the observer, which observes exactly this one shadow root; a
     * review asserts no second observe() call is ever added to this observer.
     */
    static #partsHosts = new WeakMap<MutationObserver, MElement>();
    static #partsChanged(records: MutationRecord[], observer: MutationObserver): void {
      const host = MElement.#partsHosts.get(observer)!;
      for (const record of records) {
        const added = record.addedNodes;
        for (let i = 0; i < added.length; i++) {
          const node = added[i];
          if (node && node.nodeType === 1) MElement.#nameAll(host, node as Element);
        }
      }
    }

    /** One activate listener for every instance: the host is the current target. */
    static #activateClicked(event: MouseEvent): void {
      const host = event.currentTarget as MElement;
      if (event.composedPath()[0] === host) spec.form?.activate?.(host.component as C);
    }


    constructor() {
      super();
      // A declarative root is emptied by attachShadow: note first what the
      // person did in it. An element created by script has none.
      const declared = spec.keep ? this.shadowRoot : null;
      if (declared && spec.keep) this.#kept = spec.keep.capture(declared, () => { this.#kept = null; });
      this.attachShadow({ mode: "open", delegatesFocus: true });
      this.internals = spec.form && typeof this.attachInternals === "function" ? this.attachInternals() : null;
      if (backed.length && (!staticServer || !isServerDocument(this.ownerDocument))) {
        // Every event the host dispatches, from the factory or a spec's setup,
        // reports a user change: silent changes dispatch nothing. A state
        // event reports one beside the model.
        for (const [event, eventSpec] of Object.entries(spec.events ?? {})) {
          if (eventSpec.state) continue;
          this.addEventListener(event, MElement.#userChanged);
        }
      }
    }

    [MOUNT](): void {
      this.connectedCallback();
      this.#exposeParts(this.shadowRoot as ShadowRoot);
    }

    [DISPOSE](): void {
      this.#teardown();
    }

    connectedCallback(): void {
      // Not in the constructor, which must not gain attributes; and a host is
      // never styled before it is connected.
      if (spec.marker) this.toggleAttribute(spec.marker, true);
      removeDeclarativeTemplates(this);
      this.#upgradeProperties();
      if (!this.component) this.#build();
      // A host that kept its component was moved, or was built before it was
      // connected: its direction is the new place's.
      else this.#followDirection();
    }

    disconnectedCallback(): void {
      // A move is a disconnect then a connect in the same task: keep the component.
      queueMicrotask(() => {
        if (this.isConnected) return;
        // Keep dirty form models on the host until its next build.
        if (spec.form && this.#dirty && this.component) {
          for (const name of backed) this.#queue(name, this.getProperty(name));
        }
        this.#teardown();
      });
    }

    attributeChangedCallback(name: string, previous: string | null, next: string | null): void {
      if (previous === next) return;
      const attribute = spec.attributes?.[name];
      const clearing = clearingBoolean.get(this) === name;
      if (attribute && reflectsConfiguredBoolean(name, attribute)) {
        if (next !== null) forgetBooleanOff(this, name);
        else if (!clearing && booleanDefault(attribute) !== undefined) rememberBooleanOff(this, name);
      }
      if (!this.component) {
        if (!(this.#dirty && backing.has(name))) {
          const property = attribute?.property ?? camel(name);
          if (spec.properties?.[property]) {
            this.#pending?.delete(property);
            if (next === null && attribute?.type === "boolean" && booleanDefault(attribute)) this.#queue(property, false);
          }
        }
        return;
      }
      if (spec.slot && name === spec.slot.attribute) {
        // The slot's fallback text; place in place when the spec supports it, else rebuild.
        if (this.#slot) {
          this.#slot.textContent = next ?? "";
          this.#syncSlotName();
          this.#syncIcon();
        } else if (next && !this.#placeSlot(next)) this.#rebuild(true);
        return;
      }
      if (!attribute) return;
      const fallback = next === null ? (clearing ? booleanDefault(attribute) : configured(spec, attribute)) : undefined;
      this.#applyAttribute(name, attribute, fallback ?? read(this, name, attribute.type));
    }

    #applyAttribute(name: string, attribute: AttributeSpec<C>, value: AttributeValue): void {
      // A default no longer moves a dirty state; a reset reads it again.
      if (!this.component || (this.#dirty && backing.has(name))) return;
      // Removing the host's disabled attribute need not change the fieldset's state.
      if (name === "disabled" && value === false && this.matches(":disabled")) value = true;
      if (attribute.update) {
        let updated: unknown;
        this.#quietly(() => {
          updated = attribute.update?.(this.component as C, value, this);
        });
        if (updated === false) this.#rebuild(true);
        else this.#syncForm();
      } else {
        this.#rebuild(true, camel(name));
      }
    }

    static writeBoolean(host: MElement, name: string, attribute: AttributeSpec<C>, value: unknown): void {
      const fallback = booleanDefault(attribute);
      const present = host.hasAttribute(name);
      if (value === false) {
        const wasOff = booleanOff.get(host)?.has(name);
        if (fallback !== undefined) rememberBooleanOff(host, name);
        if (present) host.removeAttribute(name);
        else if (fallback === true && !wasOff) host.#applyAttribute(name, attribute, false);
        return;
      }

      const wasOff = forgetBooleanOff(host, name);
      if (value != null) {
        host.toggleAttribute(name, true);
      } else if (present) {
        // Clearing a property restores the default; an HTML removal still says off.
        clearingBoolean.set(host, name);
        try {
          host.removeAttribute(name);
        } finally {
          clearingBoolean.delete(host);
        }
      } else if (wasOff && fallback === true) {
        host.#applyAttribute(name, attribute, true);
      }
    }

    // Form-associated callbacks; only reached when the spec has a form.

    formResetCallback(): void {
      // Attributes are the defaults: rebuilding from them is the reset.
      this.#dirty = false;
      this.#pending = null;
      if (this.component) this.#quietly(() => spec.form?.reset?.(this.component as C, this));
      this.#rebuild(false);
    }

    formStateRestoreCallback(state: unknown): void {
      const form = spec.form;
      if (typeof state !== "string" || !form?.restore) return;
      const decoded = decodeState(state, this.localName);
      if (decoded === null || form.acceptsState?.(this, this.component, decoded) === false) return;
      if (!this.component) {
        this.#restoreState = decoded; // applied once the component is built
        return;
      }
      this.#quietly(() => form.restore?.(this.component as C, decoded));
      this.#dirty = true; // a restored state is the user's, as natively
      this.#keepHydrationEdit();
      this.#syncForm();
    }

    formDisabledCallback(disabled: boolean): void {
      const form = spec.form;
      if (!this.component || !form?.disable) return;
      // The browser reports the attribute and fieldset, not an app default.
      // A live property can still reflect the fieldset we are leaving.
      const attribute = spec.attributes?.disabled;
      const effective = disabled || !!(attribute && reflectsConfiguredBoolean("disabled", attribute) && Reflect.get(this, "disabled"));
      this.#quietly(() => form.disable?.(this.component as C, effective));
      // Releasing a fieldset can restore a value or validity without an edit.
      // A disabled build already syncs after applying the fieldset state.
      if (!disabled) this.#syncForm(true);
    }

    getProperty(name: string): unknown {
      const property = spec.properties?.[name];
      if (!property) return undefined;
      return this.component ? property.get(this.component) : this.#pending?.get(name);
    }

    /** Holds a value until the component exists to receive it. */
    #queue(name: string, value: unknown): void {
      (this.#pending ??= new Map()).set(name, value);
    }

    setProperty(name: string, value: unknown): void {
      const property = spec.properties?.[name];
      if (!property) return;
      if (backed.includes(name)) this.#dirty = true;
      if (!this.component) {
        this.#queue(name, value);
        return;
      }
      this.#quietly(() => property.set(this.component as C, value));
      this.#syncForm();
    }

    callMethod(name: string, args: unknown[]): unknown {
      const component = this.component as unknown as Record<string, unknown> | null;
      const method = component?.[name];
      if (typeof method !== "function") return undefined;
      const before = backed.map((property) => this.getProperty(property));
      const result = (method as (...a: unknown[]) => unknown).apply(component, args);
      // A method that moves the model (`toggle()`, `select()`) sets it by script.
      if (backed.some((property, i) => this.getProperty(property) !== before[i])) this.#dirty = true;
      this.#syncForm();
      return result === component ? this : result;
    }

    /** Runs `fn` without re-dispatching the events it causes. */
    #quietly(fn: () => void): void {
      this.#silent++;
      try {
        fn();
      } finally {
        this.#silent--;
      }
    }

    /** Reads a property as set before the element was upgraded, then routes it through the setter. */
    #upgradeProperties(): void {
      const names = [
        ...Object.keys(spec.attributes ?? {}).map(camel),
        ...Object.keys(spec.properties ?? {}),
        ...(spec.slot ? [camel(spec.slot.attribute)] : []),
      ];
      const self = this as unknown as Record<string, unknown>;
      for (const name of names) {
        if (Object.prototype.hasOwnProperty.call(this, name)) {
          const value = self[name];
          delete self[name];
          self[name] = value;
        }
      }
    }

    #config(): Config {
      const config: Config = {};
      const off = booleanOff.get(this);
      for (const [name, attribute] of Object.entries(spec.attributes ?? {})) {
        if (!attribute.config) continue;
        const value = read(this, name, attribute.type);
        if (value !== null && (value !== false || attribute.type === "boolean-value" || off?.has(name))) {
          config[attribute.config] = value;
        }
      }
      if (spec.slot) {
        // The factory places the slot where its text goes; the attribute is
        // the slot's fallback, shown when the element has no content.
        const text = this.getAttribute(spec.slot.attribute);
        const content = hasContent(this, spec.directSlot?.name);
        if (text || content) {
          const slot = this.#createSlot(text ?? "", !content && hasTextNode(this));
          config[spec.slot.config] = slot;
          this.#slot = slot;
        }
      }
      Object.assign(config, spec.config?.(this));
      for (const [name, property] of Object.entries(spec.properties ?? {})) {
        const pending = this.#pending;
        if (property.config && pending?.has(name)) {
          config[property.config] = pending.get(name);
          pending.delete(name);
        }
      }
      return config;
    }

    #createSlot(fallback: string, fallbackOnly = false): HTMLSlotElement {
      const slot = document.createElement("slot");
      if (fallback) slot.textContent = fallback;
      if (fallbackOnly) slot.setAttribute("name", FALLBACK_SLOT_NAME);
      // The factory reads the icon before this slot is in the shadow root.
      // The host's light DOM is what the slot will show.
      bindSlotHost(slot, this);
      return slot;
    }

    #placeSlot(fallback: string): boolean {
      if (!spec.slot?.place || !this.component || this.#slot) return false;
      const slot = this.#createSlot(fallback, !hasContent(this, spec.directSlot?.name) && hasTextNode(this));
      spec.slot.place(this.component, slot);
      if (!this.component.element.contains(slot)) return false;
      this.#slot = slot;
      this.#syncIcon();
      if (slot.parentElement) this.#namePart(slot.parentElement);
      return true;
    }

    /**
     * Empty or whitespace-only text nodes are assigned to a default slot and
     * hide its fallback. While only those are present, give the slot an
     * internal name so the fallback shows; when real content arrives (or the
     * text is filled), make it the default slot again.
     */
    #syncSlotName(): void {
      const slot = this.#slot;
      if (!slot) return;
      if (!hasContent(this, spec.directSlot?.name) && hasTextNode(this)) {
        if (slot.getAttribute("name") !== FALLBACK_SLOT_NAME) slot.setAttribute("name", FALLBACK_SLOT_NAME);
      } else if (slot.getAttribute("name") === FALLBACK_SLOT_NAME) {
        slot.removeAttribute("name");
      }
    }

    /** The icon decoration, once a placed slot can see the host's light DOM. */
    #syncIcon(): void {
      if (!this.component) return;
      if (spec.directSlot) {
        const labelled = hasContent(this, spec.directSlot.name) || !!this.#slot?.textContent?.trim();
        spec.directSlot.sync(this, this.component, labelled);
      }
      syncSlottedIcon(this.component.element);
    }

    /** Reads the host's direction where it stands, and follows it until teardown. */
    #followDirection(): void {
      this.#unfollow();
      this.#unfollow = trackDirection(this, true);
    }

    #build(): void {
      // On build, which is also the rebuild a live host does: direction is
      // read again after the component it is restyled for exists.
      this.#followDirection();
      const root = this.shadowRoot as ShadowRoot;
      applyStyles(root, [`host:${spec.name}`, ...SHADOW_BASE_STYLES, ...spec.styles]);
      const component = spec.create(this.#config());
      this.component = component;
      // A factory that did not place the slot leaves the element without one.
      if (this.#slot && !component.element.contains(this.#slot)) this.#slot = null;

      root.append(component.element);
      // The factory decides the icon before this append. A slot's assigned
      // nodes are the host's children only once the slot is in this root, so
      // a label that is light-DOM text is visible to the decoration from here.
      this.#syncIcon();
      this.#exposeParts(root);
      const events = component as unknown as Subscribable;

      for (const [event, eventSpec] of Object.entries(spec.events ?? {})) {
        const handler = (payload: never): void => {
          this.#syncForm();
          if (this.#silent) return;
          const detail = eventSpec.detail ? eventSpec.detail(payload) : payload;
          this.dispatchEvent(new CustomEvent(event, { detail, bubbles: true, composed: true }));
        };
        if (/*#__PURE__*/ (() => { try { return process.env.NODE_ENV !== "production"; } catch { return false; } })() && process.env.NODE_ENV !== "production") Object.assign(handler, { __h: this });
        events.on?.(event, handler);
        (this.#offs ??= []).push([events, event, handler]);
      }
      for (const event of spec.form?.events ?? []) {
        if (spec.events?.[event]) continue;
        const handler = (): void => this.#syncForm();
        events.on?.(event, handler);
        (this.#offs ??= []).push([events, event, handler]);
      }

      // Properties set before creation that did not go into the config.
      for (const [name, value] of this.#pending ?? noEntries) {
        const property = spec.properties?.[name];
        if (property) this.#quietly(() => property.set(component, value));
      }
      this.#pending = null;
      if (backed.length && this.hasAttribute(RENDERED_HOST_ATTRIBUTE) &&
          !hydrationDefaults.has(this) && hydrationEdits.get(this) !== null) {
        hydrationDefaults.set(this, backed.map(name => {
          const value = this.getProperty(name);
          return Array.isArray(value) ? [...value] : value;
        }));
      }
      if (this.#restoreState !== null) {
        const state = this.#restoreState;
        this.#restoreState = null;
        if (spec.form?.acceptsState?.(this, component, state) !== false) {
          this.#quietly(() => spec.form?.restore?.(component, state));
          this.#dirty = true;
          this.#keepHydrationEdit();
        }
      }

      if (spec.form?.activate) {
        // A click on the host itself (a <label for> pointing at it) activates the control.
        this.addEventListener("click", MElement.#activateClicked);
        (this.#cleanup ??= []).push(() => this.removeEventListener("click", MElement.#activateClicked));
      }

      const cleanup = spec.setup?.(this, component);
      if (cleanup) (this.#cleanup ??= []).push(cleanup);

      if (!staticServer || !isServerMount(this)) {
        // A definition in <head> runs before the parser reaches the template.
        // Watch even elements with no slot, or with a slot already populated.
        // Content arriving later than creation needs a container the factory builds.
        this.#observer = new MutationObserver(MElement.#childrenChanged);
        MElement.#observerHosts.set(this.#observer, this);
        this.#observer.observe(this, {
          childList: true,
          subtree: !!(spec.observeChildren || spec.slot),
          attributes: !!(spec.observeChildren || spec.directSlot),
          ...(spec.directSlot && !spec.observeChildren ? { attributeFilter: ["slot"] } : {}),
          characterData: !!(spec.observeChildren || spec.slot),
        });
      }

      // The first build over server markup: back on the new nodes what was noted.
      const kept = this.#kept;
      this.#kept = null;
      const restored = kept?.(root);
      // The browser may have reported a disabled fieldset before creation, or
      // the host may have rebuilt while its disabled state stayed the same.
      if (this.matches(":disabled")) this.formDisabledCallback(true);
      if (restored) this.#keepHydrationEdit();
      else this.#syncForm();
      kept?.focus?.(root);
    }

    /**
     * Names the component's pieces as parts (see `classPartValue`); the
     * element holding the slot also takes the slot attribute's name (`label`).
     * Nodes the component adds later are named as they arrive. The observer
     * watches `childList` only, never `class`, so state-class toggles (hover,
     * press, ripple, `--selected`) cost no callback; parts come from block and
     * element classes, which no component swaps on a node it has inserted.
     */
    #namePart(node: Element): void {
      let value = partValueOf(node);
      const alias = spec.slot?.attribute;
      if (alias && this.#slot?.parentElement === node && !hasPartToken(value, alias)) {
        value = value ? `${value} ${alias}` : alias;
      }
      if ((node.getAttribute("part") ?? "") === value) return;
      if (value) node.setAttribute("part", value);
      else node.removeAttribute("part");
    }

    #exposeParts(root: ShadowRoot): void {
      // A depth-first walk over the element links themselves: reading
      // `children` allocates a live collection per node, and `#namePart`
      // writes attributes only, so the links stay valid.
      for (let child = root.firstElementChild; child; child = child.nextElementSibling) MElement.#nameAll(this, child);
      if (staticServer && isServerMount(this)) return;
      this.#parts ??= new MutationObserver(MElement.#partsChanged);
      MElement.#partsHosts.set(this.#parts, this);
      this.#parts.observe(root, { childList: true, subtree: true });
    }

    #teardown(rebuilding?: boolean): void {
      const component = this.component;
      const observer = this.#observer;
      const parts = this.#parts;
      this.#observer = null;
      this.#parts = null;
      let failure: unknown;
      let failed = false;
      const attempt = (cleanup: () => void): void => {
        try { cleanup(); } catch (error) { if (!failed) failure = error; failed = true; }
      };
      attempt(() => observer?.disconnect());
      attempt(() => parts?.disconnect());
      attempt(this.#unfollow);
      for (const [emitter, event, handler] of this.#offs?.splice(0) ?? noOffs) attempt(() => emitter.off?.(event, handler));
      this.#offs = null;
      for (const cleanup of this.#cleanup?.splice(0) ?? noCleanup) attempt(() => cleanup(rebuilding));
      this.#cleanup = null;
      if (component) {
        attempt(() => component.destroy());
        attempt(() => component.element.remove());
      }
      this.component = null;
      this.#slot = null;
      if (failed) throw failure;
    }

    /**
     * Recreates the component, keeping its live state when asked. A clean
     * model's state is its attributes', which the new component reads again.
     */
    #rebuild(keepState: boolean, skipProperty?: string): void {
      if (this.component && keepState) {
        for (const [name, property] of Object.entries(spec.properties ?? {})) {
          if (name === skipProperty) continue;
          if (!this.#dirty && backed.includes(name)) continue;
          this.#queue(name, property.get(this.component));
        }
      }
      this.#teardown(keepState);
      if (this.isConnected) this.#build();
    }

    #syncForm(releasing = false): void {
      const form = spec.form;
      const internals = this.internals;
      if (!form || !internals || !this.component) return;
      const value = form.value(this.component, this);
      if (form.state) {
        const state = form.state(this.component, this);
        internals.setFormValue(value, state === null ? null : STATE_PREFIX + this.localName + STATE_END + state);
      } else internals.setFormValue(value);
      // Not again while it stays valid: setting the validity was most of a
      // property set's cost, and a toggled checkbox that is not required
      // stays valid. The internals say whether they already are;
      // an invalid one is set every time, as its message or flags may change.
      const control = form.control?.(this.component);
      if (control) {
        // A barred control can retain invalid flags with no validation message.
        // A release is not an edit. Keep a host custom error when the control
        // has no error of its own to report, as while the control is barred.
        const validity = control.willValidate ? control.validity : null;
        if (validity && !validity.valid) internals.setValidity(validity, control.validationMessage, control);
        else if (!internals.validity.valid && ((validity && !releasing) || !internals.validity.customError)) internals.setValidity({});
      }
    }
  }

  // Keep the raw-ESM environment probe removable together with this dev-only hook.
  if (/*#__PURE__*/ (() => { try { return process.env.NODE_ENV !== "production"; } catch { return false; } })() && process.env.NODE_ENV !== "production") {
    const add = MElement.prototype.addEventListener;
    MElement.prototype.addEventListener = function (this: MElement, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions): void {
      Reflect.apply(add, this, [type, listener, options]);
      if (listener) spec.events?.[type]?.listen?.(this);
    };
  }

  const proto = MElement.prototype as unknown as Record<string, unknown>;
  for (const [name, attribute] of Object.entries(spec.attributes ?? {})) {
    const property = camel(name);
    if (property in proto || spec.properties?.[property]) continue;
    const configuredBoolean = reflectsConfiguredBoolean(name, attribute);
    Object.defineProperty(proto, property, {
      configurable: true,
      get(this: MElement) {
        if (configuredBoolean) {
          return this.hasAttribute(name) || (!booleanOff.get(this)?.has(name) && booleanDefault(attribute) === true);
        }
        return read(this, name, attribute.type) ?? attribute.default ?? null;
      },
      set(this: MElement, value: unknown) {
        if (configuredBoolean) MElement.writeBoolean(this, name, attribute, value);
        else write(this, name, attribute.type, value);
      },
    });
  }
  if (spec.slot) {
    // The slot's attribute as a property, as `label` on a native <option>: it
    // reads the attribute, else the element's text. Setting it writes the
    // attribute, whose change updates the text.
    const { attribute } = spec.slot;
    const property = camel(attribute);
    if (!(property in proto) && !spec.properties?.[property]) {
      Object.defineProperty(proto, property, {
        configurable: true,
        get(this: HTMLElement) {
          return this.getAttribute(attribute) ?? (this.textContent ?? "").trim();
        },
        set(this: HTMLElement, value: unknown) {
          write(this, attribute, "string", value);
        },
      });
    }
  }
  for (const name of Object.keys(spec.properties ?? {})) {
    Object.defineProperty(proto, name, {
      configurable: true,
      get(this: MElement) {
        return this.getProperty(name);
      },
      set(this: MElement, value: unknown) {
        this.setProperty(name, value);
      },
    });
  }
  for (const name of spec.methods ?? []) {
    Object.defineProperty(proto, name, {
      configurable: true,
      value(this: MElement, ...args: unknown[]) {
        return this.callMethod(name, args);
      },
    });
  }
  return MElement;
};

/**
 * The class of a declaration element (`<m-tab>`): it renders nothing, and each
 * declared attribute has a property that reads and writes it. Frameworks that set
 * a custom element's props as properties (Solid always does) then reach the
 * attributes its parent reads, as frameworks that set attributes already did.
 * Called on first use, never at import.
 */
export const createDeclarationClass = (
  attributes: Record<string, { type: AttributeType }>
): CustomElementConstructor => {
  const names = Object.keys(attributes).map(camel);
  class Declaration extends HTMLElement {
    // A property set before the element was defined is an own property that hides
    // the accessor: move it onto the attribute, as the elements do on upgrade.
    connectedCallback(): void {
      removeDeclarativeTemplates(this);
      const self = this as unknown as Record<string, unknown>;
      for (const name of names) {
        if (Object.prototype.hasOwnProperty.call(this, name)) {
          const value = self[name];
          delete self[name];
          self[name] = value;
        }
      }
    }
  }
  for (const [name, attribute] of Object.entries(attributes)) {
    Object.defineProperty(Declaration.prototype, camel(name), {
      configurable: true,
      get(this: HTMLElement) {
        return read(this, name, attribute.type);
      },
      set(this: HTMLElement, value: unknown) {
        write(this, name, attribute.type, value);
      },
    });
  }
  return Declaration;
};

/** A spec with its element class and registration. */
export interface ElementDefinition<C extends ElementComponent> {
  spec: ElementSpec<C>;
  /** The element class, built on first access. Browser only. */
  readonly element: CustomElementConstructor;
  /** Registers the element; a repeated call is a no-op. Returns the tag. Browser only. */
  define: (options?: DefineOptions) => string;
}

/**
 * Creates the definition for a spec. Nothing is built or registered until
 * `element` or `define()` is used, so the module can be imported on a server.
 *
 * @experimental The element authoring API (`defineElement`, `ElementSpec`,
 * `registerStyles`, `hasStyles`, `SHADOW_BASE_STYLES`) is outside semantic
 * versioning in 3.x: it may change in a minor release. The elements the
 * library defines, and their attributes, properties and events, are not.
 */
export const defineElement = <C extends ElementComponent>(spec: ElementSpec<C>): ElementDefinition<C> => {
  let element: CustomElementConstructor | null = null;
  const getElement = (): CustomElementConstructor => (element ??= createElementClass(spec));
  const registered = new Set<CustomElementConstructor>();
  let prepared = false;

  return {
    spec,
    get element() {
      return getElement();
    },
    define(options: DefineOptions = {}) {
      const tag = `${options.prefix ?? DEFAULT_PREFIX}-${spec.name}`;
      // Once per definition: framework adapters call define() on every mount,
      // and registering again would drop the shared host stylesheet.
      if (!prepared) {
        prepared = true;
        registerStyles({ [`host:${spec.name}`]: hostStyleText(spec) });
        const missing = [...SHADOW_BASE_STYLES, ...spec.styles].filter((name) => !hasStyles(name));
        if (missing.length) {
          console.warn(`<${tag}> has no CSS for ${missing.join(", ")}: import "material/elements/css/${spec.name}" first.`);
        }
      }
      const existing = customElements.get(tag);
      if (existing) {
        if (!registered.has(existing)) {
          console.warn(`<${tag}> is already defined by another script; keeping the first definition.`);
        }
        return tag;
      }
      // A constructor registers once per registry: another prefix needs its own subclass.
      const base = getElement();
      const ctor: CustomElementConstructor = registered.size === 0 ? base : class extends base {};
      customElements.define(tag, ctor);
      registered.add(ctor);
      return tag;
    },
  };
};
