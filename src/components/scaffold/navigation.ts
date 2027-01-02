// src/components/scaffold/navigation.ts
//
// Optional breakpoint-driven navigation swap helper for `createScaffold`.
// Separate subpath (`material/components/scaffold/navigation`) so apps that
// do not opt in pay zero bytes for navigation-bar or navigation-rail.
//
// Rules (Material 3 breakpoints, read 2026-12-06):
//   - https://m3.material.io/foundations/layout/breakpoints/overview:
//     "a bottom navigation bar in a compact layout can be swapped with a
//     navigation rail in a medium layout." "a navigation rail can swap from
//     collapsed to expanded at larger breakpoints."
//   - https://m3.material.io/foundations/layout/breakpoints/medium:
//     "Single-pane layouts: Navigation rail. Two-pane layouts: Navigation bar."
//
// Jetpack Compose Material 3 Adaptive Navigation Suite at pin 08ec699d
// (NavigationSuiteScaffold.kt, lines 1168-1181) maps Compact ->
// ShortNavigationBarCompact and Medium/Expanded/Large/Extra-large ->
// WideNavigationRailCollapsed, leaving Medium two-pane bar selection and
// Large/Extra-large rail expansion to caller overrides. Because our scaffold
// knows both size class and layout, we follow M3 on Medium two-pane (bar) and
// Large/Extra-large (expanded rail, overridable via `expandAt`).
//
// Anti-oscillation: Medium's two-pane check uses the scaffold's layout /
// configured `twoPaneMinWidth`, never live `__panes` width, so toggling the
// 80px rail cannot flip the pane count and oscillate between bar and rail.
import { createEmitter } from "../../core/state/emitter";
import { activeElementOf } from "../../core/dom/focus";
import type { DestinationConfig } from "../../core/navigation/destinations";
import createNavigationBar from "../navigation-bar";
import type { NavigationBarComponent, NavigationBarSelectEvent } from "../navigation-bar/types";
import createNavigationRail from "../navigation-rail";
import type { NavigationRailComponent, NavigationRailSelectEvent } from "../navigation-rail/types";
import { geometryOf } from "../../core/layout/scaffold/controller";
import { frameLayoutWidth } from "../../core/layout/scaffold/pane-widths";
import { onBreakpointProfileChange } from "../../core/layout/scaffold/profile-events";
import type { ScaffoldComponent, ScaffoldSize } from "../../core/layout/scaffold/types";

/** The active navigation presentation selected by the breakpoint rules. */
export type ScaffoldNavigationMode = "bar" | "rail-collapsed" | "rail-expanded";

/** Breakpoint at which the navigation rail expands automatically. */
export type ScaffoldNavigationExpandAt = "large" | "extra-large" | "never";

export interface AdaptiveNavigationEvents {
  select: NavigationBarSelectEvent | NavigationRailSelectEvent;
  modechange: { mode: ScaffoldNavigationMode; size: ScaffoldSize };
}

