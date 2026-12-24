// test/build/check-coverage.test.ts
//
// Enforces that every check script, browser spec and package.json *:check command is
// either:
//   - covered by a GROUP in scripts/ci-checks.ts (directly or transitively),
//   - run by a non-browser CI job in .github/workflows/ci.yml or review-current.yml,
//   - a local alias whose underlying script is already covered by GROUPS or bun test, or
//   - explicitly listed in RELEASE_ONLY, NIGHTLY_ONLY, or DISPATCH_ONLY in
//     scripts/ci-checks.ts with a one-line reason and the event that runs it.
//
// A new check added without a GROUP or an explicit non-group entry fails here
// with a message naming the file or command.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import browserCommandSwitch from "../../browser-checks/command-switch.json";
import { DISPATCH_ONLY, GROUPS, NIGHTLY_ONLY, RELEASE_ONLY, type NonGroupCheck, type NonGroupEvent } from "../../scripts/ci-checks";
import { COVERED_ALIASES, isCheckCommand, NON_GROUP_COMMANDS } from "./ci-workload";

const ROOT = resolve(import.meta.dir, "../..");
const manifest = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
const { scripts } = manifest;
const ciYml = readFileSync(resolve(ROOT, ".github/workflows/ci.yml"), "utf8");
const reviewCurrentYml = readFileSync(resolve(ROOT, ".github/workflows/review-current.yml"), "utf8");
const CHECK_PATH = /(?:scripts\/[\w./-]+\.ts|browser-checks\/[\w./-]+\.pw\.ts)\b/g;

const VALID_EVENTS = new Set<NonGroupEvent>(["release:prepare", "nightly", "dispatch"]);

const NON_GROUP_MAPS: readonly [string, Readonly<Record<string, NonGroupCheck>>][] = [
  ["RELEASE_ONLY", RELEASE_ONLY],
  ["NIGHTLY_ONLY", NIGHTLY_ONLY],
  ["DISPATCH_ONLY", DISPATCH_ONLY],
];

const allNonGroup = new Map<string, { map: string; entry: NonGroupCheck }>();
for (const [map, entries] of NON_GROUP_MAPS) {
  for (const [key, entry] of Object.entries(entries)) {
    allNonGroup.set(key, { map, entry });
  }
}

