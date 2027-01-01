// src/core/compose/features/icon.ts

import { BaseComponent, ElementComponent } from "../component";
import { PREFIX as LIB_PREFIX } from "../../config";

import { setHTML } from "../../dom/html";
import { snapshotIcon } from "../../icons/input";
import { PREFIX as DEFAULT_PREFIX } from "../../config";
/**
 * Icon manager interface
 */
export interface IconManager {
  /**
   * Sets icon HTML content
   * @param html - Icon HTML content
   * @returns IconManager instance for chaining
   */
  setIcon: (html: string) => IconManager;

  /**
   * Gets current icon HTML content
   * @returns Current icon HTML
   */
  getIcon: () => string;

  /**
   * Gets icon element
   * @returns Icon element or null if not created
   */
  getElement: () => HTMLElement | null;

  /**
   * Marks or clears the icon as directional (horizontally mirrored in RTL)
   */
  setDirectional?: (directional: boolean) => IconManager;
}

/**
 * Configuration for icon feature
 */
export interface IconConfig {
  /**
   * Initial icon HTML content
   */
  icon?: string;

  /**
   * Mirror the glyph horizontally in right-to-left contexts (`.mtrl-icon--directional`).
   * @default false
   */
  iconDirectional?: boolean;

  /**
   * Icon position ('start' or 'end')
   */
  iconPosition?: "start" | "end";

  /**
   * Icon size variant
   */
  iconSize?: string;

  /**
   * CSS class prefix
   */
  prefix?: string;

  /**
   * Component name for class generation
   */
  componentName?: string;

  /**
   * Text content (for determining button styling)
   */
  text?: string | Node;
}

/**
 * The manager `withIcon` gives a component: an `IconManager` that can also
 * remove its element. `IconManager` itself keeps its three methods, so a
 * manager written against it still satisfies `IconComponent`.
 */
export interface RemovableIconManager extends IconManager {
  /**
   * Removes the icon element. The next `setIcon` creates it again, with the
   * configured classes and at the configured position.
   * @returns The manager, for chaining
   */
  removeIcon: () => RemovableIconManager;
}

/** @internal Only element projection can install an owned slot. */
const slotWriters = new WeakMap<IconManager, (slot: HTMLSlotElement | null) => void>();
export const setIconSlot = (manager: IconManager, slot: HTMLSlotElement | null): void => {
  slotWriters.get(manager)?.(slot);
};

/**
 * Component with icon capabilities
 */
export interface IconComponent extends BaseComponent {
  /**
   * Icon manager
   */
  icon: IconManager;
}

/**
 * Creates an icon manager for a component
 *
 * @param element - Parent element
 * @param config - Icon configuration
 * @returns Icon manager interface
 * @private
 */
