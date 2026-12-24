// src/core/navigation/destinations.ts
/**
 * Navigation destinations, shared by the navigation rail and the navigation
 * bar: each is a link (`href`) or a button with an indicator pill,
 * an icon, a label and an optional badge; one at most is active and carries
 * `aria-current="page"`. The arrow keys move focus between them along the
 * component's axis; every destination stays a tab stop, as links in a `nav`.
 * Internal: core/navigation has no index, so it is no public subpath.
 */
import { safeUrl } from "../utils/url";
import { setHTML } from "../dom/html";
import { activeElementOf } from "../dom/focus";
import { PREFIX } from "../config";

/** One destination, as both components take it. */
export interface DestinationConfig {
  id: string;
  label: string;
  /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
  icon: string;
  /** Mirror `icon` horizontally in RTL (`.mtrl-icon--directional`). @default false */
  iconDirectional?: boolean;
  /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. Shown while this destination is active. */
  activeIcon?: string;
  /** Mirror `activeIcon` horizontally in RTL (`.mtrl-icon--directional`). @default false */
  activeIconDirectional?: boolean;
  href?: string;
  /** A count, a short text, or `true` for the dot */
  badge?: string | number | boolean;
  badgeLabel?: string;
  active?: boolean;
  disabled?: boolean;
}

/** The component's class for a part: `__item`, `__badge`, … */
export type PartClass = (part: string) => string;

/**
 * The badge label's maximum length, "including a + to indicate more"
 * (m3.material.io/components/badges/guidelines, Label text). The badge
 * component keeps the same four (BADGE_MAX_CHARACTERS); core cannot import
 * components, so the constant lives here too.
 */
const BADGE_MAX_CHARACTERS = 4;

/**
 * The badge's displayed label, as the badge component's formatter shapes one
 * (formatBadgeLabel without a `max`): no label is longer than the badge's
 * characters, and a count too long for them reads "999+". A destination has no
 * `max` of its own, so a count that fits — 1000 — shows as it is, the same as
 * a badge without a max.
 */
const formatBadgeText = (badge: string | number): string => {
  const text = String(badge);
  if (text.length <= BADGE_MAX_CHARACTERS) return text;
  const numeric = Number(badge);
  if (Number.isNaN(numeric)) return text.slice(0, BADGE_MAX_CHARACTERS);
  return numeric >= 1000 ? "999+" : `${text.slice(0, BADGE_MAX_CHARACTERS - 1)}+`;
};

/**
 * Whether a badge label has nothing worth showing: a count of nothing is not
 * news. The badge component's own rule (isEmptyBadgeLabel): an empty label and
 * a zero are both hidden.
 */
const isEmptyBadgeText = (text: string): boolean => text === "" || text === "0";

/** A copy of the items with unique ids, labels and icons, and one active at most. */
export const copyDestinations = <T extends DestinationConfig>(items: T[], component: string): T[] => {
  const ids = new Set<string>();
  let selected = false;
  return items.map((item) => {
    if (!item.id || !item.label || !item.icon || ids.has(item.id))
      throw new Error(`${component} destinations require unique IDs, labels, and icons`);
    ids.add(item.id);
    const active = !!item.active && !item.disabled && !selected;
    selected ||= active;
    return { ...item, active };
  });
};

/**
 * Shows, updates or removes the item's badge, and names the destination with
 * it. The name carries what the badge shows: a count past the badge's maximum
 * reads "999+" in both, an empty or zero count clears the badge, and a dot
 * with no label of its own announces "New notification" — "The accessibility
 * label for a badge item will be read after its navigation destination. Any
 * numerical badges will have their number read, while non-counting badges will
 * simply announce New notification" (m3.material.io/components/badges/
 * accessibility, Labeling elements).
 */
