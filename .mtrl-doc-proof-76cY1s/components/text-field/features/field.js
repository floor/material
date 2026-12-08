import { setHTML } from "../../../core/dom/html.js";
export const withField = (config) => (component) => {
    const field = document.createElement("div");
    field.className = `${config.prefix || "mtrl"}-${config.componentName || "text-field"}__field`;
    component.element.appendChild(field);
    return { ...component, field };
};
export const fieldOf = (component) => component.field ?? component.element;
export const ensureSupportingRow = (root, className) => {
    const existing = root.querySelector(`:scope > .${className}`);
    if (existing)
        return existing;
    const row = document.createElement("div");
    row.className = className;
    root.appendChild(row);
    return row;
};
export const releaseSupportingRow = (root, className) => {
    const row = root.querySelector(`:scope > .${className}`);
    if (row && !row.children.length)
        row.remove();
};
export const addIdRef = (element, attribute, id) => {
    const ids = (element.getAttribute(attribute) || "").split(/\s+/).filter(Boolean);
    if (!ids.includes(id))
        element.setAttribute(attribute, [...ids, id].join(" "));
};
export const removeIdRef = (element, attribute, id) => {
    const ids = (element.getAttribute(attribute) || "").split(/\s+/).filter((ref) => ref && ref !== id);
    if (ids.length)
        element.setAttribute(attribute, ids.join(" "));
    else
        element.removeAttribute(attribute);
};
const destroyTextSlot = (slot, destroy) => {
    slot.element?.remove();
    slot.element = null;
    destroy.call(slot.component.lifecycle);
};
const ensureTextSlot = (slot) => {
    if (slot.element?.parentNode)
        return slot.element;
    const { component, prefix, name, options } = slot;
    const element = document.createElement("span");
    element.className = `${prefix}-${name}__${options.part}`;
    if (options.hidden)
        element.setAttribute("aria-hidden", "true");
    fieldOf(component).appendChild(element);
    component.element.classList.add(`${prefix}-${name}--with-${options.modifier}`);
    if (options.inputModifier)
        component.input?.classList.add(`${prefix}-${name}__input--with-${options.inputModifier}`);
    slot.element = element;
    return element;
};
export const setTextSlot = (slot, value) => {
    const element = ensureTextSlot(slot);
    if (slot.options.html)
        setHTML(element, value);
    else
        element.textContent = value;
    return element;
};
export const removeTextSlot = (slot) => {
    if (!slot.element)
        return false;
    const { component, prefix, name, options } = slot;
    slot.element.remove();
    slot.element = null;
    component.element.classList.remove(`${prefix}-${name}--with-${options.modifier}`);
    if (options.inputModifier)
        component.input?.classList.remove(`${prefix}-${name}__input--with-${options.inputModifier}`);
    return true;
};
export const installTextSlot = (component, names, initial, options) => {
    const slot = {
        component,
        prefix: names.prefix || "mtrl",
        name: names.componentName || "text-field",
        options,
        element: null,
    };
    if (initial)
        setTextSlot(slot, initial);
    const lifecycle = component.lifecycle;
    if (lifecycle?.destroy) {
        lifecycle.destroy = destroyTextSlot.bind(undefined, slot, lifecycle.destroy);
    }
    return slot;
};
