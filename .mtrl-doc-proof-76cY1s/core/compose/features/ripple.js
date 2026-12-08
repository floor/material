import { RIPPLE_CONFIG } from "./constants.js";
import { getCleanup } from "../cleanup.js";
import { PREFIX } from "../../config.js";
const RELEASE = ["pointerup", "pointercancel", "mouseleave"];
const pending = new WeakMap();
const settle = (owner) => {
    const mounted = pending.get(owner);
    if (!mounted)
        return;
    pending.delete(owner);
    const fix = [];
    for (let index = 0; index < mounted.length; index += 2) {
        if (mounted[index]())
            fix.push(mounted[index + 1]);
    }
    for (const element of fix)
        element.style.position = "relative";
};
export const createRipple = (config = {}) => {
    const options = { duration: config.duration ?? RIPPLE_CONFIG.duration };
    const mounts = new WeakMap();
    return {
        mount(element) {
            if (!element || mounts.has(element))
                return;
            const doc = element.ownerDocument;
            const view = doc.defaultView;
            if (!view)
                return;
            const container = doc.createElement("div");
            container.className = `${PREFIX}-ripple`;
            element.appendChild(container);
            let waves;
            let checked = false;
            const look = () => {
                if (checked || !element.isConnected)
                    return false;
                checked = true;
                return view.getComputedStyle?.(element).position === "static";
            };
            let mounted = pending.get(doc);
            if (!mounted) {
                pending.set(doc, (mounted = []));
                queueMicrotask(() => settle(doc));
            }
            mounted.push(look, element);
            const press = (event) => {
                settle(doc);
                if (look())
                    element.style.position = "relative";
                const bounds = element.getBoundingClientRect();
                const zoom = element.currentCSSZoom || 1;
                const width = element.offsetWidth;
                const scale = width && Math.abs(bounds.width - width * zoom) > zoom ? bounds.width / width : zoom;
                const size = (Math.max(bounds.width, bounds.height) * 2) / scale;
                const wave = doc.createElement("div");
                wave.className = `${PREFIX}-ripple-wave active`;
                Object.assign(wave.style, {
                    width: `${size}px`, height: `${size}px`,
                    left: `${(event.clientX - bounds.left) / scale - size / 2}px`,
                    top: `${(event.clientY - bounds.top) / scale - size / 2}px`,
                });
                let timer;
                let released = false;
                const removeListeners = () => {
                    for (const type of RELEASE)
                        doc.removeEventListener(type, release);
                };
                const dispose = () => {
                    if (!released)
                        removeListeners();
                    if (timer !== undefined)
                        view.clearTimeout(timer);
                    wave.remove();
                    waves?.delete(dispose);
                };
                const release = () => {
                    if (released)
                        return;
                    released = true;
                    removeListeners();
                    wave.classList.add("fade-out");
                    timer = view.setTimeout(dispose, options.duration);
                };
                (waves ||= new Set()).add(dispose);
                for (const type of RELEASE)
                    doc.addEventListener(type, release);
                container.appendChild(wave);
            };
            element.addEventListener("pointerdown", press);
            mounts.set(element, () => {
                checked = true;
                element.removeEventListener("pointerdown", press);
                waves?.forEach((dispose) => dispose());
                container.remove();
            });
        },
        unmount(element) {
            mounts.get(element)?.();
            mounts.delete(element);
        },
    };
};
export const withRipple = (config) => (component) => {
    if (!config.ripple)
        return component;
    const rippleInstance = createRipple(config.rippleConfig);
    rippleInstance.mount(component.element);
    const resources = getCleanup(component);
    resources.add(() => rippleInstance.unmount(component.element));
    return {
        ...component,
        ripple: rippleInstance,
    };
};
