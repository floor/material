import { PREFIX } from "../../core/config.js";
import { shadowHost } from "../../core/dom/shadow-host.js";
import { warnDev } from "../../core/utils/warn.js";
export const SUPPORTING_POSITIONS = ["leading", "trailing"];
export const MARGINS = ["compact", "standard", "wide"];
export const marginsOf = (value) => MARGINS.includes(value ?? "") ? value : "standard";
export const PANES = {
    "list-detail": ["list", "detail"],
    "supporting-pane": ["main", "supporting"],
    "split-pane": ["primary", "secondary"],
    feed: ["feed"],
    "single-pane": ["main"],
};
const SIZES = ["compact", "medium", "expanded", "large", "extra-large"];
export const paneLabel = (layout, pane, label) => pane === "extra" ? label ?? "Side sheet" : layout === "single-pane" ? (label?.trim() ? label : null) : label ?? pane[0].toUpperCase() + pane.slice(1);
export const labelPane = (cell, label) => {
    if (label === null) {
        cell.removeAttribute("role");
        cell.removeAttribute("aria-label");
    }
    else {
        cell.setAttribute("role", "group");
        cell.setAttribute("aria-label", label);
    }
};
export const paneOrder = (layout, side) => layout === "supporting-pane" && side === "leading" ? [...PANES[layout]].reverse() : PANES[layout];
export const readFit = (style) => style.getPropertyValue(`--${PREFIX}-scaffold-fit`).trim() === "1px";
export const readExtra = (style) => style.getPropertyValue(`--${PREFIX}-scaffold-third-fit`).trim() === "1px";
export const createController = (tree, layout, start, owner) => {
    const { root, panes, grid, state, cells } = tree;
    const regionNodes = { ...tree.regions };
    const names = PANES[layout];
    const first = names[0];
    let destroyed = false;
    let selected = start.pane && names.includes(start.pane) ? start.pane : first;
    let side = start.supporting === "leading" ? "leading" : "trailing";
    let order = paneOrder(layout, side);
    root.setAttribute("data-layout", layout);
    root.setAttribute("data-pane", selected);
    if (layout === "supporting-pane")
        root.setAttribute("data-supporting", side);
    const rendered = (name) => !!cells.get(name)?.getClientRects().length;
    const visible = () => {
        const renderedPanes = order.filter(rendered);
        if (rendered("extra"))
            renderedPanes.push("extra");
        return renderedPanes;
    };
    const readSize = (style) => {
        const read = style.getPropertyValue(`--${PREFIX}-scaffold-size`).trim();
        return SIZES.includes(read) ? read : "compact";
    };
    const active = () => {
        let scope = root.getRootNode();
        let found = scope.activeElement ?? null;
        while (!found) {
            const host = shadowHost(scope);
            if (!host)
                break;
            scope = host.getRootNode();
            found = scope.activeElement ?? null;
        }
        while (found?.shadowRoot?.activeElement)
            found = found.shadowRoot.activeElement;
        return found;
    };
    const paneBarPrefix = `${PREFIX}-scaffold__pane-bar--`;
    const paneGroup = (name) => {
        const top = grid.querySelector(`:scope > .${paneBarPrefix}top.${paneBarPrefix}${name}`);
        const cell = cells.get(name);
        const bottom = grid.querySelector(`:scope > .${paneBarPrefix}bottom.${paneBarPrefix}${name}`);
        return [top, cell, bottom].filter((node) => node !== null);
    };
    const focusedPane = () => {
        for (let node = active(); node;) {
            for (const [name, cell] of cells) {
                if (node === cell)
                    return name;
                if (node instanceof Element && node.parentNode === grid && node.classList.contains(`${paneBarPrefix}${name}`)) {
                    return name;
                }
            }
            node = node.assignedSlot ?? node.parentNode ?? shadowHost(node);
        }
        return null;
    };
    const followFocus = (held) => {
        if (!held || held === selected || rendered(held))
            return;
        cells.get(selected).focus({ preventScroll: true });
    };
    const laidOut = () => state.getClientRects().length > 0;
    let lastSize = null;
    let lastFit = false;
    let lastExtra = false;
    let reportingWidth = false;
    const measuredWidth = () => {
        const width = Number.parseFloat(getComputedStyle(panes).width);
        return Number.isFinite(width) ? width : 0;
    };
    const apply = (next, report = false) => {
        selected = next;
        root.setAttribute("data-moved", "");
        root.setAttribute("data-pane", next);
        const shown = report && visible();
        if (shown && !reportingWidth && observer && laidOut()) {
            const style = getComputedStyle(state);
            lastFit = readFit(style);
            lastExtra = readExtra(style);
        }
        owner.selected?.(next);
        if (!destroyed)
            followFocus(focusedPane());
        if (!destroyed && shown)
            owner.changed(next, shown);
    };
    const known = (next) => {
        if (names.includes(next))
            return true;
        warnDev("Scaffold", `no "${String(next)}" pane in ${layout}`);
        return false;
    };
    const show = (next) => {
        if (destroyed || !known(next) || next === selected)
            return false;
        if (!owner.filled(next)) {
            warnDev("Scaffold", `the "${next}" pane is empty`);
            return false;
        }
        if (!owner.ask(next, selected) || destroyed || next === selected)
            return false;
        apply(next, true);
        return true;
    };
    let warned = false;
    const warnNarrow = (now) => {
        if (warned || now === "compact" || !owner.beside())
            return;
        const width = measuredWidth();
        if (width >= 320)
            return;
        warned = true;
        warnDev("Scaffold", `the regions beside the panes leave them ${width}px; under 320px is not supported`);
    };
    const parsePx = (value, fallback = 0) => {
        const val = Number.parseFloat(value);
        return Number.isFinite(val) ? Math.round(val * 100) / 100 : fallback;
    };
    const paneColsFor = (size, fit, extra, pane) => {
        if (extra)
            return 4;
        if (pane === "extra")
            return 0;
        const total = size === "compact" ? 4 : (size === "medium" || size === "expanded") ? 8 : 12;
        if (!fit || names.length < 2)
            return total;
        if (layout === "split-pane")
            return size === "large" || size === "extra-large" ? 6 : 4;
        if (pane === "list" || pane === "supporting")
            return 4;
        return size === "large" || size === "extra-large" ? 8 : 4;
    };
    let barTopHeight = 0;
    let barBottomHeight = 0;
    let railEdge = 0;
    let cachedMarginStart = 16;
    let cachedMarginEnd = 16;
    let cachedSafeTop = 0;
    let cachedSafeBottom = 0;
    let cachedSafeLeft = 0;
    let cachedSafeRight = 0;
    let cachedRtl = false;
    let cachedColumns = 4;
    const cachedPaneWidths = new Map(names.map((n) => [n, 0]));
    let measureRulers = start.measureRulers ?? false;
    let sampledRulers = false;
    const published = new Map();
    const writeRuler = (node, name, value) => {
        const property = `--${PREFIX}-scaffold-${name}`;
        let values = published.get(node);
        if (!values)
            published.set(node, values = new Map());
        if (values.get(property) === value)
            return;
        node.style.setProperty(property, value);
        values.set(property, value);
    };
    const publishRulers = () => {
        if (!measureRulers || !sampledRulers)
            return;
        writeRuler(root, "bar-top", `calc(${barTopHeight}px + var(--${PREFIX}-scaffold-safe-top))`);
        writeRuler(root, "bar-bottom", `calc(${barBottomHeight}px + var(--${PREFIX}-scaffold-safe-bottom))`);
        writeRuler(root, "rail-edge", `${railEdge}px`);
        writeRuler(root, "safe-start", `var(--${PREFIX}-scaffold-safe-${cachedRtl ? "right" : "left"})`);
        writeRuler(root, "safe-end", `var(--${PREFIX}-scaffold-safe-${cachedRtl ? "left" : "right"})`);
        for (const [pane, cell] of cells) {
            writeRuler(cell, "pane-width", `${cachedPaneWidths.get(pane) ?? 0}px`);
        }
    };
    const clearPublishedRulers = () => {
        for (const [node, values] of published) {
            for (const [property, value] of values) {
                if (node.style.getPropertyValue(property) === value)
                    node.style.removeProperty(property);
            }
            if (node.style.length === 0)
                node.removeAttribute("style");
        }
        published.clear();
    };
    const sameRulers = (a, b) => {
        if (a.size !== b.size || a.marginStart !== b.marginStart || a.marginEnd !== b.marginEnd ||
            a.spacer !== b.spacer || a.safeTop !== b.safeTop || a.safeBottom !== b.safeBottom ||
            a.safeLeft !== b.safeLeft || a.safeRight !== b.safeRight || a.safeStart !== b.safeStart ||
            a.safeEnd !== b.safeEnd || a.barTop !== b.barTop || a.barBottom !== b.barBottom ||
            a.railEdge !== b.railEdge || a.titleRuler !== b.titleRuler || a.columns !== b.columns) {
            return false;
        }
        const names = Object.keys(a.panes);
        for (const name of names) {
            const left = a.panes[name];
            const right = b.panes[name];
            if (!left || !right || left.columns !== right.columns || left.width !== right.width)
                return false;
        }
        return Object.keys(b.panes).length === names.length;
    };
    const buildRulers = (size, fit, extra = false) => {
        const safeStart = cachedRtl ? cachedSafeRight : cachedSafeLeft;
        const safeEnd = cachedRtl ? cachedSafeLeft : cachedSafeRight;
        const paneMap = {};
        for (const name of cells.keys()) {
            paneMap[name] = Object.freeze({
                columns: paneColsFor(size, fit, extra, name),
                width: cachedPaneWidths.get(name) ?? 0,
            });
        }
        return Object.freeze({
            size,
            marginStart: cachedMarginStart,
            marginEnd: cachedMarginEnd,
            spacer: 24,
            safeTop: cachedSafeTop,
            safeBottom: cachedSafeBottom,
            safeLeft: cachedSafeLeft,
            safeRight: cachedSafeRight,
            safeStart,
            safeEnd,
            barTop: Math.round((barTopHeight + cachedSafeTop) * 100) / 100,
            barBottom: Math.round((barBottomHeight + cachedSafeBottom) * 100) / 100,
            railEdge,
            titleRuler: Math.round((railEdge + cachedMarginStart) * 100) / 100,
            columns: cachedColumns,
            panes: Object.freeze(paneMap),
        });
    };
    let cachedRulers = buildRulers("compact", false);
    const cellByNode = new Map();
    for (const [name, cell] of cells)
        cellByNode.set(cell, name);
    const observer = typeof ResizeObserver === "function"
        ? new ResizeObserver((entries) => {
            if (destroyed || !laidOut())
                return;
            let stateSeen = lastSize === null;
            for (const entry of entries) {
                const target = entry.target;
                if (target === state) {
                    stateSeen = true;
                    continue;
                }
                const box = entry.borderBoxSize?.[0];
                const inlineSize = Math.round((box ? box.inlineSize : entry.contentRect.width) * 100) / 100;
                const blockSize = Math.round((box ? box.blockSize : entry.contentRect.height) * 100) / 100;
                if (target === regionNodes.top) {
                    barTopHeight = blockSize;
                }
                else if (target === regionNodes.bottom) {
                    barBottomHeight = blockSize;
                }
                else if (target === regionNodes.leading) {
                    railEdge = blockSize > 0 ? inlineSize : 0;
                }
                else {
                    const paneName = cellByNode.get(target);
                    if (paneName !== undefined && cachedPaneWidths.get(paneName) !== inlineSize) {
                        cachedPaneWidths.set(paneName, inlineSize);
                    }
                }
            }
            const style = getComputedStyle(state);
            const areaStyle = panes.parentElement ? getComputedStyle(panes.parentElement) : null;
            const size = readSize(style);
            const extra = readExtra(style);
            const fit = extra || readFit(style);
            const fallbackMargin = size === "compact" ? 16 : 24;
            cachedMarginStart = areaStyle ? parsePx(areaStyle.paddingInlineStart, fallbackMargin) : fallbackMargin;
            cachedMarginEnd = areaStyle ? parsePx(areaStyle.paddingInlineEnd, fallbackMargin) : fallbackMargin;
            cachedSafeTop = parsePx(style.borderTopWidth, 0);
            cachedSafeBottom = parsePx(style.borderBottomWidth, 0);
            cachedSafeLeft = parsePx(style.borderLeftWidth, 0);
            cachedSafeRight = parsePx(style.borderRightWidth, 0);
            cachedRtl = style.direction === "rtl";
            cachedColumns = size === "compact" ? 4 : (size === "medium" || size === "expanded") ? 8 : 12;
            const rebuilt = buildRulers(size, fit, extra);
            if (!sameRulers(rebuilt, cachedRulers))
                cachedRulers = rebuilt;
            sampledRulers = true;
            publishRulers();
            if (!stateSeen)
                return;
            const pane = selected;
            const previousSize = lastSize;
            const visiblePanes = previousSize !== null && (fit !== lastFit || extra !== lastExtra)
                ? (fit ? [...order, ...(extra ? ["extra"] : [])] : [pane])
                : null;
            lastSize = size;
            lastFit = fit;
            lastExtra = extra;
            reportingWidth = true;
            try {
                if (size !== previousSize)
                    owner.sized?.(size);
                if (destroyed)
                    return;
                warnNarrow(size);
                followFocus(focusedPane());
                if (destroyed)
                    return;
                if (previousSize !== null && size !== previousSize)
                    owner.resized(size);
                if (!destroyed && visiblePanes)
                    owner.changed(pane, visiblePanes);
            }
            finally {
                reportingWidth = false;
            }
        })
        : null;
    observer?.observe(state, { box: "border-box" });
    for (const r of ["top", "bottom", "leading"]) {
        if (regionNodes[r])
            observer?.observe(regionNodes[r], { box: "border-box" });
    }
    for (const cell of cells.values())
        observer?.observe(cell, { box: "border-box" });
    return {
        getPane: () => selected,
        getVisible: visible,
        getSize: () => readSize(getComputedStyle(state)),
        getRulers: () => cachedRulers,
        setMeasureRulers(enabled) {
            measureRulers = enabled;
            if (enabled)
                publishRulers();
            else
                clearPublishedRulers();
        },
        setExtraOpen(open) {
            if (destroyed || !cells.has("extra"))
                return;
            const held = focusedPane();
            root.toggleAttribute("data-extra-open", open);
            followFocus(held);
        },
        observeExtra(cell) {
            if (destroyed || cells.has("extra"))
                return;
            cells.set("extra", cell);
            cellByNode.set(cell, "extra");
            observer?.observe(cell, { box: "border-box" });
        },
        observeRegion(region, element) {
            const prev = regionNodes[region];
            if (prev && prev !== element)
                observer?.unobserve(prev);
            if (element) {
                regionNodes[region] = element;
                if (region === "top" || region === "bottom" || region === "leading")
                    observer?.observe(element, { box: "border-box" });
            }
            else {
                delete regionNodes[region];
                if (region === "top")
                    barTopHeight = 0;
                else if (region === "bottom")
                    barBottomHeight = 0;
                else if (region === "leading")
                    railEdge = 0;
                const rebuilt = buildRulers(lastSize ?? "compact", lastFit, lastExtra);
                if (!sameRulers(rebuilt, cachedRulers))
                    cachedRulers = rebuilt;
                publishRulers();
            }
        },
        show,
        dismiss: () => show(first),
        setPane(next) {
            if (!destroyed && known(next) && next !== selected)
                apply(next);
        },
        setSupportingPosition(next) {
            if (destroyed)
                return;
            if (layout !== "supporting-pane" || !SUPPORTING_POSITIONS.includes(next)) {
                warnDev("Scaffold", `no "${String(next)}" side in ${layout}`);
                return;
            }
            if (next === side)
                return;
            side = next;
            order = paneOrder(layout, side);
            const [firstName, secondName] = order;
            const movingName = focusedPane() === firstName ? secondName : firstName;
            const movingNodes = paneGroup(movingName);
            const movingCell = cells.get(movingName);
            const top = movingCell.scrollTop;
            const left = movingCell.scrollLeft;
            const second = paneGroup(secondName)[0] ?? null;
            const reference = movingName === firstName ? second : cells.get("extra") ?? null;
            const moveBefore = grid.moveBefore;
            const move = (node, before) => {
                if (typeof moveBefore === "function")
                    moveBefore.call(grid, node, before);
                else
                    grid.insertBefore(node, before);
            };
            for (const node of movingNodes)
                move(node, reference);
            const handle = grid.querySelector(`:scope > .${PREFIX}-scaffold__handle`);
            if (handle && handle.nextElementSibling !== second) {
                const keepFocus = active() === handle;
                move(handle, second);
                if (keepFocus && active() !== handle)
                    handle.focus({ preventScroll: true });
            }
            movingCell.scrollTop = top;
            movingCell.scrollLeft = left;
            root.setAttribute("data-supporting", side);
        },
        destroy() {
            destroyed = true;
            observer?.disconnect();
            clearPublishedRulers();
        },
    };
};
