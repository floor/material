// test/build/ci-checks-spec-switch.test.ts
//
// The switch to the test runner changes a check's command from
// `scripts/check-x.ts` to `browser-checks/x.pw.ts` and keeps its name. The
// selector reads a check's files from its command, so the switch must not
// change what it derives from them. The switched commands are the ones the
// runner takes (REAL_FORM shows them): `bun run scripts/check-x.ts` becomes
// `bunx --bun playwright test browser-checks/x.pw.ts`, an engine argument
// becomes `--project=<engine>`, and a case argument (a bare word or another
// flag) becomes `-g '@case$'`, the tag that ends the spec's test title. What a
// script ran, the switched command runs: a child check script the script
// spawned or imported and its spec no longer names joins the parent's
// command, as its own spec when it has one, unless a check of the same group
// already runs it on its own line (CHILDREN lists them; the package.json
// switch adds the same; LEFT_TO lists the siblings, whose findings then count
// for the parent). For every check, with every converted script in
// package.json switched:
// - the components it exercises (checkExercises) are the same;
// - a change to the spec picks the checks a change to the script picked (classify);
// - its membership in the theme, SSR and badge sets (collectHotPathImporters) is the same.
// No browser runs: the selector only reads files.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { checkExercises, classify, collectHotPathImporters, componentFolders, elementIndex, GROUPS, type ElementIndex } from "../../scripts/ci-checks";

const root = process.cwd();
const scripts = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;

/** The spec of a converted script, in browser-checks/ or its on-demand folder; null when there is none. */
const specOf = (word: string): string | null => {
  const name = /^scripts\/check-([\w.-]+)\.ts$/.exec(word)?.[1];
  if (!name) return null;
  for (const spec of [`browser-checks/${name}.pw.ts`, `browser-checks/on-demand/${name}.pw.ts`]) {
    if (existsSync(join(root, spec))) return spec;
  }
  return null;
};

/**
 * The check scripts a file names outside its comment lines: a quoted
 * `scripts/check-x.ts`, or an import of `./check-x` or `../scripts/check-x`.
 */
