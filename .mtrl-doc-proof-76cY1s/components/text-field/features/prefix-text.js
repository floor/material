import { installTextSlot, removeTextSlot, setTextSlot } from "./field.js";
const prefixTextSlot = { part: "prefix", modifier: "prefix" };
export const withPrefixText = (config) => (component) => {
    const slot = installTextSlot(component, config, config.prefixText, prefixTextSlot);
    return {
        ...component,
        prefixTextElement: slot.element,
        setPrefixText(text) {
            this.prefixTextElement = setTextSlot(slot, text);
            return this;
        },
        removePrefixText() {
            if (removeTextSlot(slot))
                this.prefixTextElement = null;
            return this;
        },
    };
};
