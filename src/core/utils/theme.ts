import { PREFIX } from '../config';
import { onFactoryLocation } from '../dom/direction';

type ThemeChangeCallback = () => void;
type ThemeObserver = {
  owner: Document;
  callbacks: Set<ThemeChangeCallback>;
  observer: MutationObserver;
};

const observers = new WeakMap<Document, ThemeObserver>();
let defaultObserver: ThemeObserver | undefined;

const setupThemeObserver = (owner: Document): ThemeObserver => {
  const callbacks = new Set<ThemeChangeCallback>();
  const observer = new MutationObserver(() => callbacks.forEach(callback => callback()));
  // An attribute on <html>, <body> or a themed section can change the colours.
  // Keep the observer across pagehide so a page restored from bfcache still hears it.
  observer.observe(owner.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-theme-mode'],
    subtree: true,
  });
  const theme = { owner, callbacks, observer };
  observers.set(owner, theme);
  return theme;
};

/** Subscribe to theme changes in one document. The function returned unsubscribes. */
export const onThemeChange = (callback: ThemeChangeCallback, owner = document): (() => void) => {
  let theme = defaultObserver;
  if (theme?.owner !== owner) {
    theme = observers.get(owner) ?? setupThemeObserver(owner);
    if (owner === globalThis.document) defaultObserver = theme;
  }
  theme.callbacks.add(callback);
  return () => {
    if (!theme.callbacks.delete(callback) || theme.callbacks.size) return;
    theme.observer.disconnect();
    observers.delete(owner);
    if (defaultObserver === theme) defaultObserver = undefined;
  };
};

/** Follow a factory root’s theme when it moves, including moves that keep the same size. */
export const trackElementTheme = (element: Element, callback: ThemeChangeCallback) => {
  let owner = element.ownerDocument;
  let unsubscribe = onThemeChange(callback, owner);
  const sync = (): void => {
    const next = element.ownerDocument;
    if (next === owner) return;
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

/** '#6750a4' or '#fff' → '103, 80, 164'; anything else → null. */
const hexToTriplet = (value: string): string | null => {
  if (!HEX.test(value)) return null;
  const hex = value.slice(1);
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
  return [0, 2, 4].map((i) => parseInt(full.substring(i, i + 2), 16)).join(', ');
};

/**
 * Reads --<prefix>-<name> where `element` sits, so a theme set on any
 * ancestor, or on a shadow host, applies. Without a connected
 * element: from the active theme (<body>), then from :root.
 */
const readVar = (name: string, element?: Element | null): string => {
  const read = (from: Element): string => getComputedStyle(from).getPropertyValue(`--${PREFIX}-${name}`).trim();
  return element?.isConnected ? read(element) : read(document.body) || read(document.documentElement);
};

/**
 * Gets a theme color from CSS variables, with optional alpha/opacity support.
 * The prefix is automatically added to the variable name.
 * With `element`, colors are read where that element sits, so a theme set on
 * any ancestor (or a shadow host) applies. Otherwise they are retrieved from
 * the active theme (defined on body element) if available, falling back to
 * the default theme (defined on :root) if not found.
 *
 * @param {string} varName - The CSS variable name without prefix (e.g. 'sys-color-primary')
 * @param {object} [options] - Options for color retrieval
 * @param {number} [options.alpha] - Alpha value (0-1): a hex colour is returned as rgba()
 * @param {string} [options.fallback] - Fallback color if variable is not found
 * @param {Element} [options.element] - Element whose theme to read; used when it is in a document
 * @param {ThemeChangeCallback} [options.onThemeChange] - Deprecated: a callback for theme
 *   changes that cannot be removed again, since this function returns the colour. Call
 *   `onThemeChange(callback)` instead and keep the function it returns.
 * @returns {string} The color value (hex, rgb, or rgba)
 *
 * The themes declare no `--<prefix>-sys-color-*-rgb` twins, and material 3.0.0
 * no longer derives them: read `sys-color-X`, with `alpha` for rgba().
 *
 * @example
 * // Basic usage
 * getThemeColor('sys-color-primary') // '#006493' (from active theme)
 * 
 * // With theme change notification
 * const paint = () => { surface.color = getThemeColor('sys-color-primary'); };
 * const stop = onThemeChange(paint);
 * paint();
 * // and when the component is destroyed
 * stop();
 */
export function getThemeColor(
  varName: string, 
  options?: { 
    alpha?: number, 
    fallback?: string,
    element?: Element | null,
    /**
     * @deprecated The subscription this makes cannot be removed. Use
     * `onThemeChange(callback)`, which returns its removal.
     */
    onThemeChange?: ThemeChangeCallback 
  }
): string {
  // Register theme change callback if provided. The same function is held
  // once however often it is passed; a new function on each call is one more
  // callback that nothing can remove, which is why the option is deprecated.
  if (options?.onThemeChange) {
    onThemeChange(options.onThemeChange);
  }

  const value = readVar(varName, options?.element);

  // If still not found, use fallback or return empty
  if (!value && options?.fallback) return options.fallback;
  if (!value) return '';

  if (typeof options?.alpha === 'number') {
    // An rgb triplet (e.g. '103, 80, 164') or a hex colour becomes rgba()
    const triplet = RGB_TRIPLET.test(value) ? value : hexToTriplet(value);
    if (triplet) return `rgba(${triplet}, ${options.alpha})`;
  }

  return value;
}
