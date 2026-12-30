import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { isRegenerableGeneratedFile, MATRIX_COMPONENT_PATTERN, SASS_BASELINE_PATH, STYLESHEET_SNAPSHOT_PATH } from "./generated-files";

/** Extract stale component ids from `checkMatrixProvenance`'s failure reason. */
export function parseStaleMatrixComponents(reason: string): string[] {
  const match = /^measurement inputs changed for: (.+)$/.exec(reason.trim());
  if (!match) return [];
  return match[1]!
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

const componentToken = (id: string) => new RegExp(`(?:^|[^a-z0-9-])${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[^a-z0-9-]|$)`);

/**
 * After a failed first matrix:provenance, either return the stale list or
 * allow a remeasure when every named component is already among the touched
 * files. Any other message throws.
 */
export function componentsFromProvenanceFailure(
  detail: string,
  touched: ReadonlySet<string>,
  roster: readonly string[],
): string[] {
  const stale = /^matrix-provenance: (measurement inputs changed for: [\w, -]+)\. Run /m.exec(detail)?.[1];
  if (stale) return parseStaleMatrixComponents(stale);
  const named = roster.filter((id) => componentToken(id).test(detail));
  if (named.length > 0 && named.every((id) => touched.has(id))) return named;
  throw new Error(detail.trim());
}

/** Regenerate `test/styles/full-stylesheet.snapshot.json` from `src/styles/main.scss`. */
export async function regenerateStylesheetSnapshot(cwd: string): Promise<void> {
  const sass = await import("sass");
  const css = sass.compileString('@use "main";', {
    loadPaths: [join(cwd, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;
  const without = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const properties = [...new Set([...without.matchAll(/(--[A-Za-z_][\w-]*)\s*:/g)].map((match) => match[1]!))].sort();
  const selectors: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < without.length; i++) {
    const ch = without[i];
    if (ch === "{") {
      if (depth === 0) {
        const prelude = without.slice(start, i).trim();
        if (prelude) selectors.push(prelude);
      }
      depth++;
      start = i + 1;
    } else if (ch === "}") {
      depth--;
      if (depth < 0) depth = 0;
      start = i + 1;
    }
  }
  const snapshot = { selectors: [...new Set(selectors)].sort(), properties };
  await writeFile(join(cwd, STYLESHEET_SNAPSHOT_PATH), `${JSON.stringify(snapshot, null, 2)}\n`);
}

/**
 * Recompute every non-`main` `sources.*` digest in `sass-config-baseline.json`
 * (`elements`, `themes/*`) using the same expanded Sass compile that
 * `test/styles/sass-config.test.ts` checks. `sources.main` is owned by
 * `pins:update --combined`.
 */
export async function regenerateSassSourceDigests(cwd: string): Promise<boolean> {
  const baselinePath = join(cwd, SASS_BASELINE_PATH);
  const baseline = JSON.parse(await readFile(baselinePath, "utf8")) as {
    sources?: Record<string, string>;
    [key: string]: unknown;
  };
  if (!baseline.sources) return false;
  const sass = await import("sass");
  let changed = false;
  for (const [entry, digest] of Object.entries(baseline.sources)) {
    if (entry === "main") continue;
    const css = sass.compileString(`@use "${entry}";`, {
      loadPaths: [join(cwd, "src/styles")],
      style: "expanded",
      logger: sass.Logger.silent,
    }).css;
    const measured = createHash("sha256").update(css).digest("hex");
    if (measured !== digest) {
      baseline.sources[entry] = measured;
      changed = true;
    }
  }
  if (changed) {
    await writeFile(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
  }
  return changed;
}

async function command(cwd: string, args: string[], allowFailure = false) {
  // Artifact regeneration and its checks both use a fresh pack of the receiving tree.
  const { MTRL_PACKAGE_TARBALL: _externalTarball, ...env } = process.env;
  const child = Bun.spawn(args, { cwd, env, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  if (code !== 0 && !allowFailure) throw new Error(`${args.join(" ")} failed (${code}): ${stderr.trim() || stdout.trim()}`);
  return { stdout, stderr, code };
}

async function git(cwd: string, ...args: string[]): Promise<string> {
  return (await command(cwd, ["git", ...args])).stdout;
}

type Baseline = {
  buildInputs?: Record<string, string>;
  ssr?: {
    rows: { tag: string; attributes: Record<string, string>; children: string }[];
    modes: Record<"inline" | "link", string>;
  };
};

/** Update measured fields on the receiving package while retaining its fixture definitions. */
async function refreshPackedMeasurements(cwd: string): Promise<void> {
  const file = join(cwd, SASS_BASELINE_PATH);
  const baseline = JSON.parse(await readFile(file, "utf8")) as Baseline;
  for (const path of Object.keys(baseline.buildInputs ?? {})) {
    if (!/^(?:bun\.lock|scripts\/[\w./-]+\.ts)$/.test(path) || path.split("/").includes("..")) {
      throw new Error(`Invalid Sass build input ${path}`);
    }
    baseline.buildInputs![path] = createHash("sha256").update(await readFile(join(cwd, path))).digest("hex");
  }
  if (baseline.ssr) {
    const { rows, modes } = baseline.ssr;
    const { createPackageFixture } = await import(pathToFileURL(join(cwd, "scripts/package-fixture.ts")).href) as typeof import("../package-fixture");
    const fixture = await createPackageFixture();
    const random = Math.random;
    try {
      const { renderElement } = await import(pathToFileURL(join(fixture.installed, "dist/ssr/index.js")).href) as typeof import("../../src/ssr");
      Math.random = () => 0.123456;
      for (const mode of ["inline", "link"] as const) {
        const hash = createHash("sha256");
        for (const row of rows) {
          const options = mode === "link" ? { styles: "link", cssBase: "/assets/css" } as const : {};
          hash.update(row.tag + "\0").update(renderElement(row.tag, row.attributes, row.children, options)).update("\0");
        }
        modes[mode] = hash.digest("hex");
      }
    } finally {
      Math.random = random;
      await fixture.cleanup();
    }
  }
  const written = JSON.stringify(baseline, null, 2) + "\n";
  if (written !== await readFile(file, "utf8")) await writeFile(file, written);
}

const pathList = (raw: string) => raw.split("\0").filter(Boolean);
const isMatrixReceipt = (path: string) => path === "conformance/reference.json" || path === "conformance/matrix/index.json";

function measuredRows(text: string): Map<string, unknown> {
  const record = JSON.parse(text) as { component: { properties: { id: string; material?: unknown }[] } };
  return new Map(record.component.properties.map(row => [row.id, row.material ?? null]));
}

export interface ArtifactRefresh {
  paths: string[];
  measuredChanges: { id: string; before: unknown; after: unknown }[];
}

/** Run the receiving tree's generators, then verify the exact generated result. */
export async function regenerateReleaseArtifacts(cwd: string, files: readonly string[]): Promise<ArtifactRefresh> {
  await command(cwd, ["bun", "run", "build"]);
  await command(cwd, ["bun", "run", "pins:update"]);
  await command(cwd, ["bun", "run", "pins:update", "--combined"]);
  if (await Bun.file(join(cwd, SASS_BASELINE_PATH)).exists()) {
    await regenerateSassSourceDigests(cwd);
    await command(cwd, [process.execPath, import.meta.path, "--packed-ssr"]);
  }
  if (await Bun.file(join(cwd, STYLESHEET_SNAPSHOT_PATH)).exists()) {
    await regenerateStylesheetSnapshot(cwd);
  }

  const check = await command(cwd, ["bun", "run", "matrix:provenance"], true);
  const components = new Set(files.map(path => MATRIX_COMPONENT_PATTERN.exec(path)?.[1]).filter((id): id is string => !!id));
  if (check.code !== 0) {
    const detail = `${check.stdout}\n${check.stderr}`;
    const index = Bun.file(join(cwd, "conformance/matrix/index.json"));
    const roster = await index.exists()
      ? (await index.json() as { components: string[] }).components
      : [];
    for (const id of componentsFromProvenanceFailure(detail, components, roster)) components.add(id);
  }
  if (await Bun.file(join(cwd, "conformance/matrix/index.json")).exists()) {
    const { changedComponents } = await import("../conformance/matrix-changes");
    const { readMatrixIndex } = await import("../conformance/matrix-store");
    const { components: ids } = await readMatrixIndex(cwd);
    const parent = await command(cwd, ["git", "rev-parse", "--verify", "HEAD~1"], true);
    const base = parent.code === 0 ? parent.stdout.trim() : undefined;
    for (const id of await changedComponents(cwd, ids, base)) components.add(id);
  }
  if (components.size > 0) {
    const roster = await Bun.file(join(cwd, "conformance/matrix/index.json")).json() as { components: string[] };
    const selected = roster.components.filter(id => components.has(id));
    if (selected.length !== components.size) throw new Error("Cannot regenerate a matrix component outside the receiving roster");
    // Run in ordered batches to bound the number of open fixture results.
    for (let offset = 0; offset < selected.length; offset += 8) {
      const batch = selected.slice(offset, offset + 8).join(",");
      console.log(`Remeasuring matrix components: ${batch}`);
      await command(cwd, ["bun", "run", "conformance", "--matrix", "--jobs=1",
        `--components=${batch}`]);
    }
  }
  // The receiving branch owns its provenance contract, including hashes on older patch lines.
  await command(cwd, ["bun", "run", "matrix:provenance"]);
  await command(cwd, ["bun", "run", "pins:check"]);
  await command(cwd, ["bun", "run", "combined-stylesheet-pins:check"]);
  await command(cwd, ["bun", "run", "styles-package:check"]);
  await command(cwd, ["bun", "test", "--isolate", "test/styles/sass-config.test.ts"]);
  await command(cwd, ["bun", "test", "--isolate", "test/styles/typography-stylesheet.test.ts"]);
  await command(cwd, ["bun", "scripts/ci-checks.ts", "select", "--json"]);

  const paths = [...new Set([...pathList(await git(cwd, "diff", "--name-only", "-z", "HEAD")),
    ...pathList(await git(cwd, "ls-files", "--others", "--exclude-standard", "-z"))])].sort();
  const unexpected = paths.filter(path => !isRegenerableGeneratedFile(path) && !isMatrixReceipt(path));
  if (unexpected.length) throw new Error(`Generation changed unowned files: ${unexpected.join(", ")}`);

  const measuredChanges: ArtifactRefresh["measuredChanges"] = [];
  for (const path of paths.filter(path => MATRIX_COMPONENT_PATTERN.test(path))) {
    const previous = await command(cwd, ["git", "show", `HEAD:${path}`], true);
    const before = previous.code === 0 ? measuredRows(previous.stdout) : new Map<string, unknown>();
    const next = Bun.file(join(cwd, path));
    const after = await next.exists() ? measuredRows(await next.text()) : new Map<string, unknown>();
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      if (!isDeepStrictEqual(before.get(id), after.get(id))) {
        measuredChanges.push({ id, before: before.get(id), after: after.get(id) });
      }
    }
  }
  return { paths, measuredChanges };
}

if (import.meta.main) {
  if (process.argv[2] !== "--packed-ssr") throw new Error("Expected --packed-ssr");
  await refreshPackedMeasurements(process.cwd());
}
