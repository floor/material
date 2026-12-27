// src/core/compose/features/events.ts
/**
 * @module core/compose/features
 */

import { getCleanup } from '../cleanup';
import type { EventCallback } from '../../state/emitter';
import { BaseComponent } from '../component';

/**
 * A component's events, by name: each one's handler. Without a map a
 * component takes any event name, and its handlers get `unknown` payloads.
 */
export type EventMap<E> = { [K in keyof E]: EventCallback };

/** The map of a component that does not name its events. */
export type AnyEvents = Record<string, EventCallback>;

/**
 * Component with event capabilities
 */
export interface EventComponent<E extends EventMap<E> = AnyEvents> extends BaseComponent {
  /**
   * Subscribe to an event
   * @param event - Event name
   * @param handler - Event handler
   * @returns Component instance for chaining
   */
  // `this`, not EventComponent: these return the component they were
  // called on, which by then carries every feature applied so far.
  // Declared as the narrow interface, chaining threw the rest away.
  on<K extends keyof E & string>(event: K, handler: E[K]): this;
  
  /**
   * Unsubscribe from an event
   * @param event - Event name
   * @param handler - Event handler
   * @returns Component instance for chaining
   */
  off<K extends keyof E & string>(event: K, handler: E[K]): this;
  
  /**
   * Emit an event
   * @param event - Event name
   * @param data - Event data
   * @returns Component instance for chaining
   */
  emit(event: string, data?: unknown): this;
}

// Composition shares these operations, never the maps. A listener can add
// or remove handlers during dispatch without changing its current snapshot.
export type ListenerMap = Map<string, EventCallback[]>;

export function addListener(listeners: ListenerMap, event: string, handler: EventCallback): void {
  const current = listeners.get(event);
  listeners.set(event, current ? [...current, handler] : [handler]);
}

export function removeListener(listeners: ListenerMap, event: string, handler: EventCallback): void {
  const current = listeners.get(event);
  if (current) listeners.set(event, current.filter(cb => cb !== handler));
}

export function emitListeners(listeners: ListenerMap, event: string, ...args: unknown[]): void {
  listeners.get(event)?.forEach(cb => {
    try {
      cb(...args);
    } catch (error) {
      console.error(`A listener for "${event}" threw:`, error);
    }
  });
}

/**
 * Adds event handling capabilities to a component
 * Returns event system ready to use immediately
 *
 * `withEvents<Events>()` names the component's events: `on` and
 * `off` then check each name and its handler's payload.
 *
 * @returns Function that enhances a component with event capabilities
 */
export const withEvents = <E extends EventMap<E> = AnyEvents>() =>
  <T extends BaseComponent>(component: T): T & EventComponent<E> => {
    let listeners: ListenerMap | undefined;
    const resources = getCleanup(component);
    resources.add(() => {
      listeners?.clear();
      listeners = undefined;
    });

    return {
      ...component,
      on<K extends keyof E & string>(event: K, handler: E[K]) {
        if (!resources.destroyed) addListener(listeners ??= new Map(), event, handler);
        return this;
      },

      off<K extends keyof E & string>(event: K, handler: E[K]) {
        if (listeners) removeListener(listeners, event, handler);
        return this;
      },

      emit(event: string, data?: unknown) {
        if (listeners) emitListeners(listeners, event, data);
        return this;
      }
    };
  };