export interface AdaptiveNavigationConfig {
  /** Shared destinations rendered in whichever navigation component is active. */
  items: DestinationConfig[];
  /** Initially selected destination id. */
  active?: string | null;
  /** Accessible name for the navigation landmark. */
  ariaLabel?: string;
  /** Expanded rail width in CSS pixels (220-360). Default 280. */
  expandedWidth?: number;
  /** Optional header element (such as a FAB) shown in the navigation rail. */
  header?: HTMLElement;
  /** Show the rail's expand/collapse toggle button. Default true. */
  showToggle?: boolean;
  /** Enable item ripple. Default true. */
  ripple?: boolean;
  /** Breakpoint at which the rail expands automatically. @default "large" */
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

/**
 * Whether two panes fit in Medium (600–839 px) without the leading rail,
 * comparing the scaffold frame width against the static fit threshold.
 */
const isMediumTwoPane = (root: HTMLElement): boolean => {
  const geometry = geometryOf(root);
  const threshold = geometry?.navigationCutoff ?? Infinity;
  const profile = geometry?.breakpoints;
  if (!profile) return false;
  if (threshold >= profile.expanded) return false;
  if (threshold <= profile.medium) return true;
  return frameLayoutWidth(root) >= threshold;
};

/** Pure breakpoint-to-navigation-mode resolver following M3 guidelines (2026-12-06). */
export const resolveNavigationMode = (
  size: ScaffoldSize,
  mediumTwoPane: boolean,
  expandAt: ScaffoldNavigationExpandAt = "large",
): ScaffoldNavigationMode => {
  if (size === "compact") return "bar";
  if (size === "medium") return mediumTwoPane ? "bar" : "rail-collapsed";
  if (size === "expanded") return "rail-collapsed";
  if (size === "large") return expandAt === "large" ? "rail-expanded" : "rail-collapsed";
  return expandAt === "never" ? "rail-collapsed" : "rail-expanded";
};

const destinationButtons = (container: HTMLElement): HTMLElement[] => {
  const items = Array.from(container.querySelectorAll<HTMLElement>('[class*="__item"]'));
  return items.length ? items : Array.from(container.querySelectorAll<HTMLElement>("button, a"));
};

const focusedDestinationId = (container: HTMLElement, items: readonly DestinationConfig[]): string | null => {
  const active = activeElementOf(container);
  if (!(active instanceof HTMLElement) || !container.contains(active)) return null;
  const dataId = active.getAttribute("data-id") ?? active.closest<HTMLElement>("[data-id]")?.getAttribute("data-id");
  if (dataId) return dataId;
  const buttons = destinationButtons(container);
  const idx = buttons.indexOf(active);
  return idx >= 0 ? (items[idx]?.id ?? null) : null;
};

const focusDestination = (container: HTMLElement, id: string, items: readonly DestinationConfig[]): void => {
  const byAttr = container.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
  const target = byAttr
    ?? container.querySelector<HTMLElement>('[aria-current="page"]')
    ?? destinationButtons(container)[items.findIndex((item) => item.id === id)];
  target?.focus({ preventScroll: true });
};

/**
 * Mounts one set of navigation destinations into a scaffold, swapping between
 * a bottom navigation bar and a leading navigation rail (collapsed or expanded)
 * as the scaffold crosses breakpoints. Preserves selection, badges, and focus.
 */
export function createAdaptiveNavigation<Name extends string>(
  scaffold: ScaffoldComponent<Name>,
  config: AdaptiveNavigationConfig,
): AdaptiveNavigationComponent {
  const emitter = createEmitter();
  const expandAt: ScaffoldNavigationExpandAt = config.expandAt ?? "large";
  let items: DestinationConfig[] = config.items.map((item) => ({ ...item }));
  let activeId: string | null = config.active ?? items.find((item) => item.active)?.id ?? null;
  let currentMode: ScaffoldNavigationMode | null = null;
  let bar: NavigationBarComponent | null = null;
  let rail: NavigationRailComponent | null = null;
  let lastFocused: { mode: ScaffoldNavigationMode; id: string } | null = null;
  let destroyed = false;

  const activeNavEl = (): HTMLElement | null => (currentMode === "bar" ? bar?.element ?? null : rail?.element ?? null);
  const onFocusIn = (event: FocusEvent): void => {
    const navEl = activeNavEl();
    if (!navEl || !currentMode) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (!target || !navEl.contains(target)) {
      lastFocused = null;
      return;
    }
    const id = focusedDestinationId(navEl, items) ?? activeId;
    if (id) lastFocused = { mode: currentMode, id };
  };
  const onFocusOut = (event: FocusEvent): void => {
    if (event.relatedTarget instanceof Node) {
      const navEl = activeNavEl();
      if (!navEl || !navEl.contains(event.relatedTarget)) lastFocused = null;
    }
  };
  const onPointerDown = (event: PointerEvent): void => {
    const navEl = activeNavEl();
    if (!navEl || !(event.target instanceof Node) || !navEl.contains(event.target)) lastFocused = null;
  };
  scaffold.element.addEventListener("focusin", onFocusIn);
  scaffold.element.addEventListener("focusout", onFocusOut);
  scaffold.element.ownerDocument.addEventListener("pointerdown", onPointerDown, true);
  const stopProfile = onBreakpointProfileChange(scaffold.element, () => sync(scaffold.getSize(), true));

  if (config.onSelect) emitter.on("select", config.onSelect as never);
  if (config.onModeChange) emitter.on("modechange", config.onModeChange as never);

  const itemsWithActive = (): DestinationConfig[] =>
    items.map((item) => ({ ...item, active: activeId !== null && item.id === activeId }));

  const handleSelect = (event: AdaptiveNavigationEvents["select"]): void => {
    activeId = event.id;
    emitter.emit("select", event);
  };

  const mountBar = (): NavigationBarComponent => {
    const created = createNavigationBar({
      items: itemsWithActive(),
      ariaLabel: config.ariaLabel,
      ripple: config.ripple,
      onSelect: handleSelect,
    });
    if (activeId !== null) created.setActive(activeId);
    scaffold.setRegion("bottom", created.element);
    return created;
  };

  const mountRail = (expanded: boolean): NavigationRailComponent => {
    const created = createNavigationRail({
      items: itemsWithActive(),
      ariaLabel: config.ariaLabel,
      expanded,
      expandedWidth: config.expandedWidth,
      header: config.header,
      showToggle: config.showToggle,
      ripple: config.ripple,
      onSelect: handleSelect,
    });
    if (activeId !== null) created.setActive(activeId);
    scaffold.setRegion("leading", created.element);
    return created;
  };

  const sync = (size: ScaffoldSize, report = true): void => {
    if (destroyed) return;
    const next = resolveNavigationMode(size, isMediumTwoPane(scaffold.element), expandAt);
    if (next === currentMode) return;

    const prevMode = currentMode;
    const prevContainer = prevMode === "bar" ? bar?.element : rail?.element;
    const doc = scaffold.element.ownerDocument;
    const docActive = doc.activeElement;
    const dropped = docActive === null || docActive === doc.body || docActive === doc.documentElement;
    const focusId = (prevContainer ? focusedDestinationId(prevContainer, items) : null)
      ?? (prevMode !== null && lastFocused?.mode === prevMode && dropped ? lastFocused.id : null);

    if (next === "bar") {
      if (rail) {
        scaffold.setRegion("leading", null);
        rail.destroy();
        rail = null;
      }
      if (!bar) bar = mountBar();
    } else {
      const wantExpanded = next === "rail-expanded";
      if (bar) {
        scaffold.setRegion("bottom", null);
        bar.destroy();
        bar = null;
      }
      if (rail) {
        if (wantExpanded && !rail.isExpanded()) rail.expand();
        else if (!wantExpanded && rail.isExpanded()) rail.collapse();
      } else {
        rail = mountRail(wantExpanded);
      }
    }

    currentMode = next;
    const nextContainer = next === "bar" ? bar?.element : rail?.element;
    if (focusId && nextContainer && prevMode !== null && ((prevMode === "bar") !== (next === "bar"))) {
      focusDestination(nextContainer, focusId, items);
      lastFocused = { mode: next, id: focusId };
    } else if (lastFocused && prevMode !== null && lastFocused.mode === prevMode) {
      lastFocused = { mode: next, id: lastFocused.id };
    }
    if (report && prevMode !== null) {
      emitter.emit("modechange", { mode: next, size });
    }
  };

  const onSizeChange = ({ size }: { size: ScaffoldSize }): void => sync(size, true);
  scaffold.on("sizechange", onSizeChange);
  const FrameResizeObserver = scaffold.element.ownerDocument.defaultView?.ResizeObserver ?? globalThis.ResizeObserver;
  let frameObserver: ResizeObserver | null = null;
  if (typeof FrameResizeObserver === "function") {
    frameObserver = new FrameResizeObserver(() => sync(scaffold.getSize(), true));
    frameObserver.observe(scaffold.element);
  }
  sync(scaffold.getSize(), false);

  const api: AdaptiveNavigationComponent = {
    getMode: () => currentMode ?? resolveNavigationMode(scaffold.getSize(), isMediumTwoPane(scaffold.element), expandAt),
    getActive: () => activeId,
    setActive(id) {
      activeId = id;
      bar?.setActive(id);
      rail?.setActive(id);
      return api;
    },
    getItems: () => items.map((item) => ({ ...item })),
    setItems(nextItems) {
      items = nextItems.map((item) => ({ ...item }));
      const next = itemsWithActive();
      bar?.setItems(next);
      rail?.setItems(next);
      return api;
    },
    setBadge(id, badge, label) {
      items = items.map((item) => (item.id === id ? { ...item, badge, ...(label !== undefined ? { badgeLabel: label } : {}) } : item));
      bar?.setBadge(id, badge, label);
      rail?.setBadge(id, badge, label);
      return api;
    },
    on(event, handler) {
      if (!destroyed) emitter.on(event, handler as never);
      return api;
    },
    off(event, handler) {
      emitter.off(event, handler as never);
      return api;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      scaffold.off("sizechange", onSizeChange);
      frameObserver?.disconnect();
      frameObserver = null;
      scaffold.element.removeEventListener("focusin", onFocusIn);
      scaffold.element.removeEventListener("focusout", onFocusOut);
      scaffold.element.ownerDocument.removeEventListener("pointerdown", onPointerDown, true);
      stopProfile();
      lastFocused = null;
      if (bar) {
        scaffold.setRegion("bottom", null);
        bar.destroy();
        bar = null;
      }
      if (rail) {
        scaffold.setRegion("leading", null);
        rail.destroy();
        rail = null;
      }
      emitter.clear();
    },
  };

  return api;
}

export default createAdaptiveNavigation;
