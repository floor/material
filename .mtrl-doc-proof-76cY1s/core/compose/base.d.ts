/** Configuration for component creation */
export interface ComponentConfig {
    [key: string]: unknown;
}
/** Basic component interface */
export interface Component {
    /** Component element */
    element: HTMLElement | null;
    /** Component configuration */
    config: ComponentConfig;
    /** Setup method */
    setup: () => Component;
}
/**
 * Creates a basic component with minimal structure
 * @param config
 * @deprecated use `createBase()` to start a component composition. Removal in 4.0.
 */
export declare const createComponent: (config?: object) => Component;
