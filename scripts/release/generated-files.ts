import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ciMemberships, ciRegistrationsChanged, componentCheckNames, jsonObject, mergeCiRegistrations, mergeComponentChecks,
  mergePackageRegistrations, packageCheckScripts, packageWithoutCheckScripts, registrationRunners, requireReceivingBuildCommands,
} from "./release-registrations";

export const SASS_BASELINE_PATH = "scripts/fixtures/sass-config-baseline.json";
export const STYLESHEET_SNAPSHOT_PATH = "test/styles/full-stylesheet.snapshot.json";
export const MATRIX_COMPONENT_PATTERN = /^conformance\/matrix\/(?!index\.json$)([^/]+)\.json$/;
const CHECK_MANIFEST = /^scripts\/ci-checks\/[\w-]+\.json$/;
const PACKAGE = "package.json";
const CI_CHECKS = "scripts/ci-checks.ts";
const MATRIX_INDEX = "conformance/matrix/index.json";
const BASELINE_MAPS = ["buildInputs", "sources", "payloads"] as const;

export function isRegenerableGeneratedFile(file: string): boolean {
  return file === SASS_BASELINE_PATH || file === STYLESHEET_SNAPSHOT_PATH || MATRIX_COMPONENT_PATTERN.test(file);
}

function isRegistrationFile(file: string): boolean {
  return file === PACKAGE || file === CI_CHECKS || CHECK_MANIFEST.test(file);
}

async function git(cwd: string, args: string[], accept = [0]): Promise<string | undefined> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, error, code] = await Promise.all([
    new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited,
  ]);
  if (!accept.includes(code)) throw new Error(`git ${args.join(" ")}: ${error.trim() || out.trim()}`);
  return code === 0 ? out : undefined;
}

