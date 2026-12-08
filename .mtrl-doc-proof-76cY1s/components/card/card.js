import { pipe } from "../../core/compose/pipe.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withEvents } from "../../core/compose/features/events.js";
import { withVariant } from "../../core/compose/features/variant.js";
import { withRipple } from "../../core/compose/features/ripple.js";
import { withLifecycle } from "../../core/compose/features/lifecycle.js";
import { getCleanup } from "../../core/compose/cleanup.js";
import { compat } from "../../compat/hooks.js";
import { PREFIX } from "../../core/config.js";
import { withAPI } from "./api.js";
import { NESTED_ACTION_SELECTOR } from "./content.js";
import { createBaseConfig, getElementConfig, getApiConfig, withInteractiveBehavior, processInlineConfig, applyInlineConfiguration } from "./config.js";
const withOwnPress = (config) => (component) => {
    const rippled = withRipple({ ...config, ripple: true })(component);
    const { element, ripple } = rippled;
    const refuse = (event) => {
        const disabled = element.getAttribute('aria-disabled') === 'true' ||
            element.classList.contains(`${component.getClass('card')}--state-disabled`);
        const childAction = config.promoteChildActions &&
            (event.target.closest?.(NESTED_ACTION_SELECTOR) || element) !== element;
        if (disabled || childAction) {
            element.querySelector(`:scope > .${PREFIX}-ripple`)?.lastElementChild?.remove();
        }
    };
    element.addEventListener('pointerdown', refuse);
    const cleanup = getCleanup(component);
    cleanup.add(() => element.removeEventListener('pointerdown', refuse));
    if (config.ripple === undefined && compat)
        cleanup.add(compat.cardRipple(element, ripple, refuse));
    return rippled;
};
const createCard = (config = {}) => {
    const processedConfig = processInlineConfig(config);
    const baseConfig = createBaseConfig(processedConfig);
    try {
        const card = pipe(createBase, withEvents(), withElement(getElementConfig(baseConfig)), withVariant(baseConfig), baseConfig.clickable && baseConfig.ripple !== false
            ? withOwnPress(baseConfig)
            : (c) => c, withLifecycle(), withInteractiveBehavior, comp => withAPI({ ...getApiConfig(comp), config: baseConfig })(comp))(baseConfig);
        applyInlineConfiguration(card, processedConfig);
        return card;
    }
    catch (error) {
        console.error('Card creation error:', error instanceof Error ? error.message : String(error));
        throw new Error(`Failed to create card: ${error instanceof Error ? error.message : String(error)}`);
    }
};
export default createCard;
