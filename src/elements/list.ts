// src/elements/list.ts
/**
 * `<m-list>` with `<m-list-item>` children.
 *
 * Each `<m-list-item>` declares one row: its text (or `headline`) is the
 * headline, with `overline`, `supporting-text`, a leading icon, avatar or
 * image, a trailing control, icon or text, `value`, `disabled` and `selected`.
 * The trailing control is a child element with `slot="trailing"` — an icon
 * button, a chip — which the row places in its trailing box with the factory
 * control slot's geometry; it keeps its own name and focus, and clicking it
 * never activates the row. An item
 * with `kind="divider"` or `kind="subheader"` declares the list's structure
 * instead. The list reads them into the factory's config and updates in place
 * when they change; the children stay where the framework put them.
 *
 * Rows keep 8px at each end. Set `padding="false"` to remove that space or
 * `--mtrl-list-padding-inline` to change it. The 8px above and below stay.
 * In the 3.16 appearance, use `padding="true"` to add the space.
 *
 * `variant` is the factory's style: `standard` (the default) or `segmented`.
 * `tone` is a segmented list's row tone: `surface` (the default) or
 * `surface-container`, the tone segmented rows painted before 3.17.0.
 *
 * `selection` is the factory's mode: `single` (the default), `multiple`, or
 * `none` (rows are not interactive). `value` on `<m-list>` and the items'
 * `selected` are the default selection, which moves the live one until the
 * user or script changes it; the `value` property is the live selection (the
 * first selected value, as on a native `<select multiple>`) and `values` all
 * of it. A click or Enter on a row dispatches `activate` with its value, then
 * `change` when the selection moved.
 *
 * Parts: `list`, `content`, `item`, `action`, `text`, `headline`, `supporting`.
 *
 * @module elements
 */

import { keepingDeclaredControl } from "./keep-declarations";
import createList from "../components/list";
import { setListPadding } from "../components/list/list";
import { checkableElementHost, controlIn } from "../components/list/features/anatomy";
import type { ListComponent, ListConfig, ListItem, ListSlot, SelectEvent } from "../components/list/types";
import { isServerDocument } from "../core/dom/server-document";
import { safeUrl } from "../core/utils/url";
import {
  createDeclarationClass, defineElement, DEFAULT_PREFIX, type Config, type DefineOptions, type ElementAttributes,
  type ElementHost, type ElementInstance, type ElementSpec,
} from "./define";

/** Config keys the element adds to the factory's. */
interface ListElementConfig extends Partial<ListConfig<ListItem>> {
  selection?: string;
  /** The `value` attribute, or the live `value` kept over a recreation. */
  selectedValue?: string;
  /** The live `values` kept over a recreation: replaces every other default. */
  selectedValues?: string[];
}

type SelectionMode = "none" | "single" | "multiple";

/** Values the declared items select by default (their `selected` attribute). */
const defaultSelected = new WeakMap<ListComponent<ListItem>, string>();
/** The component does not report its mode: the element keeps it. */
const modes = new WeakMap<ListComponent<ListItem>, SelectionMode>();

/**
 * A `<m-list-item>` child carrying `slot="trailing"`: the row's trailing
 * control. The factory moves the node into the trailing box, so re-reads take
 * it from this map once the original parent no longer holds it. Server
 * rendering clones the node instead: the authored child stays in the light
 * DOM for the client upgrade to move, and the declarative shadow paints the
 * same control from its copy.
 */
const slottedTrailing = new WeakMap<Element, HTMLElement>();

const trailingControl = (child: Element): HTMLElement | undefined => {
  const kept = slottedTrailing.get(child);
  if (kept) return kept;
  for (const node of Array.from(child.children)) {
    if (node.getAttribute("slot") === "trailing") {
      if (isServerDocument(child.ownerDocument)) return node.cloneNode(true) as HTMLElement;
      slottedTrailing.set(child, node as HTMLElement);
      return node as HTMLElement;
    }
  }
  return undefined;
};

