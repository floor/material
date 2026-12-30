// src/components/top-app-bar/top-app-bar.ts
/**
 * @module components/top-app-bar
 * @description Top app bar implementation
 */

import { processClassNames, type BaseComponentConfig } from "../../core/config/component";
import { isServerDocument } from "../../core/dom/server-document";
import { createBase, withElement } from "../../core/compose/component";
import { withEvents } from "../../core/compose/features/events";
import { withLifecycle } from "../../core/compose/features/lifecycle";

import { createConfig, isFlexibleAppBar } from "./config";
import type { TopAppBarComponent, TopAppBarConfig, TopAppBarType } from "./types";
import { TOP_APP_BAR_DEFAULTS, TOP_APP_BAR_TYPES } from "./constants";

// An unknown or empty type falls back to "small", the default, so no modifier
// class is ever built from a value the bar does not define.
const TOP_APP_BAR_TYPE_VALUES: readonly string[] = Object.values(TOP_APP_BAR_TYPES);
const normalizeType = (type: unknown): TopAppBarType =>
  TOP_APP_BAR_TYPE_VALUES.includes(type as string) ? (type as TopAppBarType) : TOP_APP_BAR_TYPES.SMALL;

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
  componentConfig.type = normalizeType(componentConfig.type);

  // A selector the page cannot parse is refused here, before anything is
  // built: thrown later, it would leave the listeners of a bar nobody holds.
  // With `scrollable: false` the target is not used, and not read.
  if (componentConfig.scrollable && typeof componentConfig.scrollTarget === "string") {
    document.querySelector(componentConfig.scrollTarget);
  }

  // Create base component
  const component = createBase(componentConfig);

  const createHeadline = (level: unknown): HTMLElement =>
    document.createElement([2, 3, 4, 5, 6].includes(level as number) ? `h${level}` : "h1");

  // Create containers for the top app bar structure
  const createContainers = () => {
    // Leading section container
    const leadingContainer = document.createElement("div");
    leadingContainer.className = `${component.getClass("top-app-bar")}__leading`;

    // Headline element
    const headlineElement = createHeadline(componentConfig.headingLevel);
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
  const { leadingContainer, headlineElement: createdHeadline, trailingContainer } =
    createContainers();
  let headlineElement = createdHeadline;

  const barClass = component.getClass("top-app-bar");
  const usesBaselineRows = (type: TopAppBarType | undefined): boolean => type === "medium" || type === "large";
  const canCompress = (type: TopAppBarType | undefined): boolean =>
    !!componentConfig.compressible && (usesBaselineRows(type) || isFlexibleAppBar(type));

  let content: HTMLElement | undefined;
  const subtitleElement = document.createElement("div");
  subtitleElement.className = `${barClass}__subtitle`;
  subtitleElement.setAttribute("part", "subtitle");
  const updateSubtitle = (): void => {
    const text = componentConfig.subtitle ?? "";
    subtitleElement.textContent = text;
    subtitleElement.toggleAttribute("hidden", !text.trim());
  };
  updateSubtitle();
  const flexibleContent = (): HTMLElement => {
    if (!content) {
      content = document.createElement("div");
      content.className = `${barClass}__content`;
      if (componentConfig.image) {
        const image = document.createElement("div");
        image.className = `${barClass}__image`;
        image.append(componentConfig.image);
        content.append(image);
      }
    }
    if (subtitleElement.parentElement !== content) content.append(subtitleElement);
    content.insertBefore(headlineElement, subtitleElement);
    return content;
  };

  // Determine initial classes based on type
  const getInitialClasses = () => {
    const classes = [processClassNames((componentConfig as BaseComponentConfig).className || "")];

    // Add type class if not the default 'small' type
    if (componentConfig.type !== "small") {
      classes.push(
        `${component.getClass("top-app-bar")}--${componentConfig.type}`
      );
    }

    if (canCompress(componentConfig.type)) classes.push(`${barClass}--compressible`);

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

  const barElement = withLifecycleComponent.element;
  const syncTitleAlign = (): void => {
    barElement.toggleAttribute("data-title-center", isFlexibleAppBar(componentConfig.type) && componentConfig.titleAlign === "center");
  };
  const setupDomStructure = (): void => {
    if (isFlexibleAppBar(componentConfig.type)) {
      barElement.append(leadingContainer, flexibleContent(), trailingContainer);
    } else if (usesBaselineRows(componentConfig.type)) {
      const topRow = document.createElement("div");
      const bottomRow = document.createElement("div");
      topRow.className = bottomRow.className = `${barClass}__row`;
      topRow.append(leadingContainer, trailingContainer);
      bottomRow.append(headlineElement, subtitleElement);
      barElement.append(topRow, bottomRow);
    } else {
      barElement.append(leadingContainer, headlineElement);
      // The center-aligned bar keeps its headline alone, as the M3 anatomy does.
      if (componentConfig.type !== "center") barElement.append(subtitleElement);
      barElement.append(trailingContainer);
    }
    syncTitleAlign();
  };
  setupDomStructure();

  // Track scrolled state. A caller who sets it before the first reading
  // keeps that choice: the reading must not clear it on the next frame.
  let isScrolled = false;
  let scrollStateChosen = false;

  // A scroll position becomes the scrolled state: the class, and onScroll,
  // once per change.
  const applyScroll = (position: number): void => {
    const shouldBeScrolled =
      position > (componentConfig.scrollThreshold ?? TOP_APP_BAR_DEFAULTS.SCROLL_THRESHOLD) ||
      (position > 0 && isScrolled && isFlexibleAppBar(componentConfig.type) && canCompress(componentConfig.type));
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
    const owner = withLifecycleComponent.element.ownerDocument;
    // A selector names one element: the first that matches it in the bar's
    // document, read anew when the bar is created and on every scroll, so the
    // two never disagree. A scroll event does not bubble, so its listener is
    // at the document in the capture phase: it hears an element rendered after
    // the bar, and one that replaces the first. It does not hear a shadow
    // tree, whose scroll events stay inside it: a target there is given as
    // the element.
    const selected = typeof target === "string";
    const listened: EventTarget = target == null ? window : selected ? owner : target;
    const read = (): number | undefined =>
      target == null
        ? window.scrollY
        : typeof target === "string"
          ? owner.querySelector(target)?.scrollTop
          : target.scrollTop;
    const onTargetScroll = (event: Event): void => {
      // The document hears every scroll in it: only the target's own counts.
      // Compared as the same node, not matched again: a second element that
      // matches the selector, or a scroller nested in the target, is not it.
      if (typeof target === "string" && event.composedPath()[0] !== owner.querySelector(target)) return;
      const position = read();
      if (position !== undefined) applyScroll(position);
    };
    // The first reading is the position the page already has. In the browser
    // it waits for the frame after creation, so a connected upgrade does not
    // flush layout by reading the scroll position. The listener is added
    // after that reading: onScroll may throw, and a bar that was never
    // returned must leave nothing listening. The server has no frame and no
    // layout, and a bare document has no animation frame, so the same steps
    // run before create returns.
    const view = owner.defaultView;
    let listening = false;
    let stopped = false;
    const arm = (): void => {
      if (stopped) return;
      if (!scrollStateChosen) {
        const first = read();
        if (first !== undefined) applyScroll(first);
      }
      if (stopped) return;
      listened.addEventListener("scroll", onTargetScroll, { capture: selected, passive: true });
      listening = true;
    };
    const schedule = !isServerDocument(owner) && view
      && typeof view.requestAnimationFrame === "function"
      && typeof view.cancelAnimationFrame === "function"
      ? view
      : null;
    const frame = schedule ? schedule.requestAnimationFrame(arm) : (arm(), 0);

    // Stop following on destroy
    const originalDestroy = withLifecycleComponent.lifecycle.destroy;
    withLifecycleComponent.lifecycle.destroy = () => {
      stopped = true;
      schedule?.cancelAnimationFrame(frame);
      if (listening) listened.removeEventListener("scroll", onTargetScroll, { capture: selected });
      originalDestroy();
    };
  }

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

    setHeadingLevel(level) {
      const next = createHeadline(level);
      if (next.localName === headlineElement.localName) return this;
      for (const { name, value } of headlineElement.attributes) next.setAttribute(name, value);
      next.append(...headlineElement.childNodes);
      headlineElement.replaceWith(next);
      headlineElement = next;
      return this;
    },

    setSubtitle(subtitle) {
      componentConfig.subtitle = subtitle;
      updateSubtitle();
      return this;
    },

    setTitleAlign(alignment) {
      componentConfig.titleAlign = alignment;
      syncTitleAlign();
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
      type = normalizeType(type);
      componentConfig.type = type;
      barElement.classList.remove(...Object.values(TOP_APP_BAR_TYPES).map(value => `${barClass}--${value}`));
      if (type !== "small") barElement.classList.add(`${barClass}--${type}`);
      barElement.classList.toggle(`${barClass}--compressible`, canCompress(type));
      barElement.replaceChildren();
      setupDomStructure();
      return this;
    },

    setScrollState(scrolled: boolean) {
      scrollStateChosen = true;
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
