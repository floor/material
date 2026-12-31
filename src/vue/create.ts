// src/vue/create.ts
/**
 * Vue components over the elements.
 *
 * `createComponent` renders the element's tag. Attributes are props, rendered
 * as attributes so server markup carries them; live-state properties
 * (`checked`, `value`) are props the component writes to the element, with
 * `update:<name>` events so `v-model:checked` works, and the spec's model
 * property doubles as `modelValue` so plain `v-model` works; the attribute a
 * live property shadows is its `default*` prop. Element events are Vue events
 * of the same name. The element registers on mount, never at import.
 *
 * When `material/ssr/vue` is loaded, a server render emits the declarative shadow
 * template and the light DOM from a single pass over the slots, including an
 * `async setup()` child under Suspense. The client renders the slots and not
 * the template: the HTML parser has already moved that template into the
 * shadow root. Without the import the markup is unchanged.
 *
 * @module vue
 */

import {
  createStaticVNode,
  defineComponent,
  getCurrentInstance,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  ref,
  toHandlerKey,
  cloneVNode,
  Comment,
  Fragment,
  Text,
  type DefineSetupFnComponent,
  type FunctionalComponent,
  type Slots,
  type SlotsType,
  type HTMLAttributes,
  type VNode,
  type VNodeChild,
} from "vue";
import type { DefineOptions, ElementEvents, ElementProperties, ElementProps, ElementSlots } from "../elements";
import { sameModelValue } from "../elements/define";
import {
  booleanSeed,
  describe,
  describeDeclaration,
  editedProperties,
  excludingEdits,
  getPrefix,
  isBrowser,
  toAttribute,
  writeDefaults,
  writeOrdinaryLive,
  type ComponentSpec,
  type DeclarationSpec,
  type DefaultProps,
  type FormProps,
  type ModelOf,
  type RetiredEvents,
} from "../elements/adapter";
import { RENDERED_HOST_ATTRIBUTE } from "../elements/styles";
import { shadow } from "./shadow";

export { configure } from "../elements/adapter";

/** `modelValue` for the spec's model property, so plain `v-model` binds it. */
export type ModelProps<S> = [ModelOf<S>] extends [never]
  ? Record<never, never>
  : { modelValue?: ElementProperties<S>[ModelOf<S>] };

type OwnProps<S> = ElementProps<S> & DefaultProps<S> & FormProps<S> & ModelProps<S>;

type EnterKeyHint = "enter" | "done" | "go" | "next" | "previous" | "search" | "send";

/**
 * Globals Vue's `HTMLAttributes` omits. `popover` is absent through 3.5.
 * `enterkeyhint` and `enterKeyHint` arrive on that interface in 3.5 (3.4 types
 * the camelCase name on input only). `nonce` is typed on script, style and link.
 * `inputmode` and `itemprop` are the Vue names (`inputMode` and `itemProp` are not).
 * A release that already declares a key keeps its own type.
 */
type VueHostGaps = {
  popover?: "" | "auto" | "manual" | "hint";
  enterkeyhint?: EnterKeyHint;
  enterKeyHint?: EnterKeyHint;
  nonce?: string;
};

type Missing<Base, Extra> = {
  [K in Exclude<keyof Extra, keyof Base>]?: K extends keyof Extra ? Extra[K] : never;
};

/** `HTMLAttributes` for the host, plus globals a supported Vue release omits. */
type VueHostAttributes = HTMLAttributes & Missing<HTMLAttributes, VueHostGaps>;

/**
 * `on…` names Vue builds from this component's emits (`change` → `onChange`).
 * Vue intersects those with the declared props, so a host handler of the same
 * name would meet the component's and the parameter would become
 * `Event | CustomEvent`. Dropping them leaves the emit's handler.
 * `onUpdate:*` is the `v-model` family. Vue's attributes do not declare it;
 * omitting it keeps a later collision from intersecting the binding callback.
 */
type EventKeys<S> =
  | `on${Capitalize<keyof ElementEvents<S> & string>}`
  | `onUpdate:${keyof ElementProperties<S> & string}`
  | ([ModelOf<S>] extends [never] ? never : "onUpdate:modelValue");

