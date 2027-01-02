// src/components/top-app-bar/types.ts
/**
 * @module components/top-app-bar
 * @description Type definitions for Top App Bar component
 */

import type { ElementComponent } from '../../core/compose/component';

/**
 * Top App Bar types
 * @category Components
 */
export type TopAppBarType = 'small' | 'medium' | 'large' | 'center' | 'medium-flexible' | 'large-flexible';

/**
 * Configuration options for Top App Bar component
 * @category Components
 * @deprecated use `AppBarConfig`. Material Design 3 names the component the
 * app bar. It keeps working throughout 3.x.
 */
export interface TopAppBarConfig {
  /**
   * Element to use for the container
   * @default 'header'
   */
  tag?: string;
  
  /**
   * Type of top app bar to display
   * @default 'small'
   */
  type?: TopAppBarType;
  
  /**
   * Title text to display in the app bar
   */
  title?: string;

  /**
   * Heading level of the title, `<h1>` to `<h6>`, for a bar on a page that
   * already has its title. The type style does not depend on it.
   * @default 1
   */
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;

  /** Supporting text below the title. */
  subtitle?: string;

  /**
   * Alignment of the title and subtitle in a small or flexible app bar.
   * Defaults to start. `type: "center"` is a small bar that is always centred.
   */
  titleAlign?: "start" | "center";

  /** Noninteractive image or logo above the expanded title in a flexible app bar. */
  image?: HTMLElement;

  /**
   * Use wider edge and title insets with 40 dp edge controls, or the standard
   * Material 3 insets with 48 dp edge controls.
   * @default "standard"
   */
  insetLayout?: "standard" | "wide";
  
  /**
   * Whether to enable scrolling behavior
   * @default true
   */
  scrollable?: boolean;
  
  /**
   * The element whose scrolling the bar follows, in place of the window's, as
   * `scroll-target` does on `<m-app-bar>`: the scrolled state, the compression
   * of a medium or large bar and `scrollThreshold` then read that element's
   * `scrollTop`.
   *
   * - An element is followed wherever it is, a shadow tree included, until the
   *   bar is destroyed. An element that takes its place is not followed.
   * - A string is a selector (`"#list"`, where the attribute takes the id
   *   `list`). It names the first element that matches it in the bar's
   *   document, read when the bar is created and again on every scroll: an
   *   element rendered after the bar is found, and one that replaces the
   *   first. A second element that matches is not followed. It does not
   *   reach into a shadow tree: give the element there. A selector the page
   *   cannot parse throws when the bar is created.
   *
   * With `scrollable: false` the bar follows nothing and this option is
   * ignored: an element is not listened to, a selector is not read.
   *
   * The state changes when the target scrolls. A target that is removed, or
   * replaced by one at its top, leaves the bar as it was until the next
   * scroll: `setScrollState(false)` resets it.
   */
  scrollTarget?: HTMLElement | string;

  /**
   * Whether to compress medium, large and flexible variants to small on scroll
   * @default true
   */
  compressible?: boolean;
  
  /**
   * Scroll threshold in pixels to trigger the scrolled state
   * @default 4
   */
  scrollThreshold?: number;
  
  /**
   * Additional CSS classes to apply
   */
  class?: string;

  /**
   * Called with the new scrolled state when scrolling changes the bar.
   * There is no matching event, so this stays a callback rather than a listener.
   */
  onScroll?: (scrolled: boolean) => void;

  /**
   * Component prefix for class names
   * @default 'mtrl'
   */
  prefix?: string;

  /**
   * Component name for class generation
   */
  componentName?: string;
}

/**
 * Top App Bar component interface
 * @category Components
 * @deprecated use `AppBarComponent`. It keeps working throughout 3.x.
 */
export interface TopAppBarComponent extends ElementComponent {
  /**
   * Sets the title of the top app bar
   * @param {string} title - Title text
   * @returns {TopAppBarComponent} TopAppBarComponent instance for chaining
   */
  setTitle(title: string): this;

  /** Sets the heading level of the title; any other value gives 1. */
  setHeadingLevel(level: NonNullable<TopAppBarConfig["headingLevel"]>): this;

  /** Updates the subtitle. Empty text hides the subtitle. */
  setSubtitle(subtitle: string): this;

  /** Aligns the title and subtitle in a flexible app bar. */
  setTitleAlign(alignment: NonNullable<TopAppBarConfig["titleAlign"]>): this;
  
  /**
   * Gets the current title
   * @returns {string} Current title text
   */
  getTitle: () => string;
  
  /**
   * Adds a leading navigation icon or element
   * @param {HTMLElement} element - Element to add to the leading section
   * @returns {TopAppBarComponent} TopAppBarComponent instance for chaining
   */
  addLeadingElement(element: HTMLElement): this;
  
  /**
   * Adds a trailing action icon or element
   * @param {HTMLElement} element - Element to add to the trailing section
   * @returns {TopAppBarComponent} TopAppBarComponent instance for chaining
   */
  addTrailingElement(element: HTMLElement): this;
  
  /**
   * Changes the top app bar type
   * @param {TopAppBarType} type - New app bar type
   * @returns {TopAppBarComponent} TopAppBarComponent instance for chaining
   */
  setType(type: TopAppBarType): this;
  
  /**
   * Manually sets the scrolled state
   * @param {boolean} scrolled - Whether to show the scrolled state
   * @returns {TopAppBarComponent} TopAppBarComponent instance for chaining
   */
  setScrollState(scrolled: boolean): this;
  
  /**
   * Gets the headline element
   * @returns {HTMLElement} Headline element
   */
  getHeadlineElement: () => HTMLElement;
  
  /**
   * Gets the leading container element
   * @returns {HTMLElement} Leading container element
   */
  getLeadingContainer: () => HTMLElement;
  
  /**
   * Gets the trailing container element
   * @returns {HTMLElement} Trailing container element
   */
  getTrailingContainer: () => HTMLElement;
}

/** The app bar's configuration; the top app bar is the app bar. */
export type AppBarConfig = TopAppBarConfig;
/** The app bar's component; the top app bar is the app bar. */
export type AppBarComponent = TopAppBarComponent;