const createIcon = (
  element: HTMLElement,
  config: IconConfig = {},
): RemovableIconManager => {
  let iconElement: HTMLElement | null = null;
  let live: HTMLSlotElement | null = null;
  let fallback = "";
  let directional = Boolean(config.iconDirectional);
  const PREFIX = config.prefix || DEFAULT_PREFIX;
  const directionalClass = `${PREFIX}-icon--directional`;

  /**
   * Creates the actual icon DOM element
   */
  const createIconElement = (): HTMLElement => {
    const iconEl = document.createElement("span");
    iconEl.className = `${PREFIX}-icon`;

    // Add component-specific class. BEM: this is the component's icon
    // element, and it is emitted for every component applying withIcon --
    // button, extended-fab, fab, icon-button and slider -- so the name is
    // settled here rather than five times over.
    const componentClass = `${PREFIX}-${
      config.componentName || "component"
    }__icon`;
    iconEl.classList.add(componentClass);

    // Add position class if specified
    if (config.iconPosition) {
      iconEl.classList.add(`${componentClass}--${config.iconPosition}`);
    }

    // Add size class if specified
    if (config.iconSize) {
      iconEl.classList.add(`${PREFIX}-icon--${config.iconSize}`);
    }

    if (directional) {
      iconEl.classList.add(directionalClass);
    }

    return iconEl;
  };

  const forgetRemoved = (): void => {
    // An element the page took out of the document is not the icon any
    // more: writing to it would show nothing. It is built again below.
    if (iconElement && !iconElement.parentNode) iconElement = null;
  };

  const writeIcon = (html: string, slot?: HTMLSlotElement): void => {
    if (!iconElement) {
      // Create new icon element
      const next = createIconElement();
      if (slot) next.append(slot);
      else setHTML(next, html);
      iconElement = next;

      // Insert at the appropriate position
      if (config.iconPosition === "end") {
        const ripple = Array.from(element.children).find((child) =>
          child.classList.contains(`${LIB_PREFIX}-ripple`),
        );
        if (ripple) element.insertBefore(iconElement, ripple);
        else element.appendChild(iconElement);
      } else {
        // For 'start' position, insert after any existing label. The label
        // class is built from the configured componentName and prefix,
        // which are data, not selector syntax: a quote or a backslash in
        // either made the interpolated `[class*=...]` selector throw.
        // getElementsByClassName compares the literal token, so every
        // name reaches its label.
        const labelElement = element.getElementsByClassName(
          `${PREFIX}-${config.componentName || "component"}__label`,
        )[0];
        const next = labelElement?.nextSibling;
        if (labelElement && !next) {
          // A label with nothing after it: the icon goes last.
          element.appendChild(iconElement);
        } else if (next && next.parentNode === element) {
          // Insert after the label
          element.insertBefore(iconElement, next);
        } else {
          // No label, or one nested in another child with a sibling of its
          // own (the node after it is not a child of the element, and
          // inserting before it threw): insert as first child.
          element.insertBefore(iconElement, element.firstChild);
        }
      }
    } else if (slot) iconElement.replaceChildren(slot);
    else setHTML(iconElement, html);
  };

  const manager: RemovableIconManager = {
    /**
     * Sets icon HTML content
     * @param html - Icon HTML content
     * @returns IconManager instance for chaining
     */
    setIcon(html: string): IconManager {
      html = snapshotIcon(html);
      forgetRemoved();
      if (!html) return this;
      if (live) {
        fallback = html;
        return this;
      }
      writeIcon(html);
      return this;
    },

    /**
     * Removes the icon element; the manager forgets it, so `getElement`
     * returns null and `getIcon` an empty string until an icon is set again.
     * @returns IconManager instance for chaining
     */
    removeIcon(): RemovableIconManager {
      if (live) {
        fallback = "";
        return this;
      }
      iconElement?.remove();
      iconElement = null;
      return this;
    },

    /**
     * Gets current icon HTML content
     * @returns Current icon HTML
     */
    getIcon(): string {
      return !live && iconElement ? iconElement.innerHTML : "";
    },

    /**
     * Gets icon element
     * @returns Icon element or null if not created
     */
    getElement(): HTMLElement | null {
      return iconElement;
    },

    setDirectional(next: boolean): IconManager {
      directional = Boolean(next);
      iconElement?.classList.toggle(directionalClass, directional);
      return this;
    },
  };
  slotWriters.set(manager, slot => {
    if (slot === live) return;
    forgetRemoved();
    if (slot) {
      if (!live) fallback = manager.getIcon();
      live = slot;
      writeIcon("", slot);
    } else {
      live = null;
      if (fallback) manager.setIcon(fallback);
      else manager.removeIcon();
      fallback = "";
    }
  });
  return manager;
};

/**
 * Adds icon management to a component
 *
 * @param config - Configuration object containing icon information
 * @returns Function that enhances a component with icon capabilities
 */
export const withIcon =
  <T extends IconConfig & object>(config: T) =>
  <C extends ElementComponent>(component: C): C & IconComponent & { icon: RemovableIconManager } => {
    // Create the icon with configuration settings
    const icon = createIcon(component.element, {
      prefix: config.prefix,
      componentName: config.componentName || "component",
      iconPosition: config.iconPosition,
      iconSize: config.iconSize,
      iconDirectional: config.iconDirectional,
    });

    // Set icon if provided in config
    if (config.icon) {
      icon.setIcon(config.icon);
    }

    // Apply button-specific styling for buttons with both icon and text
    if (component.componentName === "button" && config.icon && config.text) {
      component.element.classList.add(`${component.getClass("button")}--icon`);
    }

    // Return enhanced component with icon capabilities
    return {
      ...component,
      icon,
    };
  };
