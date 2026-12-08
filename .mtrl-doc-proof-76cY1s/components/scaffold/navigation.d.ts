import type { DestinationConfig } from "../../core/navigation/destinations.js";
import type { NavigationBarSelectEvent } from "../navigation-bar/types.js";
import type { NavigationRailSelectEvent } from "../navigation-rail/types.js";
import type { ScaffoldComponent, ScaffoldSize } from "./types.js";
/** The active navigation presentation selected by the breakpoint rules. */
export type ScaffoldNavigationMode = "bar" | "rail-collapsed" | "rail-expanded";
/** Breakpoint at which the navigation rail expands automatically. */
export type ScaffoldNavigationExpandAt = "large" | "extra-large" | "never";
export interface AdaptiveNavigationEvents {
    select: NavigationBarSelectEvent | NavigationRailSelectEvent;
    modechange: {
        mode: ScaffoldNavigationMode;
        size: ScaffoldSize;
    };
}
export interface AdaptiveNavigationConfig {
    /** Shared destinations rendered in whichever navigation component is active. */
    items: DestinationConfig[];
    /** Initially selected destination id. */
    active?: string | null;
    /** Accessible name for the navigation landmark. */
    ariaLabel?: string;
    /** Expanded rail width in CSS pixels (220-360). */
    expandedWidth?: number;
    /** Optional header element (such as a FAB) shown in the navigation rail. */
    header?: HTMLElement;
    /** Show the rail's expand/collapse toggle button. */
    showToggle?: boolean;
    /** Enable item ripple. */
    ripple?: boolean;
    /** Breakpoint at which the rail expands automatically. */
    expandAt?: ScaffoldNavigationExpandAt;
    /** Called when the user selects a destination. */
    onSelect?: (event: AdaptiveNavigationEvents["select"]) => void;
    /** Called when the active navigation mode changes. */
    onModeChange?: (event: AdaptiveNavigationEvents["modechange"]) => void;
}
export interface AdaptiveNavigationComponent {
    /** The currently mounted navigation presentation. */
    getMode: () => ScaffoldNavigationMode;
    /** The active destination id. */
    getActive: () => string | null;
    /** Marks a destination active silently (no `select` event). */
    setActive: (id: string | null) => AdaptiveNavigationComponent;
    /** Returns the current destinations. */
    getItems: () => DestinationConfig[];
    /** Replaces the destinations in the active navigation component. */
    setItems: (items: DestinationConfig[]) => AdaptiveNavigationComponent;
    /** Updates a destination's badge, preserved across future swaps. */
    setBadge: (id: string, badge: DestinationConfig["badge"], label?: string) => AdaptiveNavigationComponent;
    on: <K extends keyof AdaptiveNavigationEvents>(event: K, handler: (payload: AdaptiveNavigationEvents[K]) => void) => AdaptiveNavigationComponent;
    off: <K extends keyof AdaptiveNavigationEvents>(event: K, handler: (payload: AdaptiveNavigationEvents[K]) => void) => AdaptiveNavigationComponent;
    destroy: () => void;
}
/** Pure breakpoint-to-navigation-mode resolver following M3 guidelines (2026-12-06). */
export declare const resolveNavigationMode: (size: ScaffoldSize, mediumTwoPane: boolean, expandAt?: ScaffoldNavigationExpandAt) => ScaffoldNavigationMode;
/** Mounts one set of navigation destinations into a scaffold, swapping between a bottom navigation bar and a leading navigation rail (collapsed or expanded) as the scaffold crosses breakpoints. */
export declare function createAdaptiveNavigation(scaffold: ScaffoldComponent, config: AdaptiveNavigationConfig): AdaptiveNavigationComponent;
export default createAdaptiveNavigation;
