import type { FabMenuConfig, FabMenuComponent } from "./types.js";
/**
 * Creates a FAB menu: M3 Expressive's FAB that opens a list of related actions.
 * @param config
 */
declare const createFabMenu: (config: FabMenuConfig) => FabMenuComponent;
/** Internal composition shared by the factory, the element and server rendering. */
export declare const composeFabMenu: (config: FabMenuConfig, startup?: {
    open: boolean;
    createMenu?: typeof import("../menu/index.js").default;
}) => FabMenuComponent;
export default createFabMenu;
export { createFabMenu };
