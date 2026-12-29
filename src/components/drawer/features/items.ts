// src/components/drawer/features/items.ts

import { DrawerConfig, DrawerItemConfig, DrawerSelectEvent, DrawerSectionEvent } from "../types";
import { DRAWER_CLASSES, DRAWER_EVENTS } from "../constants";
import {
  createRipple,
} from "../../../core/compose/features/ripple";

import { setHTML } from "../../../core/dom/html";
import { activeElementOf } from "../../../core/dom/focus";
import { EXPAND_MORE_ICON } from "../../../core/icons/glyphs";
import { getIcon } from "../../../core/icons/registry";
import { safeUrl } from "../../../core/utils/url";

let drawerCount = 0;
const isDestination = (item: DrawerItemConfig) => item.type !== "divider" && item.type !== "section";
const isSection = (item: DrawerItemConfig) => item.type !== "divider" && !!item.items?.length;
/** A section that is also a destination: its header opens a page or runs an action. */
const isSelectableSection = (item: DrawerItemConfig) => isSection(item) && (item.href !== undefined || item.selectable === true);
const hasModifiers = (event: MouseEvent | KeyboardEvent) => event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
const enabled = (element: HTMLElement) => !element.matches('[disabled], [aria-disabled="true"]');
const visible = (element: HTMLElement) => enabled(element) && !element.closest("[inert], [hidden]");

const hasHeaderSelection = (header: HTMLElement): boolean => {
  const selection = header.ownerDocument.getSelection() as (Selection & {
    getComposedRanges?(options: { shadowRoots: ShadowRoot[] }): StaticRange[];
  }) | null;
  if (!selection) return false;
  const root = header.getRootNode();
  const range = root instanceof ShadowRoot ? selection.getComposedRanges?.({ shadowRoots: [root] })[0] : undefined;
  // A selection inside a shadow tree can be retargeted as a collapsed selection.
  if (range?.collapsed ?? selection.isCollapsed) return false;
  return header.contains(range?.startContainer ?? selection.anchorNode)
    || header.contains(range?.endContainer ?? selection.focusNode);
};

interface Section {
  id: string;
  index: number;
  label: string;
  group: HTMLElement;
  /** The section label or destination row. */
  header: HTMLElement;
  /** The chevron icon button that opens and closes the section. */
  button: HTMLElement;
  panel: HTMLElement;
  expanded: boolean;
}
interface Destination {
  item: DrawerItemConfig;
  element: HTMLElement;
  parent?: Section;
}

const initialActive = (items: DrawerItemConfig[]) =>
  items.flatMap(item => isSection(item) ? (isSelectableSection(item) ? [item, ...item.items!] : item.items!) : [item])
    .find(item => (isDestination(item) || isSelectableSection(item)) && item.active && !item.disabled)?.id || null;

/**
 * An empty or zero count is no badge: the same rule the standalone badge
 * applies to its own label ("a count of nothing is not news"). Kept local
 * because the drawer's badge is its spec's own "Badge label text" — plain
 * trailing text, not the badge component — so nothing of the badge module
 * comes with it.
 */
const hasBadge = (badge: string | undefined): badge is string => !!badge && badge !== "0";
/**
 * Component shape expected by withItems
 */
interface ItemsBaseComponent {
  element: HTMLElement;
  getClass: (name: string) => string;
  emit: (event: string, data?: unknown) => void;
}

/**
 * What withItems adds
 */
export interface ItemsFeature {
  itemsContainer: HTMLElement | null;
  drawerItems: {
    setActive: (id: string) => void;
    getActive: () => string | null;
    setItems: (items: DrawerItemConfig[]) => void;
    getItems: () => DrawerItemConfig[];
    setBadge: (id: string, badge: string) => void;
    expandSection: (id: string) => void;
    collapseSection: (id: string) => void;
    toggleSection: (id: string) => void;
    isSectionExpanded: (id: string) => boolean;
    getExpandedSections: () => string[];
    renderItems: () => void;
    destroy: () => void;
  };
}

/**
 * Creates a single navigation item element
 */
