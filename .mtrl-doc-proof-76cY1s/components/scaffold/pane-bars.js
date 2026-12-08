export const PANE_BARS = "pane-bars";
export const PANE_BAR_EDGES = ["top", "bottom"];
export const declaredPaneBars = (value) => new Set(value?.match(/[^\t\n\f\r ]+/g) ?? []);
const releaseRole = new WeakMap();
export function createPaneBannerRoles() {
    const owned = new WeakSet();
    const pending = new WeakSet();
    let bars = new Set();
    let targets = new Set();
    const restore = (node) => {
        if (!owned.delete(node))
            return;
        releaseRole.delete(node);
        if (node.getAttribute("role") === "group")
            node.setAttribute("role", "banner");
    };
    const selector = '[role="banner"],[role="group"]';
    const sync = (active) => {
        bars = active;
        const next = new Set();
        for (const bar of bars) {
            next.add(bar);
            for (const node of bar.querySelectorAll(selector))
                next.add(node);
            for (const node of bar.shadowRoot?.querySelectorAll(selector) ?? [])
                next.add(node);
            const registry = bar.ownerDocument.defaultView?.customElements;
            if (registry && bar.localName.includes("-") && !registry.get(bar.localName) && !pending.has(bar)) {
                pending.add(bar);
                void registry.whenDefined(bar.localName).then(() => {
                    pending.delete(bar);
                    if (bars.has(bar))
                        sync(bars);
                });
            }
        }
        for (const node of targets)
            if (!next.has(node))
                restore(node);
        for (const node of next) {
            if (owned.has(node))
                continue;
            releaseRole.get(node)?.();
            if (node.getAttribute("role") !== "banner")
                continue;
            owned.add(node);
            releaseRole.set(node, () => restore(node));
            node.setAttribute("role", "group");
        }
        targets = next;
    };
    return { sync, clear: () => sync(new Set()) };
}
export const paneBarSlots = (panes) => new Set(panes.flatMap((pane) => PANE_BAR_EDGES.map((edge) => `${pane}-${edge}`)));
