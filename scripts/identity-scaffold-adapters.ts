/** The scaffold's opt-in adapters ship only the files each export names. */
const adapterTargets = {
  "./react/scaffold": { types: "./dist/react/scaffold.d.ts", import: "./dist/react/scaffold.js" },
  "./vue/scaffold": { types: "./dist/vue/scaffold.d.ts", import: "./dist/vue/scaffold.js" },
  "./solid/scaffold": { types: "./dist/solid/scaffold.d.ts", import: "./dist/solid/scaffold.js" },
  "./svelte/scaffold": {
    types: "./dist/svelte/Scaffold.svelte.d.ts",
    svelte: "./dist/svelte/Scaffold.svelte",
    import: "./dist/svelte/Scaffold.svelte",
  },
} as const;

export const scaffoldAdaptersCheck = "scaffold-adapters:check";
const checkCommand = "bun run scripts/check-scaffold-adapters.ts";

interface AdapterShipment {
  readonly baseExports: Readonly<Record<string, unknown>>;
  readonly exports: Readonly<Record<string, unknown>>;
  readonly scripts: Readonly<Record<string, unknown>>;
  readonly members: ReadonlySet<string>;
  readonly optIn: ReadonlySet<string>;
}

/** Nothing is admitted until the export, members and browser oracles agree. */
export function scaffoldAdapterAdditions(shipment: AdapterShipment) {
  const keys = new Set<string>();
  const members = new Set<string>();
  const problems: string[] = [];
  for (const [key, targets] of Object.entries(adapterTargets)) {
    if (!Object.hasOwn(shipment.exports, key) || Object.hasOwn(shipment.baseExports, key)) continue;
    const files = [...new Set(Object.values(targets).map(path => path.slice(2)))];
    if (!shipment.optIn.has("scaffold") || JSON.stringify(shipment.exports[key]) !== JSON.stringify(targets)) {
      problems.push(`scaffold adapter ${key} must have its declared opt-in export targets`);
    } else if (shipment.scripts[scaffoldAdaptersCheck] !== checkCommand) {
      problems.push(`scaffold adapter ${key} needs ${scaffoldAdaptersCheck} running its browser check`);
    } else if (files.some(path => !shipment.members.has(path))) {
      problems.push(`scaffold adapter ${key} is missing a declared packed member`);
    } else {
      keys.add(key);
      for (const file of files) members.add(file);
    }
  }
  return { keys, members, problems };
}
