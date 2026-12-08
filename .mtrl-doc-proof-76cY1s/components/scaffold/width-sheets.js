import { paneWidthRules, WIDTHS_ATTRIBUTE, widthKey } from "./pane-widths.js";
let roots;
export const acquirePaneWidths = (root, widths) => {
    const document = root.nodeType === 9 ? root : root.ownerDocument;
    const Sheet = document.defaultView?.CSSStyleSheet;
    if (!Sheet || !("adoptedStyleSheets" in root))
        return undefined;
    const cache = roots ??= new WeakMap();
    const entries = cache.get(root) ?? new Map();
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
        }
        catch {
            return undefined;
        }
    }
    entry.users++;
    const held = entry;
    return () => {
        if (--held.users !== 0)
            return;
        root.adoptedStyleSheets = root.adoptedStyleSheets.filter(sheet => sheet !== held.sheet);
        entries.delete(key);
        if (entries.size === 0)
            cache.delete(root);
    };
};
export const followPaneWidths = (node, state, widths) => {
    const key = widthKey(widths);
    node.setAttribute(WIDTHS_ATTRIBUTE, key);
    let scope;
    let release;
    let destroyed = false;
    const sync = () => {
        if (destroyed)
            return;
        const next = node.isConnected ? node.getRootNode() : undefined;
        if (next === scope)
            return;
        release?.();
        scope = next;
        release = next && acquirePaneWidths(next, widths);
        if (!next || release)
            node.setAttribute(WIDTHS_ATTRIBUTE, key);
        else
            node.removeAttribute(WIDTHS_ATTRIBUTE);
    };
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