function collectReachableFiles(seedCommands: Iterable<string>, extraSeedFiles: Iterable<string>): Set<string> {
  const expanded = new Set<string>(seedCommands);
  let changed = true;
  while (changed) {
    changed = false;
    for (const cmd of [...expanded]) {
      const body = scripts[cmd] ?? "";
      for (const match of body.matchAll(/bun run ([\w:-]+)/g)) {
        const sub = match[1]!;
        if (sub in scripts && !expanded.has(sub)) {
          expanded.add(sub);
          changed = true;
        }
      }
    }
  }

  const reachable = new Set<string>();
  const queue: string[] = [];
  const addFile = (rel: string): void => {
    const norm = rel.replace(/^\.\//, "");
    const abs = resolve(ROOT, norm);
    if (existsSync(abs) && statSync(abs).isFile() && !reachable.has(norm)) {
      reachable.add(norm);
      queue.push(norm);
    }
  };

  for (const cmd of expanded) {
    const body = scripts[cmd] ?? "";
    for (const match of body.matchAll(CHECK_PATH)) addFile(match[0]);
  }
  for (const file of extraSeedFiles) addFile(file);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    // The registry lists paths for other events as data. Importing GROUPS
    // does not execute those files. Actual group commands seed the walk above.
    if (cur === "scripts/ci-checks.ts") continue;
    const text = readFileSync(resolve(ROOT, cur), "utf8");
    for (const match of text.matchAll(CHECK_PATH)) addFile(match[0]);
    for (const match of text.matchAll(/["'](\.\.?\/[\w./-]+)["']/g)) {
      const base = resolve(ROOT, dirname(cur), match[1]!);
      for (const cand of [base, `${base}.ts`, `${base}/index.ts`]) {
        const rel = relative(ROOT, cand);
        if (rel.startsWith("scripts/") || rel.startsWith("browser-checks/")) addFile(rel);
      }
    }
    for (const match of text.matchAll(/["'](check-[\w.-]+\.ts)["']/g)) addFile(`scripts/${match[1]!}`);
    // scripts/check-ssr.ts dynamically spawns scripts/check-ssr-${script}.ts.
    if (cur === "scripts/check-ssr.ts") {
      for (const part of ["parity", "security", "prune", "upgrade", "fallback"]) {
        addFile(`scripts/check-ssr-${part}.ts`);
      }
    }
  }
  return reachable;
}

const groupCommands = new Set(GROUPS.flatMap((g) => g.checks));
const groupFiles = collectReachableFiles(groupCommands, []);

// Non-browser CI commands run directly in ci.yml (excluding nightly/release-only
// commands so those stay enforced by NIGHTLY_ONLY / RELEASE_ONLY).
const nonBrowserCiCommands = new Set(NON_GROUP_COMMANDS.filter(cmd =>
  cmd in scripts && !(cmd in RELEASE_ONLY) && !(cmd in NIGHTLY_ONLY)));
const workflowExtraScripts = [
  ...[...ciYml.matchAll(CHECK_PATH)].map((m) => m[0]),
  ...[...reviewCurrentYml.matchAll(CHECK_PATH)].map((m) => m[0]),
].filter((s) => !(s in RELEASE_ONLY) && !(s in NIGHTLY_ONLY));
const nonBrowserCiFiles = collectReachableFiles(nonBrowserCiCommands, workflowExtraScripts);

// These specs have a standalone form, but their existing coverage is invoked
// by a parent command. Keep the parent registration checked as well.
const specParents: Readonly<Record<string, string>> = {
  "browser-checks/button-loading-initial.pw.ts": "button-profile:check",
  "browser-checks/button-progress-forwarding.pw.ts": "button-profile:check",
  "browser-checks/datepicker-default-format.pw.ts": "datepicker-deferred:check",
  "browser-checks/datepicker-early-years.pw.ts": "datepicker-deferred:check",
  "browser-checks/datepicker-enter.pw.ts": "core:check",
  "browser-checks/datepicker-range-outside-days.pw.ts": "core:check",
  "browser-checks/dialog-browser.pw.ts": "core:check",
  "browser-checks/rail-header-fab.pw.ts": "navigation-rail:check",
  "browser-checks/rtl-direction.pw.ts": "rtl:check",
  "browser-checks/ssr-fallback.pw.ts": "ssr:check:a",
  "browser-checks/ssr-prune.pw.ts": "ssr:check:a",
  "browser-checks/tabs-ssr-name.pw.ts": "tabs:check",
  "browser-checks/text-field-trailing.pw.ts": "elements:check:a",
  "browser-checks/text-field-warning.pw.ts": "elements:check:a",
  "browser-checks/typescale-profile.pw.ts": "typescale-consumers:check",
};

// Keep the migration's old scripts while their registered specs run in CI.
const legacyScripts = new Set(Object.values(browserCommandSwitch).flatMap(({ before }) =>
  [...before.matchAll(CHECK_PATH)].map(([path]) => path)));
const hasRegisteredReplacement = (file: string): boolean => {
  const name = /^scripts\/check-([\w.-]+)\.ts$/.exec(file)?.[1];
  if (!name) return false;
  const spec = `browser-checks/${name}.pw.ts`;
  return (legacyScripts.has(file) && (groupFiles.has(spec) || nonBrowserCiFiles.has(spec)))
    || Object.hasOwn(DISPATCH_ONLY, `browser-checks/on-demand/${name}.pw.ts`);
};

describe("check coverage", () => {
  test("reading CI registrations leaves scheduled checks separate from direct invocations", () => {
    const registry = "scripts/ci-checks.ts";
    const scheduled = "scripts/check-dist-tags.ts";
    expect(collectReachableFiles([], [registry]).has(scheduled)).toBe(false);
    expect(collectReachableFiles([], [registry, scheduled]).has(scheduled)).toBe(true);
  });

  test("every package.json *:check command is in a GROUP, a CI job, an alias, or RELEASE_ONLY/NIGHTLY_ONLY/DISPATCH_ONLY", () => {
    const missing: string[] = [];
    for (const cmd of Object.keys(scripts).filter(isCheckCommand).sort()) {
      if (groupCommands.has(cmd)) continue;
      if (nonBrowserCiCommands.has(cmd)) continue;
      if (cmd in COVERED_ALIASES) continue;
      if (allNonGroup.has(cmd)) continue;
      missing.push(cmd);
    }
    expect(
      missing,
      `Check command(s) outside GROUPS and non-group maps: ${missing.join(", ")}. Add each to a GROUP in scripts/ci-checks.ts or list it in RELEASE_ONLY / NIGHTLY_ONLY / DISPATCH_ONLY with a reason.`,
    ).toEqual([]);
  });

  test("every check script and browser spec is covered by CI or explicitly listed", () => {
    const candidates = new Set<string>([
      ...readdirSync(resolve(ROOT, "scripts"))
        .filter((name) => /^check-[\w.-]+\.ts$/.test(name))
        .map((name) => `scripts/${name}`),
      ...readdirSync(resolve(ROOT, "browser-checks"), { recursive: true, encoding: "utf8" })
        .filter((name) => name.endsWith(".pw.ts"))
        .map((name) => `browser-checks/${name}`),
    ]);
    for (const cmd of Object.keys(scripts).filter(isCheckCommand)) {
      const body = scripts[cmd] ?? "";
      for (const match of body.matchAll(CHECK_PATH)) {
        // Ignore unit-test-backed export/type-shape generators and nightly/alias runners already validated by command.
        if (cmd in COVERED_ALIASES) continue;
        if (cmd in NIGHTLY_ONLY || cmd in DISPATCH_ONLY) continue;
        candidates.add(match[0]);
      }
    }

    const missing: string[] = [];
    for (const file of [...candidates].sort()) {
      if (groupFiles.has(file) || nonBrowserCiFiles.has(file) || allNonGroup.has(file)
        || Object.hasOwn(specParents, file) || hasRegisteredReplacement(file)) continue;
      missing.push(file);
    }
    expect(
      missing,
      `Check files outside GROUPS and non-group maps: ${missing.join(", ")}. Wire each into a GROUP in scripts/ci-checks.ts or list it in RELEASE_ONLY / NIGHTLY_ONLY / DISPATCH_ONLY with a reason.`,
    ).toEqual([]);
  });

  test("specs without their own commands still have a registered parent", () => {
    const problems = Object.entries(specParents).filter(([spec, parent]) =>
      !existsSync(resolve(ROOT, spec)) || !groupCommands.has(parent) || !(parent in scripts) || groupFiles.has(spec));
    expect(problems).toEqual([]);
  });

  test("every RELEASE_ONLY, NIGHTLY_ONLY, and DISPATCH_ONLY entry has a valid event, a one-line reason, and is not stale", () => {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const [mapName, entries] of NON_GROUP_MAPS) {
      for (const [key, { event, reason }] of Object.entries(entries)) {
        if (seen.has(key)) problems.push(`${key}: duplicated across non-group maps`);
        seen.add(key);
        if (!VALID_EVENTS.has(event)) problems.push(`${mapName}[${key}]: invalid event ${JSON.stringify(event)}`);
        if (!reason.trim() || reason.includes("\n")) problems.push(`${mapName}[${key}]: reason must be a non-empty single line`);
        if (groupCommands.has(key) || groupFiles.has(key)) {
          problems.push(`${mapName}[${key}]: already covered by GROUPS — remove from ${mapName}`);
        }
        if (key.startsWith("scripts/") || key.startsWith("browser-checks/")) {
          if (!existsSync(resolve(ROOT, key))) problems.push(`${mapName}[${key}]: file does not exist`);
        } else if (!(key in scripts)) {
          problems.push(`${mapName}[${key}]: not a package.json script`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
