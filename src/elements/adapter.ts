// src/elements/adapter.ts
/**
 * What every framework adapter shares: how a spec's attributes, live
 * properties and events become a framework's props, how values are written as
 * attributes, and the tag prefix. Framework-free; each adapter
 * (`src/react`, `src/vue`, …) builds on it.
 *
 * @module elements
 */

import {
  DEFAULT_PREFIX,
  camel,
  finishHydration,
  hydrationEdits,
  isConfiguredBoolean,
  type AttributeType,
  type DefineOptions,
  type ElementAttributes,
  type ElementProperties,
} from "./define";
/** The runtime parts of an element spec an adapter reads. */
export interface ComponentSpec {
  name: string;
  /** `false`: the server never marks the host. A function still can. Absent means it does. */
  ssr?: boolean | ((host: HTMLElement) => boolean);
  /**
   * The prefix-independent attribute the element's host carries once connected
   * (`data-mtrl-icon-button`). The renderer, the element class and every
   * adapter read it from this spec, so a future element with a marker needs no
   * adapter change. The server writes it beside `data-mtrl-ssr`; styles match
   * slotted hosts with it where the sheet cannot spell their tag.
   *
   * @internal A host attribute an element carries so another element's sheet
   * can match it; not part of the public API and may change without notice.
   */
  marker?: string;
  attributes?: Record<string, { type: AttributeType; config?: string; global?: boolean }>;
  properties?: Record<string, unknown>;
  events?: Record<string, unknown>;
  slot?: { attribute: string };
  slots?: readonly string[];
  form?: unknown;
  model?: string;
}

/** A declaration child (`<m-tab>`): attributes and children only, no behaviour. */
export interface DeclarationSpec {
  name: string;
  attributes: Record<string, { type: AttributeType }>;
}

export type Pascal<S extends string> = S extends `${infer H}-${infer T}` ? `${Capitalize<H>}${Pascal<T>}` : Capitalize<S>;

/** An attribute a live property shadows is set through `default<Name>`. */
export type DefaultProps<S> = {
  [K in keyof ElementProperties<S> & keyof ElementAttributes<S> & string as `default${Capitalize<K>}`]?: ElementAttributes<S>[K];
};

/**
 * Events a component had in 0.10 and material 3.0.0 removed: the icon button's `toggle`.
 * The adapters refuse the matching handler prop (`onToggle`, `ontoggle`): its
 * type is a sentence, so the compiler's error says what to do. It would
 * otherwise fall through to the host's native handler of that name, compile,
 * and never fire when the button toggles. A 3.x migration guard, with no
 * run-time code: drop it in 4.0.
 */
export type RetiredEvents<S> = [S] extends [import("./icon-button").IconButtonSpec]
  ? [import("./icon-button").IconButtonSpec] extends [S] ? "toggle" : never
  : never;

/** A form-associated element takes `name`. */
export type FormProps<S> = S extends { form: unknown } ? { name?: string } : Record<never, never>;

/** The live property a framework's two-way binding (`v-model`, `bind:`) drives. */
export type ModelOf<S> = S extends { model: infer M extends keyof ElementProperties<S> & string } ? M : never;

export { camel };
export const pascal = (name: string): string => camel(name).replace(/^./, (c) => c.toUpperCase());

/**
 * An attribute value as a framework should render it. A present boolean is
 * `""`, which the element reads as true whether it arrives as an attribute or
 * as a property.
 */
export const toAttribute = (type: AttributeType, value: unknown): string | undefined => {
  if (value == null) return undefined;
  if (type === "boolean" || type === "boolean-value") {
    if (value !== false && value !== "false") return "";
    return type === "boolean" ? undefined : "false";
  }
  if (type === "tokens" && Array.isArray(value)) return value.join(" ");
  return String(value);
};

export interface AttributeProp {
  /** The attribute's name on the element. */
  name: string;
  type: AttributeType;
  /** A live property of the same name exists; this prop is its `default*`. */
  shadowed: boolean;
  /** Last supplied value, independent of changes reflected by the host. */
  written?: WeakMap<HTMLElement, boolean | null>;
}

/** A spec, read once into the maps an adapter needs. */
export interface Described {
  /** Prop name (camelCase, or `default<Name>` when shadowed) to attribute. */
  attributes: Map<string, AttributeProp>;
  /** Live-state property names. */
  properties: string[];
  /** Assignment order, with a choice list before its selected value. */
  writeOrder: string[];
  /** Event names, as the element dispatches them. */
  events: string[];
  /** The property two-way binding drives, if any. */
  model: string | undefined;
  form: boolean;
  /** Live property name to the attribute it shadows (`checked` → the `checked` attribute). */
  shadowedBy: Map<string, AttributeProp>;
  /** The named slots, as `slot="…"` names them. */
  slots: readonly string[];
}

