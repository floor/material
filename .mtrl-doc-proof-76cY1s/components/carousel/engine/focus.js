import { tabStops } from "../../../core/dom/focus.js";
import { shadowHost } from "../../../core/dom/shadow-host.js";
export const tabNeighbor = (container, direction) => {
    let root = container.getRootNode();
    for (let host = shadowHost(root); host; host = shadowHost(root))
        root = host.getRootNode();
    const page = root.nodeType === 9 ? root : null;
    const tree = page ? page.body ?? page.documentElement : null;
    if (!tree)
        return null;
    const stops = tabStops(tree).filter(usable);
    const within = (node) => {
        let current = node;
        while (current) {
            if (current === container)
                return true;
            current = current.parentNode ?? shadowHost(current);
        }
        return false;
    };
    const own = stops.flatMap((stop, index) => within(stop) ? [index] : []);
    if (!own.length)
        return null;
    return direction === -1
        ? stops[own[0] - 1] ?? null
        : stops[own[own.length - 1] + 1] ?? null;
};
const usable = (stop) => {
    const view = stop.ownerDocument.defaultView;
    if (view?.getComputedStyle(stop).visibility !== "visible")
        return false;
    return stop.offsetWidth > 0 || stop.getClientRects().length > 0;
};
