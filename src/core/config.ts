// src/core/config.ts

/**
 * Default class and CSS custom-property prefix shipped in 3.x.
 *
 * The default `'mtrl'` prefix is deprecated and keeps working throughout 3.x.
 * Use the `m-` prefix instead.
 */
export const DEFAULT_CLASS_PREFIX = 'mtrl';

/**
 * Active library class and CSS custom-property prefix used by all components.
 *
 * Call {@link setPrefix} once before creating any component or element to
 * switch to the `m` prefix alongside `material/styles/m` and
 * `material/elements/styles-m`. The default `'mtrl'` value is deprecated and
 * keeps working throughout 3.x. Use the `m-` prefix instead.
 */
export let PREFIX: string = DEFAULT_CLASS_PREFIX;

const VALID_PREFIX = /^[a-zA-Z][\w-]*$/;
let prefixLocked = false;

/** Marks the active prefix as in use so later `setPrefix()` calls cannot produce mixed DOM. */
export const markPrefixUsed = (): void => {
  prefixLocked = true;
};

/**
 * Sets the library class and CSS custom-property prefix for all subsequently
 * created factories, custom elements, and SSR output. Must be called before
 * creating any component or element; calling with a different prefix afterwards
 * throws an Error to prevent mixed-prefix DOM. Pair with `@use "material/styles/m"`
 * and `material/elements/styles-m`.
 *
 * @param prefix - Non-empty CSS identifier prefix (e.g. `'m'`).
 */
export function setPrefix(prefix: string): void {
  if (!VALID_PREFIX.test(prefix)) {
    throw new RangeError(`Invalid prefix "${prefix}": expected a CSS identifier matching ${VALID_PREFIX}`);
  }
  if (prefix === PREFIX) return;
  if (prefixLocked) {
    throw new Error(`setPrefix("${prefix}") must be called before creating any component or element (active prefix is "${PREFIX}")`);
  }
  PREFIX = prefix;
}

/**
 * Returns the active library class and CSS custom-property prefix.
 */
export const getPrefix = (): string => PREFIX;

/**
 * Gets a prefixed component class name
 * @param type - Component type
 * @returns Prefixed class name
 */
export const getComponentClass = (type: string): string => `${PREFIX}-${type}`;

/**
 * Gets a BEM modifier class name
 * @param baseClass - Base class name
 * @param modifier - Modifier name
 * @returns Modifier class name
 */
export const getModifierClass = (baseClass: string, modifier: string): string => `${baseClass}--${modifier}`;

/**
 * Gets a BEM element class name
 * @param baseClass - Base class name
 * @param element - Element name
 * @returns Element class name
 */
export const getElementClass = (baseClass: string, element: string): string => `${baseClass}__${element}`;


/**
 * Theme configuration interface
 */
export interface ThemeConfig {
  /**
   * Theme name
   */
  name: string;
  
  /**
   * Theme CSS variables
   */
  variables: Record<string, string>;
  
  /**
   * Theme variants
   */
  variants: Record<string, unknown>;
}

/**
 * Component configuration interface
 */
export interface ComponentConfig {
  prefix: string;
  type: string;
  baseClass: string;
  getClass: () => string;
  getModifierClass: (modifier: string) => string;
  getElementClass: (element: string) => string;
  withTheme: (theme: string) => ThemedComponentConfig;
  withVariants: (...variants: string[]) => VariantComponentConfig;
  withStates: (...states: string[]) => StateComponentConfig;
}

/**
 * Themed component configuration interface
 */
export interface ThemedComponentConfig extends ComponentConfig {
  theme: string;
  getThemeClass: (variant: string) => string;
  getCssVariables: () => Record<string, string>;
}

/**
 * Variant component configuration interface
 */
export interface VariantComponentConfig extends ComponentConfig {
  variants: string[];
  hasVariant: (variant: string) => boolean;
  getVariantClass: (variant: string) => string | null;
}

/**
 * State component configuration interface
 */
export interface StateComponentConfig extends ComponentConfig {
  states: string[];
  getStateClass: (state: string) => string | null;
}

// `createComponentConfig` was here, and so was `createThemedComponent` below.
//
// Neither was in the core barrel and nothing imported them, so neither was
// reachable from the package or from inside it. The name was also taken twice:
// the live `createComponentConfig` is in core/config/component.ts, has 44
// callers and is what `mtrl` exports. Two functions under one name, one of
// them dead, is the duplication F27 names.
//
// The types they returned -- ComponentConfig, ThemedComponentConfig and the
// rest -- stay: those are in the barrel and are public.


/**
 * CSS class generation utilities
 */
export const classNames = {
  /**
   * Creates a BEM-style class name
   * @param block - Block name
   * @param element - Element name
   * @param modifier - Modifier name
   * @returns BEM class name
   */
  bem: (block: string, element?: string, modifier?: string): string => {
    let className = block;
    if (element) className += `-${element}`;
    if (modifier) className += `--${modifier}`;
    return className;
  },

  /**
   * Joins class names, filtering out falsy values
   * @param classes - Class names to join
   * @returns Joined class names
   */
  join: (...classes: (string | undefined | null | false)[]): string => 
    classes.filter(Boolean).join(' ')
};