const itemSlot = (child: Element, position: "leading" | "trailing"): ListSlot | undefined => {
  if (position === "trailing") {
    const control = trailingControl(child);
    if (control !== undefined) return { type: "control", content: control };
  }
  const icon = child.getAttribute(`${position}-icon`);
  if (icon !== null) {
    return {
      type: "icon",
      content: icon,
      ...(child.hasAttribute(`${position}-icon-directional`) ? { directional: true } : {}),
    };
  }
  if (position === "trailing") {
    const text = child.getAttribute("trailing-text");
    return text === null ? undefined : { type: "text", content: text };
  }
  const avatar = child.getAttribute("leading-avatar");
  if (avatar !== null) return { type: "avatar", content: avatar };
  const src = child.getAttribute("leading-image");
  if (src === null) return undefined;
  const image = document.createElement("img");
  image.src = safeUrl(src);
  image.alt = "";
  return { type: "image", content: image };
};

/**
 * The item's own text, excluding the slotted trailing control: its light text
 * is not part of the headline the row is named by. Element nodes carrying
 * `slot="trailing"` are skipped, so the implicit headline keeps the authored
 * wording on both the first build (before the control moves into the row) and
 * the server render.
 */
const declaredHeadline = (child: Element): string => {
  const attribute = child.getAttribute("headline");
  if (attribute !== null) return attribute;
  let text = "";
  for (const node of child.childNodes) {
    // Only authored text and non-trailing elements contribute: a Comment node's
    // textContent is its data, so SSR hydration markers must not leak in.
    if (node.nodeType === 3) text += node.textContent ?? "";
    else if (node.nodeType === 1 && (node as Element).getAttribute("slot") !== "trailing") {
      text += node.textContent ?? "";
    }
  }
  return text.trim();
};

const declaredItems = (host: HTMLElement): ListItem[] => {
  const itemTag = `${host.localName}-item`;
  const disabled = host.hasAttribute("disabled");
  const items: ListItem[] = [];
  const values = new Set<string>();
  for (const child of Array.from(host.children)) {
    if (child.localName !== itemTag) continue;
    const headline = declaredHeadline(child);
    const kind = child.getAttribute("kind");
    if (kind === "divider" || kind === "subheader") {
      items.push({ kind, headline, inset: child.hasAttribute("inset") });
      continue;
    }
    const value = child.getAttribute("value") ?? headline;
    // The factory throws on a repeated id: the first item with a value wins.
    if (values.has(value)) {
      console.warn(`<${host.localName}>: more than one item has the value "${value}"; keeping the first.`);
      continue;
    }
    values.add(value);
    items.push({
      id: value,
      headline,
      overline: child.getAttribute("overline") ?? undefined,
      supportingText: child.getAttribute("supporting-text") ?? undefined,
      leading: itemSlot(child, "leading"),
      trailing: itemSlot(child, "trailing"),
      // The list has no disabled state of its own: a disabled list disables every row.
      disabled: disabled || child.hasAttribute("disabled"),
      selected: child.hasAttribute("selected"),
    });
  }
  return items;
};

const selectedKey = (items: ListItem[]): string =>
  items.filter((item) => item.selected).map((item) => String(item.id)).join("\u0000");

const readList = (host: HTMLElement): Config => ({ items: declaredItems(host) }) satisfies ListElementConfig;

const create = (config: ListElementConfig): ListComponent<ListItem> => {
  const { selection, selectedValue, selectedValues, ...rest } = config;
  const items = rest.items ?? [];
  const mode: SelectionMode = selection === "none" || selection === "multiple" ? selection : "single";
  let initial: string[];
  if (selectedValues) initial = selectedValues;
  else {
    initial = items.filter((item) => item.selected).map((item) => String(item.id));
    if (selectedValue !== undefined) initial = mode === "multiple" ? [...initial, selectedValue] : [selectedValue];
  }
  // Items carry `selected` for the defaults only: the factory would seed its
  // selection from them over the element's.
  const component = createList({
    ...rest,
    items: items.map((item) => ({ ...item, selected: undefined })),
    trackSelection: mode !== "none",
    multiSelect: mode === "multiple",
    initialSelection: mode === "multiple" ? initial : initial.slice(0, 1),
  });
  defaultSelected.set(component, selectedKey(items));
  modes.set(component, mode);
  return component;
};

