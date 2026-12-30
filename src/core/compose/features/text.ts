// src/core/compose/features/text.ts

import { BaseComponent, ElementComponent } from '../component';
import { PREFIX as LIB_PREFIX } from '../../config';
import { PREFIX as DEFAULT_PREFIX } from "../../config";

// Internal opt-in for a reveal track that needs one inline content box.
export const wrapMultipleTextNodes = Symbol("wrapMultipleTextNodes");

/**
 * Text manager interface
 */
export interface TextManager {
  /**
   * Sets text content
   * @param text - Text content to set
   * @returns TextManager instance for chaining
   */
  /** Text, or a node placed inside the text element (the web components pass a `<slot>`). */
  setText: (text: string | Node) => TextManager;
  
  /**
   * Gets current text content
   * @returns Current text
   */
  getText: () => string;
  
  /**
   * Gets text element
   * @returns Text element or null if not created
   */
  getElement: () => HTMLElement | null;
}

/**
 * Configuration for text feature
 */
export interface TextConfig {
  /**
   * Initial text content
   */
  /** Text, or a node placed inside the text element. */
  text?: string | Node;
  
  /**
   * CSS class prefix
   */
  prefix?: string;
  
  /**
   * Component name for class generation
   */
  componentName?: string;
  
  /**
   * Element to insert text before (optional)
   */
  beforeElement?: HTMLElement;
}

/**
 * Component with text capabilities
 */
export interface TextComponent extends BaseComponent {
  /**
   * Text manager
   */
  text: TextManager;
}

/**
 * Creates a text manager for a component
 * 
 * @param element - Parent element
 * @param config - Text configuration
 * @returns Text manager interface
 * @private
 */
const createText = (element: HTMLElement, config: TextConfig, wrapMultipleNodes: boolean): TextManager => {
  let textElement: HTMLElement | null = null;
  const PREFIX = config.prefix || DEFAULT_PREFIX;

  const inlineContent = (content: Node): Node => {
    if (!wrapMultipleNodes || content.nodeType !== 11 || content.childNodes.length <= 1) return content;
    const inline = element.ownerDocument.createElement("span");
    inline.append(content);
    return inline;
  };

  /**
   * Creates a text element with the given content
   */
  const createElement = (content: string | Node): HTMLElement => {
    const span = document.createElement('span');
    // BEM, as with withIcon and withTextLabel: this text belongs to whichever
    // component applied the feature -- button, extended-fab or snackbar.
    span.className = `${PREFIX}-${config.componentName || 'component'}__text`;
    if (typeof content === "string") span.textContent = content;
    else span.append(inlineContent(content));
    return span;
  };

  return {
    /**
     * Sets text content
     * @param text - Text content to set
     * @returns TextManager instance for chaining
     */
    setText(text: string | Node): TextManager {
      if (!textElement && text) {
        // Create new text element
        textElement = createElement(text);

        // Insert before a live anchor, any end-positioned icon, or the ripple
        // layer so late setText matches eager DOM order without throwing on a
        // detached beforeElement.
        const endIcon = `${PREFIX}-${config.componentName || 'component'}__icon--end`;
        const ripple = `${LIB_PREFIX}-ripple`;
        let anchor: Element | null = null;
        for (const child of Array.from(element.children)) {
          if (
            child === config.beforeElement ||
            child.classList.contains(endIcon) ||
            child.classList.contains(ripple)
          ) {
            anchor = child;
            break;
          }
        }
        if (anchor) {
          element.insertBefore(textElement, anchor);
        } else {
          element.appendChild(textElement);
        }
      } else if (textElement) {
        // Update existing text
        if (typeof text === "string") textElement.textContent = text;
        else textElement.replaceChildren(inlineContent(text));
      }
      return this;
    },

    /**
     * Gets current text content
     * @returns Current text
     */
    getText(): string {
      return textElement ? textElement.textContent || '' : '';
    },

    /**
     * Gets text element
     * @returns Text element or null if not created
     */
    getElement(): HTMLElement | null {
      return textElement;
    }
  };
};

/**
 * Adds text management to a component
 * 
 * @param config - Configuration object containing text information
 * @returns Function that enhances a component with text capabilities
 */
// `& object` lets a component config that shares no key with TextConfig through.
export const withText = <T extends TextConfig & object>(config: T) => 
  <C extends ElementComponent>(component: C): C & TextComponent => {
    // Create the text manager with configuration settings
    const text = createText(component.element, {
      prefix: config.prefix,
      beforeElement: config.beforeElement,
      componentName: config.componentName || 'component'
    }, wrapMultipleTextNodes in config && config[wrapMultipleTextNodes] === true);

    // Set text if provided in config
    if (config.text) {
      text.setText(config.text);
    }

    // Return enhanced component with text capabilities
    return {
      ...component,
      text
    };
  };
