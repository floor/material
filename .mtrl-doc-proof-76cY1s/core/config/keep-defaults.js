import { getComponentDefaults } from "./global.js";
export const keepDefaults = (merged, defaults, componentName) => {
    const target = merged;
    const builtInDefaults = defaults;
    const globalDefaults = getComponentDefaults(componentName);
    const isEnumerable = Object.prototype.propertyIsEnumerable;
    for (const key of Reflect.ownKeys(target)) {
        if (key === "className" || target[key] !== undefined)
            continue;
        const globalValue = isEnumerable.call(globalDefaults, key) ? globalDefaults[key] : undefined;
        target[key] = globalValue === undefined && isEnumerable.call(builtInDefaults, key)
            ? builtInDefaults[key]
            : globalValue;
    }
    return merged;
};
