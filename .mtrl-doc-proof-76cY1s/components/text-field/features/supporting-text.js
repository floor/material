import { addIdRef, ensureSupportingRow, releaseSupportingRow, removeIdRef } from "./field.js";
const createSupportingElement = (prefix, name, id) => {
    const element = document.createElement("div");
    element.className = `${prefix}-${name}__helper`;
    element.id = id;
    element.setAttribute("aria-live", "polite");
    return element;
};
const updateSupportingElement = (element, prefix, name, text, isError) => {
    element.textContent = text;
    element.classList.toggle(`${prefix}-${name}__helper--error`, isError);
};
export const withSupportingText = (config) => (component) => {
    const PREFIX = config.prefix || "mtrl";
    const COMPONENT = config.componentName || "text-field";
    let supportingElement = null;
    let rowRoot;
    let rowClass = "";
    let supportingId = Math.random();
    let pendingFrame = 0;
    const show = (text, isError, announce) => {
        if (supportingElement) {
            updateSupportingElement(supportingElement, PREFIX, COMPONENT, text, isError);
            return;
        }
        if (typeof supportingId === "number") {
            supportingId = `${PREFIX}-${COMPONENT}-supporting-${supportingId.toString(36).slice(2, 9)}`;
        }
        const element = createSupportingElement(PREFIX, COMPONENT, supportingId);
        supportingElement = element;
        updateSupportingElement(element, PREFIX, COMPONENT, text, isError);
        if (!rowRoot) {
            rowRoot = component.element;
            rowClass = `${PREFIX}-${COMPONENT}__supporting`;
        }
        ensureSupportingRow(rowRoot, rowClass).prepend(element);
        if (component.input)
            addIdRef(component.input, "aria-describedby", supportingId);
        if (announce) {
            pendingFrame = requestAnimationFrame(() => {
                pendingFrame = 0;
                element.replaceChildren(document.createTextNode(element.textContent ?? ""));
            });
        }
    };
    const detach = () => {
        if (pendingFrame)
            cancelAnimationFrame(pendingFrame);
        pendingFrame = 0;
        if (!supportingElement)
            return;
        supportingElement.remove();
        supportingElement = null;
        if (rowRoot)
            releaseSupportingRow(rowRoot, rowClass);
        if (component.input && typeof supportingId === "string") {
            removeIdRef(component.input, "aria-describedby", supportingId);
        }
    };
    if (config.supportingText) {
        show(config.supportingText, Boolean(config.error), false);
    }
    if ("lifecycle" in component && component.lifecycle?.destroy) {
        const originalDestroy = component.lifecycle.destroy;
        component.lifecycle.destroy = () => {
            detach();
            originalDestroy.call(component.lifecycle);
        };
    }
    return {
        ...component,
        getSupportingTextElement() {
            return supportingElement;
        },
        setSupportingText(text, isError = false) {
            if (text)
                show(text, isError, true);
            else
                detach();
            return this;
        },
        removeSupportingText() {
            detach();
            return this;
        },
    };
};
