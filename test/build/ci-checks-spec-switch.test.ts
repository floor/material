// test/build/ci-checks-spec-switch.test.ts
//
// The switch to the test runner changes a check's command from
// `scripts/check-x.ts` to `browser-checks/x.pw.ts` and keeps its name. The
// selector reads a check's files from its command, so the switch must not
// change what it derives from them. What a script ran, the switched command
// runs: a child check script the script spawned or imported and its spec no
// longer names joins the parent's command, as its own spec when it has one
// (CHILDREN lists them; the package.json switch adds the same). For every
// check, with every converted script in package.json named by its spec
// instead:
// - the components it exercises (checkExercises) are the same;
// - a change to the spec picks the checks a change to the script picked (classify);
// - its membership in the theme, SSR and badge sets (collectHotPathImporters) is the same.
// No browser runs: the selector only reads files.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

/** package.json's scripts with every converted script named by its spec, and the children its spec dropped after it. */
const CHILDREN: Record<string, string[]> = {};
const switched: Record<string, string> = Object.fromEntries(
  Object.entries(scripts).map(([name, command]) => {
    const added: string[] = [];
    const words = command.split(/(\s+)/).map((word) => {
      const spec = specOf(word);
      if (!spec) return word;
      for (const child of droppedChildren(word)) if (!added.includes(child) && !command.includes(child)) added.push(child);
      return spec;
    });
    if (added.length) CHILDREN[name] = added;
    const chained = added.map((child) => (child.startsWith("browser-checks/") ? `bunx --bun playwright test ${child}` : `bun run ${child}`));
    return [name, [words.join(""), ...chained].join(" && ")];
  }),
);
const everyCheck = GROUPS.flatMap((group) => [...group.checks]);
const switchedChecks = everyCheck.filter((check) => switched[check] !== scripts[check]);
const convertedScripts = [...new Set(everyCheck.flatMap((check) => (scripts[check] ?? "").split(/\s+/)).filter((word) => specOf(word)))].sort();

const sorted = (set: ReadonlySet<string> | undefined): string[] => [...(set ?? [])].sort();

let components: Set<string>;
let elements: ElementIndex;
let switchedRoot: string;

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
});

describe("the selector, with each check named by its spec instead of its script", () => {
  test("the switch changes something to compare", () => {
    expect(switchedChecks.length).toBeGreaterThan(100);
    expect(convertedScripts.length).toBeGreaterThan(100);
  });

  test("the children the specs dropped, which join their parents' commands", () => {
    expect(CHILDREN).toEqual({
      "dialog-afteropen:check": ["browser-checks/dialog-ssr-upgrade.pw.ts"],
      "scaffold:check": ["browser-checks/scaffold-element.pw.ts", "browser-checks/scaffold-frame.pw.ts", "scripts/check-scaffold-package.ts"],
      "scaffold-server:check": ["scripts/check-scaffold-server-package.ts"],
    });
  });

  test("every check exercises the same components", async () => {
    const before = await checkExercises(scripts, components, elements);
    const after = await checkExercises(switched, components, elements);
    const differ = everyCheck
      .filter((check) => JSON.stringify(sorted(before.get(check))) !== JSON.stringify(sorted(after.get(check))))
      .map((check) => `${check}: ${sorted(before.get(check)).join(",") || "-"} -> ${sorted(after.get(check)).join(",") || "-"}`);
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
        const is = after[set].has(check);
        if (was !== is) differ.push(`${set}: ${check} ${was ? "left" : "joined"}`);
      }
    }
    expect(before.theme.size + before.ssr.size + before.badge.size).toBeGreaterThan(0);
    expect(differ).toEqual([]);
  }, 120_000);
});
