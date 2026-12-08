export const withTextLabel = (config = {}) => (component) => {
    if (!config.label && component.componentName !== "checkbox" && component.componentName !== "switch") {
        return component;
    }
    let labelElement = null;
    let sizerElement = null;
    let placed = false;
    const position = config.labelPosition || "start";
    const createLabel = () => {
        if (labelElement)
            return labelElement;
        labelElement = document.createElement("label");
        labelElement.className = `${config.prefix}-${config.componentName}__label ${config.prefix}-${config.componentName}__label--${position}`;
        const input = component.input;
        if (input instanceof HTMLElement) {
            if (!input.id)
                input.id = `${config.prefix}-${config.componentName}-${Math.random().toString(36).slice(2, 9)}`;
            labelElement.htmlFor = input.id;
        }
        return labelElement;
    };
    const insertLabel = (content) => {
        const el = createLabel();
        if (placed)
            return el;
        placed = true;
        const input = component.input;
        if (input instanceof HTMLElement && input.getAttribute("aria-label") === content) {
            input.removeAttribute("aria-label");
        }
        const contentHost = component.element.getElementsByClassName(`${config.prefix}-${config.componentName}__content`)[0];
        const host = contentHost ?? component.field ?? component.element;
        if (position === "start" || contentHost) {
            if (host.firstChild)
                host.insertBefore(el, host.firstChild);
            else
                host.appendChild(el);
        }
        else {
            host.appendChild(el);
        }
        if (config.componentName === "text-field" && !sizerElement) {
            sizerElement = document.createElement("span");
            sizerElement.className = `${config.prefix}-${config.componentName}__sizer`;
            sizerElement.setAttribute("aria-hidden", "true");
            host.insertBefore(sizerElement, el);
        }
        if (position && component.componentName !== "slider") {
            component.element.classList.add(`${config.prefix}-${config.componentName}--label-${position}`);
        }
        return el;
    };
    const setContent = (content) => {
        if (!placed && !content)
            return;
        const el = insertLabel(content);
        if (typeof content === "string")
            el.textContent = content;
        else
            el.replaceChildren(content);
        if (sizerElement)
            sizerElement.textContent = el.textContent ?? "";
    };
    if (config.label)
        setContent(config.label);
    const label = {
        setText(text) {
            setContent(text);
            return this;
        },
        getText() {
            return labelElement?.textContent || "";
        },
        getElement() {
            return createLabel();
        },
    };
    return {
        ...component,
        label,
    };
};
