import { MENU } from "../../menu/inner.js";
import { createPendingMenuKeys } from "../../../core/dom/pending-keys.js";
import { SPLIT_BUTTON_DEFAULTS } from "../constants.js";
import { createOnDemandMenu } from "../../menu/on-demand.js";
export const makeMenu = (config, trailing, items) => {
    const pending = createPendingMenuKeys(trailing, (event) => { menu.close(event, false); });
    const menu = createOnDemandMenu({
        opener: trailing,
        position: "bottom-end",
        offset: SPLIT_BUTTON_DEFAULTS.MENU_OFFSET,
        manualOpen: true,
        takePendingKeys: pending.take,
        ...(config.layer ? { layer: config.layer } : {}),
        prefix: config.prefix,
    }, items);
    menu.on("open", pending.start);
    menu.on("close", pending.take);
    const { destroy } = menu;
    menu.destroy = () => {
        pending.take();
        destroy();
    };
    return menu;
};
export const withMenu = (config) => (component) => {
    if (!config.items || config.items.length === 0)
        return component;
    return {
        ...component,
        [MENU]: makeMenu(config, component.trailingElement, config.items),
    };
};