/** The selected values, in row order. */
const selectedValues = (component: ListComponent<ListItem>): string[] =>
  component.getSelectedItems().map((item) => String(item.id));

/** Selects exactly these values; a single-selection list keeps the first. */
const select = (component: ListComponent<ListItem>, values: string[]): void => {
  component.setSelection(modes.get(component) === "multiple" ? values : values.slice(0, 1));
};

const toValues = (value: unknown): string[] =>
  value === null || value === undefined || value === "" ? [] : Array.isArray(value) ? value.map(String) : [String(value)];

/**
 * Applies the declared items in place. The rendered list is static: the
 * factory renders the array `getAllItems()` returns, and `refresh()` renders
 * it again, keeping the focused row and pruning the selection of removed
 * values. Returns false when an item's `selected` changes, a default the
 * element recreates the list to read (a dirty selection is kept over it).
 */
const updateList = (host: HTMLElement, component: ListComponent<ListItem>): boolean => {
  const declared = declaredItems(host);
  if (selectedKey(declared) !== defaultSelected.get(component)) return false;
  const items = component.getAllItems();
  items.splice(0, items.length, ...declared.map((item) => ({ ...item, selected: undefined })));
  void component.refresh();
  return true;
};

const detail = (component: ListComponent<ListItem>): { value: string | null; values: string[] } => {
  const values = selectedValues(component);
  return { value: values[0] ?? null, values };
};

/**
 * The factory emits `select` before it toggles the row, and nothing after: a
 * listener that reads the list then (a controlled framework binding) sees the
 * old selection. The element dispatches `activate` for the row and then
 * `change`, when the selection moved, once the click has been handled.
 */
const dispatchActivation = (host: ElementHost<ListComponent<ListItem>>, component: ListComponent<ListItem>): (() => void) => {
  interface Press { event: MouseEvent; before: string; activated: string | null; nested: boolean; previous?: Press }
  const presses = new WeakMap<Event, Press>();
  let current: Press | undefined;
  const onSelect = (event: SelectEvent<ListItem>): void => {
    if (current) current.activated = String(event.item.id);
  };
  const capture = (event: MouseEvent): void => {
    if (event.defaultPrevented) return;
    // A stopped click never reached the bubble listener. Only a click
    // still being dispatched can own a nested trailing-control press.
    while (current && (current.event.eventPhase === 0 || current.event === event)) current = current.previous;
    const press: Press = {
      event,
      before: selectedValues(component).join("\u0000"),
      activated: null,
      nested: current !== undefined,
      ...(current ? { previous: current } : {}),
    };
    presses.set(event, press);
    current = press;
  };
  const after = (event: MouseEvent): void => {
    const press = presses.get(event);
    if (!press) return;
    presses.delete(event);
    if (current === press) current = press.previous;
    // A trailing control's click runs inside the row's own press; the row's
    // outer press reports the selection change once.
    if (press.nested) return;
    const dispatch = (type: string, detail: unknown): boolean =>
      host.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
    if (press.activated !== null) dispatch("activate", { value: press.activated });
    if (selectedValues(component).join("\u0000") !== press.before) dispatch("change", detail(component));
  };
  // Only this element replaces a joined control's change with a list
  // change. Factory lists leave the control's event for the page.
  const multiple = modes.get(component) === "multiple";
  const stopControlChange = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element) || !checkableElementHost(target)) return;
    const slot = target.closest<HTMLElement>("[data-list-control]");
    const control = slot && controlIn(slot);
    if (control && (control === target || target.shadowRoot?.contains(control))) event.stopPropagation();
  };
  if (multiple) component.element.addEventListener("change", stopControlChange);
  component.on("select", onSelect);
  component.element.addEventListener("click", capture, true);
  component.element.addEventListener("click", after);
  return () => {
    if (multiple) component.element.removeEventListener("change", stopControlChange);
    component.off("select", onSelect);
    component.element.removeEventListener("click", capture, true);
    component.element.removeEventListener("click", after);
  };
};