/** Props of a generated component: the element's own, plus any HTML attribute for the host. */
export type VueProps<S> = OwnProps<S> &
  Omit<VueHostAttributes, keyof OwnProps<S> | EventKeys<S> | RetiredProps<S>> &
  { [K in RetiredProps<S>]?: `${K} was removed in material 3.0.0: use onChange` };

/** The handler props of events material 3.0.0 removed (`onToggle` on the icon button): refused, see `RetiredEvents`. */
type RetiredProps<S> = `on${Capitalize<RetiredEvents<S>>}`;

/** Its events: the element's, and `update:*` for two-way binding. */
export type VueEmits<S> = {
  [K in keyof ElementEvents<S> & string]: (event: ElementEvents<S>[K]) => true;
} & {
  [K in keyof ElementProperties<S> & string as `update:${K}`]: (value: NonNullable<ElementProperties<S>[K]>) => true;
} & ([ModelOf<S>] extends [never]
    ? Record<never, never>
    : { "update:modelValue": (value: NonNullable<ElementProperties<S>[ModelOf<S>]>) => true });

/**
 * What a generated component's template ref exposes besides Vue's instance:
 * `ref<InstanceType<typeof MSwitch> & Exposed<SwitchElement>>()`.
 */
export interface Exposed<E extends HTMLElement> {
  readonly element: E | null;
}

/**
 * A generated component; named so declarations stay short. `_E` is the
 * element its template ref exposes as `element` (see `Exposed`).
 */
export type MComponent<S, _E extends HTMLElement> = DefineSetupFnComponent<VueProps<S>, VueEmits<S>, VueSlots<S>>;

/** Its slots: the default one, and each named slot the element reads (`<template #actions>`). */
export type VueSlots<S> = SlotsType<{ default?: () => VNodeChild } & { [K in ElementSlots<S>]?: () => VNodeChild }>;

/** A named slot's nodes, each carrying `slot="<name>"` for the element; text is wrapped to carry it. */
const tag = (nodes: VNode[], slot: string): VNode[] =>
  nodes.flatMap((node) => {
    if (node.type === Fragment) return tag(node.children as VNode[], slot);
    if (node.type === Comment) return [];
    if (node.type === Text) return [h("span", { slot, style: "display: contents" }, node.children as string)];
    return [cloneVNode(node, { slot })];
  });

/** The default slot's nodes, then every named slot's, tagged. */
const slotted = (slots: Slots): VNode[] => [
  ...(slots.default?.() ?? []),
  ...Object.entries(slots).flatMap(([name, render]) =>
    name === "default" || name.startsWith("_") || typeof render !== "function" ? [] : tag(render(), name)),
];

/** A generated declaration component: its attributes, plus any HTML attribute for the host. */
export type MDeclaration<A> = FunctionalComponent<A & Omit<VueHostAttributes, keyof A>>;

/** Only text fields adopt a pre-hydration edit into v-model. */
export const adoptTextEdit = (
  element: HTMLElement,
  edited: readonly string[] | null | undefined,
  initial: unknown,
  update: (value: string) => void,
): void => {
  if (!edited?.includes("value") || initial === undefined) return;
  const value = (element as HTMLElement & { value: string }).value;
  if (value !== initial) update(value);
};

/**
 * The Vue component for an element.
 * @param spec - The element's spec (`switchElement.spec`)
 * @param define - Registers the element and anything it needs (`defineSwitch`)
 */