async function mergeText(cwd: string, base: string, target: string, source: string, label: string): Promise<string> {
  const scratch = await mkdtemp(join(tmpdir(), "mtrl-release-merge-"));
  try {
    const paths = ["target", "base", "source"].map(name => join(scratch, name));
    await Promise.all([target, base, source].map((text, index) => writeFile(paths[index]!, text)));
    const output = await git(cwd, ["merge-file", "-p", ...paths], [0, 1]);
    if (output === undefined) throw new Error(`${label}: source conflict outside the generated fields`);
    return output;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** Merge the fixture definitions and key inventory independently of the measured digests. */
async function baselineInputs(cwd: string, baseText: string, targetText: string, sourceText: string): Promise<string> {
  const base = jsonObject(baseText, SASS_BASELINE_PATH);
  const target = jsonObject(targetText, SASS_BASELINE_PATH);
  const source = jsonObject(sourceText, SASS_BASELINE_PATH);
  if (!base.payloads || !target.payloads || !source.payloads) return targetText;
  const ordered = (previous: ReturnType<typeof jsonObject>, next: ReturnType<typeof jsonObject>) =>
    Object.fromEntries([...new Set([...Object.keys(previous), ...Object.keys(next)])]
      .filter(key => Object.hasOwn(next, key))
      .map(key => [key, next[key]]));
  const measurements = new Set<string>([...BASELINE_MAPS, "contrastSplit"]);
  const fixture = (data: ReturnType<typeof jsonObject>) => {
    const fields = Object.fromEntries(Object.entries(data).filter(([key]) => !measurements.has(key)));
    if (fields.ssr) {
      const { modes: _, ...definition } = fields.ssr as ReturnType<typeof jsonObject>;
      fields.ssr = definition;
    }
    return JSON.stringify(fields, null, 2) + "\n";
  };
  const merged = jsonObject(await mergeText(cwd, fixture(base), fixture(target), fixture(source), SASS_BASELINE_PATH), SASS_BASELINE_PATH);
  for (const key of BASELINE_MAPS) {
    const before = (base[key] ?? {}) as ReturnType<typeof jsonObject>;
    const receiving = (target[key] ?? {}) as ReturnType<typeof jsonObject>;
    const incoming = (source[key] ?? {}) as ReturnType<typeof jsonObject>;
    if (!(key in target) && !(key in source)) continue;
    const values = { ...receiving };
    for (const path of Object.keys(before)) {
      if (!Object.hasOwn(incoming, path)) delete values[path];
    }
    for (const [path, value] of Object.entries(incoming)) {
      if (!Object.hasOwn(before, path) && !Object.hasOwn(values, path)) values[path] = value;
    }
    merged[key] = values;
  }
  merged.contrastSplit = target.contrastSplit ?? source.contrastSplit;
  if (merged.ssr) {
    const existing = (target.ssr ?? source.ssr) as ReturnType<typeof jsonObject>;
    const definition = merged.ssr as ReturnType<typeof jsonObject>;
    merged.ssr = ordered(existing, { ...definition, modes: existing.modes });
  }
  return JSON.stringify(ordered(target, merged), null, 2) + "\n";
}

const names = (output: string | undefined) => output?.split("\0").filter(Boolean) ?? [];

export interface ReleaseMergeInputs {
  cwd: string;
  ancestor: string;
  target: string;
  source: string;
  /** Explicit next version chosen by the forward-merge version policy. */
  version?: string;
}

/** Resolve owned paths after applying a source delta and before committing. */
export async function resolveReleaseFiles({ cwd, ancestor, target, source, version }: ReleaseMergeInputs): Promise<string[]> {
  const [touchedRaw, conflictedRaw] = await Promise.all([
    git(cwd, ["diff", "--name-only", "-z", ancestor, source]),
    git(cwd, ["diff", "--name-only", "-z", "--diff-filter=U"]),
  ]);
  const conflicts = new Set(names(conflictedRaw));
  const isOwned = (file: string) => isRegistrationFile(file) || (version !== undefined && file === MATRIX_INDEX);
  const unknown = [...conflicts].filter(file => !isRegenerableGeneratedFile(file) && !isOwned(file));
  if (unknown.length) throw new Error(`Source conflicts: ${unknown.join(", ")}`);
  if (version !== undefined && !/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Invalid release version ${version}`);

  const candidates = [...new Set([...names(touchedRaw), ...conflicts])];
  if (version === undefined && candidates.includes("bun.lock")) {
    throw new Error("bun.lock: dependency changes require a reviewed port");
  }
  if (version !== undefined) {
    for (const path of [PACKAGE, MATRIX_INDEX]) {
      if (!candidates.includes(path)) candidates.push(path);
    }
  }
  const generated = candidates.filter(isRegenerableGeneratedFile);
  const registry = new Map<string, string>();
  const changedChecks = new Set<string>();
  const readVersions = (file: string) => Promise.all([ancestor, target, source].map(ref =>
    git(cwd, ["show", `${ref}:${file}`], [0, 128])));
  for (const file of candidates.filter(isOwned)) {
    let [baseText, targetText, sourceText] = await readVersions(file);
    if (baseText === undefined || targetText === undefined || sourceText === undefined) {
      if (conflicts.has(file)) throw new Error(`${file}: conflicting file creation or deletion`);
      if (file !== PACKAGE && file !== CI_CHECKS && baseText === undefined && targetText === undefined && sourceText !== undefined) {
        registry.set(file, mergeComponentChecks('{"checks":[]}', '{"checks":[]}', sourceText));
        for (const check of componentCheckNames(sourceText)) changedChecks.add(check);
      }
      continue;
    }
    const versioned = version !== undefined && (file === PACKAGE || file === MATRIX_INDEX);
    if (versioned) {
      const field = file === PACKAGE ? "version" : "material";
      const normalize = (text: string) => {
        const data = jsonObject(text, file);
        if (typeof data[field] !== "string") throw new Error(`${file}: missing ${field}`);
        data[field] = version;
        return JSON.stringify(data, null, 2) + "\n";
      };
      [baseText, targetText, sourceText] = [baseText, targetText, sourceText].map(normalize) as [string, string, string];
    }
    if (!versioned && baseText === sourceText && !conflicts.has(file)) continue;
    if (file === CI_CHECKS && !conflicts.has(file) && !ciRegistrationsChanged(baseText, sourceText)) continue;

    if (file === PACKAGE) {
      requireReceivingBuildCommands(baseText, sourceText);
      const [base, target, source] = [baseText, targetText, sourceText].map(packageWithoutCheckScripts) as [string, string, string];
      const masked = await mergeText(cwd, base, target, source, file);
      const merged = mergePackageRegistrations(baseText, targetText, sourceText, masked);
      const before = packageCheckScripts(targetText);
      for (const [check, command] of packageCheckScripts(merged)) {
        if (before.get(check) !== command) changedChecks.add(check);
      }
      registry.set(file, merged);
    } else if (file === MATRIX_INDEX) {
      registry.set(file, await mergeText(cwd, baseText, targetText, sourceText, file));
    } else {
      if (file === CI_CHECKS) {
        const merged = mergeCiRegistrations(baseText, targetText, sourceText);
        const before = ciMemberships(targetText);
        for (const [group, checks] of ciMemberships(merged)) {
          for (const check of checks) if (!before.get(group)?.includes(check)) changedChecks.add(check);
        }
        registry.set(file, merged);
      } else {
        const merged = mergeComponentChecks(baseText, targetText, sourceText);
        const before = componentCheckNames(targetText);
        for (const check of componentCheckNames(merged)) if (!before.includes(check)) changedChecks.add(check);
        registry.set(file, merged);
      }
    }
  }

  if (changedChecks.size) {
    const pkg = registry.get(PACKAGE) ?? await git(cwd, ["show", `:0:${PACKAGE}`]);
    const scripts = packageCheckScripts(pkg ?? "{}");
    for (const check of changedChecks) {
      const command = scripts.get(check);
      if (!command) throw new Error(`${check}: missing package script in the receiving tree`);
      for (const path of registrationRunners(check, command)) {
        const entry = await git(cwd, ["ls-files", "--stage", "--", path]);
        if (!/^100(?:644|755) [0-9a-f]+ 0\t/.test(entry ?? "")) {
          throw new Error(`${check}: missing tracked runner ${path}`);
        }
      }
    }
  }

  if (generated.includes(SASS_BASELINE_PATH)) {
    const [base, receiving, incoming] = await readVersions(SASS_BASELINE_PATH);
    if (base !== undefined && receiving !== undefined && incoming !== undefined) {
      registry.set(SASS_BASELINE_PATH, await baselineInputs(cwd, base, receiving, incoming));
    }
  }
  for (const file of generated) {
    if (registry.has(file)) continue;
    if (await git(cwd, ["cat-file", "-e", `${target}:${file}`], [0, 128]) === undefined) {
      if (conflicts.has(file)) throw new Error(`${file}: missing destination generation inputs`);
    } else {
      await git(cwd, ["restore", `--source=${target}`, "--staged", "--worktree", "--", file]);
    }
  }
  for (const [file, text] of registry) await writeFile(join(cwd, file), text);
  if (registry.size) await git(cwd, ["add", "--", ...registry.keys()]);
  return generated;
}