const createItemElement = (
  item: DrawerItemConfig,
  getClass: (name: string) => string,
  header = false,
): HTMLElement => {
  const { href } = item;
  const el = document.createElement(header ? "div" : href === undefined ? "button" : "a");
  el.className = getClass(DRAWER_CLASSES.ITEM);
  if (header) {
    if (item.disabled) el.setAttribute("aria-disabled", "true");
  } else if (href !== undefined) {
    if (item.disabled) el.setAttribute("role", "link");
    else el.setAttribute("href", safeUrl(href) || (href ? "about:blank" : ""));
  } else {
    el.setAttribute("type", "button");
    if (item.disabled) el.setAttribute("disabled", "");
  }
  if (!header) el.setAttribute("tabindex", item.disabled ? "-1" : "0");

  if (item.id) {
    el.dataset.id = item.id;
  }

  if (item.disabled && !header) {
    el.setAttribute("aria-disabled", "true");
  }

  // Active indicator (background shape)
  const indicator = document.createElement("span");
  indicator.className = getClass("drawer__active-indicator");
  el.appendChild(indicator);

  // Icon (optional, placed before label): the item's active icon while it is
  // the active destination, as the navigation rail swaps its destinations
  if (item.icon || item.activeIcon) {
    const iconEl = document.createElement("span");
    iconEl.className = getClass("drawer__item-icon");
    const usingActive = Boolean(item.active && item.activeIcon);
    setHTML(iconEl, usingActive ? item.activeIcon : item.icon);
    iconEl.classList.toggle(
      getClass("icon--directional"),
      Boolean(usingActive ? item.activeIconDirectional : item.iconDirectional),
    );
    iconEl.setAttribute("aria-hidden", "true");
    el.appendChild(iconEl);
  }

  // Label text
  if (item.label) {
    const labelEl = document.createElement("span");
    labelEl.className = getClass("drawer__item-label");
    labelEl.textContent = item.label;
    el.appendChild(labelEl);
  }

  // Badge (optional, placed after label). An empty or zero count is no badge.
  if (hasBadge(item.badge)) {
    const badgeEl = document.createElement("span");
    badgeEl.className = getClass("drawer__item-badge");
    badgeEl.textContent = item.badge;
    el.appendChild(badgeEl);
  }

  // Active state
  if (item.active) {
    el.classList.add(`${getClass("drawer__item")}--active`);
    el.setAttribute("aria-current", "page");
  }

  return el;
};

/**
 * Creates a divider element
 */
const createDividerElement = (
  getClass: (name: string) => string,
): HTMLElement => {
  const el = document.createElement("hr");
  el.className = getClass("drawer__divider");
  el.setAttribute("role", "separator");
  return el;
};

/**
 * Creates a section label element
 */
const createSectionElement = (
  item: DrawerItemConfig,
  getClass: (name: string) => string,
): HTMLElement => {
  const el = document.createElement("div");
  el.className = getClass("drawer__section-label");
  el.textContent = item.label || item.sectionLabel || "";
  return el;
};

/**
 * Adds item management functionality to the drawer component
 *
 * @param config - Drawer configuration
 * @returns Component enhancer function
 */