export const createComponent = <S, E extends HTMLElement>(
  spec: ComponentSpec,
  define: (options?: DefineOptions) => string,
  name: string,
  ownEventsOnly = false,
  writeLive = writeOrdinaryLive,
  adopt?: typeof adoptTextEdit,
): MComponent<S, E> => {
  const described = describe(spec);
  const { attributes, properties, events, model, form } = described;
  const textEntry = !!adopt || spec.name === "search";
  const bindings = model ? [...properties, "modelValue"] : properties;
  const props = [...attributes.keys(), ...bindings, ...(form ? ["name"] : [])];
  const emits = [...events, ...bindings.map((p) => `update:${p}`)];

  const component = defineComponent(
    (props: Record<string, unknown>, { emit, slots, expose }) => {
      const instance = getCurrentInstance()!;
      const element = ref<E | null>(null);
      const seed = booleanSeed(attributes, props);
      expose({ get element() { return element.value; } });

      /** The bound prop key for the model property (`modelValue` when set, else `model`). */
      const modelKey = (): string => (props.modelValue !== undefined ? "modelValue" : model!);

      /** A live property's value from its props: `modelValue` stands in for the model property. */
      const live = (property: string): unknown => props[property === model ? modelKey() : property];

      const host = (): Record<string, unknown> => {
        const result: Record<string, unknown> = { ref: element, ...seed };
        for (const [key, attribute] of attributes) {
          if (attribute.written || (isBrowser && attribute.shadowed)) continue;
          const value = toAttribute(attribute.type, props[key]);
          // Force boolean-value attributes so undefined removes them. Match
          // serverDefaults' raw property lookup, including hyphenated names.
          result[isBrowser && attribute.type === "boolean-value" ? `^${attribute.name}` : attribute.name] =
            value ?? (attribute.shadowed ? toAttribute(attribute.type, live(attribute.name)) : undefined);
        }
        if (form && props.name !== undefined) result.name = props.name;
        return result;
      };

      const sync = (edited?: readonly string[] | null): void => {
        const el = element.value;
        if (!el) return;
        writeDefaults(el, described, props);
        writeLive(el, described, adopt ? excludingEdits(live, edited) : live);
        if (model) published = (el as unknown as Record<string, unknown>)[model];
      };

      let pending = 0;
      let published: unknown;
      const publishModel = (target: Record<string, unknown>): void => {
        if (!model) return;
        const value = target[model];
        if (sameModelValue(published, value)) return;
        pending ||= 1;
        published = value;
        emit(`update:${model}`, value);
        emit("update:modelValue", value);
      };
      const listener = (event: Event): void => {
        const target = event.currentTarget as unknown as Record<string, unknown>;
        if (ownEventsOnly && (event.target as unknown) !== target) return;
        const { type } = event;
        const was = pending;
        const vnode = instance.vnode;
        publishModel(target);
        emit(type, event);
        publishModel(target);
        // A change can finish an input batch without changing its value again.
        if (pending && !textEntry && type !== "input" && instance.vnode.props?.[toHandlerKey(type)]) pending = 2;
        // The event handler itself may be the first to schedule a parent render.
        if (model && !was && pending) {
          void nextTick(() => {
            const mode = pending;
            pending = 0;
            // Reconcile discrete choices only (never input events or text-entry
            // components): a choice whose parent listens to the event, renders,
            // and still holds the old value goes back to the app's value.
            const p = live(model);
            if (
              mode > 1 &&
              (element.value as unknown) === target &&
              instance.vnode !== vnode &&
              p !== undefined &&
              instance.vnode.props?.[toHandlerKey(`update:${modelKey()}`)] &&
              !sameModelValue(p, target[model])
            ) {
              target[model] = published = p;
            }
          });
        }
        for (const property of properties) {
          const value = target[property];
          if (property !== model && value !== live(property)) emit(`update:${property}`, value);
        }
      };
      onMounted(() => {
        const el = element.value;
        if (!el) return;
        sync(editedProperties(el, false));
        define({ prefix: getPrefix() });
        const edited = editedProperties(el);
        sync(edited);
        adopt?.(el, edited, live("value"), value => emit(`update:${modelKey()}`, value));
        for (const event of events) el.addEventListener(event, listener);
      });
      onUpdated(sync);
      onBeforeUnmount(() => {
        for (const event of events) element.value?.removeEventListener(event, listener);
      });

      return () => {
        const nodes = slotted(slots);
        const tag = `${getPrefix()}-${spec.name}`;
        const hostProps = host();
        // Unregistered, or in the browser, this is "" and the vnode children
        // stay `nodes`. The parser consumes a template, so the client must not
        // render one of its own. On the server the bridge has already rendered
        // `nodes` once; rendering them again would run an async child twice.
        const inner = shadow(tag, hostProps, () => nodes);
        const isStr = typeof inner === "string";
        // Vue compares the client's props with the DOM and ignores a `data-*`
        // the client does not render, and it does not strip that attribute.
        // A promise resolves to the template after the opening tag is written,
        // so a host that is not statically opted out is marked; carousel and
        // the FAB menu (`ssr: false`) are not.
        if (isStr ? inner.startsWith("<template shadowrootmode=") : (spec as { ssr?: unknown }).ssr !== false) {
          hostProps[RENDERED_HOST_ATTRIBUTE] = "";
          // The marker is server HTML of the same kind: styles match the host
          // before upgrade where the sheet cannot spell its tag.
          if (spec.marker) hostProps[spec.marker] = "";
        }
        // A promise is an object, and Vue would treat it as a slot. The
        // static vnode pushes its children straight into the SSR buffer.
        const held = inner ? createStaticVNode(isStr ? inner : "", 1) : null;
        if (held && !isStr) held.children = inner as unknown as string;
        return h(tag, hostProps, held ? [held] : nodes);
      };
    },
    { name, props, emits }
  );
  return component as unknown as MComponent<S, E>;
};

