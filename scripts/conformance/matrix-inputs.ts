import { readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import { componentStyles } from "../style-manifest";
import { entries } from "./entries";
import { canonicalJson, sha256, sourceFiles } from "./matrix-hash";
import type { FixtureBinding } from "./matrix-types";

const aliases: Record<string, string> = {
  "app-bar": "top-app-bar", "navigation-drawer": "drawer", radio: "radios",
  "date-picker": "datepicker", "time-picker": "timepicker",
};
const componentName = (id: string): string => aliases[id] ?? id;
const words = /(?:mtrl-|\}-)([\w-]+)/g;
const imports = /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\(\s*|@(?:use|forward|import)\s+)["']([^"']+)["']/g;
const buildInputs = ["bun.lock", "tsconfig.json", "scripts/build.ts", "scripts/style-manifest.ts"];
const reportOnly = new Set([
  "check.ts", "coverage.ts", "determinism.ts", "firefox.ts", "rtl.ts", "rtl-bindings.ts",
  "matrix-store.ts", "matrix-hash.ts", "matrix-inputs.ts", "matrix-plants.ts",
  "matrix-migrate.ts", "matrix-changes.ts", "run.ts", "reference-pin.ts", "m3-bindings.ts",
]);

type BindingReader = { bindings: FixtureBinding[]; matrixRowId: (component: string, key: string) => string };
export async function matrixBindings(root: string): Promise<BindingReader> {
  return import(join(root, "scripts/conformance/matrix-bindings.ts")) as Promise<BindingReader>;
}

/** The build inputs and their local imports, in shared hashing order. */
export async function matrixBuildInputs(read: (path: string) => Promise<Buffer | null>): Promise<[string, Buffer][]> {
  const buildFiles = new Set(buildInputs);
  const files: [string, Buffer][] = [];
  for (const path of buildFiles) {
    const bytes = await read(path);
    if (!bytes) continue;
    files.push([path, bytes]);
    if (!path.endsWith(".ts")) continue;
    for (const [, target] of bytes.toString("utf8").matchAll(imports)) {
      if (!target!.startsWith(".")) continue;
      const dependency = posix.normalize(posix.join(posix.dirname(path), target!));
      if (dependency.startsWith("scripts/")) {
        buildFiles.add(dependency.endsWith(".ts") ? dependency : `${dependency}.ts`);
      }
    }
  }
  return files;
}

/** The fixture support files shared by the component guard and case planner. */
export async function matrixFixtureInputs(root: string, reader: BindingReader): Promise<string[]> {
  const fixtures = new Set(reader.bindings.map(binding => `${entries.get(binding.fixture) ?? binding.fixture}.ts`));
  return (await sourceFiles(root, "scripts/conformance")).filter(path => {
    // Generated bindings already bind each component's table output and pinned values.
    if (path.startsWith("scripts/conformance/token-tables/")) return false;
    // The md3.io exporter reads the records; it is not a measurement input and must not
    // rehash every page when its wording changes.
    if (path.startsWith("scripts/conformance/md3io/")) return false;
    const name = posix.basename(path);
    return !fixtures.has(name) && !reportOnly.has(name) && !name.endsWith("-bindings.ts");
  });
}

