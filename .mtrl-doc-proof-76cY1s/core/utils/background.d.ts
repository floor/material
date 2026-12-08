/** Result interface for background color lookup */
export interface BackgroundResult {
    /** The computed background color value */
    color: string;
    /** The element from which the color was obtained */
    element: HTMLElement | null;
}
/**
 * Gets the computed background color of an element or its ancestors.
 * @param element
 * @deprecated use `getComputedStyle()` to read background colors up the ancestor chain. Removal in 4.0.
 */
export declare const getInheritedBackground: (element: HTMLElement, maxDepth?: number) => BackgroundResult;
export default getInheritedBackground;
