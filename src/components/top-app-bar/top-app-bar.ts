// src/components/top-app-bar/top-app-bar.ts
/**
 * @module components/top-app-bar
 * @description Top app bar implementation
 */

import { processClassNames, type BaseComponentConfig } from "../../core/config/component";
import {
  createBase,
  withElement,
  withEvents,
  withLifecycle,
} from "../../core/compose";

import { createConfig } from "./config";
import type { TopAppBarComponent, TopAppBarConfig, TopAppBarType } from "./types";
import { TOP_APP_BAR_DEFAULTS } from "./constants";

// The one TopAppBarComponent declaration is the public one in types.ts; this
// module re-exports it for the element, which imports it from here.
export type { TopAppBarComponent };

/**
 * Creates a top app bar component
 *
 * @deprecated use {@link createAppBar}. Material Design 3 names the
 * component the app bar; this name stays for 3.x.
 *
 * @param {TopAppBarConfig} config - Configuration options
 * @returns {TopAppBarComponent} Top app bar component instance
 */
export const createTopAppBar = (config: TopAppBarConfig = {}): TopAppBarComponent => {
  // Process configuration with defaults
  const componentConfig = createConfig(config);

  // Create base component
  const component = createBase(componentConfig);

  // Create containers for the top app bar structure
  const createContainers = () => {
    // Leading section container
    const leadingContainer = document.createElement("div");
    leadingContainer.className = `${component.getClass("top-app-bar")}__leading`;

    // Headline element
    const headlineElement = document.createElement("h1");
    headlineElement.className = `${component.getClass("top-app-bar")}__headline`;
    if (componentConfig.title) {
      headlineElement.textContent = componentConfig.title;
    }

    // Trailing section container
    const trailingContainer = document.createElement("div");
    trailingContainer.className = `${component.getClass(
      "top-app-bar"
    )}__trailing`;

    return { leadingContainer, headlineElement, trailingContainer };
  };

  // Create the main containers
  const { leadingContainer, headlineElement, trailingContainer } =
    createContainers();

  // Determine initial classes based on type
  const getInitialClasses = () => {
    const classes = [processClassNames((componentConfig as BaseComponentConfig).className || "")];

    // Add type class if not the default 'small' type
    if (componentConfig.type !== "small") {
      classes.push(
        `${component.getClass("top-app-bar")}--${componentConfig.type}`
      );
    }

    // Add compressible class if enabled and type is medium or large
    if (
      componentConfig.compressible &&
      (componentConfig.type === "medium" || componentConfig.type === "large")
    ) {
      classes.push(`${component.getClass("top-app-bar")}--compressible`);
    }

    return classes.filter((name): name is string => Boolean(name));
  };

  // Apply Element enhancer
  const enhancedComponent = withElement({
    tag: componentConfig.tag,
    componentName: "top-app-bar",
    className: getInitialClasses(),
    attributes: {
      role: "banner",
      "aria-label": "Top app bar",
      ...(componentConfig.insetLayout ? { "data-inset-layout": componentConfig.insetLayout } : {}),
    },
    interactive: true,
  })(component);

  // Apply events enhancer for component events
  const withEventsComponent = withEvents()(enhancedComponent);

  // Apply lifecycle enhancer for cleanup
  const withLifecycleComponent = withLifecycle()(withEventsComponent);

  // Create the DOM structure based on the type
  const setupDomStructure = () => {
    if (componentConfig.type === "medium" || componentConfig.type === "large") {
      // For medium and large, create rows
      const topRow = document.createElement("div");
      topRow.className = `${component.getClass("top-app-bar")}__row`;
      topRow.appendChild(leadingContainer);
      topRow.appendChild(trailingContainer);

      const bottomRow = document.createElement("div");
      bottomRow.className = `${component.getClass("top-app-bar")}__row`;
      bottomRow.appendChild(headlineElement);

      withLifecycleComponent.element.appendChild(topRow);
      withLifecycleComponent.element.appendChild(bottomRow);
    } else {
      // For small and center-aligned
      withLifecycleComponent.element.appendChild(leadingContainer);
      withLifecycleComponent.element.appendChild(headlineElement);
      withLifecycleComponent.element.appendChild(trailingContainer);
    }
  };

  // Set up the initial DOM structure
  setupDomStructure();

  // Track scrolled state
  let isScrolled = false;

  // A scroll position becomes the scrolled state: the class, and onScroll,
  // once per change.
  const applyScroll = (position: number): void => {
    const shouldBeScrolled =
      position > (componentConfig.scrollThreshold ?? TOP_APP_BAR_DEFAULTS.SCROLL_THRESHOLD);
    if (isScrolled === shouldBeScrolled) return;
    isScrolled = shouldBeScrolled;
    withLifecycleComponent.element.classList.toggle(
      `${component.getClass("top-app-bar")}--scrolled`,
      isScrolled
    );
    componentConfig.onScroll?.(isScrolled);
  };

  // Follow scrolling if enabled: the element `scrollTarget` gives, or the
  // window when there is none.
  if (componentConfig.scrollable) {
    const target = componentConfig.scrollTarget;
    let stopFollowing: () => void;

    if (target == null) {
      const onWindowScroll = () => applyScroll(window.scrollY);
      window.addEventListener("scroll", onWindowScroll, { passive: true });
      onWindowScroll();
      stopFollowing = () => window.removeEventListener("scroll", onWindowScroll);
    } else if (typeof target === "string") {
      // A selector, resolved in the bar's document. A scroll event does not
      // bubble, so the listener is at the document in the capture phase: it
      // finds an element rendered after the bar, and one that replaces the
      // first. It does not reach into a shadow tree, whose scroll events stay
      // inside it: a target there is given as the element.
      const owner = withLifecycleComponent.element.ownerDocument;
      const onAnyScroll = (event: Event) => {
        // The source is read by what it can do, not by its class: the document
        // scrolls too and has no `matches`, and an element of another realm is
        // not an instance of this one's Element.
        const source = event.composedPath()[0] as Partial<Element> | undefined;
        if (typeof source?.matches === "function" && source.matches(target)) {
          applyScroll(source.scrollTop ?? 0);
        }
      };
      // Read first: a selector the page cannot parse throws here, when the
      // bar is created, and no listener is left behind.
      const present = owner.querySelector(target);
      owner.addEventListener("scroll", onAnyScroll, { capture: true, passive: true });
      if (present) applyScroll(present.scrollTop);
      stopFollowing = () => owner.removeEventListener("scroll", onAnyScroll, { capture: true });
    } else {
      const onTargetScroll = () => applyScroll(target.scrollTop);
      target.addEventListener("scroll", onTargetScroll, { passive: true });
      onTargetScroll();
      stopFollowing = () => target.removeEventListener("scroll", onTargetScroll);
    }

    // Stop following on destroy
    const originalDestroy = withLifecycleComponent.lifecycle.destroy;
    withLifecycleComponent.lifecycle.destroy = () => {
      stopFollowing();
      originalDestroy();
    };
  }

  // Reorganize the DOM for the given type
  const reorganizeDom = (type: TopAppBarType) => {
    // Clear existing content
    while (withLifecycleComponent.element.firstChild) {
      withLifecycleComponent.element.removeChild(
        withLifecycleComponent.element.firstChild
      );
    }

    // Update component type class
    ["small", "medium", "large", "center"].forEach((t) => {
      withLifecycleComponent.element.classList.remove(
        `${component.getClass("top-app-bar")}--${t}`
      );
    });

    if (type !== "small") {
      withLifecycleComponent.element.classList.add(
        `${component.getClass("top-app-bar")}--${type}`
      );
    }

    // Update compressible class
    withLifecycleComponent.element.classList.toggle(
      `${component.getClass("top-app-bar")}--compressible`,
      componentConfig.compressible && (type === "medium" || type === "large")
    );

    // Rebuild the DOM structure
    if (type === "medium" || type === "large") {
      // For medium and large, create rows
      const topRow = document.createElement("div");
      topRow.className = `${component.getClass("top-app-bar")}__row`;
      topRow.appendChild(leadingContainer);
      topRow.appendChild(trailingContainer);

      const bottomRow = document.createElement("div");
      bottomRow.className = `${component.getClass("top-app-bar")}__row`;
      bottomRow.appendChild(headlineElement);

      withLifecycleComponent.element.appendChild(topRow);
      withLifecycleComponent.element.appendChild(bottomRow);
    } else {
      // For small and center-aligned
      withLifecycleComponent.element.appendChild(leadingContainer);
      withLifecycleComponent.element.appendChild(headlineElement);
      withLifecycleComponent.element.appendChild(trailingContainer);
    }
  };

  // Create the top app bar interface
  const topAppBar: TopAppBarComponent = {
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

    setTitle(title: string) {
      headlineElement.textContent = title;
      return this;
    },

    getTitle() {
      return headlineElement.textContent || "";
    },

    addLeadingElement(element: HTMLElement) {
      leadingContainer.appendChild(element);
      return this;
    },

    addTrailingElement(element: HTMLElement) {
      trailingContainer.appendChild(element);
      return this;
    },

    setType(type: TopAppBarType) {
      componentConfig.type = type;
      reorganizeDom(type);
      return this;
    },

    setScrollState(scrolled: boolean) {
      isScrolled = scrolled;

      if (scrolled) {
        this.element.classList.add(
          `${component.getClass("top-app-bar")}--scrolled`
        );
      } else {
        this.element.classList.remove(
          `${component.getClass("top-app-bar")}--scrolled`
        );
      }

      return this;
    },

    getHeadlineElement() {
      return headlineElement;
    },

    getLeadingContainer() {
      return leadingContainer;
    },

    getTrailingContainer() {
      return trailingContainer;
    },
  };

  return topAppBar;
};

/**
 * Creates an app bar: the same factory as {@link createTopAppBar}, under the
 * name Material Design 3 gives the component.
 */
export const createAppBar = createTopAppBar;
