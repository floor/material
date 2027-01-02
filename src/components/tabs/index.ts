// src/components/tabs/index.ts
import createTabs from "./tabs";
import { setupResponsiveBehavior } from "./responsive-legacy";
import { tabIdFor, tabPanelIdFor } from "./utils";

// Export constants
export {
  TAB_VARIANTS,
  TAB_STATES,
  TAB_INDICATOR_WIDTH_STRATEGIES,
  TAB_EVENTS,
  TABS_EVENTS,
  TABS_DEFAULTS,
  TABS_CLASSES,
  TAB_CLASSES,
} from "./constants";

export type {
  // Types
  TabsConfig,
  TabsVariant,
  TabsComponent,
  TabComponent,
  TabConfig,
  TabChangeEventData,
  TabEvents,
  TabsEvents,
  // Public and kept: TabsConfig.indicator takes it
  IndicatorConfig,
} from "./types";

// Public and documented (md3.io tabs), deprecated in favour of the
// `responsive` option on createTabs. The old name keeps working throughout 3.x.
export { setupResponsiveBehavior };
// Public: a page that writes its own panels names them with the derived ids
export { tabIdFor, tabPanelIdFor };
export type { ResponsiveConfig } from "./responsive-legacy";
// Public: TabsComponent.getIndicator returns it
export type { TabIndicator } from "./indicator";

// Default export
export default createTabs;
export { createTabs };

// A single tab, for a tablist built by hand or `addTab` with an instance
export { createTab } from "./tab";
