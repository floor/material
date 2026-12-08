import { PREFIX } from "../config.js";
import { onFactoryLocation } from "../dom/direction.js";
const observers = new WeakMap();
let defaultObserver;
const setupThemeObserver = (owner) => {
    const callbacks = new Set();
    const observer = new MutationObserver(() => callbacks.forEach(callback => callback()));
    observer.observe(owner.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'data-theme-mode'],
        subtree: true,
    });
    const theme = { owner, callbacks, observer };
    observers.set(owner, theme);
    return theme;
};
export const onThemeChange = (callback, owner = document) => {
    let theme = defaultObserver;
    if (theme?.owner !== owner) {
        theme = observers.get(owner) ?? setupThemeObserver(owner);
        if (owner === globalThis.document)
            defaultObserver = theme;
    }
    theme.callbacks.add(callback);
    return () => {
        if (!theme.callbacks.delete(callback) || theme.callbacks.size)
            return;
        theme.observer.disconnect();
        observers.delete(owner);
        if (defaultObserver === theme)
            defaultObserver = undefined;
    };
};
export const trackElementTheme = (element, callback) => {
    let owner = element.ownerDocument;
    let unsubscribe = onThemeChange(callback, owner);
    const sync = () => {
        const next = element.ownerDocument;
        if (next === owner)
            return;
        unsubscribe();
        owner = next;
        unsubscribe = onThemeChange(callback, owner);
    };
    const untrack = onFactoryLocation(element, () => {
        sync();
        callback();
    });
    return {
        sync,
        destroy() {
            untrack();
            unsubscribe();
        },
    };
};
const HEX = /^#([\da-f]{6}|[\da-f]{3})$/i;
const RGB_TRIPLET = /^\d+,\s*\d+,\s*\d+$/;
const hexToTriplet = (value) => {
    if (!HEX.test(value))
        return null;
    const hex = value.slice(1);
    const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
    return [0, 2, 4].map((i) => parseInt(full.substring(i, i + 2), 16)).join(', ');
};
const readVar = (name, element) => {
    const read = (from) => getComputedStyle(from).getPropertyValue(`--${PREFIX}-${name}`).trim();
    return element?.isConnected ? read(element) : read(document.body) || read(document.documentElement);
};
export function getThemeColor(varName, options) {
    if (options?.onThemeChange) {
        onThemeChange(options.onThemeChange);
    }
    const value = readVar(varName, options?.element);
    if (!value && options?.fallback)
        return options.fallback;
    if (!value)
        return '';
    if (typeof options?.alpha === 'number') {
        const triplet = RGB_TRIPLET.test(value) ? value : hexToTriplet(value);
        if (triplet)
            return `rgba(${triplet}, ${options.alpha})`;
    }
    return value;
}
