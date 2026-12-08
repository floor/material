/**
 * Checks if a value is a plain object
 * @param value
 * @deprecated use a null and type check with `Object.getPrototypeOf()` to test for a plain object. Removal in 4.0.
 */
export declare const isObject: (value: unknown) => value is Record<string, unknown>;
/**
 * Accesses a nested property of an object using a string path
 * @param obj
 * @param path
 * @deprecated use property access or explicit traversal of the path. Removal in 4.0.
 */
export declare const byString: <T extends object, R = unknown>(obj: T, path: string) => R | undefined;