const listSpec = {
  name: "list",
  keep: keepingDeclaredControl("list"),
  create: (config) => create(config as ListElementConfig),
  styles: ["list"],
  hostStyles: ":host{display:block}",
  attributes: {
    variant: { type: "string", config: "variant" },
    padding: {
      type: "boolean-value", config: "padding", default: true,
      update: (c, v) => setListPadding(c.element, typeof v === "boolean" ? v : undefined),
    },
    "row-spacing": { type: "string", config: "rowSpacing" },
    tone: { type: "string", config: "tone" },
    selection: { type: "string", config: "selection" },
    value: { type: "string", config: "selectedValue", update: (c, v) => select(c, toValues(v)) },
    disabled: { type: "boolean", update: (c, _v, host) => void updateList(host, c) },
    "aria-label": {
      type: "string",
      config: "ariaLabel",
      update: (c, v) => {
        const target = c.element.querySelector('[role="list"], [role="listbox"]') ?? c.element;
        if (v === null) target.removeAttribute("aria-label");
        else target.setAttribute("aria-label", String(v));
      },
    },
  },
  properties: {
    value: {
      get: (c): string | null => selectedValues(c)[0] ?? null,
      set: (c, v) => select(c, toValues(v)),
      config: "selectedValue",
    },
    values: {
      get: (c): string[] => selectedValues(c),
      set: (c, v) => select(c, toValues(v)),
      config: "selectedValues",
    },
  },
  model: "value" as const,
  // `values` has no attribute of its own: its defaults are `value` and the
  // items' `selected`, and a script that sets it makes the selection dirty.
  defaults: ["values"],
  // Dispatched by the element (see dispatchActivation): the factory emits neither.
  events: {
    // A press on a row, beside the model: `change` carries the selection.
    activate: { detail: (payload) => payload as { value: string }, state: true },
    change: { detail: (payload) => payload as { value: string | null; values: string[] } },
  },
  config: readList,
  setup: dispatchActivation,
  observeChildren: updateList,
} satisfies ElementSpec<ListComponent<ListItem>>;

export const listElement = defineElement<ListComponent<ListItem>>(listSpec);
export type ListSpec = typeof listSpec;
/** `<m-list>` as a ref or a query returns it. */
export type ListElement = ElementInstance<ListSpec, ListComponent<ListItem>>;

/**
 * `<m-list-item>` declares one row and renders nothing. Its text content is
 * the headline unless `headline` is set.
 */
export const listItemDeclaration = {
  name: "list-item",
  attributes: {
    value: { type: "string" },
    headline: { type: "string" },
    overline: { type: "string" },
    "supporting-text": { type: "string" },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
    "leading-icon": { type: "string" },
    "leading-icon-directional": { type: "boolean" },
    /** Markup (HTML), not a person's name or an image URL. Not sanitized by default: see Markup and sanitizing. */
    "leading-avatar": { type: "string" },
    "leading-image": { type: "string" },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
    "trailing-icon": { type: "string" },
    "trailing-icon-directional": { type: "boolean" },
    "trailing-text": { type: "string" },
    kind: { type: "string" },
    inset: { type: "boolean" },
    disabled: { type: "boolean" },
    selected: { type: "boolean" },
  },
} as const;
export type ListItemAttributes = ElementAttributes<typeof listItemDeclaration>;

/** Registers `<m-list>` and `<m-list-item>` (or with another prefix). */
export const defineList = (options?: DefineOptions): string => {
  const itemTag = `${options?.prefix ?? DEFAULT_PREFIX}-${listItemDeclaration.name}`;
  // Defined first, so items already in the page are upgraded before the list
  // reads them.
  if (!customElements.get(itemTag)) customElements.define(itemTag, createDeclarationClass(listItemDeclaration.attributes));
  return listElement.define(options);
};

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-list": ListElement;
    "m-list-item": HTMLElement & ListItemAttributes;
  }
}
