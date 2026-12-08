import { installTextSlot, removeTextSlot, setTextSlot } from "./field.js";
const leadingIconSlot = {
    part: "leading-icon",
    modifier: "leading-icon",
    inputModifier: "leading-icon",
    hidden: true,
    html: true,
};
export const withLeadingIcon = (config) => (component) => {
    const slot = installTextSlot(component, config, config.leadingIcon, leadingIconSlot);
    return {
        ...component,
        leadingIcon: slot.element,
        setLeadingIcon(html) {
            this.leadingIcon = setTextSlot(slot, html);
            return this;
        },
        removeLeadingIcon() {
            if (removeTextSlot(slot))
                this.leadingIcon = null;
            return this;
        },
    };
};