export const updateBadge = (item: DestinationConfig, element: HTMLElement, cls: PartClass): void => {
  let badge = element.querySelector<HTMLElement>(`.${cls("__badge")}`);
  const dot = item.badge === true;
  const text = dot ? "" : formatBadgeText(String(item.badge ?? ""));
  const visible = dot || (item.badge !== undefined && item.badge !== null && item.badge !== false && !isEmptyBadgeText(text));
  if (!visible) {
    badge?.remove();
    element.classList.remove(cls("__item--badged"));
    element.setAttribute("aria-label", item.label);
    return;
  }
  if (!badge) {
    badge = document.createElement("span");
    badge.className = cls("__badge");
    badge.setAttribute("aria-hidden", "true");
    element.querySelector(`.${cls("__content")}`)!.append(badge);
  }
  badge.classList.toggle(cls("__badge--dot"), dot);
  badge.textContent = text;
  element.classList.toggle(cls("__item--badged"), !dot);
  element.setAttribute("aria-label", `${item.label}, ${item.badgeLabel || (dot ? "New notification" : text)}`);
};

/**
 * A destination's key, for the element layer to find it again after an upgrade:
 * the id its element carries, read only from an element with the component's
 * own destination class (`createDestination` writes both). Null for any other
 * node, whatever attributes it carries.
 *
 * @param cls - The component's part class, as `createDestination` takes it
 */
export const destinationKey = (cls: PartClass) => (node: Element): string | null =>
  node.classList.contains(cls("__item")) ? ((node as HTMLElement).dataset.id ?? null) : null;

/** The destination's element: a link or a button, its indicator, icon, label and badge. */
export const createDestination = (item: DestinationConfig, cls: PartClass): HTMLElement => {
  const element = document.createElement(item.href ? "a" : "button");
  if (item.href) {
    if (!item.disabled) element.setAttribute("href", safeUrl(item.href));
    else {
      element.setAttribute("role", "link");
      element.tabIndex = -1;
    }
  } else {
    element.setAttribute("type", "button");
    if (item.disabled) element.setAttribute("disabled", "");
  }
  if (item.disabled) element.setAttribute("aria-disabled", "true");
  element.className = cls("__item");
  element.dataset.id = item.id;
  const indicator = document.createElement("span");
  indicator.className = cls("__indicator");
  indicator.setAttribute("aria-hidden", "true");
  const icon = document.createElement("span");
  icon.className = cls("__icon");
  icon.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.className = cls("__label");
  label.textContent = item.label;
  const content = document.createElement("span");
  content.className = cls("__content");
  content.append(indicator, icon, label);
  element.append(content);
  updateBadge(item, element, cls);
  return element;
};

/** Marks the active destination, and shows its active icon. */
export const updateSelection = (items: DestinationConfig[], nodes: Map<string, HTMLElement>, cls: PartClass): void => {
  for (const item of items) {
    const element = nodes.get(item.id)!;
    element.classList.toggle(cls("__item--active"), !!item.active);
    if (item.active) element.setAttribute("aria-current", "page");
    else element.removeAttribute("aria-current");
    const icon = element.querySelector<HTMLElement>(`.${cls("__icon")}`)!;
    const usingActive = Boolean(item.active && item.activeIcon);
    setHTML(icon, usingActive ? item.activeIcon! : item.icon);
    icon.classList.toggle(
      `${PREFIX}-icon--directional`,
      Boolean(usingActive ? item.activeIconDirectional : item.iconDirectional),
    );
  }
};

/**
 * Moves focus between the enabled destinations: `next` and `previous` are the
 * arrow keys of the component's axis, Home and End go to the ends. Returns
 * whether it moved.
 */
export const moveDestinationFocus = (
  event: KeyboardEvent,
  nodes: Map<string, HTMLElement>,
  container: HTMLElement,
  keys: { next: string; previous: string },
): boolean => {
  const enabled = [...nodes.values()].filter((element) => !element.hasAttribute("aria-disabled"));
  const index = enabled.indexOf(activeElementOf(container) as HTMLElement);
  if (index < 0 || event.altKey || event.ctrlKey || event.metaKey) return false;
  let next: number;
  switch (event.key) {
    case keys.next: next = (index + 1) % enabled.length; break;
    case keys.previous: next = (index + enabled.length - 1) % enabled.length; break;
    case "Home": next = 0; break;
    case "End": next = enabled.length - 1; break;
    default: return false;
  }
  event.preventDefault();
  enabled[next]!.focus();
  return true;
};