const checkScriptsNamed = (file: string): Set<string> => {
  const text = readFileSync(join(root, file), "utf8")
    .split("\n")
    .filter((line) => !/^\s*(?:\/\/|\/\*|\*)/.test(line))
    .join("\n");
  const named = new Set<string>();
  for (const match of text.matchAll(/scripts\/(check-[\w.-]+?)\.ts\b/g)) named.add(`scripts/${match[1]!}.ts`);
  for (const match of text.matchAll(/["'](?:\.\/|\.\.\/scripts\/)(check-[\w.-]+?)(?:\.ts)?["']/g)) named.add(`scripts/${match[1]!}.ts`);
  return named;
};

/** The children a converted script ran that its spec no longer names, each as its spec when it has one. */
const droppedChildren = (script: string): string[] => {
  const spec = specOf(script)!;
  const kept = checkScriptsNamed(spec);
  return [...checkScriptsNamed(script)]
    .filter((child) => child !== script && !kept.has(child) && existsSync(join(root, child)))
    .map((child) => specOf(child) ?? child)
    .sort();
};

const ENGINES = new Set(["chromium", "firefox", "webkit"]);

/** The runner's command for a converted script and its arguments. */
const runSpec = (spec: string, args: string[]): string => {
  const projects: string[] = [];
  const cases: string[] = [];
  for (const arg of args) {
    const engine = /^--(?:engine=)?([a-z]+)$/.exec(arg)?.[1];
    if (engine && ENGINES.has(engine)) projects.push(`--project=${engine}`);
    else cases.push(arg.replace(/^--/, ""));
  }
  if (cases.length > 1) throw new Error(`${spec}: more than one case in ${args.join(" ")}`);
  return ["bunx --bun playwright test", spec, ...cases.map((name) => `-g '@${name}$'`), ...projects].join(" ");
};

/** A converted script's run in a command: `bun run scripts/check-x.ts` and its arguments, up to the next `&&`, `||`, `;` or `|`. */
const SCRIPT_RUN = /\bbun(?:\s+run)?\s+(scripts\/check-[\w.-]+\.ts)((?:[ \t]+[^\s&|;]+)*)/g;

const everyCheck = GROUPS.flatMap((group) => [...group.checks]);
const groupOf = new Map(GROUPS.flatMap((group) => group.checks.map((check) => [check, group.checks] as const)));
/** A check of the same group that runs the child alone, so the parent need not. */
const runInGroup = (name: string, child: string): boolean =>
  (groupOf.get(name) ?? []).some((other) => other !== name && scripts[other]?.trim() === `bun run ${child}`);

/** package.json's scripts with every converted script run as its spec, and the children its spec dropped after it. */
const CHILDREN: Record<string, string[]> = {};
/** A parent's siblings in its group that run a child its spec dropped. */
const LEFT_TO: Record<string, string[]> = {};
const switched: Record<string, string> = Object.fromEntries(
  Object.entries(scripts).map(([name, command]) => {
    const added: string[] = [];
    const replaced = command.replace(SCRIPT_RUN, (run, script: string, rest: string) => {
      const spec = specOf(script);
      if (!spec) return run;
      for (const child of droppedChildren(script)) {
        if (added.includes(child) || command.includes(child)) continue;
        if (!runInGroup(name, child)) added.push(child);
        else {
          const sibling = (groupOf.get(name) ?? []).find((other) => other !== name && scripts[other]?.trim() === `bun run ${child}`)!;
          (LEFT_TO[name] ??= []).push(sibling);
        }
      }
      return runSpec(spec, rest.trim() ? rest.trim().split(/\s+/) : []);
    });
    if (added.length) CHILDREN[name] = added;
    const chained = added.map((child) => (child.startsWith("browser-checks/") ? runSpec(child, []) : `bun run ${child}`));
    return [name, [replaced, ...chained].join(" && ")];
  }),
);
const switchedChecks = everyCheck.filter((check) => switched[check] !== scripts[check]);
const convertedScripts = [...new Set(everyCheck.flatMap((check) => (scripts[check] ?? "").split(/\s+/)).filter((word) => specOf(word)))].sort();

const sorted = (set: ReadonlySet<string> | undefined): string[] => [...(set ?? [])].sort();
/** A check and the siblings that took the children its spec dropped. */
const withSiblings = (check: string): string[] => [check, ...(LEFT_TO[check] ?? [])];

let components: Set<string>;
let elements: ElementIndex;
let switchedRoot: string;
let chainRoot: string;

beforeAll(async () => {
  components = await componentFolders();
  elements = await elementIndex(components);
  // collectHotPathImporters reads package.json from the root it is given: a
  // root that links every entry of this one, but holds the switched package.json.
  switchedRoot = mkdtempSync(join(tmpdir(), "spec-switch-"));
  for (const entry of readdirSync(root)) {
    if (entry !== "package.json") symlinkSync(resolve(root, entry), join(switchedRoot, entry));
  }
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Record<string, unknown>;
  writeFileSync(join(switchedRoot, "package.json"), JSON.stringify({ ...pkg, scripts: switched }, null, 2));
});

afterAll(() => {
  if (switchedRoot) rmSync(switchedRoot, { recursive: true, force: true });
  if (chainRoot) rmSync(chainRoot, { recursive: true, force: true });
});

describe("the selector, with each check named by its spec instead of its script", () => {
  test("the switch changes something to compare", () => {
    expect(switchedChecks.length).toBeGreaterThan(100);
    expect(convertedScripts.length).toBeGreaterThan(100);
  });

  test("every converted script is switched to the runner's form", () => {
    const left = everyCheck.filter((check) => (switched[check] ?? "").split(/\s+/).some((word) => specOf(word)));
    expect(left).toEqual([]);
  });

  test("the switched commands are the runner's, its engines as projects and its cases as -g tags", () => {
    const run = "bunx --bun playwright test";
    const named = ["elements:check", "elements:check:a", "elements:check:b", "card-actions-gap:check", "card-link:check", "carousel-fluid-sweep:check", "material-compat:check"];
    // A copy: the matchers below must not reach the map the other tests read.
    expect(Object.fromEntries(named.map((check) => [check, switched[check]]))).toEqual({
      "elements:check": `${run} browser-checks/elements.pw.ts`,
      "elements:check:a": `${run} browser-checks/elements.pw.ts -g '@a$'`,
      "elements:check:b": expect.stringMatching(/^bunx --bun playwright test browser-checks\/elements\.pw\.ts -g '@b\$' && /),
      "card-actions-gap:check": `${run} browser-checks/elements.pw.ts -g '@card-actions-gap$' && ${run} browser-checks/elements.pw.ts -g '@card-actions-gap$' --project=webkit`,
      "card-link:check": `${run} browser-checks/card-browser.pw.ts -g '@link-only$'`,
      "carousel-fluid-sweep:check": `${run} browser-checks/carousel-fluid-sweep.pw.ts --project=chromium`,
      "material-compat:check": expect.stringContaining(`${run} browser-checks/material-compat.pw.ts -g '@core$' --project=webkit`),
    });
  });

  test("the children the specs dropped, which join their parents' commands or are left to a sibling that runs them", () => {
    expect(CHILDREN).toEqual({
      "dialog-afteropen:check": ["browser-checks/dialog-ssr-upgrade.pw.ts"],
      "scaffold:check": ["browser-checks/scaffold-element.pw.ts", "browser-checks/scaffold-frame.pw.ts"],
    });
    expect(LEFT_TO).toEqual({
      "scaffold:check": ["scaffold-package:check"],
      "scaffold-server:check": ["scaffold-server-package:check"],
    });
  });

  test("every check exercises the same components", async () => {
    const before = await checkExercises(scripts, components, elements);
    const after = await checkExercises(switched, components, elements);
    const afterOf = (check: string): string[] => sorted(new Set(withSiblings(check).flatMap((one) => [...(after.get(one) ?? [])])));
    const differ = everyCheck
      .filter((check) => JSON.stringify(sorted(before.get(check))) !== JSON.stringify(afterOf(check)))
      .map((check) => `${check}: ${sorted(before.get(check)).join(",") || "-"} -> ${afterOf(check).join(",") || "-"}`);
    expect(differ).toEqual([]);
  }, 120_000);

  test("a changed spec picks the checks its changed script picked", () => {
    const differ: string[] = [];
    for (const script of convertedScripts) {
      const spec = specOf(script)!;
      const before = classify(script, components, scripts, elements);
      const after = classify(spec, components, switched, elements);
      if (JSON.stringify(before) !== JSON.stringify(after)) differ.push(`${script}: ${JSON.stringify(before)} -> ${spec}: ${JSON.stringify(after)}`);
    }
    expect(differ).toEqual([]);
  });

  test("every check keeps its place in the theme, SSR and badge sets", () => {
    const before = collectHotPathImporters(root, components, elements).derived;
    const after = collectHotPathImporters(switchedRoot, components, elements).derived;
    const differ: string[] = [];
    for (const set of ["theme", "ssr", "badge"] as const) {
      for (const check of everyCheck) {
        const was = before[set].has(check);
        const is = withSiblings(check).some((one) => after[set].has(one));
        if (was !== is) differ.push(`${set}: ${check} ${was ? "left" : "joined"}`);
      }
    }
    expect(before.theme.size + before.ssr.size + before.badge.size).toBeGreaterThan(0);
    expect(differ).toEqual([]);
  }, 120_000);

  test("a spec's helpers under browser-checks/ are followed through their own imports", () => {
    // A synthetic spec whose SSR load sits two imports deep, in modules the
    // specs own: spec -> helper -> page, where only the page names dist/ssr.
    const plain = collectHotPathImporters(switchedRoot, components, elements).derived.ssr;
    const check = everyCheck.find((name) => !plain.has(name) && switched[name]?.startsWith("bunx --bun playwright test "))!;
    expect(check).toBeDefined();
    chainRoot = mkdtempSync(join(tmpdir(), "spec-chain-"));
    for (const entry of readdirSync(root)) {
      if (entry !== "package.json" && entry !== "browser-checks") symlinkSync(resolve(root, entry), join(chainRoot, entry));
    }
    mkdirSync(join(chainRoot, "browser-checks"));
    for (const entry of readdirSync(join(root, "browser-checks"))) {
      symlinkSync(resolve(root, "browser-checks", entry), join(chainRoot, "browser-checks", entry));
    }
    writeFileSync(join(chainRoot, "browser-checks/zz-chain.pw.ts"), `import { open } from "./zz-chain-helper";\nopen();\n`);
    writeFileSync(join(chainRoot, "browser-checks/zz-chain-helper.ts"), `import { page } from "./zz-chain-page";\nexport const open = () => page;\n`);
    writeFileSync(join(chainRoot, "browser-checks/zz-chain-page.ts"), `export const page = "dist/ssr/index.js";\n`);
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Record<string, unknown>;
    const chained = { ...switched, [check]: "bunx --bun playwright test browser-checks/zz-chain.pw.ts" };
    writeFileSync(join(chainRoot, "package.json"), JSON.stringify({ ...pkg, scripts: chained }, null, 2));
    expect(collectHotPathImporters(chainRoot, components, elements).derived.ssr.has(check)).toBe(true);
  }, 120_000);
});
