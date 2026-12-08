type ThemeChangeCallback = () => void;
/** Subscribe to theme changes in one document. */
export declare const onThemeChange: (callback: ThemeChangeCallback, owner?: Document) => (() => void);
/** Follow a factory root’s theme when it moves, including moves that keep the same size. */
export declare const trackElementTheme: (element: Element, callback: ThemeChangeCallback) => {
    sync: () => void;
    destroy(): void;
};
/**
 * Gets a theme color from CSS variables, with optional alpha/opacity support.
 * @param varName
 */
export declare function getThemeColor(varName: string, options?: {
    alpha?: number;
    fallback?: string;
    element?: Element | null;
    /**
 * @deprecated The subscription this makes cannot be removed. Use
 * `onThemeChange(callback)`, which returns its removal.
 */
    onThemeChange?: ThemeChangeCallback;
}): string;
export {};
