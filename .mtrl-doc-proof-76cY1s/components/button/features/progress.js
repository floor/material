import { addClass, removeClass } from "../../../core/dom/classes.js";
import { getCleanup } from "../../../core/compose/cleanup.js";
const createProgressLazy = async (config) => {
    const { default: createProgress } = await import("../../progress/progress.js");
    return createProgress(config);
};
export const withProgress = (config) => (component) => {
    if (!config.progress && !config.loading) {
        return component;
    }
    const { on, ...restConfig } = (typeof config.progress === "object" ? config.progress : {});
    const progressConfig = {
        variant: "circular", size: 20, thickness: 2, indeterminate: true,
        ...restConfig,
        minSize: 20,
    };
    const resources = getCleanup(component);
    let progress = null;
    let progressPromise = null;
    let visible = false;
    let isLoading = !!config.loading;
    let wasDisabled;
    let originalText;
    const markLoading = () => {
        wasDisabled ??= component.element.disabled;
        component.element.setAttribute("aria-busy", "true");
        component.disabled?.disable();
    };
    if (isLoading) {
        markLoading();
    }
    const ensureProgress = async () => {
        if (progress)
            return progress;
        if (!progressPromise) {
            progressPromise = createProgressLazy(progressConfig).then((p) => {
                if (resources.destroyed) {
                    p.destroy();
                    return p;
                }
                progress = p;
                addClass(p.element, component.getClass("button__progress"));
                p.element.style.display = "none";
                for (const [event, handler] of Object.entries(on ?? {})) {
                    if (handler)
                        p.on(event, handler);
                }
                if (component.progressView)
                    component.progressView.progress = p;
                return p;
            });
        }
        return progressPromise;
    };
    const getIconElement = () => component.element.querySelector(`.${component.getClass("button__icon")}`);
    const showProgress = async () => {
        visible = true;
        const p = await ensureProgress();
        if (!visible || resources.destroyed)
            return component;
        const iconElement = getIconElement();
        if (!component.element.contains(p.element)) {
            component.element.insertBefore(p.element, iconElement?.nextSibling ?? component.element.firstChild);
        }
        p.element.style.display = "";
        addClass(component.element, `${component.getClass("button")}--progress`);
        if (iconElement instanceof HTMLElement) {
            iconElement.style.display = "none";
        }
        return component;
    };
    component.showProgress = showProgress;
    component.showProgressSync = () => {
        void showProgress();
        return component;
    };
    const hideProgress = async () => {
        visible = false;
        if (!progress || resources.destroyed)
            return component;
        progress.element.style.display = "none";
        removeClass(component.element, `${component.getClass("button")}--progress`);
        const iconElement = getIconElement();
        if (iconElement instanceof HTMLElement) {
            iconElement.style.display = "";
        }
        return component;
    };
    component.hideProgress = hideProgress;
    component.hideProgressSync = () => {
        void hideProgress();
        return component;
    };
    const setProgress = async (value) => {
        const p = await ensureProgress();
        if (!resources.destroyed)
            p.setValue(value);
        return component;
    };
    component.setProgress = setProgress;
    component.setProgressSync = (value) => {
        void setProgress(value);
        return component;
    };
    const setIndeterminate = async (indeterminate) => {
        const p = await ensureProgress();
        if (!resources.destroyed)
            p.setIndeterminate(indeterminate);
        return component;
    };
    component.setIndeterminate = setIndeterminate;
    component.setIndeterminateSync = (indeterminate) => {
        void setIndeterminate(indeterminate);
        return component;
    };
    const setText = (value) => {
        if (component.text)
            component.text.setText(value);
        else
            component.setText?.(value);
    };
    const setLoading = async (loading, text) => {
        if (resources.destroyed)
            return component;
        if (loading !== isLoading || (loading && originalText === undefined)) {
            isLoading = loading;
            if (loading) {
                originalText = (component.text ? component.text.getText() : component.getText?.()) ?? "";
                markLoading();
                if (text)
                    setText(text);
                await showProgress();
            }
            else {
                component.element.removeAttribute("aria-busy");
                if (!wasDisabled)
                    component.disabled?.enable();
                wasDisabled = undefined;
                const restored = text || originalText;
                originalText = undefined;
                if (restored)
                    setText(restored);
                await hideProgress();
            }
        }
        return component;
    };
    component.setLoading = setLoading;
    component.setLoadingSync = (loading, text) => {
        void setLoading(loading, text);
        return component;
    };
    resources.add(() => {
        visible = false;
        removeClass(component.element, `${component.getClass("button")}--progress`);
        if (progress) {
            progress.destroy();
            progress.element.remove();
        }
    });
    if (config.showProgress) {
        void showProgress();
    }
    return component;
};
