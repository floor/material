import { shadowHost } from "./shadow-host.js";
export const effectiveZoom = (element) => {
    const native = element.currentCSSZoom;
    if (typeof native === "number" && native > 0)
        return native;
    let zoom = 1;
    for (let node = element; node;) {
        const view = node.ownerDocument.defaultView;
        const value = parseFloat(view?.getComputedStyle(node).zoom ?? "1");
        if (Number.isFinite(value) && value > 0)
            zoom *= value;
        node = node.assignedSlot ?? node.parentElement ?? shadowHost(node.getRootNode());
    }
    return zoom;
};
