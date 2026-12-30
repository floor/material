import { LIST_EVENTS } from "../constants";
import { getCleanup } from "../../../core/compose/cleanup";
import { activeElementOf } from "../../../core/dom/focus";
import { addIdRef, removeIdRef } from "../../../core/dom/attributes";
import { canUseRow, checkableElementHost, isDataItem, itemId, itemLabel, renderAnatomy } from "./anatomy";
import type { ListConfig, ListFeatureHost, ListItem, ListRenderer, ListRow, ScrollPosition } from "../types";

export const withRenderer = (config: ListConfig<ListItem>) =>
  <C extends ListFeatureHost>(component: C): C & { list: ListRenderer; eventTarget: { current: unknown } } => {
  const items = config.items;
  const resources = getCleanup(component);
  const eventTarget: { current: unknown } = { current: component };
  const getClass = component.getClass;
  const container = document.createElement("div");
  container.className = getClass("list__content");
  container.setAttribute("role", "list");
  if (config.ariaLabel) container.setAttribute("aria-label", config.ariaLabel);
  component.element.append(container);
  let rows: ListRow[] = [];
  const listeners = new Set<() => void>();
  const watching = new WeakSet<HTMLElement>();
  // What the list wrote onto an element it does not own (a caller's row or
  // button). Only these values are renewed or taken back later; a caller's own
  // attributes and properties are left alone.
  const ownedLabels = new WeakMap<Element, string>();
  const ownedLabelledBy = new WeakMap<Element, Set<string>>();
  const ownedDescribedBy = new WeakMap<Element, Set<string>>();
  const ownedRowDisabled = new WeakMap<HTMLElement, string | null>();
  const ownedActionDisabled = new WeakMap<HTMLButtonElement, boolean>();
  const activeOwnedLabel = (element: Element): string | undefined => {
    const owned = ownedLabels.get(element);
    if (owned === undefined) return undefined;
    if (element.getAttribute("aria-label") !== owned) {
      ownedLabels.delete(element);
      return undefined;
    }
    return owned;
  };
  const setOwnedLabel = (element: Element, next: string | null): void => {
    const owned = activeOwnedLabel(element);
    const current = element.getAttribute("aria-label");
    if (next === null) {
      if (owned !== undefined && current === owned) element.removeAttribute("aria-label");
      ownedLabels.delete(element);
      return;
    }
    if (current === null || current === owned) {
      element.setAttribute("aria-label", next);
      ownedLabels.set(element, next);
    } else {
      ownedLabels.delete(element);
    }
  };
  const syncIdRefs = (
    owned: WeakMap<Element, Set<string>>, element: Element, attribute: string, ids: string[],
  ): void => {
    const next = new Set(ids.filter(Boolean));
    const mine = owned.get(element) ?? new Set<string>();
    for (const id of Array.from(mine)) {
      if (next.has(id)) continue;
      removeIdRef(element, attribute, id);
      mine.delete(id);
    }
    const current = new Set((element.getAttribute(attribute) ?? "").split(/[ \t\n\f\r]+/).filter(Boolean));
    for (const id of next) {
      if (current.has(id)) continue;
      addIdRef(element, attribute, id);
      mine.add(id);
    }
    if (mine.size) owned.set(element, mine); else owned.delete(element);
  };
  const setOwnedRowDisabled = (element: HTMLElement, disabled: boolean): void => {
    if (disabled) {
      if (!ownedRowDisabled.has(element)) ownedRowDisabled.set(element, element.getAttribute("aria-disabled"));
      element.setAttribute("aria-disabled", "true");
      return;
    }
    if (!ownedRowDisabled.has(element)) return;
    const previous = ownedRowDisabled.get(element);
    ownedRowDisabled.delete(element);
    if (element.getAttribute("aria-disabled") !== "true") return;
    if (previous === null || previous === undefined) element.removeAttribute("aria-disabled");
    else element.setAttribute("aria-disabled", previous);
  };
  const setOwnedActionDisabled = (action: HTMLButtonElement, disabled: boolean): void => {
    if (disabled) {
      if (!ownedActionDisabled.has(action)) ownedActionDisabled.set(action, action.disabled);
      action.disabled = true;
      return;
    }
    if (!ownedActionDisabled.has(action)) return;
    const original = ownedActionDisabled.get(action)!;
    ownedActionDisabled.delete(action);
    action.disabled = original;
  };
  const renderAllItems = () => {
    if (resources.destroyed) return;
    const ids = new Set<string>();
    for (const [index, item] of items.entries()) {
      if (!item || !isDataItem(item)) continue;
      const id = itemId(item, index);
      if (ids.has(id)) throw new Error(`Duplicate list item ID: ${id}`);
      ids.add(id);
    }
    const focused = activeElementOf(container);
    const active = rows.find(row => row.action === focused)?.id;
    const previous = new Map(rows.map(row => [row.id, row]));
    const nextRows: ListRow[] = [];
    const elements: HTMLElement[] = [];
    items.forEach((item, index) => {
      if (!item) return;
      if (!isDataItem(item)) {
        const element = renderAnatomy(item, getClass);
        element.setAttribute("role", item.kind === "divider" ? "separator" : "presentation");
        elements.push(element); return;
      }
      const id = itemId(item, index);
      const actionOnly = config.selection === "action";
      const existing = config.renderItem ? undefined : previous.get(id);
      let element: HTMLElement;
      let ownButton: HTMLButtonElement | undefined;
      if (config.renderItem) {
        const content = config.renderItem(item, index);
        if (content.matches("button, input, select, textarea, a")) {
          element = document.createElement("div"); element.append(content);
          if (actionOnly && content.tagName === "BUTTON") ownButton = content as HTMLButtonElement;
        } else element = content;
      } else element = renderAnatomy(item, getClass, existing?.element);
      element.classList.add(getClass("list__item"));
      element.setAttribute("role", "listitem");
      element.dataset.id = id;
      element.classList.toggle(getClass("list__item--disabled"), !!item.disabled);
      setOwnedRowDisabled(element, !!item.disabled);
      let action: HTMLButtonElement | undefined;
      if (config.trackSelection || actionOnly) {
        const actionClass = getClass("list__action");
        const existingActions = existing?.action
          ? [existing.action]
          : Array.from(element.children).filter(
            (child): child is HTMLButtonElement => child.tagName === "BUTTON" && child.classList.contains(actionClass),
          );
        const reusedAction = ownButton ?? existingActions[0];
        if (!ownButton) for (const extra of existingActions.slice(1)) extra.remove();
        action = reusedAction ?? document.createElement("button");
        if (ownButton) {
          ownButton.type = "button";
          action.classList.add(actionClass);
        } else {
          action.type = "button";
          action.className = actionClass;
        }
        setOwnedActionDisabled(action, !!item.disabled);
        if (actionOnly) action.removeAttribute("aria-pressed");
        else if (!reusedAction) action.setAttribute("aria-pressed", "false");
        const headline = element.querySelector<HTMLElement>(`.${getClass("list__headline")}`);
        const supporting = element.querySelector<HTMLElement>(`.${getClass("list__supporting")}`);
        const ownedFallback = activeOwnedLabel(action);
        const callerLabel = action.hasAttribute("aria-label") && ownedFallback === undefined;
        const headlineId = headline?.id && headline.textContent?.trim() ? headline.id : null;
        if (headlineId && !callerLabel) {
          syncIdRefs(ownedLabelledBy, action, "aria-labelledby", [headlineId]);
          setOwnedLabel(action, null);
        } else {
          syncIdRefs(ownedLabelledBy, action, "aria-labelledby", []);
          const hasLabelledBy = (action.getAttribute("aria-labelledby") ?? "").trim() !== "";
          const hasOwnText = !!ownButton?.textContent?.trim();
          if (ownButton && (hasOwnText || callerLabel || hasLabelledBy)) {
            setOwnedLabel(action, null);
          } else {
            const fallbackName = itemLabel(item)?.trim() || element.textContent?.trim() || (item.id !== undefined ? String(item.id).trim() : "") || "Select item";
            setOwnedLabel(action, fallbackName);
          }
        }
        syncIdRefs(ownedDescribedBy, action, "aria-describedby", supporting?.id ? [supporting.id] : []);
        element.classList.add(getClass("list__item--interactive"));
        if (!reusedAction) element.prepend(action);
      }
      nextRows.push({ item, id, index, element, action });
      elements.push(element);
    });
    if (items.length === 0) {
      const empty = document.createElement("div"); empty.className = getClass("list__empty");
      empty.setAttribute("role", "presentation"); empty.textContent = "No items"; elements.push(empty);
    }
    if (config.renderItem) {
      // Custom renderers still run for every item and own replacement of their content.
      const fragment = document.createDocumentFragment();
      for (const element of elements) fragment.append(element);
      container.replaceChildren(fragment);
    } else {
      const retained = new Set(elements);
      for (const child of Array.from(container.children)) {
        if (!retained.has(child as HTMLElement)) child.remove();
      }
      // Arrange around the focused row, so even a reorder can leave it connected.
      const pivot = focused === null ? -1 : elements.findIndex(element => element.parentNode === container && element.contains(focused));
      const place = (from: number, to: number, before: Element | null) => {
        for (let index = to - 1; index >= from; index--) {
          const element = elements[index]!;
          if (element.parentNode !== container || element.nextElementSibling !== before) container.insertBefore(element, before);
          before = element;
        }
      };
      if (pivot !== -1) place(0, pivot, elements[pivot]!);
      place(pivot + 1, elements.length, null);
    }
    rows = nextRows;
    if (config.selection === "action") {
      const enabled = rows.filter(row => row.action && canUseRow(row, true));
      const tabTarget = (active !== undefined ? enabled.find(row => row.id === active) : undefined) ?? enabled[0];
      for (const row of rows) if (row.action) row.action.tabIndex = row === tabTarget ? 0 : -1;
    }
    alignTallRows();
    watchDeferredControls();
    listeners.forEach(listener => listener());
    if (active !== undefined && activeElementOf(container) !== focused) rows.find(row => row.id === active)?.action?.focus();
    component.emit?.(LIST_EVENTS.LOAD, { items, loading: false, hasNext: false, hasPrev: false, component: eventTarget.current });
  };
  /** A checkable element defined after this list upgrades inside its row: refresh then, to reach its shadow input. */
  const watchDeferredControls = () => {
    for (const row of rows) {
      const slot = row.element.querySelector<HTMLElement>(`.${getClass("list__trailing")}[data-list-control]`);
      if (!slot) continue;
      for (const host of Array.from(slot.querySelectorAll<HTMLElement>("*"))) {
        if (!checkableElementHost(host) || watching.has(host)) continue;
        const registry = host.ownerDocument.defaultView?.customElements;
        if (!registry || registry.get(host.localName)) continue;
        watching.add(host);
        registry.whenDefined(host.localName).then(() => {
          watching.delete(host);
          if (!resources.destroyed && host.isConnected) renderAllItems();
        }, () => watching.delete(host));
      }
    }
  };
  const topAligned = getClass("list__item--top-aligned");
  // ListItem.kt centers below 80 dp and top-aligns at 80. Toggling the class
  // does not change the row height, so the observer settles.
  const alignTallRows = () => {
    if (config.variant !== "segmented" || resources.destroyed) return;
    for (const row of rows) row.element.classList.toggle(topAligned, row.element.getBoundingClientRect().height >= 80);
  };
  if (config.variant === "segmented" && typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(() => alignTallRows());
    observer.observe(container);
    resources.add(() => observer.disconnect());
  }
  const scrollRow = (row: ListRow | undefined, position: ScrollPosition, animate: boolean) => {
    row?.element.scrollIntoView({ behavior: animate ? "smooth" : "auto", block: position });
  };
  const scrollToItem = (id: string | number, position: ScrollPosition = "start", animate = false) => scrollRow(rows.find(row => row.id === String(id)), position, animate);
  const scrollToIndex = (index: number, position: ScrollPosition = "start", animate = false) => scrollRow(rows.find(row => row.index === index), position, animate);
  renderAllItems();
  resources.add(() => { listeners.clear(); rows = []; container.replaceChildren(); });
  return {
    ...component,
    eventTarget,
    list: {
      getRows: () => rows,
      onRender: handler => { listeners.add(handler); return () => { listeners.delete(handler); }; },
      getItems: () => items,
      getAllItems: () => items,
      getVisibleItems: () => items,
      refresh: renderAllItems,
      scrollToItem,
      scrollToIndex,
      // Compatibility methods (no-ops for rendered lists)
      loadNext: () => Promise.resolve({ hasNext: false, items: [] }),
      loadPage: () => Promise.resolve({ hasNext: false, items: [] }),
      loadPrevious: () => Promise.resolve({ hasPrev: false, items: [] }),
      scrollNext: () => Promise.resolve({ hasNext: false, items: [] }),
      scrollPrevious: () => Promise.resolve({ hasPrev: false, items: [] }),
      scrollToItemById: (
        itemId: string | number,
        position?: ScrollPosition,
        animate?: boolean
      ) => {
        scrollToItem(itemId, position, animate);
        return Promise.resolve();
      },
      onCollectionChange: () => () => {}, // No-op unsubscribe
      onPageChange: () => () => {}, // No-op unsubscribe
      getCurrentPage: () => 1,
      getPageSize: () => items.length,
      getCollection: () => null,
      isApiMode: () => false,
      isLoading: () => false,
      hasNextPage: () => false,    }
  };
};
export default withRenderer;
