// src/core/dom/create.ts
/**
 * @module core/dom
 * @description DOM manipulation utilities
 */

import { omitsAttribute } from "../utils/attributes";
import { setAttributes } from "./attributes";
import { addClass } from "./classes";
import { safeUrl, URL_ATTRIBUTES } from "../utils/url";

import { setHTML } from "./html";
import type { WithElementOptions } from "../compose/component";
/**
 * Event handler function type
 */
export type EventHandler = (event: Event) => void;

/**
 * Element type that can be either HTMLElement or SVGElement
 */
export type DOMElement = HTMLElement | SVGElement;

/**
 * Component context passed to created elements for event forwarding
 */
export interface ElementContext {
  /** Emits forwarded events */
  emit?(event: string, data: ForwardedEventPayload): void;
  /** Subscribes to events */
  on?(event: string, handler: (...args: unknown[]) => void): unknown;
}

/**
 * Event condition type
 * Declared through a method signature so conditions typed for a specific
 * component or event subtype stay assignable under strictFunctionTypes
 */
export type EventCondition =
  | boolean
  | {
      condition(
        context: ElementContext & { element: DOMElement },
        event: Event,
      ): boolean;
    }["condition"];

/**
 * Options for element creation with comprehensive configuration
 */
export interface CreateElementOptions {
  /** HTML tag name */
  tag?: string;
  /** Container to append element to */
  container?: HTMLElement | null;
  /** Inner HTML content */
  html?: string;
  /** Text content */
  text?: string;
  // Common HTML attributes
  /** Element ID */
  id?: string;
  /** Form element name */
  name?: string;
  /** Element title (native browser tooltip on hover) */
  title?: string;
  /** Keyboard navigation order (-1 to remove from tab order, 0+ for custom order) */
  tabIndex?: number;
  /** Inline styles (string or object) */
  /**
   * Inline styles. Object only: a style string is written verbatim to the
   * style attribute, so one interpolated value can carry extra declarations
   * Assigning per property confines a value to that property.
   */
  style?: Partial<CSSStyleDeclaration>;
  // Data attributes
  /** Dataset attributes (e.g., { name: 'value' } → data-name="value") */
  data?: Record<string, string>;
  // ARIA attributes for accessibility
  /** ARIA role (e.g., 'button', 'menuitem', 'dialog') */
  role?: string;
  /** Accessible label for screen readers */
  ariaLabel?: string;
  /** ID of element that describes this element */
  ariaDescribedBy?: string;
  /** ID of element that labels this element */
  ariaLabelledBy?: string;
  /** Hide from screen readers */
  ariaHidden?: boolean;
  /** CSS classes (will be automatically prefixed with 'mtrl-') - alias for className */
  class?: string | string[];
  /** CSS classes (will be automatically prefixed with 'mtrl-') - alias for class */
  className?: string | string[];
  /** HTML attributes */
  attributes?: object;
  /** Events to forward when component has emit method */
  forwardEvents?: Record<string, EventCondition>;
  /** Callback after element creation */
  onCreate?(element: HTMLElement, context?: ElementContext): void;
  /** Component context */
  context?: ElementContext & object;
}

/**
 * Options for SVG element creation
 */
export interface CreateSVGElementOptions
  extends Omit<CreateElementOptions, "container" | "onCreate"> {
  container?: DOMElement | null;
  onCreate?(element: SVGElement, context?: ElementContext): void;
}

/**
 * Event handler storage
 */
export interface EventHandlerStorage {
  [eventName: string]: EventHandler;
}

/**
 * Elements whose `name` means something: form-associated elements, plus the
 * few others HTML defines it for. On any other tag the attribute is invalid,
 * and worse than inert -- `form.querySelector('[name="x"]')` and
 * `document.getElementsByName` find a component's root div before the input
 * that actually submits the value.
 */
const NAMEABLE_TAGS = new Set("button fieldset form iframe img input map meta object output select slot textarea".split(" "));


export const setupEventForwarding = (
  element: HTMLElement | SVGElement,
  forwardEvents: Record<string, EventCondition>,
  context: (ElementContext & object) | undefined,
): void => {
  if (!forwardEvents || !(context?.emit || context?.on)) return;

  element.__eventHandlers = {};

  for (const nativeEvent in forwardEvents) {
    const eventConfig = forwardEvents[nativeEvent];
    const handler = (event: Event) => {
      let forward: unknown = eventConfig;
      if (typeof eventConfig === "function") {
        try {
          forward = eventConfig({ ...context, element }, event);
        } catch (error) {
          console.warn(`Error in event condition for ${nativeEvent}:`, error);
          forward = false;
        }
      }
      if (forward && context.emit) {
        context.emit(nativeEvent, { event, element, originalEvent: event });
      }
    };

    element.__eventHandlers[nativeEvent] = handler;
    element.addEventListener(nativeEvent, handler,
      nativeEvent === "touchstart" || nativeEvent === "touchmove" ? { passive: true } : undefined);
  }
};

/**
 * Remove event handlers from an element.
 * @param element - Element to clean up
 */
export const removeEventHandlers = (
  element: HTMLElement | SVGElement,
): void => {
  const handlers = element.__eventHandlers;
  if (handlers) {
    for (const event in handlers) {
      element.removeEventListener(event, handlers[event]);
    }
    delete element.__eventHandlers;
  }
};

