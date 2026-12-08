// src/components/bottom-app-bar/bottom-app-bar.ts
/**
 * @module components/bottom-app-bar
 * @description Bottom app bar implementation
 */

import { processClassNames, type BaseComponentConfig } from "../../core/config/component";
import { createBase, withElement } from "../../core/compose/component";
import { withEvents } from "../../core/compose/features/events";
import { withLifecycle } from "../../core/compose/features/lifecycle";

import { createConfig } from "./config";
import { BottomAppBarComponent, BottomAppBarConfig } from "./types";

/**
 * Creates a bottom app bar component
 *
 * @deprecated Material Design 3 Expressive replaces the bottom app bar with
 * the docked toolbar. Use createToolbar with
 * { variant: 'docked', placement: 'bottom' } from material/components/toolbar
 * instead. A centred FAB, adding a FAB after creation, a custom
 * transitionDuration and a custom tag are not yet available on the docked
 * toolbar. Removal is parked until Material Design v4.
 *
 * @param {BottomAppBarConfig} config - Configuration options
 * @returns {BottomAppBarComponent} Bottom app bar component instance
 *
 * @example
 * // Before
 * const bar = createBottomAppBar({ autoHide: true });
 * bar.addAction(searchButton).addAction(archiveButton).addFab(fab);
 *
 * // After
 * const toolbar = createToolbar({
 *   variant: 'docked',
 *   placement: 'bottom',
 *   scrollBehavior: 'exit',
 *   scrollThreshold: 10,
 *   ariaLabel: 'Bottom app bar',
 *   items: [searchButton, archiveButton],
 *   fab,
 *   fabPosition: 'end',
 * });
 */
export const createBottomAppBar = (
  config: BottomAppBarConfig = {}
): BottomAppBarComponent => {
  // Process configuration with defaults
  const componentConfig = createConfig(config);

  // Create base component
  const component = createBase(componentConfig);

  // Create actions container
  const actionsContainer = document.createElement("div");
  actionsContainer.className = `${component.getClass(
    "bottom-app-bar"
  )}__actions`;

  // FAB container for proper positioning
  const fabContainer = document.createElement("div");
  fabContainer.className = `${component.getClass(
    "bottom-app-bar"
  )}__fab-container`;

  // Apply Element enhancer
  const enhancedComponent = withElement({
    tag: componentConfig.tag,
    componentName: "bottom-app-bar",
    className: [
      componentConfig.hasFab
        ? `${component.getClass("bottom-app-bar")}--with-fab`
        : "",
      componentConfig.fabPosition === "center"
        ? `${component.getClass("bottom-app-bar")}--fab-center`
        : "",
      processClassNames((componentConfig as BaseComponentConfig).className || ""),
    ].filter((name): name is string => Boolean(name)),
    attributes: {
      role: "toolbar",
      "aria-label": "Bottom app bar",
    },
    interactive: true,
  })(component);

  // Apply events enhancer for component events
  const withEventsComponent = withEvents()(enhancedComponent);

  // Apply lifecycle enhancer for cleanup
  const withLifecycleComponent = withLifecycle()(withEventsComponent);

  // Append actions and FAB containers to the main element
  withLifecycleComponent.element.appendChild(actionsContainer);
  withLifecycleComponent.element.appendChild(fabContainer);

  // Flag to track visibility
  let isVisible = true;

  // Previous scroll position for determining scroll direction. It is read on
  // the frame after creation, or by the first scroll if that arrives first.
  // Reading window.scrollY here flushed layout once per connected upgrade,
  // including when autoHide is off and the value was never used.
  let prevScrollY = 0;
  let haveScroll = false;

  // Handle scrolling behavior if autoHide is enabled
  if (componentConfig.autoHide) {
    const remember = (): void => {
      prevScrollY = window.scrollY;
      haveScroll = true;
    };
    const handleScroll = () => {
      if (!haveScroll) {
        remember();
        return;
      }
      const currentScrollY = window.scrollY;

      // Determine scroll direction
      if (currentScrollY > prevScrollY + 10) {
        // Scrolling down - hide the bottom bar
        if (isVisible) {
          bottomBar.hide();
        }
      } else if (currentScrollY < prevScrollY - 10) {
        // Scrolling up - show the bottom bar
        if (!isVisible) {
          bottomBar.show();
        }
      }

      prevScrollY = currentScrollY;
    };

    // Add scroll event listener. The first reading waits for a frame so the
    // connected upgrade does not flush layout.
    window.addEventListener("scroll", handleScroll, { passive: true });
    const frame = window.requestAnimationFrame(() => {
      if (!haveScroll) remember();
    });

    // Clean up event listener on destroy
    const originalDestroy = withLifecycleComponent.lifecycle.destroy;
    withLifecycleComponent.lifecycle.destroy = () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", handleScroll);
      originalDestroy();
    };
  }

  const bottomBar: BottomAppBarComponent = {
    ...withLifecycleComponent,

    // Spreading a component copies `addClass` but not the `this` it returns:
    // the copy still reports the pipeline object it was built on, not this bar.
    // Re-declaring it here is what puts the bar back on the end of a chain.
    addClass(...classes: string[]) {
      withLifecycleComponent.addClass(...classes);
      return this;
    },

    // destroy() goes through the lifecycle. The one spread in above comes from
    // withElement and only removes the element, so the scroll listener this bar
    // registers -- removed in lifecycle.destroy -- stayed on window and kept
    // calling back after the bar was gone.
    destroy() {
      withLifecycleComponent.lifecycle.destroy();
    },

    addAction(button: HTMLElement) {
      actionsContainer.appendChild(button);
      return this;
    },

    addFab(fab: HTMLElement) {
      // Clear existing FAB if any
      fabContainer.replaceChildren();

      // Add the new FAB
      fabContainer.appendChild(fab);

      // Update component class to indicate it has a FAB
      this.element.classList.add(
        `${component.getClass("bottom-app-bar")}--with-fab`
      );

      return this;
    },

    // onVisibilityChange is documented as firing when visibility changes. It
    // used to be called only from the auto-hide scroll handler, so show() and
    // hide() changed visibility silently. It is called here, once, and only when
    // the state actually changes.
    show() {
      this.element.classList.remove(
        `${component.getClass("bottom-app-bar")}--hidden`
      );
      // Back on screen, the bar and its actions return to the focus order.
      // Same as the toolbar: a hidden bar is inert.
      this.element.removeAttribute("inert");
      const changed = !isVisible;
      isVisible = true;
      if (changed) componentConfig.onVisibilityChange?.(true);
      return this;
    },

    hide() {
      this.element.classList.add(
        `${component.getClass("bottom-app-bar")}--hidden`
      );
      // Off screen, the bar and its actions leave the focus order and the
      // accessibility tree. A bar that holds focus gives it up because it
      // is inert, the same way a hidden toolbar does.
      this.element.setAttribute("inert", "");
      const changed = isVisible;
      isVisible = false;
      if (changed) componentConfig.onVisibilityChange?.(false);
      return this;
    },

    isVisible() {
      return isVisible;
    },

    getActionsContainer() {
      return actionsContainer;
    },
  };

  // Set the appropriate styles for transitions if needed
  if (componentConfig.autoHide && componentConfig.transitionDuration) {
    bottomBar.element.style.transition = `transform ${componentConfig.transitionDuration}ms ease-in-out`;
  }

  return bottomBar;
};