/** Hash the component scope, its dependency closure, and the inputs common to every measurement. */
export async function matrixInputs(root: string, reader: BindingReader): Promise<Map<string, string>> {
  const members = new Set(reader.bindings.map(binding => componentName(binding.id)));
  const longest = [...members].sort((a, b) => b.length - a.length);
  const owners = new Map<string, string>();
  const dependencies = new Map([...members].map(owner => [owner, new Set<string>()]));
  const shared: [string, string][] = [];
  const owned = new Map<string, [string, string][]>();
  const files = await sourceFiles(root);
  for (const path of files) {
    const raw = /^src\/components\/([^/]+)\//.exec(path)?.[1] ??
      /^src\/(?:styles\/)?elements\/_?([^/.]+)\.(?:scss|ts)$/.exec(path)?.[1] ??
      /^src\/styles\/components\/_([^/.]+)\.scss$/.exec(path)?.[1];
    if (raw && members.has(componentName(raw))) owners.set(path, componentName(raw));
  }

  for (const owner of members) {
    for (const dep of componentStyles[owner]?.dependencies ?? []) {
      if (members.has(dep)) dependencies.get(owner)!.add(dep);
    }
  }

  for (const path of files) {
    const bytes = await readFile(join(root, path));
    const input: [string, string] = [path, sha256(bytes)];
    const owner = owners.get(path);
    if (!owner) {
      shared.push(input);
      continue;
    }
    const group = owned.get(owner) ?? [];
    group.push(input);
    owned.set(owner, group);
    const text = bytes.toString("utf8");
    // Literal imports identify components across TS and Sass folders, including
    // element wrappers. Nonliteral imports and barrels are conservative fan-outs.
    const add = (dep: string) => {
      if (members.has(dep) && owner !== dep) dependencies.get(owner)!.add(dep);
    };
    for (const [, target] of text.matchAll(imports)) {
      if (!target!.startsWith(".")) {
        if (path.endsWith(".scss")) {
          const sassName = posix.basename(target!).replace(/^_/, "").replace(/\.scss$/, "");
          add(componentName(sassName));
        }
        continue;
      }
      const pathTo = posix.normalize(posix.join(posix.dirname(path), target!));
      const match = /^src\/components\/([^/.]+)\/|^src\/(?:styles\/)?(?:components|elements)\/_?([^/.]+?)(?:\.(?:scss|ts))?$/.exec(pathTo);
      const dependency = match?.[1] ?? match?.[2];
      if (dependency && dependency !== "index") add(componentName(dependency));
      else if (/^src(?:\/index(?:\.ts)?|\/(?:components|elements)(?:\/index(?:\.ts)?)?)?$/.test(pathTo)) {
        for (const member of members) add(member);
      }
    }
    if (/\b(?:import|require)\(\s*(?!["'\s])/.test(text)) {
      for (const member of members) add(member);
    }
    // A cross-component class in a Sass rule can change either component's
    // paint, even if neither stylesheet imports the other.
    if (path.endsWith(".scss")) {
      for (const [, name] of text.matchAll(words)) {
        const dep = longest.find(member => name === member || name!.startsWith(`${member}-`) || name!.startsWith(`${member}__`));
        if (dep && dep !== owner) {
          add(dep);
          dependencies.get(dep)!.add(owner);
        }
      }
    }
  }

  const build = await matrixBuildInputs(async path => {
    const file = Bun.file(join(root, path));
    return await file.exists() ? Buffer.from(await file.arrayBuffer()) : null;
  });
  for (const [path, bytes] of build) shared.push([path, sha256(bytes)]);

  for (const path of await matrixFixtureInputs(root, reader)) {
    shared.push([path, sha256(await readFile(join(root, path)))]);
  }

  const read = async (name: string) => Bun.file(join(root, "conformance", name)).json() as Promise<Record<string, unknown>>;
  const [{ materialCommit: _publication, measured: _date, ...reference }, overrides, specs] = await Promise.all([
    read("reference.json"), read("overrides.json"), read("spec-values.json"),
  ]);
  const manifest = await Bun.file(join(root, "package.json")).json() as Record<string, unknown>;
  const resolution = Object.fromEntries(["exports", "imports", "main", "module", "type", "sideEffects"].map(key => [key, manifest[key]]));
  // Publication metadata belongs to the matrix header. Shared reference pins
  // and the row citations below still bind the measurements to their inputs.
  const common = sha256(canonicalJson({ schema: 2, files: shared, reference, resolution }));

  return new Map(await Promise.all(reader.bindings.map(async binding => {
    const owner = componentName(binding.id);
    const entry = entries.get(binding.fixture) ?? binding.fixture;
    const fixture = await readFile(join(root, "scripts/conformance", `${entry}.ts`));
    const closure = new Set([owner]);
    for (const candidate of closure) for (const dep of dependencies.get(candidate) ?? []) closure.add(dep);
    const selected = [...closure].sort().map(key => [key, owned.get(key) ?? []]);
    const citations = binding.rows.map(row => {
      const id = reader.matrixRowId(binding.id, row.key);
      return [id, overrides[id] ?? null, specs[id] ?? null];
    });
    return [binding.id, sha256(canonicalJson({ common, selected, fixture: sha256(fixture), binding, citations }))] as const;
  })));
}
