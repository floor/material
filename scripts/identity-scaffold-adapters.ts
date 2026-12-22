/**
 * A declared opt-in entry's adapters ship only the files each export names:
 * `./{react,vue,solid}/<name>` with its module and declaration, and
 * `./svelte/<name>` with its `.svelte` component, and `./svelte/<child>` for
 * each declaration child. The scaffold was the first;
 * every opt-in entry the manifest declares takes the same exact shape.
 */
import { optInElements } from "./element-modules";

const pascal = (name: string): string => name.replace(/(^|-)([a-z])/g, (_, __: string, c: string) => c.toUpperCase());

/** Declaration child name → the opt-in entry that owns it (`segment` → `segmented-button`). */
const declarationParent = new Map<string, string>();
for (const entry of optInElements) {
  if (!entry.generated) continue;
  for (const child of entry.declarations) declarationParent.set(child, entry.name);
}

const adapterTargets = (name: string): Record<string, Record<string, string>> => {
  const svelte = `./dist/svelte/${pascal(name)}.svelte`;
  return {
    [`./react/${name}`]: { types: `./dist/react/${name}.d.ts`, import: `./dist/react/${name}.js` },
    [`./vue/${name}`]: { types: `./dist/vue/${name}.d.ts`, import: `./dist/vue/${name}.js` },
    [`./solid/${name}`]: { types: `./dist/solid/${name}.d.ts`, import: `./dist/solid/${name}.js` },
    [`./svelte/${name}`]: { types: `${svelte}.d.ts`, svelte, import: svelte },
  };
};

/** The browser check an entry's adapters need: `<name>-adapters:check`. */
export const adaptersCheck = (name: string): string => `${name}-adapters:check`;
// The scaffold adapter check has no spec yet.
const checkCommand = (name: string): string => name === "scaffold"
  ? "bun run scripts/check-scaffold-adapters.ts"
  : `bunx --bun playwright test browser-checks/${name}-adapters.pw.ts`;

interface AdapterShipment {
  readonly baseExports: Readonly<Record<string, unknown>>;
  readonly exports: Readonly<Record<string, unknown>>;
  readonly scripts: Readonly<Record<string, unknown>>;
  readonly members: ReadonlySet<string>;
  readonly optIn: ReadonlySet<string>;
}

/** Nothing is admitted until the export, members and browser oracles agree. */
export function optInAdapterAdditions(shipment: AdapterShipment) {
  const keys = new Set<string>();
  const members = new Set<string>();
  const checks = new Set<string>();
  const problems: string[] = [];
  const named = /^\.\/(?:react|vue|solid|svelte)\/([\w-]+)$/;
  for (const key of Object.keys(shipment.exports)) {
    const name = named.exec(key)?.[1];
    if (name === undefined || Object.hasOwn(shipment.baseExports, key)) continue;
    const parent = key.startsWith("./svelte/") ? declarationParent.get(name) : undefined;
    if (parent !== undefined) {
      const component = `./dist/svelte/${pascal(name)}.svelte`;
      const targets = { types: `${component}.d.ts`, svelte: component, import: component };
      const files = [`dist/svelte/${pascal(name)}.svelte`, `dist/svelte/${pascal(name)}.svelte.d.ts`];
      if (!shipment.optIn.has(parent)) {
        problems.push(`adapter ${key} is not a declared opt-in entry's`);
      } else if (JSON.stringify(shipment.exports[key]) !== JSON.stringify(targets)) {
        problems.push(`${name} adapter ${key} must have its declared opt-in export targets`);
      } else if (shipment.scripts[adaptersCheck(parent)] !== checkCommand(parent)) {
        problems.push(`${name} adapter ${key} needs ${adaptersCheck(parent)} running its browser check`);
      } else if (files.some(path => !shipment.members.has(path))) {
        problems.push(`${name} adapter ${key} is missing a declared packed member`);
      } else {
        keys.add(key);
        checks.add(adaptersCheck(parent));
        for (const file of files) members.add(file);
      }
      continue;
    }
    if (!shipment.optIn.has(name)) {
      problems.push(`adapter ${key} is not a declared opt-in entry's`);
      continue;
    }
    const targets = adapterTargets(name)[key]!;
    const files = [...new Set(Object.values(targets).map(path => path.slice(2)))];
    if (JSON.stringify(shipment.exports[key]) !== JSON.stringify(targets)) {
      problems.push(`${name} adapter ${key} must have its declared opt-in export targets`);
    } else if (shipment.scripts[adaptersCheck(name)] !== checkCommand(name)) {
      problems.push(`${name} adapter ${key} needs ${adaptersCheck(name)} running its browser check`);
    } else if (files.some(path => !shipment.members.has(path))) {
      problems.push(`${name} adapter ${key} is missing a declared packed member`);
    } else {
      keys.add(key);
      checks.add(adaptersCheck(name));
      for (const file of files) members.add(file);
    }
  }
  return { keys, members, checks, problems };
}
