import { LIST_EVENTS } from "../constants.js";
import { getCleanup } from "../../../core/compose/cleanup.js";
import { activeElementOf } from "../../../core/dom/focus.js";
import { isDataItem, itemId, itemLabel, renderAnatomy } from "./anatomy.js";
export const withRenderer = (config) => (component) => {
    const items = config.items;
    const resources = getCleanup(component);
    const eventTarget = { current: component };
    const getClass = component.getClass;
    const container = document.createElement("div");
    container.className = getClass("list__content");
    container.setAttribute("role", "presentation");
    component.element.append(container);
    let rows = [];
    const listeners = new Set();
    const renderAllItems = () => {
        if (resources.destroyed)
            return;
        const ids = new Set();
        for (const [index, item] of items.entries()) {
            if (!item || !isDataItem(item))
                continue;
            const id = itemId(item, index);
            if (ids.has(id))
                throw new Error(`Duplicate list item ID: ${id}`);
            ids.add(id);
        }
        const active = rows.find(row => row.action === activeElementOf(container))?.id;
        rows = [];
        const fragment = document.createDocumentFragment();
        items.forEach((item, index) => {
            if (!item)
                return;
            if (!isDataItem(item)) {
                const element = document.createElement("div");
                if (item.kind === "divider") {
                    element.className = getClass("list__divider");
                    element.setAttribute("role", "separator");
                    if (item.inset)
                        element.classList.add(getClass("list__divider--inset"));
                }
                else {
                    element.className = getClass("list__subheader");
                    element.setAttribute("role", "presentation");
                    element.textContent = itemLabel(item);
                }
                fragment.append(element);
                return;
            }
            let element;
            if (config.renderItem) {
                const content = config.renderItem(item, index);
                if (content.matches("button, input, select, textarea, a")) {
                    element = document.createElement("div");
                    element.append(content);
                }
                else
                    element = content;
            }
            else
                element = renderAnatomy(item, getClass);
            element.classList.add(getClass("list__item"));
            element.setAttribute("role", "listitem");
            const id = itemId(item, index);
            element.dataset.id = id;
            if (item.disabled) {
                element.classList.add(getClass("list__item--disabled"));
                element.setAttribute("aria-disabled", "true");
            }
            let action;
            if (config.trackSelection) {
                action = document.createElement("button");
                action.type = "button";
                action.className = getClass("list__action");
                action.disabled = !!item.disabled;
                action.setAttribute("aria-pressed", "false");
                const headline = element.querySelector(`.${getClass("list__headline")}`);
                const supporting = element.querySelector(`.${getClass("list__supporting")}`);
                if (headline?.id && headline.textContent)
                    action.setAttribute("aria-labelledby", headline.id);
                else
                    action.setAttribute("aria-label", itemLabel(item) || element.textContent || "Select item");
                if (supporting?.id)
                    action.setAttribute("aria-describedby", supporting.id);
                element.classList.add(getClass("list__item--interactive"));
                element.prepend(action);
            }
            rows.push({ item, id, index, element, action });
            fragment.append(element);
        });
        if (items.length === 0) {
            const empty = document.createElement("div");
            empty.className = getClass("list__empty");
            empty.setAttribute("role", "presentation");
            empty.textContent = "No items";
            fragment.append(empty);
        }
        container.replaceChildren(fragment);
        alignTallRows();
        listeners.forEach(listener => listener());
        if (active !== undefined)
            rows.find(row => row.id === active)?.action?.focus();
        component.emit?.(LIST_EVENTS.LOAD, { items, loading: false, hasNext: false, hasPrev: false, component: eventTarget.current });
    };
    const topAligned = getClass("list__item--top-aligned");
    const alignTallRows = () => {
        if (config.variant !== "segmented" || resources.destroyed)
            return;
        for (const row of rows)
            row.element.classList.toggle(topAligned, row.element.getBoundingClientRect().height >= 80);
    };
    if (config.variant === "segmented" && typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(() => alignTallRows());
        observer.observe(container);
        resources.add(() => observer.disconnect());
    }
    const scrollRow = (row, position, animate) => {
        row?.element.scrollIntoView({ behavior: animate ? "smooth" : "auto", block: position });
    };
    const scrollToItem = (id, position = "start", animate = false) => scrollRow(rows.find(row => row.id === String(id)), position, animate);
    const scrollToIndex = (index, position = "start", animate = false) => scrollRow(rows.find(row => row.index === index), position, animate);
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
            loadNext: () => Promise.resolve({ hasNext: false, items: [] }),
            loadPage: () => Promise.resolve({ hasNext: false, items: [] }),
            loadPrevious: () => Promise.resolve({ hasPrev: false, items: [] }),
            scrollNext: () => Promise.resolve({ hasNext: false, items: [] }),
            scrollPrevious: () => Promise.resolve({ hasPrev: false, items: [] }),
            scrollToItemById: (itemId, position, animate) => {
                scrollToItem(itemId, position, animate);
                return Promise.resolve();
            },
            onCollectionChange: () => () => { },
            onPageChange: () => () => { },
            getCurrentPage: () => 1,
            getPageSize: () => items.length,
            getCollection: () => null,
            isApiMode: () => false,
            isLoading: () => false,
            hasNextPage: () => false,
        }
    };
};
export default withRenderer;
