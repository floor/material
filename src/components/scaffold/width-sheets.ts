import { paneWidthRules, WIDTHS_ATTRIBUTE, widthKey, type PaneWidths } from "./pane-widths";

type StyleRoot = Document | ShadowRoot;
interface Entry { sheet: CSSStyleSheet; users: number }
let roots: WeakMap<StyleRoot, Map<string, Entry>> | undefined;

/** Adopt exactly one sheet per tuple in the document or shadow root that uses it. */
export const acquirePaneWidths = (root: StyleRoot, widths: PaneWidths): (() => void) | undefined => {
  const document = root.nodeType === 9 ? root as Document : (root as ShadowRoot).ownerDocument;
  const Sheet = document.defaultView?.CSSStyleSheet;
  if (!Sheet || !("adoptedStyleSheets" in root)) return undefined;

  const cache = roots ??= new WeakMap();
  const entries = cache.get(root) ?? new Map<string, Entry>();
  const key = widthKey(widths);
  let entry = entries.get(key);
  if (!entry) {
    try {
      const sheet = new Sheet();
      sheet.replaceSync(paneWidthRules(widths));
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      entry = { sheet, users: 0 };
      entries.set(key, entry);
      cache.set(root, entries);
    } catch {
      // A root that refuses the sheet keeps the stock layout.
      return undefined;
    }
  }
  entry.users++;
  const held = entry;
  return () => {
    if (--held.users !== 0) return;
    root.adoptedStyleSheets = root.adoptedStyleSheets.filter(sheet => sheet !== held.sheet);
    entries.delete(key);
    if (entries.size === 0) cache.delete(root);
  };
};

/** A factory can be appended later or moved to another shadow tree. */
export const followPaneWidths = (node: HTMLElement, state: HTMLElement, widths: PaneWidths): {
  sync: () => void;
  destroy: () => void;
} => {
  const key = widthKey(widths);
  // Keep the stock query off from attachment until the width sheet takes over.
  node.setAttribute(WIDTHS_ATTRIBUTE, key);
  let scope: StyleRoot | undefined;
  let release: (() => void) | undefined;
  let destroyed = false;
  const sync = (): void => {
    if (destroyed) return;
    const next = node.isConnected ? node.getRootNode() as StyleRoot : undefined;
    if (next === scope) return;
    release?.();
    scope = next;
    release = next && acquirePaneWidths(next, widths);
    if (!next || release) node.setAttribute(WIDTHS_ATTRIBUTE, key);
    else node.removeAttribute(WIDTHS_ATTRIBUTE);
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
