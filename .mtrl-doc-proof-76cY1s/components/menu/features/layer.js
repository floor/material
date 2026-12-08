import { shadowHost } from "../../../core/dom/shadow-host.js";
export const eventWithin = (config, node, event) => config.layer === "top"
    ? event.composedPath().includes(node)
    : node.contains(event.target);
export const focusWithin = (config, node, target) => {
    if (!target)
        return false;
    if (node.contains(target))
        return true;
    if (config.layer !== "top")
        return false;
    for (let host = shadowHost(node.getRootNode()); host; host = shadowHost(host.getRootNode())) {
        if (host === target)
            return true;
    }
    return false;
};
