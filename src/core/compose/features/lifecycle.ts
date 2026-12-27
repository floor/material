// src/core/compose/features/lifecycle.ts

import { getCleanup } from '../cleanup';
import { addListener, emitListeners, removeListener, type ListenerMap } from './events';
import { BaseComponent, ElementComponent } from '../component';

/**
 * Component managers that can be passed to lifecycle
 */
export interface ComponentManagers {
  events?: {
    destroy: () => void;
  };
  text?: {
    getElement: () => HTMLElement | null;
  };
  icon?: {
    getElement: () => HTMLElement | null;
  };
  [key: string]: unknown;
}

// Text and icon managers have the same teardown contract.
function removeManagedElement(manager: unknown): void {
  if (manager && typeof manager === 'object' &&
      'getElement' in manager && typeof manager.getElement === 'function') {
    const element = manager.getElement();
    if (element) element.remove();
  }
}

/**
 * Lifecycle methods interface
 */
export interface Lifecycle {
  /**
   * The handler runs only if you call `lifecycle.mount()` yourself.
   * @param handler - Function to call on mount
   * @returns Unsubscribe function
   * @deprecated use explicit setup after inserting the component's element. Removal in 4.0.
   */
  onMount: (handler: () => void) => () => void;
  
  /**
   * Registers a handler for the unmount event.
   * @param handler - Function to call on unmount
   * @returns Unsubscribe function
   * @deprecated use explicit cleanup when removing the component's element. Removal in 4.0.
   */
  onUnmount: (handler: () => void) => () => void;
  
  /**
   * Sets the mount flag and emits the mount event.
   * @deprecated use `parent.append(component.element)` to attach the component. Removal in 4.0.
   */
  mount: () => void;
  
  /**
   * Clears the mount flag and emits the unmount event. Call `destroy()` to release component resources.
   * @deprecated use `component.element.remove()` to detach the component. Removal in 4.0.
   */
  unmount: () => void;
  
  /**
   * Checks the flag set by `mount()`.
   * @deprecated use `component.element.isConnected` to check DOM attachment. Removal in 4.0.
   */
  isMounted: () => boolean;
  
  /**
   * Destroys the component
   */
  destroy: () => void;
}

/**
 * Component with lifecycle capabilities
 */
export interface LifecycleComponent extends BaseComponent {
  lifecycle: Lifecycle;
}

/**
 * Adds lifecycle management to a component
 * 
 * @returns Function that enhances a component with lifecycle management
 */
export const withLifecycle = () => 
  // The element and its destroy are optional: a component without them still gets a lifecycle.
  <T extends BaseComponent & Partial<Pick<ElementComponent, 'element' | 'destroy'>>>(
    component: T
  ): T & LifecycleComponent => {
    const resources = getCleanup(component);
    let mounted = false;
    let destroyed = false;
    const destroyElement = component.destroy?.bind(component);
    let listeners: ListenerMap | undefined;
    const subscribe = (event: string, handler: () => void) => {
      if (destroyed) return () => {};
      addListener(listeners ??= new Map(), event, handler);
      // The disposer needs only this map, not the component's lifetime.
      return removeListener.bind(undefined, listeners, event, handler);
    };
    const clear = () => {
      listeners?.clear();
      listeners = undefined;
    };
    resources.add(clear);

    // Standalone rather than a method: around twenty feature wrappers save
    // `lifecycle.destroy` and call it back as a plain function, which leaves
    // `this` undefined. Closing over `unmount` keeps destroy independent of
    // its receiver, so it works however it is called.
    const unmount = () => {
      if (mounted) {
        mounted = false;
        if (listeners) emitListeners(listeners, 'unmount');
        // A listener can destroy the component during unmount.
        listeners?.clear();
      }
    };

    const lifecycle: Lifecycle = {
      // Mount/Unmount state management
      onMount: handler => subscribe('mount', handler),
      onUnmount: handler => subscribe('unmount', handler),
      
      mount: () => {
        if (!mounted && !destroyed) {
          mounted = true;
          if (listeners) emitListeners(listeners, 'mount');
        }
      },

      unmount,

      isMounted: () => mounted,

      // Cleanup and destruction
      destroy: () => {
        if (destroyed) return;
        destroyed = true;
        // First trigger unmount
        unmount();

        clear();
        resources.destroy();

        if ('events' in component) {
          const { events } = component;
          if (events && typeof events === 'object' &&
              'destroy' in events && typeof events.destroy === 'function') {
            events.destroy();
          }
        }
        if ('text' in component) removeManagedElement(component.text);
        if ('icon' in component) removeManagedElement(component.icon);

        // Remove the main element
        if (destroyElement) destroyElement();
        else component.element?.remove();
      }
    };

    return {
      ...component,
      lifecycle
    };
  };