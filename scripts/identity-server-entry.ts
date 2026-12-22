// scripts/identity-server-entry.ts
/**
 * The catalogue identity gate's rule for a declared opt-in entry's server
 * subpath, `./components/<name>/server`: the module a page imports on the
 * server. Adding the key requires both of its files in the packed tarball and
 * its own `<name>-server:check` script running exactly its own check file, and
 * only an entry the manifest declares opt-in may have one. Each refused shape
 * is a case in test/build/catalogue-server-entry.test.ts; the gate runs this
 * same function over the tarball.
 */
import browserCommandSwitch from "../browser-checks/command-switch.json";

export const SERVER_KEY = /^\.\/components\/([\w-]+)\/server$/;
export const SERVER_MEMBER = /^dist\/components\/([\w-]+)\/server(?:\.js|\.d\.ts)$/;

export interface ServerEntryShipment {
  /** The package's export map. */
  readonly exports: Readonly<Record<string, unknown>>;
  /** The package's scripts. */
  readonly scripts: Readonly<Record<string, unknown>>;
  /** Every member the packed tarball ships, repository paths (`dist/…`). */
  readonly members: ReadonlySet<string>;
  /** The names the style manifest marks opt-in. */
  readonly optIn: ReadonlySet<string>;
}

const targets = (name: string): { types: string; import: string } => ({
  types: `./dist/components/${name}/server.d.ts`,
  import: `./dist/components/${name}/server.js`,
});

/** Every problem with the server subpaths this shipment declares. */
export function serverEntryProblems(shipment: ServerEntryShipment): string[] {
  const problems: string[] = [];
  for (const key of Object.keys(shipment.exports)) {
    const name = SERVER_KEY.exec(key)?.[1];
    if (name === undefined) continue;
    if (!shipment.optIn.has(name)) {
      problems.push(`server subpath ${key} on a component that is not a declared opt-in entry`);
      continue;
    }
    if (JSON.stringify(shipment.exports[key]) !== JSON.stringify(targets(name))) {
      problems.push(`server subpath ${key} must name exactly dist/components/${name}/server.js and its declaration`);
    }
    for (const file of ["server.js", "server.d.ts"]) {
      if (!shipment.members.has(`dist/components/${name}/${file}`)) {
        problems.push(`server subpath ${key} ships without dist/components/${name}/${file}`);
      }
    }
    const spec = `browser-checks/${name}-server.pw.ts`;
    const command = name === "scaffold" ? browserCommandSwitch["scaffold-server:check"].after : `bunx --bun playwright test ${spec}`;
    if (shipment.scripts[`${name}-server:check`] !== command) {
      problems.push(`server subpath ${key} has no ${name}-server:check script running ${spec}`);
    }
  }
  return problems;
}

const writerEffect = (name: string): string => `**/components/${name}/server.js`;

/**
 * A declared opt-in entry's server writer may register on import: the
 * `sideEffects` list may add exactly its `writerEffect` pattern (its
 * `server.js` under any `components/<name>` folder) once for each such entry whose server subpath ships complete. Every preceding effect
 * stays fixed, in order.
 */
export function allowsServerWriterEffects(
  before: unknown,
  after: unknown,
  shipment: ServerEntryShipment,
): boolean {
  if (!Array.isArray(before) || !Array.isArray(after)) return false;
  const added = after.filter(value => !before.includes(value));
  if (!added.length) return false;
  for (const effect of added) {
    const name = /^\*\*\/components\/([\w-]+)\/server\.js$/.exec(String(effect))?.[1];
    if (name === undefined || effect !== writerEffect(name)) return false;
    const key = `./components/${name}/server`;
    const entry = shipment.exports[key];
    if (!shipment.optIn.has(name) || JSON.stringify(entry) !== JSON.stringify(targets(name)) ||
      serverEntryProblems({ ...shipment, exports: { [key]: entry } }).length !== 0 ||
      after.filter(value => value === effect).length !== 1) return false;
  }
  return JSON.stringify(before) === JSON.stringify(after.filter(value => !added.includes(value)));
}
