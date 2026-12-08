import { pipe } from "../../core/compose/pipe.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withLifecycle } from "../../core/compose/features/lifecycle.js";
import { createComponentConfig, createElementConfig } from "../../core/config/component.js";
import { createEmitter } from "../../core/state/emitter.js";
import { createController, labelPane, marginsOf, paneLabel, PANES, paneOrder } from "./controller.js";
import { createDragHandle, controlledPaneOf, defaultHandleLabel } from "./drag-handle.js";
import { createPaneBannerRoles, PANE_BAR_EDGES } from "./pane-bars.js";
import { EXTRA_WIDTH_OPTION, paneWidth, paneWidths } from "./pane-widths.js";
import { followPaneWidths } from "./width-sheets.js";
const ORDER = ["leading", "top", "area", "trailing", "bottom"];
export default function createScaffold(config = {}) {
    const options = createComponentConfig({}, config, "scaffold");
    const layout = Object.hasOwn(PANES, options.layout) ? options.layout : "list-detail";
    const component = pipe(createBase, withElement(createElementConfig(options, { tag: "div" })), withLifecycle())(options);
    const root = component.element;
    const getClass = component.getClass;
    const cls = (part) => getClass(`scaffold${part}`);
    const emitter = createEmitter();
    let destroyed = false;
    const make = (part) => {
        const node = document.createElement("div");
        node.className = cls(part);
        return node;
    };
    const area = make("__area");
    const panes = make("__panes");
    const grid = make("__grid");
    const state = make("__state");
    grid.append(state);
    panes.append(grid);
    area.append(panes);
    const cells = new Map();
    const ordered = paneOrder(layout, options.supportingPosition === "leading" ? "leading" : "trailing");
    const extra = ordered.length === 2 && !!options.panes?.extra;
    const names = extra ? [...ordered, "extra"] : ordered;
    let handleNode = null;
    for (const [i, name] of names.entries()) {
        const cell = make(`__pane`);
        cell.classList.add(cls(`__pane--${name}`));
        cell.tabIndex = -1;
        labelPane(cell, paneLabel(layout, name, (name === "extra" ? options.extraLabel : undefined) ?? options.labels?.[name]));
        const content = options.panes?.[name];
        if (content)
            cell.append(content);
        cells.set(name, cell);
        grid.append(cell);
        if (i === 0 && ordered.length > 1 && options.resizable) {
            const controlled = controlledPaneOf(layout);
            const controlledLabel = controlled ? paneLabel(layout, controlled, options.labels?.[controlled]) : null;
            handleNode = make("__handle");
            handleNode.setAttribute("role", "separator");
            handleNode.tabIndex = 0;
            handleNode.setAttribute("aria-orientation", "vertical");
            handleNode.setAttribute("aria-label", options.handleLabel?.trim() || defaultHandleLabel(layout, controlledLabel));
            const pill = document.createElement("span");
            pill.className = cls("__handle-pill");
            pill.setAttribute("aria-hidden", "true");
            handleNode.append(pill);
            grid.append(handleNode);
        }
    }
    if (extra) {
        if (options.extraOpen)
            root.setAttribute("data-extra-open", "");
        const width = paneWidth(options.extraWidth);
        if (width !== undefined)
            root.style.setProperty(EXTRA_WIDTH_OPTION, `${width}px`);
    }
    const declared = new Set(options.paneBars);
    const paneBarBoxes = new Map();
    const paneBanners = createPaneBannerRoles();
    let paneBarObserver;
    const observePaneBars = () => {
        paneBarObserver?.disconnect();
        if (!paneBarBoxes.size || typeof MutationObserver !== "function")
            return;
        paneBarObserver ??= new MutationObserver(syncPaneBars);
        for (const box of paneBarBoxes.values())
            paneBarObserver.observe(box, { childList: true, subtree: true });
    };
    function syncPaneBars() {
        const active = new Set();
        let removed = false;
        for (const [name, box] of paneBarBoxes) {
            for (const child of box.children)
                active.add(child);
            if (!box.firstChild && !declared.has(name)) {
                box.remove();
                paneBarBoxes.delete(name);
                removed = true;
            }
        }
        paneBanners.sync(active);
        if (removed)
            observePaneBars();
    }
    const placePaneBar = (pane, edge, element) => {
        const cell = cells.get(pane);
        if (!cell)
            return;
        const name = `${pane}-${edge}`;
        let box = paneBarBoxes.get(name);
        if (!box && (element || declared.has(name))) {
            box = make("__pane-bar");
            box.classList.add(cls(`__pane-bar--${edge}`), cls(`__pane-bar--${pane}`));
            paneBarBoxes.set(name, box);
            grid.insertBefore(box, edge === "top" ? cell : cell.nextSibling);
            observePaneBars();
        }
        if (!box)
            return;
        box.replaceChildren(...(element ? [element] : []));
        syncPaneBars();
    };
    if (declared.size) {
        for (const pane of cells.keys()) {
            if (pane === "extra")
                continue;
            for (const edge of PANE_BAR_EDGES) {
                if (declared.has(`${pane}-${edge}`))
                    placePaneBar(pane, edge, null);
            }
        }
    }
    if (options.alignPaneBars)
        root.setAttribute("data-align-pane-bars", "");
    root.append(area);
    const regions = new Map();
    let regionObserver = null;
    const place = (region, element) => {
        regions.get(region)?.remove();
        regions.delete(region);
        if (!element) {
            regionObserver?.(region, null);
            return;
        }
        const box = make(`__${region}`);
        box.append(element);
        if (paneBarBoxes.size)
            syncPaneBars();
        regions.set(region, box);
        const after = ORDER.slice(ORDER.indexOf(region) + 1)
            .map((name) => (name === "area" ? area : regions.get(name)))
            .find((node) => node?.parentNode === root);
        root.insertBefore(box, after ?? null);
        regionObserver?.(region, box);
    };
    for (const region of ["leading", "top", "trailing", "bottom"]) {
        const element = options[region];
        if (element)
            place(region, element);
    }
    const marginMode = marginsOf(options.margins);
    if (marginMode !== "standard")
        root.setAttribute("data-margins", marginMode);
    if (options.safeAreas)
        root.setAttribute("data-safe-areas", "");
    const widths = options.twoPaneMinWidth === undefined && options.fixedPaneWidth === undefined
        ? undefined : paneWidths(options.twoPaneMinWidth, options.fixedPaneWidth);
    const geometry = cells.size > 1 ? widths : undefined;
    if (geometry)
        options.container?.append(root);
    const widthAttachment = geometry && followPaneWidths(root, state, geometry);
    const controller = createController({ root, panes, grid, state, cells, regions: Object.fromEntries(regions) }, layout, { pane: options.pane, supporting: options.supportingPosition, measureRulers: options.measureRulers }, {
        filled: (name) => !!cells.get(name).firstChild,
        beside: () => regions.has("leading") || regions.has("trailing"),
        ask(pane, from) {
            const asked = {
                pane,
                from,
                defaultPrevented: false,
                preventDefault: () => {
                    asked.defaultPrevented = true;
                },
            };
            emitter.emit("panerequest", asked);
            return !asked.defaultPrevented;
        },
        changed: (pane, visible) => emitter.emit("panechange", { pane, visible }),
        resized: (size) => emitter.emit("sizechange", { size }),
    });
    regionObserver = controller.observeRegion;
    let dragHandle = null;
    if (handleNode) {
        const controlled = controlledPaneOf(layout);
        const controlledPaneLabel = controlled ? paneLabel(layout, controlled, options.labels?.[controlled]) : null;
        dragHandle = createDragHandle({ root, panes, grid, state, cells, handle: handleNode }, layout, {
            resizable: options.resizable,
            resizeMode: options.resizeMode,
            paneWidth: options.paneWidth,
            snapAnchors: options.snapAnchors,
            resizeToggle: options.resizeToggle,
            handleLabel: options.handleLabel,
            controlledPaneLabel,
        }, (detail) => emitter.emit("paneresize", detail));
    }
    if (!geometry)
        options.container?.append(root);
    const originalDestroy = component.lifecycle.destroy.bind(component.lifecycle);
    const destroy = () => {
        if (destroyed)
            return;
        destroyed = true;
        dragHandle?.destroy();
        controller.destroy();
        paneBarObserver?.disconnect();
        paneBanners.clear();
        widthAttachment?.destroy();
        emitter.clear();
        root.remove();
        originalDestroy();
    };
    component.lifecycle.destroy = destroy;
    const synced = (read) => widthAttachment ? (...args) => {
        widthAttachment.sync();
        return read(...args);
    } : read;
    const api = {
        element: root,
        getClass,
        lifecycle: component.lifecycle,
        destroy,
        getPane: controller.getPane,
        getVisible: synced(controller.getVisible),
        getSize: synced(controller.getSize),
        getRulers: controller.getRulers,
        show: synced(controller.show),
        dismiss: synced(controller.dismiss),
        setPane(next) {
            controller.setPane(next);
            return api;
        },
        setExtraOpen(open) {
            controller.setExtraOpen(open);
            dragHandle?.syncLayout();
            return api;
        },
        setRegion(region, element) {
            if (!destroyed)
                place(region, element);
            return api;
        },
        setPaneBar(pane, edge, element) {
            if (!destroyed)
                placePaneBar(pane, edge, element);
            return api;
        },
        setSupportingPosition(next) {
            controller.setSupportingPosition(next);
            dragHandle?.syncLayout();
            return api;
        },
        getPaneWidth: () => dragHandle?.getPaneWidth() ?? null,
        setPaneWidth(width) {
            dragHandle?.setPaneWidth(width);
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
    };
    return api;
}
