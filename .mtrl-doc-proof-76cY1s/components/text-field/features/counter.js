import { addIdRef, ensureSupportingRow, releaseSupportingRow, removeIdRef } from "./field.js";
const maxLengthOf = (input) => {
    const prop = input.maxLength;
    if (typeof prop === "number" && prop >= 0)
        return prop;
    const attr = input.getAttribute("maxlength") ?? input.getAttribute("maxLength");
    if (attr === null)
        return -1;
    const trimmed = attr.trim();
    return /^\d+$/.test(trimmed) ? Number(trimmed) : -1;
};
export const withCounter = (config) => (component) => {
    const input = component.input;
    if (!input)
        return { ...component, updateCounter: () => { } };
    const PREFIX = config.prefix || "mtrl";
    const NAME = config.componentName || "text-field";
    const root = component.element;
    let rowClass = "";
    let id = Math.random();
    let counter = null;
    const update = () => {
        const max = maxLengthOf(input);
        if (max > 0) {
            if (!counter) {
                if (typeof id === "number") {
                    rowClass = `${PREFIX}-${NAME}__supporting`;
                    id = `${PREFIX}-${NAME}-counter-${id.toString(36).slice(2, 9)}`;
                }
                counter = document.createElement("div");
                counter.className = `${PREFIX}-${NAME}__counter`;
                counter.id = id;
                ensureSupportingRow(root, rowClass).append(counter);
                addIdRef(input, "aria-describedby", id);
            }
            counter.textContent = `${input.value.length}/${max}`;
        }
        else if (counter) {
            counter.remove();
            counter = null;
            releaseSupportingRow(root, rowClass);
            if (typeof id === "string")
                removeIdRef(input, "aria-describedby", id);
        }
    };
    input.addEventListener("input", update);
    const limits = new MutationObserver(update);
    limits.observe(input, { attributes: true, attributeFilter: ["maxlength"] });
    update();
    if (component.lifecycle?.destroy) {
        const destroy = component.lifecycle.destroy;
        component.lifecycle.destroy = () => {
            input.removeEventListener("input", update);
            limits.disconnect();
            destroy.call(component.lifecycle);
        };
    }
    const setValue = component.setValue;
    return {
        ...component,
        ...(setValue && {
            setValue(value) {
                setValue.call(this, value);
                update();
                return this;
            },
        }),
        updateCounter: update,
    };
};
