import { createEmitter } from "../../core/state/emitter.js";
import { activeElementOf } from "../../core/dom/focus.js";
import createNavigationBar from "../navigation-bar/index.js";
import createNavigationRail from "../navigation-rail/index.js";
import { frameLayoutWidth, mediumTwoPaneThreshold, parseWidthsAttr, WIDTHS_ATTRIBUTE } from "./pane-widths.js";
const isMediumTwoPane = (root) => {
    const layout = root.getAttribute("data-layout") ?? "list-detail";
    const threshold = mediumTwoPaneThreshold(layout, parseWidthsAttr(root.getAttribute(WIDTHS_ATTRIBUTE)));
    if (threshold >= 840)
        return false;
    if (threshold <= 600)
        return true;
    return frameLayoutWidth(root) >= threshold;
};
export const resolveNavigationMode = (size, mediumTwoPane, expandAt = "large") => {
    if (size === "compact")
        return "bar";
    if (size === "medium")
        return mediumTwoPane ? "bar" : "rail-collapsed";
    if (size === "expanded")
        return "rail-collapsed";
    if (size === "large")
        return expandAt === "large" ? "rail-expanded" : "rail-collapsed";
    return expandAt === "never" ? "rail-collapsed" : "rail-expanded";
};
const destinationButtons = (container) => {
    const items = Array.from(container.querySelectorAll('[class*="__item"]'));
    return items.length ? items : Array.from(container.querySelectorAll("button, a"));
};
const focusedDestinationId = (container, items) => {
    const active = activeElementOf(container);
    if (!(active instanceof HTMLElement) || !container.contains(active))
        return null;
    const dataId = active.getAttribute("data-id") ?? active.closest("[data-id]")?.getAttribute("data-id");
    if (dataId)
        return dataId;
    const buttons = destinationButtons(container);
    const idx = buttons.indexOf(active);
    return idx >= 0 ? (items[idx]?.id ?? null) : null;
};
const focusDestination = (container, id, items) => {
    const byAttr = container.querySelector(`[data-id="${CSS.escape(id)}"]`);
    const target = byAttr
        ?? container.querySelector('[aria-current="page"]')
        ?? destinationButtons(container)[items.findIndex((item) => item.id === id)];
    target?.focus({ preventScroll: true });
};
export function createAdaptiveNavigation(scaffold, config) {
    const emitter = createEmitter();
    const expandAt = config.expandAt ?? "large";
    let items = config.items.map((item) => ({ ...item }));
    let activeId = config.active ?? items.find((item) => item.active)?.id ?? null;
    let currentMode = null;
    let bar = null;
    let rail = null;
    let lastFocused = null;
    let destroyed = false;
    const activeNavEl = () => (currentMode === "bar" ? bar?.element ?? null : rail?.element ?? null);
    const onFocusIn = (event) => {
        const navEl = activeNavEl();
        if (!navEl || !currentMode)
            return;
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (!target || !navEl.contains(target)) {
            lastFocused = null;
            return;
        }
        const id = focusedDestinationId(navEl, items) ?? activeId;
        if (id)
            lastFocused = { mode: currentMode, id };
    };
    const onFocusOut = (event) => {
        if (event.relatedTarget instanceof Node) {
            const navEl = activeNavEl();
            if (!navEl || !navEl.contains(event.relatedTarget))
                lastFocused = null;
        }
    };
    const onPointerDown = (event) => {
        const navEl = activeNavEl();
        if (!navEl || !(event.target instanceof Node) || !navEl.contains(event.target))
            lastFocused = null;
    };
    scaffold.element.addEventListener("focusin", onFocusIn);
    scaffold.element.addEventListener("focusout", onFocusOut);
    scaffold.element.ownerDocument.addEventListener("pointerdown", onPointerDown, true);
    if (config.onSelect)
        emitter.on("select", config.onSelect);
    if (config.onModeChange)
        emitter.on("modechange", config.onModeChange);
    const itemsWithActive = () => items.map((item) => ({ ...item, active: activeId !== null && item.id === activeId }));
    const handleSelect = (event) => {
        activeId = event.id;
        emitter.emit("select", event);
    };
    const mountBar = () => {
        const created = createNavigationBar({
            items: itemsWithActive(),
            ariaLabel: config.ariaLabel,
            ripple: config.ripple,
            onSelect: handleSelect,
        });
        if (activeId !== null)
            created.setActive(activeId);
        scaffold.setRegion("bottom", created.element);
        return created;
    };
    const mountRail = (expanded) => {
        const created = createNavigationRail({
            items: itemsWithActive(),
            ariaLabel: config.ariaLabel,
            expanded,
            expandedWidth: config.expandedWidth,
            header: config.header,
            showToggle: config.showToggle,
            ripple: config.ripple,
            onSelect: handleSelect,
        });
        if (activeId !== null)
            created.setActive(activeId);
        scaffold.setRegion("leading", created.element);
        return created;
    };
    const sync = (size, report = true) => {
        if (destroyed)
            return;
        const next = resolveNavigationMode(size, isMediumTwoPane(scaffold.element), expandAt);
        if (next === currentMode)
            return;
        const prevMode = currentMode;
        const prevContainer = prevMode === "bar" ? bar?.element : rail?.element;
        const doc = scaffold.element.ownerDocument;
        const docActive = doc.activeElement;
        const dropped = docActive === null || docActive === doc.body || docActive === doc.documentElement;
        const focusId = (prevContainer ? focusedDestinationId(prevContainer, items) : null)
            ?? (prevMode !== null && lastFocused?.mode === prevMode && dropped ? lastFocused.id : null);
        if (next === "bar") {
            if (rail) {
                scaffold.setRegion("leading", null);
                rail.destroy();
                rail = null;
            }
            if (!bar)
                bar = mountBar();
        }
        else {
            const wantExpanded = next === "rail-expanded";
            if (bar) {
                scaffold.setRegion("bottom", null);
                bar.destroy();
                bar = null;
            }
            if (rail) {
                if (wantExpanded && !rail.isExpanded())
                    rail.expand();
                else if (!wantExpanded && rail.isExpanded())
                    rail.collapse();
            }
            else {
                rail = mountRail(wantExpanded);
            }
        }
        currentMode = next;
        const nextContainer = next === "bar" ? bar?.element : rail?.element;
        if (focusId && nextContainer && prevMode !== null && ((prevMode === "bar") !== (next === "bar"))) {
            focusDestination(nextContainer, focusId, items);
            lastFocused = { mode: next, id: focusId };
        }
        else if (lastFocused && prevMode !== null && lastFocused.mode === prevMode) {
            lastFocused = { mode: next, id: lastFocused.id };
        }
        if (report && prevMode !== null) {
            emitter.emit("modechange", { mode: next, size });
        }
    };
    const onSizeChange = ({ size }) => sync(size, true);
    scaffold.on("sizechange", onSizeChange);
    const FrameResizeObserver = scaffold.element.ownerDocument.defaultView?.ResizeObserver ?? globalThis.ResizeObserver;
    let frameObserver = null;
    if (typeof FrameResizeObserver === "function") {
        frameObserver = new FrameResizeObserver(() => sync(scaffold.getSize(), true));
        frameObserver.observe(scaffold.element);
    }
    sync(scaffold.getSize(), false);
    const api = {
        getMode: () => currentMode ?? resolveNavigationMode(scaffold.getSize(), isMediumTwoPane(scaffold.element), expandAt),
        getActive: () => activeId,
        setActive(id) {
            activeId = id;
            bar?.setActive(id);
            rail?.setActive(id);
            return api;
        },
        getItems: () => items.map((item) => ({ ...item })),
        setItems(nextItems) {
            items = nextItems.map((item) => ({ ...item }));
            const next = itemsWithActive();
            bar?.setItems(next);
            rail?.setItems(next);
            return api;
        },
        setBadge(id, badge, label) {
            items = items.map((item) => (item.id === id ? { ...item, badge, ...(label !== undefined ? { badgeLabel: label } : {}) } : item));
            bar?.setBadge(id, badge, label);
            rail?.setBadge(id, badge, label);
            return api;
        },
        on(event, handler) {
            if (!destroyed)
                emitter.on(event, handler);
            return api;
        },
        off(event, handler) {
            emitter.off(event, handler);
            return api;
        },
        destroy() {
            if (destroyed)
                return;
            destroyed = true;
            scaffold.off("sizechange", onSizeChange);
            frameObserver?.disconnect();
            frameObserver = null;
            scaffold.element.removeEventListener("focusin", onFocusIn);
            scaffold.element.removeEventListener("focusout", onFocusOut);
            scaffold.element.ownerDocument.removeEventListener("pointerdown", onPointerDown, true);
            lastFocused = null;
            if (bar) {
                scaffold.setRegion("bottom", null);
                bar.destroy();
                bar = null;
            }
            if (rail) {
                scaffold.setRegion("leading", null);
                rail.destroy();
                rail = null;
            }
            emitter.clear();
        },
    };
    return api;
}
export default createAdaptiveNavigation;
