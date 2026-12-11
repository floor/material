// test/build/check-coverage.test.ts
//
// Enforces that every check script (scripts/check-*.ts, plus scripts invoked by
// package.json *:check commands) and every package.json *:check command is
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
import { DISPATCH_ONLY, GROUPS, NIGHTLY_ONLY, RELEASE_ONLY, type NonGroupCheck, type NonGroupEvent } from "../../scripts/ci-checks";

const ROOT = resolve(import.meta.dir, "../..");
const manifest = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
const { scripts } = manifest;
const ciYml = readFileSync(resolve(ROOT, ".github/workflows/ci.yml"), "utf8");
const reviewCurrentYml = readFileSync(resolve(ROOT, ".github/workflows/review-current.yml"), "utf8");

const VALID_EVENTS = new Set<NonGroupEvent>(["release:prepare", "nightly", "dispatch"]);

// Commands that are local convenience wrappers around scripts already verified
// by GROUPS (e.g. split into :a/:b or per-engine) or by `bun test`.
const COVERED_ALIASES: Readonly<Record<string, string>> = {
  "carousel-layout-padding:check": "carousel-layout-padding-chromium:check + carousel-layout-padding-webkit:check (GROUPS)",
  "elements:check": "elements:check:a + elements:check:b (GROUPS)",
  "keyboard-focus:check": "core:check (GROUPS)",
  "references:check": "matrix:check via scripts/check-matrix-references.ts (GROUPS)",
  "ssr:check": "ssr:check:a + ssr:check:b (GROUPS)",
  "ssr-parity:check": "ssr:check:a via scripts/check-ssr.ts (GROUPS)",
  "ssr-security:check": "ssr:check:a + ssr:check:b via scripts/check-ssr.ts (GROUPS)",
  "component-exports:check": "test/component-exports.test.ts (bun test)",
  "root-exports:check": "test/root-exports.test.ts (bun test)",
  "type-shapes:check": "test/type-shapes.test.ts (bun test)",
};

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

function collectReachableScripts(seedCommands: Iterable<string>, extraSeedScripts: Iterable<string>): Set<string> {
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
    for (const match of body.matchAll(/scripts\/[\w./-]+\.ts/g)) addFile(match[0]);
  }
  for (const script of extraSeedScripts) addFile(script);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const text = readFileSync(resolve(ROOT, cur), "utf8");
    for (const match of text.matchAll(/scripts\/[\w./-]+\.ts/g)) addFile(match[0]);
    for (const match of text.matchAll(/["'](\.\.?\/[\w./-]+)["']/g)) {
      const base = resolve(ROOT, dirname(cur), match[1]!);
      for (const cand of [base, `${base}.ts`, `${base}/index.ts`]) {
        const rel = relative(ROOT, cand);
        if (rel.startsWith("scripts/")) addFile(rel);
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
const groupScripts = collectReachableScripts(groupCommands, []);

// Non-browser CI commands run directly in ci.yml (excluding nightly/release-only
// commands so those stay enforced by NIGHTLY_ONLY / RELEASE_ONLY).
const nonBrowserCiCommands = new Set<string>();
for (const cmd of Object.keys(scripts)) {
  if (groupCommands.has(cmd)) continue;
  if (cmd in RELEASE_ONLY || cmd in NIGHTLY_ONLY) continue;
  if (ciYml.includes(cmd)) nonBrowserCiCommands.add(cmd);
}
const workflowExtraScripts = [
  ...[...ciYml.matchAll(/scripts\/[\w./-]+\.ts/g)].map((m) => m[0]),
  ...[...reviewCurrentYml.matchAll(/scripts\/[\w./-]+\.ts/g)].map((m) => m[0]),
].filter((s) => !(s in RELEASE_ONLY) && !(s in NIGHTLY_ONLY));
const nonBrowserCiScripts = collectReachableScripts(nonBrowserCiCommands, workflowExtraScripts);

const isCheckCommand = (name: string): boolean =>
  name.endsWith(":check") || name.includes(":check:") || name.startsWith("check:");

describe("check coverage", () => {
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

  test("every scripts/check-*.ts file (and script run by a *:check command) is covered by CI or explicitly listed", () => {
    const candidateScripts = new Set<string>(
      readdirSync(resolve(ROOT, "scripts"))
        .filter((name) => /^check-[\w.-]+\.ts$/.test(name))
        .map((name) => `scripts/${name}`),
    );
    for (const cmd of Object.keys(scripts).filter(isCheckCommand)) {
      const body = scripts[cmd] ?? "";
      for (const match of body.matchAll(/scripts\/[\w./-]+\.ts/g)) {
        const script = match[0];
        // Ignore unit-test-backed export/type-shape generators and nightly/alias runners already validated by command.
        if (cmd in COVERED_ALIASES) continue;
        if (cmd in NIGHTLY_ONLY || cmd in DISPATCH_ONLY) continue;
        candidateScripts.add(script);
      }
    }

    const missing: string[] = [];
    for (const file of [...candidateScripts].sort()) {
      if (groupScripts.has(file)) continue;
      if (nonBrowserCiScripts.has(file)) continue;
      if (allNonGroup.has(file)) continue;
      missing.push(file);
    }
    expect(
      missing,
      `Check script(s) outside GROUPS and non-group maps: ${missing.join(", ")}. Wire each into a GROUP in scripts/ci-checks.ts or list it in RELEASE_ONLY / NIGHTLY_ONLY / DISPATCH_ONLY with a reason.`,
    ).toEqual([]);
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
        if (groupCommands.has(key) || groupScripts.has(key)) {
          problems.push(`${mapName}[${key}]: already covered by GROUPS — remove from ${mapName}`);
        }
        if (key.startsWith("scripts/")) {
          if (!existsSync(resolve(ROOT, key))) problems.push(`${mapName}[${key}]: file does not exist`);
        } else if (!(key in scripts)) {
          problems.push(`${mapName}[${key}]: not a package.json script`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
