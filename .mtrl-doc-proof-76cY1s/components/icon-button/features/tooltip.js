import { getCleanup } from "../../../core/compose/cleanup.js";
export const bindTooltip = (component) => {
    const button = component.element;
    const resources = getCleanup(component);
    let tooltip;
    let loading = false;
    let hovered = false;
    let focused = false;
    let cancelPending;
    const label = () => button.getAttribute("aria-label")?.trim() ?? "";
    const stop = () => { hovered = focused = false; };
    const show = () => {
        if (tooltip || loading || resources.destroyed || !button.isConnected || button.disabled || !label())
            return;
        loading = true;
        const owner = button.ownerDocument;
        const escape = (event) => {
            if (event.key === "Escape")
                stop();
        };
        cancelPending = () => owner.removeEventListener("keydown", escape, true);
        owner.addEventListener("keydown", escape, true);
        void import("../../tooltip/tooltip.js").then(({ createLabelTooltip }) => {
            const text = label();
            if (resources.destroyed || !button.isConnected || button.disabled || !text || (!hovered && !focused))
                return;
            tooltip = createLabelTooltip(button, text);
            tooltip.show();
        }).catch(() => {
        }).finally(() => {
            loading = false;
            cancelPending?.();
            cancelPending = undefined;
        });
    };
    const enter = () => { hovered = true; show(); };
    const leave = () => { hovered = false; };
    const focus = () => { focused = true; show(); };
    const blur = () => { focused = false; };
    const listeners = { mouseenter: enter, mouseleave: leave, focus, blur, pointerdown: stop, click: stop };
    for (const [type, listener] of Object.entries(listeners))
        button.addEventListener(type, listener);
    resources.add(() => {
        for (const [type, listener] of Object.entries(listeners))
            button.removeEventListener(type, listener);
        cancelPending?.();
        tooltip?.destroy();
        tooltip = undefined;
    });
    return (value) => {
        const text = value.trim();
        if (text) {
            if (tooltip)
                tooltip.setText(text);
            else if (hovered || focused)
                show();
        }
        else {
            tooltip?.destroy();
            tooltip = undefined;
        }
    };
};
