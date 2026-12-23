import { DEFAULT_BREAKPOINT_PROFILE, profileKey, type BreakpointProfile } from "../../core/layout/breakpoints";
import { LAYOUT_ATTRIBUTE, type LayoutRules } from "./layout-rules";
import { paneWidthRules, WIDTHS_ATTRIBUTE, widthKey, type PaneWidths } from "./pane-widths";

type StyleRoot = Document | ShadowRoot;
interface Entry { dispose: () => void; users: number }
let roots: WeakMap<StyleRoot, Map<string, Entry>> | undefined;

const acquireRules = (root: StyleRoot, key: string, rules: () => string, inlineFallback = false): (() => void) | undefined => {
  const cache = roots ??= new WeakMap();
  const entries = cache.get(root) ?? new Map<string, Entry>();
  let entry = entries.get(key);
  if (!entry) {
    const document = root.nodeType === 9 ? root as Document : (root as ShadowRoot).ownerDocument;
    const Sheet = document.defaultView?.CSSStyleSheet;
    const css = rules();
    try {
      if (Sheet && "adoptedStyleSheets" in root) {
        const sheet = new Sheet();
        sheet.replaceSync(css);
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
        entry = { dispose: () => { root.adoptedStyleSheets = root.adoptedStyleSheets.filter(item => item !== sheet); }, users: 0 };
      }
    } catch {
      // Some roots refuse constructed sheets.
    }
    if (!entry && inlineFallback) {
      const style = document.createElement("style");
      style.textContent = css;
      (root === document ? document.head ?? document.documentElement : root).append(style);
      entry = { dispose: () => style.remove(), users: 0 };
    }
    if (!entry) return undefined;
    entries.set(key, entry);
    cache.set(root, entries);
  }
  entry.users++;
  const held = entry;
  return () => {
    if (--held.users !== 0) return;
    held.dispose();
    entries.delete(key);
    if (entries.size === 0) cache.delete(root);
  };
};

/** Adopt exactly one sheet per tuple in the document or shadow root that uses it. */
export const acquirePaneWidths = (
  root: StyleRoot,
  widths: PaneWidths,
  breakpoints: BreakpointProfile = DEFAULT_BREAKPOINT_PROFILE,
): (() => void) | undefined =>
  acquireRules(root, `width:${widthKey(widths)}:${profileKey(breakpoints)}`, () => paneWidthRules(widths, true, breakpoints));

export const acquireLayoutRules = (root: StyleRoot, rules: LayoutRules): (() => void) | undefined =>
  acquireRules(root, `layout:${rules.key}`, () => rules.css, true);

/** A factory can be appended later or moved to another shadow tree. */
const followRules = (
  node: HTMLElement,
  state: HTMLElement,
  attribute: string,
  attributeValue: string,
  key: string,
  acquire: (root: StyleRoot) => (() => void) | undefined,
): {
  sync: () => void;
  destroy: () => void;
} => {
  // Keep the stock query off from attachment until the width sheet takes over.
  node.setAttribute(attribute, attributeValue);
  let scope: StyleRoot | undefined;
  let release: (() => void) | undefined;
  let destroyed = false;
  const sync = (): void => {
    if (destroyed) return;
    const next = node.isConnected ? node.getRootNode() as StyleRoot : undefined;
    if (next === scope) return;
    release?.();
    scope = next;
    release = next && acquire(next);
    if (!next || release) node.setAttribute(attribute, attributeValue);
    else node.removeAttribute(attribute);
  };
  // Attachment changes the box. If a same-size move changes fit, the
  // sentinel notices. Otherwise the geometry stays right and a later
  // resize synchronizes the sheet, or destroy releases it.
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(sync) : undefined;
  observer?.observe(node);
  observer?.observe(state);
  sync();
  return {
    sync,
    destroy() {
      destroyed = true;
      observer?.disconnect();
      release?.();
    },
  };
};

export const followPaneWidths = (
  node: HTMLElement,
  state: HTMLElement,
  widths: PaneWidths,
  breakpoints: BreakpointProfile = DEFAULT_BREAKPOINT_PROFILE,
) =>
  followRules(node, state, WIDTHS_ATTRIBUTE, widthKey(widths), `width:${widthKey(widths)}:${profileKey(breakpoints)}`,
    root => acquirePaneWidths(root, widths, breakpoints));

export const followLayoutRules = (node: HTMLElement, state: HTMLElement, rules: LayoutRules) =>
  followRules(node, state, LAYOUT_ATTRIBUTE, rules.key, `layout:${rules.key}`, root => acquireLayoutRules(root, rules));