export const describe = (spec: ComponentSpec): Described => {
  const properties = Object.keys(spec.properties ?? {});
  const attributes = new Map<string, AttributeProp>();
  for (const [name, attribute] of Object.entries(spec.attributes ?? {})) {
    const key = camel(name);
    const shadowed = properties.includes(key);
    attributes.set(shadowed ? `default${pascal(key)}` : key, {
      name,
      type: attribute.type,
      shadowed,
      written: !shadowed && isConfiguredBoolean(attribute) ? new WeakMap() : undefined,
    });
  }
  if (spec.slot) attributes.set(spec.slot.attribute, { name: spec.slot.attribute, type: "string", shadowed: false });
  const shadowedBy = new Map<string, AttributeProp>();
  for (const attr of attributes.values()) if (attr.shadowed) shadowedBy.set(attr.name, attr);
  return {
    attributes,
    properties,
    // ScrollField validates value against its current choices. Only it shadows
    // a values attribute. List.values is the selection, not a list of choices.
    writeOrder: shadowedBy.has("values") ? ["values", ...properties.filter(key => key !== "values")] : properties,
    events: Object.keys(spec.events ?? {}),
    model: spec.model,
    form: !!spec.form,
    shadowedBy,
    slots: spec.slots ?? [],
  };
};

/** Keep the initial presence attributes stable while writeDefaults owns later changes. */
export const booleanSeed = (attributes: Described["attributes"], props: Record<string, unknown>, prefix = "") => {
  const seed: Record<string, string> = {};
  for (const [key, attribute] of attributes) {
    if (attribute.written && toAttribute(attribute.type, props[key]) === "") seed[prefix + attribute.name] = "";
  }
  return seed;
};

/**
 * Applies defaults on the host. A shadowed attribute (such as defaultChecked)
 * is written as markup. A configured presence boolean is written as a property
 * so explicit false survives without an attribute. An omitted prop leaves
 * server markup alone unless it clears an earlier reflected prop.
 */
export const writeDefaults = (element: HTMLElement, described: Described, props: Record<string, unknown>): void => {
  const target = element as unknown as Record<string, unknown>;
  for (const [key, attribute] of described.attributes) {
    if (!attribute.shadowed && !attribute.written) continue;
    const raw = props[key];
    const written = attribute.written;
    if (written) {
      // A user can dismiss a reflected panel between renders. Only a changed
      // prop should override that state, even if the host now reads differently.
      const value = raw == null ? raw as null | undefined : toAttribute(attribute.type, raw) !== undefined;
      const last = written.get(element);
      if (value === last) continue;
      if (value === undefined) written.delete(element);
      else written.set(element, value);
      if (value === true && element.hasAttribute(attribute.name)) continue;
      if (value !== undefined || last !== null) target[key] = value;
      continue;
    }
    if (raw === undefined) continue;
    const value = toAttribute(attribute.type, raw);
    if (value === undefined) element.removeAttribute(attribute.name);
    else if (element.getAttribute(attribute.name) !== value) element.setAttribute(attribute.name, value);
  }
};

/** An early definition (even of a sibling) can make a host interactive before mount.
 * Only close the handoff after define() has also adopted any inert control's edit. */
export const editedProperties = (element: HTMLElement, finish = true): readonly string[] | null | undefined => {
  const edited = hydrationEdits.get(element);
  if (finish) finishHydration(element);
  return edited;
};

/** Reads every prop for reactivity while leaving pre-hydration edits in the element. */
export const excludingEdits = (read: (property: string) => unknown, edited?: readonly string[] | null) =>
  edited ? (property: string): unknown => {
    const value = read(property);
    return edited.includes(property) ? undefined : value;
  } : read;

/** Omitted values leave the element's own state. */
export const writeOrdinaryLive = (element: HTMLElement, described: Described, read: (property: string) => unknown): void => {
  const target = element as unknown as Record<string, unknown>;
  for (const property of described.writeOrder) {
    const value = read(property);
    if (value !== undefined && target[property] !== value) target[property] = value;
  }
};

/** Writes live-state props to the element, accounting for dependent properties. */
export const writeLive = (element: HTMLElement, described: Described, read: (property: string) => unknown): void => {
  const target = element as unknown as Record<string, unknown>;
  // Each slider handle stops at the other. When the new range lies wholly
  // above the old one, move the upper handle out of the way first.
  if (typeof target.secondValue === "number") {
    const low = read("value");
    const high = read("secondValue");
    if (typeof low === "number" && typeof high === "number" && low > target.secondValue && low <= high) {
      target.secondValue = high;
      target.value = low;
      return;
    }
  }
  writeOrdinaryLive(element, described, read);
};

/**
 * On the server a live value is the markup's default, so the page renders in
 * that state before it hydrates: the attribute each given live property
 * shadows, with its value.
 */
export const serverDefaults = (described: Described, live: Record<string, unknown>, result: Record<string, unknown>): void => {
  for (const property of described.properties) {
    const attribute = described.shadowedBy.get(property);
    if (!attribute || result[attribute.name] != null) continue;
    const value = toAttribute(attribute.type, live[property]);
    if (value !== undefined) result[attribute.name] = value;
  }
};

export const describeDeclaration = (spec: DeclarationSpec): Map<string, AttributeProp> =>
  new Map(Object.entries(spec.attributes).map(([name, a]) => [camel(name), { name, type: a.type, shadowed: false }]));

let prefix = DEFAULT_PREFIX;

/** The tag prefix adapters render. */
export const getPrefix = (): string => prefix;

/** Sets the tag prefix every adapter renders. Call before the first render. */
export const configure = (options: DefineOptions): void => {
  prefix = options.prefix ?? DEFAULT_PREFIX;
};

export const isBrowser = typeof window !== "undefined";
