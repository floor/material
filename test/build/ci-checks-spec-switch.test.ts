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
// command, as its own spec when it has one. Each independently selected
// check runs its own steps. With every converted script in package.json switched:
// - the specs keep the components their scripts exercised, adding Select for pending menu keys;
// - a change to the spec picks the checks a change to the script picked (classify);
// - its membership in the theme, SSR and badge sets (collectHotPathImporters) is the same.
// No browser runs: the selector only reads files.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import browserCommandSwitch from "../../browser-checks/command-switch.json";
import { namedEngines } from "../../browser-checks/named-engines";
import { checkExercises, classify, collectHotPathImporters, componentFolders, elementIndex, GROUPS, type ElementIndex } from "../../scripts/ci-checks";

const root = process.cwd();
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> };
const scripts = {
  ...pkg.scripts,
  ...Object.fromEntries(Object.entries(browserCommandSwitch).map(([name, { before }]) => [name, before])),
};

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
const standaloneScripts = new Set(
  everyCheck
    .map((check) => scripts[check]?.trim())
    .filter((command): command is string => !!command && !command.includes(" && ")),
);
const ALWAYS_STATIC = "bun run scripts/generate-adapters.ts --check";

/** Drop duplicate `(spec, engine, grep)` Playwright steps in one command. */
const dedupSteps = (command: string): string => {
  const seen = new Map<string, Array<string | null>>();
  const kept: string[] = [];
  for (const part of command.split(" && ").map((step) => step.trim()).filter(Boolean)) {
    const specMatch = /\b(browser-checks\/[^\s'"]+\.pw\.ts)\b/.exec(part);
    if (!specMatch || !/\bplaywright\s+test\b/.test(part)) {
      kept.push(part);
      continue;
    }
    const spec = specMatch[1]!;
    const projectMatches = [...part.matchAll(/--project=(chromium|firefox|webkit)\b/g)].map((m) => m[1]!);
    const engines = projectMatches.length ? projectMatches : namedEngines(readFileSync(join(root, spec), "utf8"));
    const grepMatch = /(?:-g|--grep)(?:=|\s+)('[^']*'|"[^"]*"|\S+)/.exec(part);
    const grep = grepMatch ? grepMatch[1]!.replace(/^['"]|['"]$/g, "") : null;
    const redundant = engines.every((engine) => {
      const prior = seen.get(`${spec}::${engine}`) ?? [];
      return prior.some((g) => g === null || g === grep);
    });
    if (redundant) continue;
    for (const engine of engines) {
      const key = `${spec}::${engine}`;
      seen.set(key, [...(seen.get(key) ?? []), grep]);
    }
    kept.push(part);
  }
  return kept.join(" && ");
};

/** package.json's scripts with every converted script run as its spec, and the children its spec dropped after it. */
const CHILDREN: Record<string, string[]> = {};
const switched: Record<string, string> = Object.fromEntries(
  Object.entries(scripts).map(([name, command]) => {
    const added: string[] = [];
    const filteredParts = command
      .split(" && ")
      .map((part) => part.trim())
      .filter((part) => {
        // Steps that already run in their own standalone GROUPS row or always-on static gate.
        if (part === ALWAYS_STATIC) return false;
        if (standaloneScripts.has(part) && command.trim() !== part) return false;
        return true;
      });
    let replaced = filteredParts.join(" && ").replace(SCRIPT_RUN, (run, script: string, rest: string) => {
      const spec = specOf(script);
      if (!spec) return run;
      for (const child of droppedChildren(script)) {
        const childCommand = child.startsWith("browser-checks/") ? runSpec(child, []) : `bun run ${child}`;
        if (standaloneScripts.has(childCommand)) continue;
        if (added.includes(child) || command.includes(child)) continue;
        added.push(child);
      }
      return runSpec(spec, rest.trim() ? rest.trim().split(/\s+/) : []);
    });
    if (added.length) CHILDREN[name] = added;
    const chained = added.map((child) => (child.startsWith("browser-checks/") ? runSpec(child, []) : `bun run ${child}`));
    // Keep the historical two runs in the input. The slider spec now also
    // covers Firefox, so its first two steps become one per named project.
    if (name === "slider:check") {
      const file = "browser-checks/slider.pw.ts";
      const original = [runSpec(file, []), runSpec(file, ["--webkit"])].join(" && ");
      const projects = [...ENGINES].map(engine => runSpec(file, [`--${engine}`])).join(" && ");
      replaced = replaced.replace(original, projects);
    }
    // `upgrade-checked-adapters.pw.ts` holds three tests; the other two run
    // in `upgrade-text-state:check` and `upgrade-focus-rest:check`.
    if (name === "upgrade-checked-state:check") {
      replaced = replaced.replace(
        "bunx --bun playwright test browser-checks/upgrade-checked-adapters.pw.ts",
        () => "bunx --bun playwright test browser-checks/upgrade-checked-adapters.pw.ts -g 'upgrade checked adapters$'",
      );
    }
    return [name, dedupSteps([replaced, ...chained].join(" && "))];
  }),
);
const switchedChecks = Object.keys(scripts).filter((check) => switched[check] !== scripts[check]);
const convertedScripts = [...new Set(everyCheck.flatMap((check) => (scripts[check] ?? "").split(/\s+/)).filter((word) => specOf(word)))].sort();

const sorted = (set: ReadonlySet<string> | undefined): string[] => [...(set ?? [])].sort();
let components: Set<string>;
let elements: ElementIndex;
let beforeRoot: string;
let chainRoot: string;

beforeAll(async () => {
  components = await componentFolders();
  elements = await elementIndex(components);
  // collectHotPathImporters reads package.json from the root it is given: a
  // root that links every entry of this one, but holds the pre-switch manifest.
  beforeRoot = mkdtempSync(join(tmpdir(), "spec-switch-"));
  for (const entry of readdirSync(root)) {
    if (entry !== "package.json") symlinkSync(resolve(root, entry), join(beforeRoot, entry));
  }
  writeFileSync(join(beforeRoot, "package.json"), JSON.stringify({ ...pkg, scripts }, null, 2));
});

afterAll(() => {
  if (beforeRoot) rmSync(beforeRoot, { recursive: true, force: true });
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
    expect(pkg.scripts).toEqual(switched);
    expect(Object.fromEntries(switchedChecks.map((name) => [name, switched[name]])))
      .toEqual(Object.fromEntries(Object.entries(browserCommandSwitch).map(([name, { after }]) => [name, after])));
  });

  test("the switched commands are the runner's, its engines as projects and its cases as -g tags", () => {
    const run = "bunx --bun playwright test";
    const named = ["elements:check", "elements:check:a", "elements:check:b", "card-actions-gap:check", "card-link:check", "carousel-fluid-sweep:check", "material-compat:check"];
    // A copy: the matchers below must not reach the map the other tests read.
    expect(Object.fromEntries(named.map((check) => [check, switched[check]]))).toEqual({
      "elements:check": `${run} browser-checks/elements.pw.ts`,
      "elements:check:a": `${run} browser-checks/elements.pw.ts -g '@a$'`,
      "elements:check:b": `${run} browser-checks/elements.pw.ts -g '@b$'`,
      "card-actions-gap:check": `${run} browser-checks/elements.pw.ts -g '@card-actions-gap$'`,
      "card-link:check": `${run} browser-checks/card-browser.pw.ts -g '@link-only$'`,
      "carousel-fluid-sweep:check": `${run} browser-checks/carousel-fluid-sweep.pw.ts --project=chromium`,
      "material-compat:check": `${run} browser-checks/material-compat.pw.ts`,
    });
  });

  test("child checks still run when their parent is selected independently", () => {
    expect(CHILDREN).toEqual({
      "scaffold:check": [
        "browser-checks/scaffold-element.pw.ts",
        "browser-checks/scaffold-frame.pw.ts",
      ],
    });
  });

  test("the specs include the component coverage added since the switch", async () => {
    const before = await checkExercises(scripts, components, elements);
    const after = await checkExercises(pkg.scripts, components, elements);
    const afterOf = (check: string): string[] => sorted(after.get(check));
    const differ = everyCheck
      .filter((check) => JSON.stringify(sorted(before.get(check))) !== JSON.stringify(afterOf(check)))
      .map((check) => `${check}: ${sorted(before.get(check)).join(",") || "-"} -> ${afterOf(check).join(",") || "-"}`);
    // After the switch, #2322 added keyboard and pointer cases for submenu and listbox selects,
    // and deduplication moved scripts/check-scaffold-server-package.ts solely to scaffold-server-package:check.
    expect(differ).toEqual([
      "menu-pending-keys:check: fab-menu,menu -> fab-menu,menu,select",
      "scaffold-server:check: button,scaffold,top-app-bar -> scaffold,top-app-bar",
      "timepicker-inline-targets:check: timepicker -> scroll-field,timepicker",
    ]);
  }, 120_000);

  test("a changed spec picks the checks its changed script picked", () => {
    const differ: string[] = [];
    for (const script of convertedScripts) {
      const spec = specOf(script)!;
      const before = classify(script, components, scripts, elements);
      const after = classify(spec, components, pkg.scripts, elements);
      if (JSON.stringify(before) !== JSON.stringify(after)) differ.push(`${script}: ${JSON.stringify(before)} -> ${spec}: ${JSON.stringify(after)}`);
    }
    // drawer-pressed-layer.pw.ts now runs solely in drawer-pressed-layer:check (no longer duplicated in drawer:check).
    expect(differ).toEqual([
      'scripts/check-drawer-pressed-layer.ts: {"kind":"checks","checks":["drawer:check","drawer-pressed-layer:check"]} -> browser-checks/drawer-pressed-layer.pw.ts: {"kind":"checks","checks":["drawer-pressed-layer:check"]}',
    ]);
  });

  test("every check keeps its place in the theme, SSR and badge sets", () => {
    const before = collectHotPathImporters(beforeRoot, components, elements).derived;
    const after = collectHotPathImporters(root, components, elements).derived;
    const differ: string[] = [];
    for (const set of ["theme", "ssr", "badge"] as const) {
      for (const check of everyCheck) {
        const was = before[set].has(check);
        const is = after[set].has(check);
        if (was !== is) differ.push(`${set}: ${check} ${was ? "left" : "joined"}`);
      }
    }
    expect(before.theme.size + before.ssr.size + before.badge.size).toBeGreaterThan(0);
    // Inline picker measures declarative shadow through upgrade; adapter, drawer and
    // scaffold rows dropped duplicate sub-commands that run in their own static/browser rows.
    expect(differ).toEqual([
      "theme: react-ssr:check left",
      "theme: scaffold:check left",
      "ssr: react:check left",
      "ssr: vue:check left",
      "ssr: solid:check left",
      "ssr: timepicker-inline-targets:check joined",
      "badge: react:check left",
      "badge: react-ssr:check left",
      "badge: vue:check left",
      "badge: solid:check left",
      "badge: drawer:check left",
      "badge: scaffold:check left",
    ]);
  }, 120_000);

  test("a spec's helpers under browser-checks/ are followed through their own imports", () => {
    // A synthetic spec whose SSR load sits two imports deep, in modules the
    // specs own: spec -> helper -> page, where only the page names dist/ssr.
    const plain = collectHotPathImporters(root, components, elements).derived.ssr;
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
    const chained = { ...pkg.scripts, [check]: "bunx --bun playwright test browser-checks/zz-chain.pw.ts" };
    writeFileSync(join(chainRoot, "package.json"), JSON.stringify({ ...pkg, scripts: chained }, null, 2));
    expect(collectHotPathImporters(chainRoot, components, elements).derived.ssr.has(check)).toBe(true);
  }, 120_000);
});
