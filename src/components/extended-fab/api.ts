// src/components/extended-fab/api.ts
import { ExtendedFabComponent, ExtendedFabConfig, ExtendedFabEvents } from './types';
import { normalizeClasses } from '../../core/dom/classes';
import type { EventCallback } from '../../core/state/emitter';
import type { IconManager } from '../../core/compose/features/icon';
import type { TextManager } from '../../core/compose/features/text';

/**
 * API configuration options for the Extended FAB component
 * 
 * @category Components
 * @internal
 */
interface ApiOptions {
  /**
   * Disabled state management API
   */
  disabled: {
    /** Enables the component */
    enable: () => void;
    /** Disables the component */
    disable: () => void;
    /** Whether the component is disabled */
    isDisabled: () => boolean;
  };
  
  /**
   * Lifecycle management API
   */
  lifecycle: {
    /** Destroys the component */
    destroy: () => void;
  };
  
  /**
   * Text content management API
   */
  text: {
    /** Sets text content */
    setText: (text: string) => unknown;
    /** Gets text content */
    getText: () => string;
  };
  
  /**
   * Base class name for the Extended FAB
   */
  className: string;
}

/**
 * Base component with element properties
 * 
 * @category Components
 * @internal
 */
interface ComponentWithElements
  extends Pick<ExtendedFabComponent, 'disabled' | 'lifecycle'> {
  /** Subscribes to an event; the API returns the component itself */
  on: (event: string, handler: EventCallback) => unknown;
  
  /** Unsubscribes from an event; the API returns the component itself */
  off: (event: string, handler: EventCallback) => unknown;

  /** Emits an event to the component's subscribers */
  emit?: (event: string, data?: unknown) => unknown;
  
  /** Adds CSS classes; the API returns the component itself */
  addClass: (...classes: string[]) => unknown;
  
  /** The DOM element */
  element: HTMLElement;
  
  /** Icon management */
  icon: {
    /** Sets icon HTML content */
    setIcon: (html: string) => IconManager;
    /** Gets icon HTML content */
    getIcon: () => string;
    /** Gets icon DOM element */
    getElement: () => HTMLElement | null;
  };
  
  /** Text management */
  text: {
    /** Sets text content */
    setText: (text: string) => TextManager;
    /** Gets text content */
    getText: () => string;
    /** Gets text DOM element */
    getElement: () => HTMLElement | null;
  };
  
  /** Gets a class name with component's prefix */
  getClass: (name: string) => string;
}

/**
 * Enhances an Extended FAB component with public API methods
 * 
 * Higher-order function that adds the full public API to the Extended FAB component,
 * exposing methods for changing appearance, handling state, managing position,
 * and controlling the collapse/expand behavior.
 * 
 * @param {ApiOptions} options - API configuration options
 * @returns {Function} Higher-order function that adds API methods to component
 * 
 * @category Components
 * @internal This is an internal utility for the Extended FAB component
 */
export const withAPI = ({ disabled, lifecycle, text, className }: ApiOptions, config: ExtendedFabConfig) => {
  const placement = config.placement === "none" ? undefined : config.placement;
  let previousPosition = config.placement === undefined ? config.position : undefined;
  return (component: ComponentWithElements): ExtendedFabComponent => ({
    ...component,
    element: component.element as HTMLButtonElement,
    
    getValue: () => (component.element as HTMLButtonElement).value,
    
    setValue(value: string) {
      (component.element as HTMLButtonElement).value = value;
      return this;
    },
    
    enable() {
      disabled.enable();
      return this;
    },
    
    isDisabled() {
    
      return disabled.isDisabled();
    
    },

    
    disable() {
      disabled.disable();
      return this;
    },
    
    setIcon(icon: string) {
      component.icon.setIcon(icon);
      return this;
    },
    
    getIcon() {
      return component.icon.getIcon();
    },
    
    setText(newText: string) {
      text.setText(newText);
      return this;
    },
    
    getText() {
      return text.getText();
    },
    
    setPosition(position: string) {
      if (previousPosition && previousPosition !== placement) {
        component.element.classList.remove(...normalizeClasses(`${className}--${previousPosition}`));
      }
      // Also clear the four physical classes for callers that set them directly.
      const positions = ['top-right', 'top-left', 'bottom-right', 'bottom-left'];
      positions.forEach(pos => {
        component.element.classList.remove(`${className}--${pos}`);
      });
      
      // An empty position only clears the previous class.
      if (position) component.element.classList.add(`${className}--${position}`);
      previousPosition = position;
      return this;
    },
    
    getPosition() {
      const positions = ['top-right', 'top-left', 'bottom-right', 'bottom-left'];
      for (const pos of positions) {
        if (component.element.classList.contains(`${className}--${pos}`)) {
          return pos;
        }
      }
      return null;
    },
    
    lower() {
      component.element.classList.add(`${className}--lowered`);
      return this;
    },
    
    raise() {
      component.element.classList.remove(`${className}--lowered`);
      return this;
    },
    
    collapse() {
      component.element.classList.add(`${className}--collapsed`);
      
      // Emit a custom event that can be listened to
      const event = new CustomEvent('collapse', { 
        bubbles: true, 
        cancelable: true 
      });
      component.element.dispatchEvent(event);
      // And through the emitter, which `on()` and <m-extended-fab> listen to:
      // the DOM event alone never left the element's shadow root
      component.emit?.('collapse');
      
      return this;
    },
    
    expand() {
      component.element.classList.remove(`${className}--collapsed`);
      
      // Emit a custom event that can be listened to
      const event = new CustomEvent('expand', { 
        bubbles: true, 
        cancelable: true 
      });
      component.element.dispatchEvent(event);
      component.emit?.('expand');
      
      return this;
    },
    
    // Event methods
    on<K extends keyof ExtendedFabEvents>(event: K, handler: ExtendedFabEvents[K]) {
      component.on(event, handler);
      return this;
    },
    
    off<K extends keyof ExtendedFabEvents>(event: K, handler: ExtendedFabEvents[K]) {
      component.off(event, handler);
      return this;
    },
    
    addClass(...classes: string[]) {
      component.addClass(...classes);
      return this;
    },
    
    destroy() {
      lifecycle.destroy();
    }
  });
};
