import { createComponentConfig } from '../../core/config/component';
import { getIcon } from '../../core/icons/registry';
import { NAVIGATION_RAIL_DEFAULTS as defaults, NAVIGATION_RAIL_ICONS as icons } from './constants';
import type { NavigationRailConfig } from './types';
export const createBaseConfig = (config: NavigationRailConfig): NavigationRailConfig => {
    const result = createComponentConfig({
        expanded: defaults.EXPANDED, collapsedWidth: defaults.COLLAPSED_WIDTH,
        expandedWidth: defaults.EXPANDED_WIDTH, indicatorWidth: 'content-width',
        showToggle: defaults.SHOW_TOGGLE, ripple: true, items: [],
        expandLabel: 'Expand navigation', collapseLabel: 'Collapse navigation',
        expandIcon: getIcon('menu', icons.EXPAND), collapseIcon: getIcon('menu-open', icons.COLLAPSE),
    } as NavigationRailConfig, config, 'navigation-rail') as NavigationRailConfig;
    const collapsed = result.collapsedWidth;
    result.collapsedWidth = Number.isFinite(collapsed)
        ? Math.min(defaults.COLLAPSED_WIDTH, Math.max(defaults.MIN_COLLAPSED_WIDTH, collapsed!))
        : defaults.COLLAPSED_WIDTH;
    result.indicatorWidth = result.indicatorWidth === 'full-width' ? 'full-width' : 'content-width';
    const width = result.expandedWidth;
    result.expandedWidth = Number.isFinite(width)
        ? Math.min(defaults.MAX_EXPANDED_WIDTH, Math.max(defaults.MIN_EXPANDED_WIDTH, width!))
        : defaults.EXPANDED_WIDTH;
    return result;
};