/** Attribute-only elements have no live properties to publish or reconcile. */
export const createPlainComponent = <S, E extends HTMLElement>(
  spec: ComponentSpec,
  define: (options?: DefineOptions) => string,
  name: string,
): MComponent<S, E> => {
  const described = describe(spec);
  const { attributes, events: emits, form } = described;
  const props = [...attributes.keys(), ...(form ? ["name"] : [])];
  const component = defineComponent(
    (props: Record<string, unknown>, { emit, slots, expose }) => {
      const element = ref<E | null>(null);
      const seed = booleanSeed(attributes, props);
      expose({ get element() { return element.value; } });

      const host = (): Record<string, unknown> => {
        const result: Record<string, unknown> = { ref: element, ...seed };
        for (const [key, attribute] of attributes) {
          if (attribute.written) continue;
          const name = isBrowser && attribute.type === "boolean-value" ? `^${attribute.name}` : attribute.name;
          result[name] = toAttribute(attribute.type, props[key]);
        }
        if (form && props.name !== undefined) result.name = props.name;
        return result;
      };

      const sync = () => {
        if (element.value) writeDefaults(element.value, described, props);
      };
      const listener = (event: Event) => emit(event.type, event);
      onMounted(() => {
        const el = element.value;
        if (!el) return;
        sync();
        define({ prefix: getPrefix() });
        editedProperties(el);
        sync();
        for (const event of emits) el.addEventListener(event, listener);
      });
      onUpdated(sync);
      onBeforeUnmount(() => {
        for (const event of emits) element.value?.removeEventListener(event, listener);
      });

      return () => {
        const nodes = slotted(slots);
        const tag = `${getPrefix()}-${spec.name}`;
        const hostProps = host();
        const inner = shadow(tag, hostProps, () => nodes);
        const isStr = typeof inner === "string";
        if (isStr ? inner.startsWith("<template shadowrootmode=") : (spec as { ssr?: unknown }).ssr !== false) {
          hostProps[RENDERED_HOST_ATTRIBUTE] = "";
          if (spec.marker) hostProps[spec.marker] = "";
        }
        const held = inner ? createStaticVNode(isStr ? inner : "", 1) : null;
        if (held && !isStr) held.children = inner as unknown as string;
        return h(tag, hostProps, held ? [held] : nodes);
      };
    },
    { name, props, emits }
  );
  return component as unknown as MComponent<S, E>;
};

/** The Vue component for a declaration child; its parent registers the tag. */
export const createDeclaration = <A>(spec: DeclarationSpec, name: string): MDeclaration<A> => {
  const attributes = describeDeclaration(spec);
  const component: FunctionalComponent<A> = (props, { slots, attrs }) => {
    const host: Record<string, unknown> = { ...attrs };
    for (const [key, value] of Object.entries(props as Record<string, unknown>)) {
      const attribute = attributes.get(key);
      if (attribute) host[attribute.name] = toAttribute(attribute.type, value);
    }
    return h(`${getPrefix()}-${spec.name}`, host, slots.default?.());
  };
  component.displayName = name;
  component.props = [...attributes.keys()] as unknown as FunctionalComponent<A>["props"];
  // Declared props stay the element's attributes. Everything else, including
  // a host HTML attribute, arrives in `attrs` and is copied onto the element.
  return component as unknown as MDeclaration<A>;
};
