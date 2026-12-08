import { BaseComponent, ElementComponent } from "../component.js";
/** Component managers that can be passed to lifecycle */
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
/** Lifecycle methods interface */
export interface Lifecycle {
    /**
 * The handler runs only if you call `lifecycle.mount()` yourself.
 * @param handler
 * @deprecated use explicit setup after inserting the component's element. Removal in 4.0.
 */
    onMount: (handler: () => void) => () => void;
    /**
 * Registers a handler for the unmount event.
 * @param handler
 * @deprecated use explicit cleanup when removing the component's element. Removal in 4.0.
 */
    onUnmount: (handler: () => void) => () => void;
    /**
 * Sets the mount flag and emits the mount event.
 * @deprecated use `parent.append(component.element)` to attach the component. Removal in 4.0.
 */
    mount: () => void;
    /**
 * Clears the mount flag and emits the unmount event.
 * @deprecated use `component.element.remove()` to detach the component. Removal in 4.0.
 */
    unmount: () => void;
    /**
 * Checks the flag set by `mount()`.
 * @deprecated use `component.element.isConnected` to check DOM attachment. Removal in 4.0.
 */
    isMounted: () => boolean;
    /** Destroys the component */
    destroy: () => void;
}
/** Component with lifecycle capabilities */
export interface LifecycleComponent extends BaseComponent {
    lifecycle: Lifecycle;
}
/** Adds lifecycle management to a component */
export declare const withLifecycle: () => <T extends BaseComponent & Partial<Pick<ElementComponent, "element" | "destroy">>>(component: T) => T & LifecycleComponent;
