import { activeElementOf } from "../../core/dom/focus.js";
import createSegmentedButton from "./segmented-button.js";
import { createDeclarationClass, defineElement, DEFAULT_PREFIX, } from "../../elements/define.js";
const isMulti = (host) => host.getAttribute("mode") === "multi";
const parse = (value, multi) => {
    if (value === null || value === undefined || value === "")
        return [];
    const all = Array.isArray(value)
        ? value.map(String)
        : multi
            ? String(value).split(",").map((part) => part.trim()).filter(Boolean)
            : [String(value)];
    return multi ? all : all.slice(0, 1);
};
const segmentTag = (host) => host.localName.replace(/segmented-button$/, "segment");
const declaredSegments = (host) => {
    const tag = segmentTag(host);
    const items = [];
    for (const child of Array.from(host.children)) {
        if (child.localName !== tag)
            continue;
        const text = child.getAttribute("label") ?? (child.textContent ?? "").trim();
        const icon = child.getAttribute("icon") ?? undefined;
        const ariaLabel = child.getAttribute("aria-label")?.trim() || undefined;
        items.push({
            value: child.getAttribute("value") ?? (text || String(items.length)),
            ...(text ? { text } : {}),
            ...(icon === undefined ? {} : { icon }),
            ...(ariaLabel ? { ariaLabel } : {}),
            ...(child.hasAttribute("checkmark-icon") ? { checkmarkIcon: child.getAttribute("checkmark-icon") ?? undefined } : {}),
            disabled: child.hasAttribute("disabled"),
            selected: child.hasAttribute("selected"),
        });
    }
    return items;
};
const applied = new WeakMap();
const readSegments = (host) => {
    const items = declaredSegments(host);
    const multi = isMulti(host);
    const chosen = host.hasAttribute("value")
        ? parse(host.getAttribute("value"), multi)
        : parse(items.filter((item) => item.selected).map((item) => item.value), multi);
    applied.set(host, items);
    return { segments: items.map((item) => ({ ...item, selected: chosen.includes(item.value) })) };
};
const multiple = (c) => c.element.getAttribute("data-mode") === "multi";
const model = (c) => {
    const value = c.getValue();
    return multiple(c) ? value : (value[0] ?? null);
};
const select = (c, value) => {
    const wanted = parse(value, multiple(c));
    for (const next of wanted)
        c.select(next);
    for (const current of c.getValue())
        if (!wanted.includes(current))
            c.deselect(current);
};
const applyDisabled = (host, c, items) => {
    const all = host.hasAttribute("disabled");
    if (all)
        c.disable();
    else
        c.enable();
    for (const item of items) {
        if (all || item.disabled)
            c.disableSegment(item.value);
        else
            c.enableSegment(item.value);
    }
};
const applyAriaLabels = (c, items) => {
    for (const [index, item] of items.entries()) {
        const button = c.segments[index]?.element;
        if (!button)
            continue;
        const label = item.ariaLabel ?? (item.icon && !item.text ? item.value : undefined);
        if (label)
            button.setAttribute("aria-label", label);
        else
            button.removeAttribute("aria-label");
    }
};
const updateSegments = (host, component) => {
    const items = declaredSegments(host);
    const previous = applied.get(host) ?? [];
    if (items.length !== previous.length || items.length !== component.segments.length)
        return false;
    for (const [index, item] of items.entries()) {
        const before = previous[index];
        if (item.value !== before.value || item.text !== before.text || item.icon !== before.icon)
            return false;
        if (item.checkmarkIcon !== before.checkmarkIcon)
            return false;
        if (item.selected !== before.selected && !host.hasAttribute("value"))
            return false;
    }
    applied.set(host, items);
    applyDisabled(host, component, items);
    applyAriaLabels(component, items);
    return true;
};
const observeSegments = (host, component) => {
    if (updateSegments(host, component))
        return true;
    const focused = host.shadowRoot?.activeElement;
    const index = component.segments.findIndex(({ element }) => element === focused);
    if (index >= 0) {
        const document = host.ownerDocument;
        queueMicrotask(() => {
            if (host.ownerDocument !== document || host.shadowRoot?.activeElement ||
                (document.activeElement !== document.body && activeElementOf(host) !== host))
                return;
            const replacement = host.component;
            if (!replacement || replacement === component)
                return;
            const next = replacement.segments.find((segment, at) => at >= index && !segment.isDisabled())
                ?? replacement.segments.slice(0, index).reverse().find(segment => !segment.isDisabled());
            next?.element.focus({ preventScroll: true });
        });
    }
    return false;
};
const DEFAULT_LABEL = "Segmented button";
const segmentedButtonSpec = {
    name: "segmented-button",
    create: (config) => {
        const { ariaLabel, ...rest } = config;
        const component = createSegmentedButton(rest);
        if (ariaLabel)
            component.element.setAttribute("aria-label", ariaLabel);
        const multi = multiple(component);
        const wrapped = new Map();
        const element = {
            ...component,
            on(event, handler) {
                const listener = (payload) => handler({ ...payload, multi });
                wrapped.set(handler, listener);
                component.on(event, listener);
                return element;
            },
            off(event, handler) {
                component.off(event, wrapped.get(handler) ?? handler);
                wrapped.delete(handler);
                return element;
            },
        };
        return element;
    },
    styles: ["segmented-button"],
    hostStyles: ":host{display:inline-flex;vertical-align:middle}",
    attributes: {
        mode: { type: "string", config: "mode" },
        density: { type: "string", config: "density", update: (c, v) => void c.setDensity(String(v ?? "default")) },
        disabled: {
            type: "boolean",
            config: "disabled",
            update: (c, _v, host) => applyDisabled(host, c, applied.get(host) ?? []),
        },
        "aria-label": {
            type: "string",
            config: "ariaLabel",
            update: (c, v) => c.element.setAttribute("aria-label", v === null ? DEFAULT_LABEL : String(v)),
        },
        value: { type: "string", update: (c, v) => select(c, v) },
    },
    properties: {
        value: { get: (c) => model(c), set: (c, v) => select(c, v) },
    },
    model: "value",
    events: {
        change: {
            detail: (payload) => {
                const event = payload;
                return { value: event.multi ? event.value : (event.value[0] ?? null) };
            },
        },
    },
    config: readSegments,
    observeChildren: observeSegments,
};
export const segmentedButtonElement = defineElement(segmentedButtonSpec);
export const segmentDeclaration = {
    name: "segment",
    attributes: {
        value: { type: "string" },
        label: { type: "string" },
        icon: { type: "string" },
        "checkmark-icon": { type: "string" },
        disabled: { type: "boolean" },
        selected: { type: "boolean" },
    },
};
export const defineSegmentedButton = (options) => {
    const segment = `${options?.prefix ?? DEFAULT_PREFIX}-${segmentDeclaration.name}`;
    if (!customElements.get(segment))
        customElements.define(segment, createDeclarationClass(segmentDeclaration.attributes));
    return segmentedButtonElement.define(options);
};
