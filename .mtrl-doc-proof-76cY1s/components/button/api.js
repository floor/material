const VARIANTS = ["filled", "tonal", "outlined", "elevated", "text"];
const SIZES = ["xs", "s", "m", "l", "xl"];
const SHAPES = ["round", "square"];
export const withAPI = (component) => {
    const element = component.element;
    const { classList } = element;
    const buttonClass = component.getClass("button");
    const disabled = {
        enable: () => component.disabled.enable(),
        disable: () => component.disabled.disable(),
        isDisabled: () => component.disabled.isDisabled(),
    };
    const lifecycle = { destroy: () => component.lifecycle.destroy() };
    const syncIconModifier = () => {
        const hasTextIcon = buttonComponent.hasIcon() && component.text.getElement();
        classList[hasTextIcon ? "add" : "remove"](`${buttonClass}--icon`);
    };
    const updateText = (content) => {
        component.text.setText(content);
        syncIconModifier();
    };
    const setModifier = (values, value) => {
        for (const previous of values)
            classList.remove(`${buttonClass}--${previous}`);
        classList.add(`${buttonClass}--${value}`);
        return buttonComponent;
    };
    const getModifier = (values, fallback) => values.find(value => classList.contains(`${buttonClass}--${value}`)) || fallback;
    const getText = () => component.text.getText();
    const text = {
        setText: (content) => {
            updateText(content);
            return text;
        },
        getText,
        getElement: () => component.text.getElement(),
    };
    const icon = {
        setIcon: (html) => {
            buttonComponent.setIcon(html);
            return icon;
        },
        getIcon: () => component.icon.getIcon(),
        getElement: () => component.icon.getElement(),
    };
    const buttonComponent = {
        element,
        text,
        icon,
        disabled,
        lifecycle,
        getClass: component.getClass,
        progress: undefined,
        on: (event, handler) => {
            component.on(event, handler);
            return buttonComponent;
        },
        off: (event, handler) => {
            component.off(event, handler);
            return buttonComponent;
        },
        addClass: (...classes) => {
            component.addClass(...classes);
            return buttonComponent;
        },
        getValue: () => element.value,
        setValue(value) {
            element.value = value;
            return buttonComponent;
        },
        enable() {
            disabled.enable();
            return buttonComponent;
        },
        isDisabled() {
            return disabled.isDisabled();
        },
        disable() {
            disabled.disable();
            return buttonComponent;
        },
        setText(content) {
            updateText(content);
            return buttonComponent;
        },
        getText() {
            return getText();
        },
        hasIcon() {
            const iconElement = component.icon.getElement();
            return !!(iconElement?.innerHTML.trim() && iconElement.parentNode);
        },
        setIcon(html) {
            if (html)
                component.icon.setIcon(html);
            else
                component.icon.removeIcon();
            syncIconModifier();
            return buttonComponent;
        },
        getIcon() {
            return buttonComponent.hasIcon() ? component.icon.getIcon() : "";
        },
        setVariant(variant) {
            return setModifier(VARIANTS, variant);
        },
        getVariant() {
            return getModifier(VARIANTS, "filled");
        },
        getSize() {
            return getModifier(SIZES, "s");
        },
        setSize(size) {
            return setModifier(SIZES, size);
        },
        getShape() {
            return getModifier(SHAPES, "round");
        },
        setShape(shape) {
            return setModifier(SHAPES, shape);
        },
        setActive(active) {
            classList[active ? "add" : "remove"](`${buttonClass}--active`);
            return buttonComponent;
        },
        setSelected(selected) {
            component.toggle?.setSelected(selected);
            return buttonComponent;
        },
        isSelected: () => component.toggle?.isSelected() ?? false,
        setAriaLabel(label) {
            element.setAttribute("aria-label", label);
            return buttonComponent;
        },
        destroy() {
            lifecycle.destroy();
        },
    };
    if (component.showProgress) {
        component.progressView = buttonComponent;
        buttonComponent.showProgress = async () => {
            await component.showProgress();
            return buttonComponent;
        };
    }
    if (component.showProgressSync) {
        buttonComponent.showProgressSync = () => {
            component.showProgressSync();
            return buttonComponent;
        };
    }
    if (component.hideProgress) {
        buttonComponent.hideProgress = async () => {
            await component.hideProgress();
            return buttonComponent;
        };
    }
    if (component.hideProgressSync) {
        buttonComponent.hideProgressSync = () => {
            component.hideProgressSync();
            return buttonComponent;
        };
    }
    if (component.setProgress) {
        buttonComponent.setProgress = async (value) => {
            await component.setProgress(value);
            return buttonComponent;
        };
    }
    if (component.setProgressSync) {
        buttonComponent.setProgressSync = (value) => {
            component.setProgressSync(value);
            return buttonComponent;
        };
    }
    if (component.setIndeterminate) {
        buttonComponent.setIndeterminate = async (indeterminate) => {
            await component.setIndeterminate(indeterminate);
            return buttonComponent;
        };
    }
    if (component.setIndeterminateSync) {
        buttonComponent.setIndeterminateSync = (indeterminate) => {
            component.setIndeterminateSync(indeterminate);
            return buttonComponent;
        };
    }
    if (component.setLoading) {
        buttonComponent.setLoading = async (loading, text) => {
            await component.setLoading(loading, text);
            return buttonComponent;
        };
    }
    if (component.setLoadingSync) {
        buttonComponent.setLoadingSync = (loading, text) => {
            component.setLoadingSync(loading, text);
            return buttonComponent;
        };
    }
    return buttonComponent;
};
