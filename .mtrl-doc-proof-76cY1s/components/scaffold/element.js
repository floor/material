import { PREFIX } from "../../core/config.js";
import { applyStyles, DEFAULT_PREFIX, registerStyles, styleText } from "../../elements/styles.js";
import { createController, labelPane, marginsOf, paneLabel, paneOrder, PANES, SUPPORTING_POSITIONS } from "./controller.js";
import { createDragHandle, controlledPaneOf, defaultHandleLabel, parsePaneWidth, parseResizeMode, parseResizeToggle, parseSnapAnchors } from "./drag-handle.js";
import { createPaneBannerRoles, declaredPaneBars, paneBarSlots, PANE_BARS, PANE_BAR_EDGES } from "./pane-bars.js";
import { EXTRA_WIDTH, EXTRA_WIDTH_OPTION, FIXED_PANE_WIDTH, frameLayoutWidth, mediumTwoPaneThreshold, paneWidth, paneWidths, TWO_PANE_MIN_WIDTH, warnPaneWidth, WIDTHS_ATTRIBUTE, widthKey } from "./pane-widths.js";
import { acquirePaneWidths } from "./width-sheets.js";
const BLOCK = `${PREFIX}-scaffold`;
const HOST = "host:scaffold";
const STYLES = [HOST, "scaffold"];
export const SCAFFOLD_HOST_STYLES = ":host{display:block;block-size:100%;min-block-size:0}";
const layoutOf = (value) => Object.hasOwn(PANES, value) ? value : "list-detail";
const sideOf = (value) => SUPPORTING_POSITIONS.includes(value ?? "") ? value : "trailing";
const paneOf = (layout, value) => PANES[layout].includes(value) ? value : PANES[layout][0];
const escape = (text) => text.replace(/[&<"\r]/g, (c) => `&#${c.charCodeAt(0)};`);
const PANE_NAMES = ["list", "detail", "main", "supporting", "feed", "primary", "secondary"];
const ALIGN_PANE_BARS = "align-pane-bars";
export const scaffoldTree = (options = {}) => {
    const layout = layoutOf(options.layout ?? null);
    const side = sideOf(options.supportingPosition);
    const region = (name) => `<div class="${BLOCK}__${name}"><slot name="${name}"></slot></div>`;
    const cell = (name) => {
        const label = paneLabel(layout, name, options.labels?.[name]);
        const naming = label === null ? "" : ` role="group" aria-label="${escape(label)}"`;
        const bar = (edge) => name !== "extra" && options.paneBars?.has(`${name}-${edge}`)
            ? `<div class="${BLOCK}__pane-bar ${BLOCK}__pane-bar--${edge} ${BLOCK}__pane-bar--${name}"><slot name="${name}-${edge}"></slot></div>`
            : "";
        return bar("top") +
            `<div class="${BLOCK}__pane ${BLOCK}__pane--${name}" tabindex="-1"${naming}><slot name="${name}"></slot></div>` +
            bar("bottom");
    };
    const twoPanes = PANES[layout].length > 1;
    const geometry = options.widths && twoPanes ? ` ${WIDTHS_ATTRIBUTE}="${escape(widthKey(options.widths))}"` : "";
    const resizable = options.resizable && twoPanes;
    const userWidth = resizable ? parsePaneWidth(options.paneWidth) : undefined;
    const resizeAttrs = resizable
        ? ` data-resizable=""${userWidth !== undefined ? ` data-user-width=""${layout !== "split-pane" && userWidth === 0 ? ' data-collapsed="true"' : ""}` : ""}`
        : "";
    const controlled = controlledPaneOf(layout);
    const controlledLabel = controlled ? paneLabel(layout, controlled, options.labels?.[controlled]) : null;
    const handleHtml = resizable
        ? `<div class="${BLOCK}__handle" role="separator" tabindex="0" aria-orientation="vertical" aria-label="${escape(options.handleLabel?.trim() || defaultHandleLabel(layout, controlledLabel))}"><span class="${BLOCK}__handle-pill" aria-hidden="true"></span></div>`
        : "";
    const ordered = paneOrder(layout, side);
    const body = ordered.length > 1 && handleHtml
        ? cell(ordered[0]) + handleHtml + cell(ordered[1])
        : ordered.map(cell).join("");
    const align = options.alignPaneBars ? ` data-align-pane-bars=""` : "";
    const marginMode = marginsOf(options.margins);
    const marginAttr = marginMode !== "standard" ? ` data-margins="${marginMode}"` : "";
    const safeAttr = options.safeAreas ? ` data-safe-areas=""` : "";
    const extra = ordered.length === 2 && options.extraOpen;
    const extraWidth = extra ? paneWidth(options.extraWidth) : undefined;
    const extraAttr = extra ? ' data-extra-open=""' : "";
    const inlineWidths = [
        userWidth === undefined ? "" : `--${PREFIX}-scaffold-user-width:${userWidth}px`,
        extraWidth === undefined ? "" : `${EXTRA_WIDTH_OPTION}:${extraWidth}px`,
    ].filter(Boolean).join(";");
    const widthAttr = inlineWidths ? ` style="${inlineWidths}"` : "";
    const navAttr = options.navigation === "auto" ? ' data-navigation="auto"' : "";
    return `<div class="${BLOCK}" data-layout="${layout}" data-pane="${paneOf(layout, options.pane)}"${layout === "supporting-pane" ? ` data-supporting="${side}"` : ""}${geometry}${resizeAttrs}${align}${marginAttr}${safeAttr}${navAttr}${extraAttr}${widthAttr}>` +
        region("leading") + region("top") +
        `<div class="${BLOCK}__area"><div class="${BLOCK}__panes"><div class="${BLOCK}__grid"><div class="${BLOCK}__state"></div>` +
        body + (extra ? cell("extra") : "") +
        `</div></div></div>` + region("trailing") + region("bottom") + `</div>`;
};
const placePaneCell = (doc, layout, name, label) => {
    const node = doc.createElement("div");
    node.className = `${BLOCK}__pane ${BLOCK}__pane--${name}`;
    node.setAttribute("tabindex", "-1");
    labelPane(node, paneLabel(layout, name, label));
    const content = doc.createElement("slot");
    content.name = name;
    node.append(content);
    return node;
};
const placeTree = (doc, options = {}) => {
    const layout = layoutOf(options.layout ?? null);
    const side = sideOf(options.supportingPosition);
    const slot = (name) => {
        const node = doc.createElement("slot");
        node.setAttribute("name", name);
        return node;
    };
    const regionNode = (name) => {
        const node = doc.createElement("div");
        node.className = `${BLOCK}__${name}`;
        node.append(slot(name));
        return node;
    };
    const cell = (name) => {
        const bar = (edge) => {
            if (!options.paneBars?.has(`${name}-${edge}`))
                return null;
            const node = doc.createElement("div");
            node.className = `${BLOCK}__pane-bar ${BLOCK}__pane-bar--${edge} ${BLOCK}__pane-bar--${name}`;
            node.append(slot(`${name}-${edge}`));
            return node;
        };
        const node = placePaneCell(doc, layout, name, options.labels?.[name]);
        return [bar("top"), node, bar("bottom")].filter((el) => el !== null);
    };
    const block = (name, children) => {
        const node = doc.createElement("div");
        node.className = `${BLOCK}__${name}`;
        node.append(...children);
        return node;
    };
    const root = doc.createElement("div");
    root.className = BLOCK;
    root.setAttribute("data-layout", layout);
    root.setAttribute("data-pane", paneOf(layout, options.pane));
    if (layout === "supporting-pane")
        root.setAttribute("data-supporting", side);
    if (options.alignPaneBars)
        root.setAttribute("data-align-pane-bars", "");
    const marginMode = marginsOf(options.margins);
    if (marginMode !== "standard")
        root.setAttribute("data-margins", marginMode);
    if (options.safeAreas)
        root.setAttribute("data-safe-areas", "");
    if (options.navigation === "auto")
        root.setAttribute("data-navigation", "auto");
    root.append(regionNode("leading"), regionNode("top"), block("area", [block("panes", [block("grid", [block("state", []), ...paneOrder(layout, side).flatMap(cell)])])]), regionNode("trailing"), regionNode("bottom"));
    return root;
};
const PANE_TOP_BARS = PANE_NAMES.map((name) => `${name}-top`);
export const scaffoldPageRules = (prefix = DEFAULT_PREFIX, paneBars) => {
    const scaffold = `${prefix}-scaffold`;
    const bar = `${prefix}-app-bar`;
    const declared = typeof paneBars === "string" ? declaredPaneBars(paneBars) : new Set(paneBars);
    const top = PANE_TOP_BARS.filter((name) => declared.has(name));
    const hosts = [`${scaffold}>${bar}[slot=top]`, `${scaffold}>:not(${bar})[slot=top]>${bar}`];
    if (top.length) {
        const slots = `:is(${top.map((name) => `[slot=${name}]`).join()})`;
        hosts.push(`${scaffold}>${bar}${slots}`, `${scaffold}>:not(${bar})${slots}>${bar}`);
    }
    return `${hosts.flatMap((host) => [`${host}::part(top-app-bar)`, `${host}:not(:defined)`]).join()}{position:static}`;
};
const pageSheets = new WeakMap();
const pageFallbacks = new WeakMap();
const adoptPageRules = (host) => {
    const scope = host.getRootNode();
    const page = host.ownerDocument;
    const prefix = host.localName.slice(0, -TAG.length - 1);
    if (pageFallbacks.get(scope)?.has(prefix))
        return;
    try {
        const Sheet = page.defaultView?.CSSStyleSheet;
        const adopted = scope.adoptedStyleSheets;
        if (Sheet && adopted) {
            const sheets = pageSheets.get(page) ?? new Map();
            pageSheets.set(page, sheets);
            let sheet = sheets.get(prefix);
            if (!sheet) {
                sheet = new Sheet();
                sheet.replaceSync(scaffoldPageRules(prefix, PANE_TOP_BARS));
                sheets.set(prefix, sheet);
            }
            if (!adopted.includes(sheet))
                scope.adoptedStyleSheets = [...adopted, sheet];
            return;
        }
    }
    catch {
    }
    const style = page.createElement("style");
    style.textContent = scaffoldPageRules(prefix, PANE_TOP_BARS);
    (scope === page ? page.head ?? page.documentElement : scope).appendChild(style);
    const prefixes = pageFallbacks.get(scope) ?? new Set();
    prefixes.add(prefix);
    pageFallbacks.set(scope, prefixes);
};
const TAG = "scaffold";
const RESIZE_ATTRIBUTES = ["resizable", "resize-mode", "pane-width", "snap-anchors", "resize-toggle", "handle-label"];
const text = { type: "string" };
const number = { type: "number" };
const boolean = { type: "boolean" };
export const scaffoldSpec = {
    name: "scaffold",
    model: "pane",
    attributes: {
        layout: text, pane: text, "supporting-position": text,
        [TWO_PANE_MIN_WIDTH]: number, [FIXED_PANE_WIDTH]: number,
        resizable: boolean, "resize-mode": text, "pane-width": number, "snap-anchors": text, "resize-toggle": text, "handle-label": text,
        [ALIGN_PANE_BARS]: boolean,
        [PANE_BARS]: { type: "tokens" },
        "extra-open": boolean, [EXTRA_WIDTH]: number, "extra-label": text,
        margins: text, "safe-areas": boolean,
        "measure-rulers": boolean,
        navigation: text,
        "list-label": text, "detail-label": text, "main-label": text, "supporting-label": text, "feed-label": text, "primary-label": text, "secondary-label": text,
    },
    properties: { pane: {} },
    events: {
        panerequest: {},
        panechange: {},
        sizechange: {},
        paneresize: {},
    },
    slots: [
        "leading", "top", "trailing", "bottom",
        "list", "detail", "main", "supporting", "feed", "primary", "secondary", "extra",
        "list-top", "list-bottom", "detail-top", "detail-bottom",
        "main-top", "main-bottom", "supporting-top", "supporting-bottom",
        "feed-top", "feed-bottom", "primary-top", "primary-bottom", "secondary-top", "secondary-bottom",
    ],
};
const createScaffoldClass = () => {
    class Scaffold extends HTMLElement {
        static { this.observedAttributes = Object.keys(scaffoldSpec.attributes); }
        #controller = null;
        #dragHandle = null;
        #tree = null;
        #reflection = null;
        #widths;
        #warnedWidth = false;
        #childObserver = null;
        #paneBanners = createPaneBannerRoles();
        #navFocus = null;
        #navSyncing = false;
        #navInitialized = false;
        #navCleanup = null;
        constructor() {
            super();
            if (!this.shadowRoot)
                this.attachShadow({ mode: "open" });
        }
        connectedCallback() {
            const self = this;
            for (const name of ["layout", "pane", "supportingPosition", "twoPaneMinWidth", "fixedPaneWidth", "resizable", "resizeMode", "paneWidth", "snapAnchors", "resizeToggle", "handleLabel", "extraOpen", "extraWidth", "margins", "safeAreas", "measureRulers", "alignPaneBars", "paneBars", "navigation"]) {
                if (Object.hasOwn(this, name)) {
                    const value = self[name];
                    delete self[name];
                    self[name] = value;
                }
            }
            this.#wire();
            adoptPageRules(this);
        }
        disconnectedCallback() {
            this.#dragHandle?.destroy();
            this.#dragHandle = null;
            this.#childObserver?.disconnect();
            this.#childObserver = null;
            this.#paneBanners.clear();
            this.#navCleanup?.();
            this.#navCleanup = null;
            this.#navFocus = null;
            this.#navInitialized = false;
            this.#controller?.destroy();
            this.#controller = null;
            this.#widths?.release?.();
            this.#widths = undefined;
        }
        attributeChangedCallback(name, _old, value) {
            const controller = this.#controller;
            if (!controller || this.getAttribute(name) !== value)
                return;
            if (name === "layout")
                this.#wire();
            else if (name === "pane") {
                const current = controller.getPane();
                if (this.#reflection?.[0] === name && this.#reflection[1] === value && value === current)
                    return;
                const layout = this.layout;
                const next = (value ?? PANES[layout][0]);
                if (PANES[layout].includes(next))
                    controller.setPane(next);
                else {
                    controller.setPane(next);
                    if (this.#controller === controller && this.getAttribute(name) === value)
                        this.#reflect(name, controller.getPane());
                }
            }
            else if (name === TWO_PANE_MIN_WIDTH || name === FIXED_PANE_WIDTH) {
                this.#applyWidths(this.layout);
            }
            else if (name === PANE_BARS) {
                this.#syncPaneBars(this.layout);
            }
            else if (name === ALIGN_PANE_BARS) {
                if (this.#tree) {
                    if (value !== null)
                        this.#tree.setAttribute("data-align-pane-bars", "");
                    else
                        this.#tree.removeAttribute("data-align-pane-bars");
                }
            }
            else if (name === "extra-open" || name === EXTRA_WIDTH) {
                this.#updateExtra();
            }
            else if (name === "margins") {
                this.#applyRulerAttrs();
            }
            else if (name === "safe-areas") {
                this.#applyRulerAttrs();
            }
            else if (name === "measure-rulers") {
                controller.setMeasureRulers(value !== null);
            }
            else if (name === "navigation") {
                this.#applyNavAttr();
                this.#applyWidths(this.layout);
                this.#setupNavListeners();
                this.#syncNavSwap(controller.getSize());
            }
            else if (name === "supporting-position") {
                if (this.layout === "supporting-pane") {
                    controller.setSupportingPosition((value ?? "trailing"));
                    this.#dragHandle?.syncLayout();
                }
            }
            else if (RESIZE_ATTRIBUTES.includes(name)) {
                this.#syncResize(name);
            }
            else {
                const pane = name.slice(0, -6);
                const cell = this.#cell(pane);
                if (cell)
                    this.#labelCell(cell, this.layout, pane, value);
                if (this.#dragHandle && pane === controlledPaneOf(this.layout)) {
                    this.#dragHandle.update({ controlledPaneLabel: paneLabel(this.layout, pane, value) });
                }
            }
        }
        get layout() {
            return layoutOf(this.getAttribute("layout"));
        }
        set layout(value) {
            this.setAttribute("layout", value);
        }
        get pane() {
            return this.#controller?.getPane() ?? paneOf(this.layout, this.getAttribute("pane"));
        }
        set pane(value) {
            if (value !== this.pane)
                this.setAttribute("pane", value);
        }
        get supportingPosition() {
            return sideOf((this.#controller && this.#tree?.getAttribute("data-supporting")) ?? this.getAttribute("supporting-position"));
        }
        set supportingPosition(value) {
            this.setAttribute("supporting-position", value);
        }
        get twoPaneMinWidth() {
            return paneWidth(this.getAttribute(TWO_PANE_MIN_WIDTH));
        }
        set twoPaneMinWidth(value) {
            this.#setWidth(TWO_PANE_MIN_WIDTH, value);
        }
        get fixedPaneWidth() {
            return paneWidth(this.getAttribute(FIXED_PANE_WIDTH));
        }
        set fixedPaneWidth(value) {
            this.#setWidth(FIXED_PANE_WIDTH, value);
        }
        get resizable() {
            return this.hasAttribute("resizable");
        }
        set resizable(value) {
            if (value)
                this.setAttribute("resizable", "");
            else
                this.removeAttribute("resizable");
        }
        get resizeMode() {
            return parseResizeMode(this.getAttribute("resize-mode"));
        }
        set resizeMode(value) {
            this.setAttribute("resize-mode", value);
        }
        get paneWidth() {
            return parsePaneWidth(this.getAttribute("pane-width"));
        }
        set paneWidth(value) {
            const parsed = parsePaneWidth(value);
            if (parsed === undefined)
                this.removeAttribute("pane-width");
            else
                this.setAttribute("pane-width", String(parsed));
        }
        get snapAnchors() {
            if (!this.hasAttribute("snap-anchors"))
                return undefined;
            return parseSnapAnchors(this.getAttribute("snap-anchors")) ?? false;
        }
        set snapAnchors(value) {
            if (value === undefined || value === false)
                this.removeAttribute("snap-anchors");
            else if (value === true)
                this.setAttribute("snap-anchors", "true");
            else
                this.setAttribute("snap-anchors", value.join(","));
        }
        get resizeToggle() {
            return parseResizeToggle(this.getAttribute("resize-toggle"));
        }
        set resizeToggle(value) {
            this.setAttribute("resize-toggle", value);
        }
        get handleLabel() {
            return this.getAttribute("handle-label") ?? undefined;
        }
        set handleLabel(value) {
            if (value === undefined)
                this.removeAttribute("handle-label");
            else
                this.setAttribute("handle-label", value);
        }
        getPaneWidth() {
            return this.#dragHandle?.getPaneWidth() ?? null;
        }
        setPaneWidth(width) {
            this.#dragHandle?.setPaneWidth(width);
        }
        #ensureHandle(tree) {
            const existing = tree.querySelector(`.${BLOCK}__handle`);
            if (existing)
                return existing;
            const grid = tree.querySelector(`.${BLOCK}__grid`);
            const handle = this.ownerDocument.createElement("div");
            handle.className = `${BLOCK}__handle`;
            handle.setAttribute("role", "separator");
            handle.tabIndex = 0;
            handle.setAttribute("aria-orientation", "vertical");
            const controlled = controlledPaneOf(this.layout);
            const controlledLabel = controlled ? paneLabel(this.layout, controlled, this.getAttribute(`${controlled}-label`)) : null;
            handle.setAttribute("aria-label", this.getAttribute("handle-label")?.trim() || defaultHandleLabel(this.layout, controlledLabel));
            const pill = this.ownerDocument.createElement("span");
            pill.className = `${BLOCK}__handle-pill`;
            pill.setAttribute("aria-hidden", "true");
            handle.append(pill);
            const panes = grid.querySelectorAll(`.${BLOCK}__pane`);
            if (panes.length > 1) {
                const first = panes[0];
                const bottom = first.nextElementSibling;
                (bottom?.classList.contains(`${BLOCK}__pane-bar--bottom`) ? bottom : first).after(handle);
            }
            else
                grid.append(handle);
            return handle;
        }
        #syncResize(changedAttr) {
            const tree = this.#tree;
            if (!tree)
                return;
            const layout = this.layout;
            const twoPanes = PANES[layout].length > 1;
            const resizable = this.hasAttribute("resizable") && twoPanes;
            const controlled = controlledPaneOf(layout);
            const controlledPaneLabel = controlled ? paneLabel(layout, controlled, this.getAttribute(`${controlled}-label`)) : null;
            if (!this.#dragHandle && resizable) {
                const part = (name) => tree.querySelector(`.${BLOCK}__${name}`);
                const cells = new Map(PANES[layout].map((name) => [name, part(`pane--${name}`)]));
                const handle = this.#ensureHandle(tree);
                const initial = {
                    resizable,
                    resizeMode: parseResizeMode(this.getAttribute("resize-mode")),
                    paneWidth: this.hasAttribute("pane-width") ? (parsePaneWidth(this.getAttribute("pane-width")) ?? null) : null,
                    snapAnchors: this.hasAttribute("snap-anchors") ? (parseSnapAnchors(this.getAttribute("snap-anchors")) ?? false) : false,
                    resizeToggle: parseResizeToggle(this.getAttribute("resize-toggle")),
                    handleLabel: this.getAttribute("handle-label"),
                    controlledPaneLabel,
                };
                this.#dragHandle = createDragHandle({ root: tree, panes: part("panes"), grid: part("grid"), state: part("state"), cells, handle }, layout, initial, (detail) => this.dispatchEvent(new CustomEvent("paneresize", { detail, bubbles: true, composed: true })));
            }
            else if (this.#dragHandle) {
                const patch = { controlledPaneLabel };
                if (!changedAttr || changedAttr === "resizable")
                    patch.resizable = resizable;
                if (!changedAttr || changedAttr === "resize-mode")
                    patch.resizeMode = parseResizeMode(this.getAttribute("resize-mode"));
                if (changedAttr === "pane-width")
                    patch.paneWidth = this.hasAttribute("pane-width") ? (parsePaneWidth(this.getAttribute("pane-width")) ?? null) : null;
                if (!changedAttr || changedAttr === "snap-anchors")
                    patch.snapAnchors = this.hasAttribute("snap-anchors") ? (parseSnapAnchors(this.getAttribute("snap-anchors")) ?? false) : false;
                if (!changedAttr || changedAttr === "resize-toggle")
                    patch.resizeToggle = parseResizeToggle(this.getAttribute("resize-toggle"));
                if (!changedAttr || changedAttr === "handle-label")
                    patch.handleLabel = this.getAttribute("handle-label");
                this.#dragHandle.update(patch);
            }
        }
        get paneBars() {
            return [...declaredPaneBars(this.getAttribute(PANE_BARS))];
        }
        set paneBars(value) {
            if (value?.length)
                this.setAttribute(PANE_BARS, value.join(" "));
            else
                this.removeAttribute(PANE_BARS);
        }
        get alignPaneBars() {
            return this.hasAttribute(ALIGN_PANE_BARS);
        }
        set alignPaneBars(value) {
            if (value)
                this.setAttribute(ALIGN_PANE_BARS, "");
            else
                this.removeAttribute(ALIGN_PANE_BARS);
        }
        get extraOpen() {
            return this.hasAttribute("extra-open");
        }
        set extraOpen(value) {
            this.toggleAttribute("extra-open", value);
        }
        get extraWidth() {
            return paneWidth(this.getAttribute(EXTRA_WIDTH));
        }
        set extraWidth(value) {
            this.#setWidth(EXTRA_WIDTH, value);
        }
        #updateExtra() {
            const tree = this.#tree;
            if (!tree || PANES[this.layout].length !== 2)
                return;
            if (this.extraOpen && !this.#cell("extra")) {
                const cell = placePaneCell(this.ownerDocument, this.layout, "extra", this.getAttribute("extra-label"));
                tree.querySelector(`.${BLOCK}__grid`).append(cell);
                this.#controller?.observeExtra(cell);
            }
            const width = this.extraWidth;
            if (width !== undefined)
                tree.style.setProperty(EXTRA_WIDTH_OPTION, `${width}px`);
            else
                tree.style.removeProperty(EXTRA_WIDTH_OPTION);
            this.#controller?.setExtraOpen(this.extraOpen);
            this.#dragHandle?.syncLayout();
        }
        get margins() {
            return marginsOf(this.getAttribute("margins"));
        }
        set margins(value) {
            const mode = marginsOf(value);
            if (mode === "standard")
                this.removeAttribute("margins");
            else
                this.setAttribute("margins", mode);
        }
        get safeAreas() {
            return this.hasAttribute("safe-areas");
        }
        set safeAreas(value) {
            if (value)
                this.setAttribute("safe-areas", "");
            else
                this.removeAttribute("safe-areas");
        }
        get measureRulers() {
            return this.hasAttribute("measure-rulers");
        }
        set measureRulers(value) {
            this.toggleAttribute("measure-rulers", value);
        }
        get navigation() {
            return this.getAttribute("navigation") === "auto" ? "auto" : null;
        }
        set navigation(value) {
            if (value === "auto")
                this.setAttribute("navigation", "auto");
            else
                this.removeAttribute("navigation");
        }
        #applyNavAttr() {
            const tree = this.#tree;
            if (!tree)
                return;
            if (this.navigation === "auto")
                tree.setAttribute("data-navigation", "auto");
            else
                tree.removeAttribute("data-navigation");
        }
        #slottedNavs() {
            let bar = null;
            let rail = null;
            for (const child of this.children) {
                if (!(child instanceof HTMLElement))
                    continue;
                const slot = child.getAttribute("slot");
                if (slot === "bottom" && !bar)
                    bar = child;
                else if (slot === "leading" && !rail)
                    rail = child;
            }
            return { bar, rail };
        }
        #navDestId(nav, target) {
            if (!(target instanceof HTMLElement))
                return null;
            const byAttr = target.getAttribute("data-id") ?? target.closest("[data-id]")?.getAttribute("data-id");
            if (byAttr)
                return byAttr;
            const sr = nav.shadowRoot;
            if (!sr)
                return null;
            const controls = Array.from(sr.querySelectorAll("nav button, nav a"));
            const idx = controls.indexOf(target);
            if (idx < 0)
                return null;
            const items = Array.from(nav.children);
            return items[idx]?.getAttribute("value") ?? items[idx]?.textContent?.trim() ?? null;
        }
        #focusNavDest(nav, id) {
            const sr = nav.shadowRoot;
            if (!sr)
                return;
            const byCurrent = sr.querySelector('[aria-current="page"]');
            if (byCurrent && (byCurrent.getAttribute("data-id") === id || this.#navDestId(nav, byCurrent) === id)) {
                byCurrent.focus({ preventScroll: true });
                return;
            }
            const byAttr = sr.querySelector(`[data-id="${CSS.escape(id)}"]`);
            if (byAttr) {
                byAttr.focus({ preventScroll: true });
                return;
            }
            const items = Array.from(nav.children);
            const idx = items.findIndex((item) => (item.getAttribute("value") ?? item.textContent?.trim()) === id);
            const controls = Array.from(sr.querySelectorAll("nav button, nav a"));
            (controls[idx] ?? byCurrent ?? controls[0])?.focus({ preventScroll: true });
        }
        #setHiddenNavAriaCurrent(nav, hidden, activeVal) {
            const sr = nav.shadowRoot;
            if (!sr)
                return;
            if (hidden) {
                for (const el of sr.querySelectorAll("[aria-current]"))
                    el.removeAttribute("aria-current");
            }
            else if (activeVal !== null && sr.querySelectorAll('[aria-current="page"]').length === 0) {
                const byAttr = sr.querySelector(`[data-id="${CSS.escape(activeVal)}"]`);
                if (byAttr) {
                    byAttr.setAttribute("aria-current", "page");
                }
                else {
                    const items = Array.from(nav.children);
                    const idx = items.findIndex((item) => (item.getAttribute("value") ?? item.textContent?.trim()) === activeVal);
                    const controls = Array.from(sr.querySelectorAll("nav button, nav a"));
                    if (idx >= 0 && controls[idx])
                        controls[idx].setAttribute("aria-current", "page");
                }
            }
        }
        #setupNavListeners() {
            this.#navCleanup?.();
            this.#navCleanup = null;
            if (this.navigation !== "auto")
                return;
            const onChange = (event) => {
                if (this.#navSyncing)
                    return;
                const { bar, rail } = this.#slottedNavs();
                if (!bar || !rail)
                    return;
                const source = event.target === bar ? bar : event.target === rail ? rail : null;
                if (!source)
                    return;
                const other = source === bar ? rail : bar;
                const detail = event.detail;
                const nextVal = detail?.value ?? source.value ?? source.getAttribute("value");
                if (nextVal === undefined || nextVal === null)
                    return;
                this.#navSyncing = true;
                try {
                    if (other.value !== nextVal)
                        other.value = nextVal;
                    if (other.hasAttribute("inert"))
                        this.#setHiddenNavAriaCurrent(other, true, null);
                }
                finally {
                    this.#navSyncing = false;
                }
            };
            const onFocusIn = (event) => {
                const { bar, rail } = this.#slottedNavs();
                const path = event.composedPath();
                const nav = bar && path.includes(bar) ? bar : rail && path.includes(rail) ? rail : null;
                if (!nav) {
                    this.#navFocus = null;
                    return;
                }
                const deep = path[0] instanceof Element ? path[0] : null;
                const id = this.#navDestId(nav, deep) ?? nav.value ?? nav.getAttribute("value");
                if (id)
                    this.#navFocus = { from: nav, id };
            };
            const onFocusOut = (event) => {
                if (event.relatedTarget) {
                    const { bar, rail } = this.#slottedNavs();
                    const rt = event.relatedTarget;
                    if ((!bar || !bar.contains(rt)) && (!rail || !rail.contains(rt)))
                        this.#navFocus = null;
                }
            };
            const onPointerDown = (event) => {
                const { bar, rail } = this.#slottedNavs();
                const path = event.composedPath();
                if ((!bar || !path.includes(bar)) && (!rail || !path.includes(rail)))
                    this.#navFocus = null;
            };
            this.addEventListener("change", onChange);
            this.addEventListener("focusin", onFocusIn);
            this.addEventListener("focusout", onFocusOut);
            this.ownerDocument.addEventListener("pointerdown", onPointerDown, true);
            const HostResizeObserver = this.ownerDocument.defaultView?.ResizeObserver ?? globalThis.ResizeObserver;
            let navResize = null;
            if (typeof HostResizeObserver === "function") {
                navResize = new HostResizeObserver(() => this.#syncNavSwap(this.size));
                navResize.observe(this);
            }
            this.#navCleanup = () => {
                this.removeEventListener("change", onChange);
                this.removeEventListener("focusin", onFocusIn);
                this.removeEventListener("focusout", onFocusOut);
                this.ownerDocument.removeEventListener("pointerdown", onPointerDown, true);
                navResize?.disconnect();
            };
        }
        #syncNavSwap(size) {
            const { bar, rail } = this.#slottedNavs();
            if (!bar || !rail)
                return;
            if (this.navigation !== "auto") {
                bar.inert = false;
                bar.removeAttribute("inert");
                rail.inert = false;
                rail.removeAttribute("inert");
                return;
            }
            const widths = this.twoPaneMinWidth !== undefined || this.fixedPaneWidth !== undefined
                ? { min: this.twoPaneMinWidth, fixed: this.fixedPaneWidth }
                : undefined;
            const threshold = mediumTwoPaneThreshold(this.layout, widths);
            const mediumTwoPane = threshold <= 600
                ? true
                : threshold >= 840
                    ? false
                    : frameLayoutWidth(this) >= threshold;
            const wantRail = size === "expanded" || size === "large" || size === "extra-large"
                || (size === "medium" && !mediumTwoPane);
            const wantExpanded = size === "large" || size === "extra-large";
            const shown = wantRail ? rail : bar;
            const hidden = wantRail ? bar : rail;
            const activeVal = (shown.value ?? hidden.value ?? shown.getAttribute("value") ?? hidden.getAttribute("value")) || null;
            const docActive = this.ownerDocument.activeElement;
            const focusDropped = docActive === null || docActive === this.ownerDocument.body || docActive === this.ownerDocument.documentElement;
            let moveFocusId = null;
            if (this.#navFocus && this.#navFocus.from === hidden && (focusDropped || hidden.contains(docActive) || docActive === hidden)) {
                moveFocusId = this.#navFocus.id;
            }
            hidden.inert = true;
            hidden.setAttribute("inert", "");
            this.#setHiddenNavAriaCurrent(hidden, true, null);
            shown.inert = false;
            shown.removeAttribute("inert");
            this.#navSyncing = true;
            try {
                if (activeVal !== null && shown.value !== activeVal)
                    shown.value = activeVal;
                this.#setHiddenNavAriaCurrent(shown, false, activeVal);
            }
            finally {
                this.#navSyncing = false;
            }
            if (wantRail) {
                const railInner = !this.#navInitialized ? rail.shadowRoot?.querySelector(".mtrl-navigation-rail") : null;
                if (railInner)
                    railInner.style.transition = "none";
                if (wantExpanded)
                    rail.setAttribute("expanded", "");
                else
                    rail.removeAttribute("expanded");
                if (railInner) {
                    void railInner.offsetWidth;
                    railInner.style.transition = "";
                }
            }
            this.#navInitialized = true;
            if (moveFocusId) {
                this.#focusNavDest(shown, moveFocusId);
                this.#navFocus = { from: shown, id: moveFocusId };
            }
        }
        #applyRulerAttrs() {
            const tree = this.#tree;
            if (!tree)
                return;
            const mode = marginsOf(this.getAttribute("margins"));
            if (mode === "standard")
                tree.removeAttribute("data-margins");
            else
                tree.setAttribute("data-margins", mode);
            if (this.hasAttribute("safe-areas"))
                tree.setAttribute("data-safe-areas", "");
            else
                tree.removeAttribute("data-safe-areas");
        }
        #warnWidth() {
            if (this.#warnedWidth)
                return;
            this.#warnedWidth = true;
            warnPaneWidth();
        }
        #setWidth(attribute, value) {
            const width = paneWidth(value);
            if (width === undefined) {
                if (value !== undefined)
                    this.#warnWidth();
                this.removeAttribute(attribute);
            }
            else
                this.setAttribute(attribute, String(width));
        }
        #applyWidths(layout) {
            const tree = this.#tree;
            const min = this.getAttribute(TWO_PANE_MIN_WIDTH) ?? undefined;
            const fixed = this.getAttribute(FIXED_PANE_WIDTH) ?? undefined;
            if (min === undefined && fixed === undefined && !tree.hasAttribute(WIDTHS_ATTRIBUTE) && !this.#widths)
                return;
            const widths = paneWidths(min, fixed, () => this.#warnWidth());
            const key = widths && PANES[layout].length > 1 ? widthKey(widths) : undefined;
            const navigation = this.navigation === "auto";
            if (key !== undefined && this.#widths?.key === key && (!navigation || this.#widths.navigation)) {
                tree.setAttribute(WIDTHS_ATTRIBUTE, key);
                return;
            }
            this.#widths?.release?.();
            this.#widths = undefined;
            if (key !== undefined && widths) {
                const root = this.shadowRoot;
                const style = root.querySelector(`style[${WIDTHS_ATTRIBUTE}="${key}"]`);
                const servedNavigation = style?.hasAttribute("data-scaffold-nav-widths") ?? false;
                const served = (!navigation || servedNavigation) && style?.sheet;
                const release = served ? undefined : acquirePaneWidths(root, widths);
                if (served || release) {
                    this.#widths = { key, navigation: servedNavigation || !!release, release };
                    tree.setAttribute(WIDTHS_ATTRIBUTE, key);
                    return;
                }
            }
            tree.removeAttribute(WIDTHS_ATTRIBUTE);
        }
        get size() {
            return this.#controller?.getSize() ?? "compact";
        }
        get visible() {
            return this.#controller?.getVisible() ?? [];
        }
        get rulers() {
            return this.#controller?.getRulers() ?? Object.freeze({
                size: "compact",
                marginStart: 16,
                marginEnd: 16,
                spacer: 24,
                safeTop: 0,
                safeBottom: 0,
                safeLeft: 0,
                safeRight: 0,
                safeStart: 0,
                safeEnd: 0,
                barTop: 0,
                barBottom: 0,
                railEdge: 0,
                titleRuler: 16,
                columns: 4,
                panes: Object.freeze({}),
            });
        }
        show(pane) {
            return this.#controller?.show(pane) ?? false;
        }
        dismiss() {
            return this.#controller?.dismiss() ?? false;
        }
        #reflect(name, value) {
            if (this.getAttribute(name) === value)
                return;
            const previous = this.#reflection;
            this.#reflection = [name, value];
            try {
                this.setAttribute(name, value);
            }
            finally {
                this.#reflection = previous;
            }
        }
        #cell(name) {
            return this.#tree?.querySelector(`.${BLOCK}__pane--${name}`) ?? null;
        }
        #labelCell(cell, layout, pane, value) {
            const label = paneLabel(layout, pane, value);
            if (layout === "single-pane")
                labelPane(cell, label);
            else
                cell.setAttribute("aria-label", label ?? "");
        }
        #filled(part) {
            const slot = this.#tree?.querySelector(`.${BLOCK}__${part} > slot`);
            return !!slot && slot.assignedNodes().length > 0;
        }
        #syncPaneBars(layout) {
            const tree = this.#tree;
            if (!tree)
                return;
            const grid = tree.querySelector(`.${BLOCK}__grid`);
            if (!grid)
                return;
            const active = declaredPaneBars(this.getAttribute(PANE_BARS));
            const known = paneBarSlots(PANES[layout]);
            const assigned = new Set();
            for (const child of this.children) {
                const name = child.getAttribute("slot");
                if (name && known.has(name)) {
                    active.add(name);
                    assigned.add(child);
                }
            }
            const doc = this.ownerDocument;
            for (const pane of PANES[layout]) {
                const cell = tree.querySelector(`.${BLOCK}__pane--${pane}`);
                if (!cell)
                    continue;
                for (const edge of PANE_BAR_EDGES) {
                    const slotName = `${pane}-${edge}`;
                    const existing = grid.querySelector(`:scope > .${BLOCK}__pane-bar--${edge}.${BLOCK}__pane-bar--${pane}`);
                    if (active.has(slotName)) {
                        if (!existing) {
                            const bar = doc.createElement("div");
                            bar.className = `${BLOCK}__pane-bar ${BLOCK}__pane-bar--${edge} ${BLOCK}__pane-bar--${pane}`;
                            const slotEl = doc.createElement("slot");
                            slotEl.setAttribute("name", slotName);
                            bar.append(slotEl);
                            if (edge === "top")
                                grid.insertBefore(bar, cell);
                            else
                                grid.insertBefore(bar, cell.nextSibling);
                        }
                    }
                    else {
                        existing?.remove();
                    }
                }
            }
            this.#paneBanners.sync(assigned);
        }
        #wire() {
            const root = this.shadowRoot;
            const layout = this.layout;
            const names = PANES[layout];
            this.#dragHandle?.destroy();
            this.#dragHandle = null;
            this.#controller?.destroy();
            let tree = root.querySelector(`.${BLOCK}[data-layout="${layout}"]`);
            if (!tree || names.some((name) => !tree.querySelector(`.${BLOCK}__pane--${name}`))) {
                root.querySelector(`.${BLOCK}`)?.remove();
                tree = placeTree(this.ownerDocument, {
                    layout,
                    supportingPosition: this.getAttribute("supporting-position"),
                    pane: this.getAttribute("pane"),
                    margins: this.getAttribute("margins"),
                    safeAreas: this.hasAttribute("safe-areas"),
                    alignPaneBars: this.hasAttribute(ALIGN_PANE_BARS),
                    paneBars: declaredPaneBars(this.getAttribute(PANE_BARS)),
                    navigation: this.getAttribute("navigation"),
                });
                root.append(tree);
            }
            this.#tree = tree;
            if (this.hasAttribute(ALIGN_PANE_BARS))
                tree.setAttribute("data-align-pane-bars", "");
            else
                tree.removeAttribute("data-align-pane-bars");
            this.#applyRulerAttrs();
            this.#syncPaneBars(layout);
            if (!this.#childObserver && typeof MutationObserver === "function") {
                this.#childObserver = new MutationObserver(() => this.#syncPaneBars(this.layout));
                this.#childObserver.observe(this, { childList: true, attributes: true, attributeFilter: ["slot"], subtree: true });
            }
            this.#applyNavAttr();
            this.#setupNavListeners();
            if (!Array.from(root.querySelectorAll("style,link")).some(node => node.localName === "link" || node.sheet)) {
                try {
                    if (!root.adoptedStyleSheets?.length)
                        applyStyles(root, STYLES);
                }
                catch {
                    const style = this.ownerDocument.createElement("style");
                    style.textContent = STYLES.map((name) => styleText(name)).join("");
                    root.prepend(style);
                }
            }
            this.#applyWidths(layout);
            const part = (name) => tree.querySelector(`.${BLOCK}__${name}`);
            const cells = new Map(names.map((name) => [name, part(`pane--${name}`)]));
            const extra = this.#cell("extra");
            if (extra)
                cells.set("extra", extra);
            for (const [name, cell] of cells)
                this.#labelCell(cell, layout, name, this.getAttribute(`${name}-label`));
            const fire = (type, detail, cancelable = false) => this.dispatchEvent(new CustomEvent(type, { detail, cancelable, bubbles: true, composed: true }));
            const controller = createController({
                root: tree,
                panes: part("panes"),
                grid: part("grid"),
                state: part("state"),
                cells,
                regions: { top: part("top"), bottom: part("bottom"), leading: part("leading"), trailing: part("trailing") },
            }, layout, { pane: this.getAttribute("pane"), supporting: sideOf(tree.getAttribute("data-supporting")), measureRulers: this.measureRulers }, {
                filled: (name) => this.#filled(`pane--${name}`),
                beside: () => this.#filled("leading") || this.#filled("trailing"),
                ask: (pane, from) => fire("panerequest", { pane, from }, true),
                selected: (pane) => {
                    if ((this.getAttribute("pane") ?? names[0]) !== pane)
                        this.#reflect("pane", pane);
                },
                sized: (size) => {
                    this.#reflect("size", size);
                    if (this.navigation === "auto")
                        this.#syncNavSwap(size);
                },
                changed: (pane, visible) => fire("panechange", { pane, visible }),
                resized: (size) => fire("sizechange", { size }),
            });
            this.#controller = controller;
            this.#updateExtra();
            if (this.navigation === "auto")
                this.#syncNavSwap(controller.getSize());
            if (layout === "supporting-pane")
                controller.setSupportingPosition((this.getAttribute("supporting-position") ?? "trailing"));
            const pane = this.getAttribute("pane");
            if (pane !== null && pane !== controller.getPane())
                this.#reflect("pane", controller.getPane());
            if (this.hasAttribute("resizable"))
                this.#syncResize();
        }
    }
    return Scaffold;
};
let base = null;
const registered = new Set();
export const defineScaffold = (options = {}) => {
    const tag = `${options.prefix ?? DEFAULT_PREFIX}-${TAG}`;
    if (customElements.get(tag))
        return tag;
    registerStyles({ [HOST]: SCAFFOLD_HOST_STYLES });
    base ??= createScaffoldClass();
    const ctor = registered.size === 0 ? base : class extends base {
    };
    customElements.define(tag, ctor);
    registered.add(ctor);
    return tag;
};