export const applyElementOptions = (
  element: HTMLElement,
  options: WithElementOptions,
  classSource?: string | string[],
): void => {
  const id = options.id;
  if (id) element.id = id;
  const name = options.name;
  if (name && NAMEABLE_TAGS.has(element.tagName.toLowerCase())) {
    element.setAttribute("name", name);
  }
  const title = options.title;
  if (title) element.title = title;
  const tabIndex = options.tabIndex;
  if (tabIndex !== undefined) element.tabIndex = tabIndex;
  const style = options.style;
  // Inline styles, by property. A string form existed here and was written
  // straight through with setAttribute("style", ...), which let a single
  // interpolated value carry any number of further declarations -- enough to
  // build a full-viewport overlay out of what a caller thought was a colour.
  // The CSSOM property setter parses one value and drops it if it does not
  // fit, so this route cannot be widened the same way.
  if (style) Object.assign(element.style, style);

  const role = options.role;
  if (role) element.setAttribute("role", role);
  const ariaLabel = options.ariaLabel;
  if (ariaLabel) element.setAttribute("aria-label", ariaLabel);
  const ariaDescribedBy = options.ariaDescribedBy;
  if (ariaDescribedBy) element.setAttribute("aria-describedby", ariaDescribedBy);
  const ariaLabelledBy = options.ariaLabelledBy;
  if (ariaLabelledBy) element.setAttribute("aria-labelledby", ariaLabelledBy);
  const ariaHidden = options.ariaHidden;
  if (ariaHidden !== undefined) {
    element.setAttribute("aria-hidden", String(ariaHidden));
  }

  if (classSource === undefined) {
    const createOptions = options as WithElementOptions & { class?: string | string[] };
    classSource = createOptions.className || createOptions.class;
  }
  if (classSource) addClass(element, classSource);

  const data = options.data;
  if (data) Object.assign(element.dataset, data);
  const attributes = options.attributes;
  if (attributes) setAttributes(element, attributes);
};


/**
 * Attribute names that install an event handler. Refused by the options spread.
 */
const EVENT_HANDLER_ATTRIBUTE = /^on[a-z]/i;

const RESERVED_OPTIONS = new Set("tag container html text id name title tabIndex style role ariaLabel ariaDescribedBy ariaLabelledBy ariaHidden data class className attributes forwardEvents onCreate context".split(" "));

/**
 * What `forwardEvents` hands the component's emitter.
 *
 * One shape for every forwarded native event, emitted by `setupEventForwarding`
 * below as `{ event, element, originalEvent: event }`. Eleven components
 * configure `forwardEvents`, so this lives here rather than being redeclared
 * per component: each component has a typed event map, and without
 * a shared payload that would mean the same three fields written out again in
 * every one of them.
 *
 * `event` and `originalEvent` are the same object. Both names have always
 * been provided and consumers use both, so neither is removed here.
 * The default root covers HTML and SVG; component event maps can specialize
 * it to their actual element type.
 */
export interface ForwardedEventPayload<
  E extends Event = Event,
  TElement extends DOMElement = DOMElement,
> {
  /** The DOM event that triggered the forward. */
  event: E;
  /** The element the listener is attached to, which is the component root. */
  element: TElement;
  /** The same DOM event as `event`. */
  originalEvent: E;
}

/**
 * Create an HTML element with comprehensive options and optimizations
 * Fast paths for common scenarios, full feature support for complex cases
 *
 * @param {CreateElementOptions} options - Element creation options
 * @returns {HTMLElement} Created HTML element
 */
export const createElement = (
  options: CreateElementOptions = {},
): HTMLElement => {
  // Fast path 1: Empty options - return basic div
  if (!options || Object.keys(options).length === 0) {
    return document.createElement("div");
  }

  // Fast path 2: String tag only (legacy support)
  if (typeof options === "string") {
    return document.createElement(options);
  }

  // Create base element
  const element = document.createElement(options.tag || "div");

  // Apply basic properties first for optimal performance
  if (options.html) setHTML(element, options.html);
  else if (options.text) element.textContent = options.text;

  applyElementOptions(element, options as unknown as WithElementOptions);

  // Apply other attributes from options spread (rest parameters).
  // Event-handler attributes are refused: spreading CMS-shaped props must not be able to
  // attach onclick or onerror. Listeners belong on forwardEvents or addEventListener.
  for (const key in options) {
    if (!RESERVED_OPTIONS.has(key) && !EVENT_HANDLER_ATTRIBUTE.test(key)) {
      const value = options[key as keyof CreateElementOptions];
      // A boolean attribute given `false` is left off: the parser reads any
      // value, "false" included, as the attribute being present.
      if (value != null && !omitsAttribute(key, value)) {
        const text = String(value);
        element.setAttribute(
          key,
          URL_ATTRIBUTES.has(key.toLowerCase()) ? safeUrl(text) : text
        );
      }
    }
  }

  // Set up event forwarding if configured
  if (options.forwardEvents) {
    setupEventForwarding(element, options.forwardEvents, options.context);
  }

  // Finalize: append to container and call onCreate callback
  if (options.container) options.container.appendChild(element);
  if (options.onCreate) options.onCreate(element, options.context);

  return element;
};


/**
 * Create an SVG element
 * @param options - SVG element creation options
 * @returns Created SVG element
 * @deprecated use `document.createElementNS()` to create SVG elements. Removal in 4.0.
 */
export const createSVGElement = (
  options: CreateSVGElementOptions = {},
): SVGElement => {
  const element = document.createElementNS(
    "http://www.w3.org/2000/svg",
    options.tag || "svg",
  ) as SVGElement;

  if (options.text) element.textContent = options.text;
  if (options.id) element.id = options.id;
  if (options.attributes) setAttributes(element, options.attributes);
  if (options.forwardEvents)
    setupEventForwarding(element, options.forwardEvents, options.context);
  if (options.container) options.container.appendChild(element);
  if (options.onCreate) options.onCreate(element, options.context);

  return element;
};

// Type augmentation for event handler storage
declare global {
  interface HTMLElement {
    __eventHandlers?: EventHandlerStorage;
  }
  interface SVGElement {
    __eventHandlers?: EventHandlerStorage;
  }
}