export const withItems =
  (config: DrawerConfig, shadow: boolean) =>
  <C extends ItemsBaseComponent>(component: C): C & ItemsFeature => {
    const cls = component.getClass;
    const itemsContainer = document.createElement("div");
    itemsContainer.className = cls(DRAWER_CLASSES.ITEMS);
    let currentItems = config.items ?? [];
    let activeId = initialActive(currentItems);
    let destinations: Destination[] = [];
    let instance: number | undefined;
    const sections = new Map<string, Section>();

    // Capture the registry value at creation, as with other drawer icons.
    const chevronMarkup = getIcon("expand-more", EXPAND_MORE_ICON);
    const ripple = config.ripple !== false ? createRipple() : null;
    let rippled: HTMLElement[] = [];
    const unmountRipples = (): void => {
      rippled.forEach(element => ripple?.unmount(element));
      rippled = [];
    };
    const mountRipple = (element: HTMLElement, disabled?: boolean): void => {
      if (!ripple || disabled) return;
      ripple.mount(element);
      rippled.push(element);
    };

    const paintSection = (section: Section, expanded: boolean): void => {
      section.expanded = expanded;
      section.button.setAttribute("aria-expanded", String(expanded));
      section.header.classList.toggle(cls(DRAWER_CLASSES.ITEM_EXPANDED), expanded);
      section.group.classList.toggle(cls("drawer__group--expanded"), expanded);
      section.panel.toggleAttribute("inert", !expanded);
    };
    const paintParent = (section: Section, active: boolean): void => {
      section.header.classList.toggle(cls(DRAWER_CLASSES.ITEM_HAS_ACTIVE), active);
    };

    const setExpanded = (section: Section | undefined, expanded: boolean, event?: Event): void => {
      if (!section || section.expanded === expanded) return;
      if (!expanded && section.panel.contains(activeElementOf(itemsContainer))) {
        (enabled(section.button) ? section.button : component.element).focus();
      }
      paintSection(section, expanded);
      const detail: DrawerSectionEvent = {
        id: section.id, value: section.id, label: section.label, expanded,
        ...(event && { originalEvent: event }),
      };
      component.emit(expanded ? DRAWER_EVENTS.EXPAND : DRAWER_EVENTS.COLLAPSE, detail);
    };

    const mapItems = (map: (item: DrawerItemConfig) => DrawerItemConfig): void => {
      currentItems = currentItems.map(item => {
        const next = map(item);
        return isSection(item) ? { ...next, items: item.items!.map(map) } : next;
      });
    };

    const expandOnActiveFor = (item: DrawerItemConfig | undefined): boolean =>
      item?.expandOnActive ?? config.expandOnActive ?? false;

    const setActive = (id: string, event?: Event): void => {
      const target = id ? destinations.find(({ item }) => item.id === id && !item.disabled) : undefined;
      if (id && !target) return;
      activeId = target ? id : null;
      for (const row of destinations) {
        const active = row === target;
        row.element.classList.toggle(cls("drawer__item--active"), active);
        if (active) row.element.setAttribute("aria-current", "page");
        else row.element.removeAttribute("aria-current");
        const icon = row.element.querySelector(`.${cls(DRAWER_CLASSES.ITEM_ICON)}`);
        if (icon) {
          const usingActive = Boolean(active && row.item.activeIcon);
          setHTML(icon, usingActive ? row.item.activeIcon : row.item.icon);
          icon.classList.toggle(
            cls("icon--directional"),
            Boolean(usingActive ? row.item.activeIconDirectional : row.item.iconDirectional),
          );
        }
      }
      for (const section of sections.values()) paintParent(section, section === target?.parent);
      const targetSection = target ? sections.get(target.item.id ?? "") : undefined;
      if (target && targetSection && targetSection.header === target.element) {
        if (expandOnActiveFor(target.item) && !targetSection.expanded) setExpanded(targetSection, true, event);
      } else if (target?.parent && !target.parent.expanded) {
        paintSection(target.parent, true);
      }
      mapItems(item => ({ ...item, active: item.id === id }));
    };

    const renderItems = (): void => {
      // A re-render (new items, an element's label edit) rebuilds every row:
      // the focus goes back to the same row, or the same section chevron.
      const focused = activeElementOf(itemsContainer) as HTMLElement | null;
      const refocus = focused && itemsContainer.contains(focused) && focused.dataset.id !== undefined
        ? { id: focused.dataset.id, toggle: focused.classList.contains(cls(DRAWER_CLASSES.ITEM_TOGGLE)) }
        : null;
      unmountRipples();
      itemsContainer.replaceChildren();
      destinations = [];
      sections.clear();
      const usedDomIds = new Set<string>();
      const namedSections = new Set(currentItems.filter(isSection).map(item => item.id));
      let sectionIndex = 0;

      const renderItem = (item: DrawerItemConfig, container: HTMLElement, parent?: Section): void => {
        if (item.type === "divider") {
          container.append(createDividerElement(cls));
          return;
        }
        if (item.type === "section") {
          container.append(createSectionElement(item, cls));
          return;
        }
        const active = !!activeId && item.id === activeId && !item.disabled;
        const element = createItemElement({ ...item, active }, cls);
        if (parent) {
          element.classList.add(cls(DRAWER_CLASSES.ITEM_CHILD));
          element.dataset.parentId = parent.id;
        }
        wireDestination(item, element, parent);
        container.append(element);
      };

      function wireDestination(item: DrawerItemConfig, element: HTMLElement, parent?: Section): void {
        const index = destinations.length;
        element.dataset.navIndex = String(index);
        destinations.push({ item, element, parent });
        element.addEventListener("click", (event) => {
          if (item.disabled) {
            event.preventDefault();
            return;
          }
          if (item.href !== undefined && (hasModifiers(event) || event.button !== 0)) return;
          if (!item.id) return;
          setActive(item.id, event);
          const detail: DrawerSelectEvent = { id: item.id, value: item.id, label: item.label || "", index, originalEvent: event };
          component.emit(DRAWER_EVENTS.SELECT, detail);
        });
        mountRipple(element, item.disabled);
      }

      currentItems.forEach((item, index) => {
        if (!isSection(item)) {
          renderItem(item, itemsContainer);
          return;
        }

        let id = item.id;
        if (!id) {
          do { id = String(sectionIndex++); } while (namedSections.has(id));
        }
        const slug = id.replace(/[^\w-]+/g, "-");
        // Shadow roots scope ID references. Light-DOM instances can share
        // item ids, so give each factory drawer a document-wide namespace.
        const scope = shadow ? "" : `${instance ??= ++drawerCount}-`;
        const base = cls(`drawer-sec-${scope}${slug}`);
        let prefix = base;
        for (let suffix = 1; usedDomIds.has(prefix); suffix++) prefix = `${base}-${suffix}`;
        usedDomIds.add(prefix);

        const label = item.label || item.sectionLabel || "";
        const group = document.createElement("div");
        group.className = cls(DRAWER_CLASSES.GROUP);
        group.dataset.sectionId = id;
        // A destination and its chevron are sibling controls. A plain
        // section delegates pointer activation to its label row and keeps
        // the chevron as its keyboard control.
        const selectable = isSelectableSection(item);
        const selfActive = selectable && !!activeId && activeId === id && !item.disabled;
        const header = selectable
          ? createItemElement({ ...item, id, label, items: undefined, active: selfActive }, cls)
          : createItemElement({ ...item, id, label, href: undefined, active: false }, cls, true);
        header.id = `${prefix}-header`;
        header.classList.add(cls(DRAWER_CLASSES.ITEM_EXPANDABLE), cls(selectable ? DRAWER_CLASSES.ITEM_SELECTABLE : DRAWER_CLASSES.ITEM_HEADER));
        const button = document.createElement("button");
        button.type = "button";
        button.id = `${prefix}-btn`;
        button.className = cls(DRAWER_CLASSES.ITEM_TOGGLE);
        // An explicit tab stop: WebKit's default Tab skips native buttons,
        // and the rows already carry tabindex="0" for the same reason.
        button.setAttribute("tabindex", item.disabled ? "-1" : "0");
        button.dataset.id = id;
        button.setAttribute("aria-label", label);
        if (item.disabled) {
          button.disabled = true;
          button.setAttribute("aria-disabled", "true");
        }
        const chevron = document.createElement("span");
        chevron.className = cls(DRAWER_CLASSES.ITEM_CHEVRON);
        chevron.setAttribute("aria-hidden", "true");
        setHTML(chevron, chevronMarkup);
        button.append(chevron);
        let row: HTMLElement = header;
        if (selectable) {
          row = document.createElement("div");
          row.className = cls(DRAWER_CLASSES.ITEM_ROW);
          row.append(header, button);
        } else header.append(button);

        const panel = document.createElement("div");
        panel.className = cls(DRAWER_CLASSES.GROUP_ITEMS);
        panel.id = `${prefix}-panel`;
        panel.setAttribute("role", "group");
        // The panel is named by the header's label alone; the header also
        // holds the chevron, whose aria-label would repeat the name.
        const labelElement = header.querySelector<HTMLElement>(`.${cls(DRAWER_CLASSES.ITEM_LABEL)}`);
        if (labelElement) labelElement.id = `${prefix}-label`;
        panel.setAttribute("aria-labelledby", labelElement ? labelElement.id : header.id);
        button.setAttribute("aria-controls", panel.id);
        const inner = document.createElement("div");
        inner.className = cls(DRAWER_CLASSES.GROUP_ITEMS_INNER);
        panel.append(inner);
        group.append(row, panel);
        itemsContainer.append(group);

        const section: Section = { id, index, label, group, header, button, panel, expanded: false };
        sections.set(id, section);
        if (selectable) wireDestination({ ...item, id, label, items: undefined }, header);
        item.items!.forEach(child => renderItem(child, inner, section));
        const active = !!activeId && item.items!.some(child => isDestination(child) && !child.disabled && child.id === activeId);
        paintParent(section, active);
        const opensOnActive = selfActive && expandOnActiveFor(item);
        paintSection(section, item.expanded ?? (active || opensOnActive));
        const hitArea = selectable ? button : header;
        let selectedOnPress = false;
        if (!selectable && !item.disabled) {
          header.addEventListener("pointerdown", event => {
            // A click can clear the range before its click listener runs.
            selectedOnPress = !button.contains(event.target as Node) && hasHeaderSelection(header);
          });
        }
        hitArea.addEventListener("click", event => {
          if (item.disabled) return;
          if (!button.contains(event.target as Node)) {
            if (event.button !== 0 || (event.detail > 0 && (selectedOnPress || hasHeaderSelection(header)))) return;
            button.focus({ preventScroll: true });
            if (group.parentElement !== itemsContainer) return;
          }
          setExpanded(section, !section.expanded, event);
        });
        mountRipple(button, item.disabled);
      });

      if (refocus) {
        const target = [...itemsContainer.querySelectorAll<HTMLElement>("[data-id]")].find(element =>
          element.dataset.id === refocus.id
          && element.classList.contains(cls(DRAWER_CLASSES.ITEM_TOGGLE)) === refocus.toggle
          && !element.matches(`.${cls(DRAWER_CLASSES.ITEM_HEADER)}`));
        target?.focus();
      }
    };

    const setItems = (items: DrawerItemConfig[]): void => {
      currentItems = items;
      activeId = initialActive(items);
      renderItems();
    };

    const setBadge = (id: string, badge: string): void => {
      const section = sections.get(id);
      const element = section?.header ?? destinations.find(row => row.element.dataset.id === id)?.element;
      if (!element) return;

      let badgeElement = element.querySelector(`.${cls(DRAWER_CLASSES.ITEM_BADGE)}`);
      if (hasBadge(badge)) {
        if (!badgeElement) {
          badgeElement = document.createElement("span");
          badgeElement.className = cls(DRAWER_CLASSES.ITEM_BADGE);
          element.insertBefore(badgeElement, element.querySelector(`.${cls(DRAWER_CLASSES.ITEM_TOGGLE)}`));
        }
        badgeElement.textContent = badge;
      } else badgeElement?.remove();
      if (section && currentItems[section.index].id !== id) {
        currentItems = currentItems.map((item, index) => index === section.index ? { ...item, badge } : item);
      } else mapItems(item => item.id === id ? { ...item, badge } : item);
    };

    const visibleItems = (container: HTMLElement): HTMLElement[] =>
      [...container.querySelectorAll<HTMLElement>(`button.${cls(DRAWER_CLASSES.ITEM)}, a.${cls(DRAWER_CLASSES.ITEM)}, .${cls(DRAWER_CLASSES.ITEM_TOGGLE)}`)].filter(visible);

    const handleKeydown = (event: KeyboardEvent): void => {
      const { key } = event;
      const items = visibleItems(itemsContainer);
      if (!items.length) return;
      const current = activeElementOf(itemsContainer) as HTMLElement;
      const index = items.indexOf(current);
      let next: HTMLElement | undefined;

      switch (key) {
        case "ArrowDown": next = items[(index + 1) % items.length]; break;
        case "ArrowUp": next = items[index > 0 ? index - 1 : items.length - 1]; break;
        case "Home": next = items[0]; break;
        case "End": next = items.at(-1); break;
        case "Enter":
        case " ":
          if (key === "Enter" && current?.localName === "a" && hasModifiers(event)) return;
          event.preventDefault();
          if (index >= 0) {
            const section = sections.get(current.dataset.id ?? "");
            if (section?.button === current) setExpanded(section, !section.expanded, event);
            else current.click();
          }
          return;
        case "ArrowRight":
        case "ArrowLeft": {
          if (index < 0 || !sections.size) return;
          const opens = key === (itemsContainer.matches(":dir(rtl)") ? "ArrowLeft" : "ArrowRight");
          const section = sections.get(current.dataset.id ?? "");
          const parent = sections.get(current.dataset.parentId ?? "");
          if (section && (section.button === current || section.header === current)) {
            event.preventDefault();
            if (opens && section.expanded) visibleItems(section.panel)[0]?.focus();
            else setExpanded(section, opens, event);
          } else if (!opens && parent && enabled(parent.button)) {
            event.preventDefault();
            parent.button.focus();
          }
          return;
        }
        default: return;
      }
      event.preventDefault();
      next?.focus();
    };
    itemsContainer.addEventListener("keydown", handleKeydown);
    renderItems();

    return {
      ...component,
      itemsContainer,
      drawerItems: {
        setActive,
        getActive: () => activeId,
        setItems,
        getItems: () => {
          if (!sections.size) return currentItems;
          const items = currentItems.slice();
          for (const { index, expanded } of sections.values()) {
            items[index] = { ...items[index], expanded };
          }
          return items;
        },
        setBadge,
        expandSection: id => setExpanded(sections.get(id), true),
        collapseSection: id => setExpanded(sections.get(id), false),
        toggleSection: id => {
          const section = sections.get(id);
          if (section) setExpanded(section, !section.expanded);
        },
        isSectionExpanded: id => sections.get(id)?.expanded ?? false,
        getExpandedSections: () => [...sections.values()].filter(section => section.expanded).map(section => section.id),
        renderItems,
        destroy: unmountRipples,
      },
    };
  };
