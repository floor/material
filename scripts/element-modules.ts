// The module of each element and declaration child in src/elements, read from
// the registry's imports in src/elements/index.ts, so the generated adapters
// can import one component without the registry.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { elements, declarations, SHADOW_BASE_STYLES } from "../src/elements";
import { describe, type ComponentSpec } from "../src/elements/adapter";
import { componentStyles } from "./style-manifest";

const index = readFileSync(resolve(import.meta.dir, "../src/elements/index.ts"), "utf8");
const moduleOf = new Map<string, string>();
for (const [, names, from] of index.matchAll(/^import \{([^}]+)\} from "\.\/([a-z-]+)";$/gm)) {
  for (const name of names.split(",")) moduleOf.set(name.trim(), from);
}

const find = (identifier: string): string => {
  const module = moduleOf.get(identifier);
  if (!module) throw new Error(`${identifier} is not imported by src/elements/index.ts`);
  return module;
};

/** `navigationRail` → `NavigationRail`. A camelCase key such as `textField` becomes `TextField`. */
export const pascal = (name: string): string =>
  name.replace(/(^|-)([a-z])/g, (_, __: string, c: string) => c.toUpperCase());

/** `navigationRail` → `navigationRail`. */
export const camel = (name: string): string => pascal(name).replace(/^[A-Z]/, (c) => c.toLowerCase());

/** Each element: its registry name, its module in src/elements, and its CSS modules. */
export const elementModules = Object.entries(elements).map(([name, element]) => ({
  name,
  module: find(`${camel(name)}Element`),
  styles: [...element.spec.styles],
}));

/** Each declaration child: its registry name and its module in src/elements. */
export const declarationModules = Object.keys(declarations).map((name) => ({ name, module: find(`${name}Declaration`) }));

/** `navigationRailItem` → `navigation-rail-item`: the file name of a generated adapter module. */
export const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * Deprecated elements, keyed by their registry name, with the note their
 * generated adapters carry. The element module holds the same @deprecated
 * note for direct element users; here the replacement is named by the
 * framework's own component, which the caller passes in.
 */
export const elementDeprecations: Record<string, (component: (name: string) => string) => string> = {
  bottomAppBar: (component) =>
    `Material Design 3 Expressive replaces the bottom app bar with the docked toolbar. Use ${component("toolbar")} with variant="docked" placement="bottom" instead. A centred FAB, adding a FAB after creation, a custom transition duration and a custom tag are not yet available on the docked toolbar.`,
  topAppBar: (component) =>
    `Material Design 3 names this the app bar. Use ${component("appBar")} instead.`,
  drawer: (component) =>
    `Material Design 3 names this the navigation drawer. Use ${component("navigationDrawer")} instead. Removal in 4.0.`,
  segmentedButton: (component) =>
    `Use the connected button group (${component("buttonGroup")} with kind="connected") instead; segmented buttons are no longer recommended in M3 Expressive.`,
};

/** Deprecated declaration children, with the note their generated adapters carry. */
export const declarationDeprecations: Record<string, (component: (name: string) => string) => string> = {
  drawerItem: (component) =>
    `Material Design 3 names this the navigation drawer. Use ${component("navigationDrawerItem")} instead. Removal in 4.0.`,
  segment: (component) =>
    `Use ${component("buttonGroupItem")} in a connected button group (${component("buttonGroup")} with kind="connected") instead; segmented buttons are no longer recommended in M3 Expressive.`,
};

/**
 * Declared opt-in entries with an element (`src/components/<name>/element.ts`,
 * shipped as `material/components/<name>/element`). They are outside the
 * registry: each framework's adapter is its own subpath (`material/react/<name>`,
 * one module per entry, its element and its declaration children) and joins no
 * index or JSX map. An element module named as the registry's are
 * (`<name>Element`, `define<Name>`, each child as `<child>Declaration`) has its
 * adapters generated; any other (the scaffold's, whose server writer the
 * adapters call) keeps hand-written ones at the same paths.
 */
export interface OptInElement {
  /** The manifest key, kebab case: `segmented-button`. */
  name: string;
  /** The adapters are generated from the element module, not hand-written. */
  generated: boolean;
  /** Declaration children, registry-style names (`segment`). */
  declarations: string[];
  /**
   * The CSS modules its adapters import, as `material/elements/css/<style>`:
   * the shadow base, then the element's own. A registry module imports the
   * base itself; an opt-in entry's module holds its own CSS only.
   */
  styles: string[];
  /** The element's live properties, for the Svelte component. */
  live: string[];
  configured: string[];
  dependentLive: boolean;
  /** The named slots the element declares, for the Svelte component. */
  slots: readonly string[];
}

export const configuredProps = (spec: ComponentSpec): string[] =>
  [...describe(spec).attributes].filter(([, attribute]) => attribute.written).map(([key]) => key);

export const dependentLive = (spec: ComponentSpec): boolean => {
  const { shadowedBy } = describe(spec);
  return shadowedBy.has("secondValue");
};

export const optInElements: OptInElement[] = await Promise.all(
  Object.entries(componentStyles)
    .filter(([name, entry]) => entry.optIn && !(camel(name) in elements) && existsSync(resolve(import.meta.dir, `../src/components/${name}/element.ts`)))
    .map(async ([name]) => {
      const module = (await import(`../src/components/${name}/element`)) as Record<string, unknown>;
      const element = module[`${camel(name)}Element`] as
        | { spec: ComponentSpec & { styles: readonly string[] } }
        | undefined;
      const generated = element !== undefined && typeof module[`define${pascal(name)}`] === "function";
      return {
        name,
        generated,
        declarations: generated ? Object.keys(module).filter((key) => key.endsWith("Declaration")).map((key) => key.slice(0, -"Declaration".length)) : [],
        styles: generated ? [...SHADOW_BASE_STYLES, ...element.spec.styles] : [],
        live: generated ? Object.keys(element.spec.properties ?? {}) : [],
        configured: generated ? configuredProps(element.spec) : [],
        dependentLive: generated && dependentLive(element.spec),
        slots: generated ? element.spec.slots ?? [] : [],
      };
    }),
);
