import { installTextSlot, removeTextSlot, setTextSlot } from "./field.js";
const suffixTextSlot = { part: "suffix", modifier: "suffix" };
export const withSuffixText = (config) => (component) => {
    const slot = installTextSlot(component, config, config.suffixText, suffixTextSlot);
    return {
        ...component,
        suffixTextElement: slot.element,
        setSuffixText(text) {
            this.suffixTextElement = setTextSlot(slot, text);
            return this;
        },
        removeSuffixText() {
            if (removeTextSlot(slot))
                this.suffixTextElement = null;
            return this;
        },
    };
};
