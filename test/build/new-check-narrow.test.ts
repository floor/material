// test/build/new-check-narrow.test.ts
//
// The new-check rule: a PR that only adds a browser check (new package.json
// script lines, NEW checks with entriesOnly, and the new browser-checks files
// those lines name) treats those files as the new check itself instead of
// letting the base selector fall back to the full set.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { checkExercises, componentFolders, componentImports, elementIndex } from "../../scripts/ci-checks";
import { collectMatrixInputPaths, collectStyleImporters, coreSetChecks, newCheckNarrow, otherCheckImportsFileAtGit, selectGuardChecks, type GuardInput } from "../../scripts/guard-checks";

const root = process.cwd();
const { scripts: baseScripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
const components = await componentFolders();
const elements = await elementIndex(components);
const imports = await componentImports(components);
const exercises = await checkExercises(baseScripts, components, elements);
const matrixInputs = await collectMatrixInputPaths(root);
const styleImporters = collectStyleImporters(root, components);

const NEW_CHECK = "zz-new-narrow:check";
const NEW_PW = "browser-checks/zz-new-narrow.pw.ts";
const newScripts = {
  ...baseScripts,
  [NEW_CHECK]: `bunx --bun playwright test ${NEW_PW}`,
};

const narrowInput = (overrides: Partial<GuardInput> = {}): GuardInput => ({
  files: ["package.json", "scripts/ci-checks.ts", NEW_PW, "src/components/card/api.ts"],
  components,
  scripts: newScripts,
  imports,
  elements,
  exercises,
  matrixInputs,
  styleImporters,
  packageJsonDiff: { scriptsOnly: true, added: [NEW_CHECK], changed: [], removed: [] },
  ciChecksDiff: { entriesOnly: true, checks: [NEW_CHECK] },
  addedFiles: [NEW_PW],
  ...overrides,
});

const expectFullSet = (input: GuardInput): void => {
  expect(newCheckNarrow({
    files: input.files,
    addedFiles: input.addedFiles,
    scripts: input.scripts,
    packageJsonDiff: input.packageJsonDiff,
    ciChecksDiff: input.ciChecksDiff,
    importedByOtherCheck: input.importedByOtherCheck,
  }).active).toBe(false);
  const selected = selectGuardChecks(input).map((entry) => entry.check);
  for (const check of coreSetChecks()) expect(selected, check).toContain(check);
};

const createScenarioCheckout = () => {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), "new-check-narrow-")));
  const checkout = join(parent, "candidate");
  const git = (...args: string[]): string => {
    const result = Bun.spawnSync(["git", "-C", checkout, ...args], { stdout: "pipe", stderr: "pipe" });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    return result.stdout.toString().trim();
  };
  const added = Bun.spawnSync(["git", "-C", root, "worktree", "add", "--detach", "--quiet", checkout, "HEAD"], {
    stdout: "pipe", stderr: "pipe",
  });
  expect(added.exitCode, added.stderr.toString()).toBe(0);
  const base = Bun.spawnSync(["git", "-C", root, "rev-parse", "HEAD"], { stdout: "pipe", stderr: "pipe" })
    .stdout.toString().trim();
  const cleanup = (): void => {
    Bun.spawnSync(["git", "-C", root, "worktree", "remove", "--force", checkout], { stdout: "pipe", stderr: "pipe" });
    rmSync(parent, { recursive: true, force: true });
  };
  const reset = (): void => {
    git("reset", "--hard", base);
    git("clean", "-fdx");
  };
  return { checkout, git, base, reset, cleanup };
};

type RealFix = {
  name: string;
  check: string;
  pw: string;
  group: string;
  groupLine: RegExp;
  manifest?: string;
  added: string[];
  modified: string[];
};

const realFixes: RealFix[] = [
  {
    name: "1847",
    check: "card-promoted-actions:check",
    pw: "browser-checks/card-promoted-actions.pw.ts",
    group: "card-last-region",
    groupLine: /^\s*\{ group: "card-last-region", browsers: "chromium firefox webkit", checks: \["card-last-region:check"\] \},$/m,
    manifest: "scripts/ci-checks/card.json",
    added: [".changes/card-promoted-actions.md", "browser-checks/card-promoted-actions.pw.ts", "test/elements/card-promoted-actions.test.ts"],
    modified: [
      "package.json", "scripts/ci-checks.ts", "scripts/ci-checks/card.json", "scripts/fixtures/sass-config-baseline.json",
      "src/components/card/api.ts", "src/components/card/content.ts", "src/elements/card.ts",
    ],
  },
  {
    name: "1446",
    check: "button-document-adopt:check",
    pw: "browser-checks/button-document-adopt.pw.ts",
    group: "upgrade-focus",
    groupLine: /^\s*\{ group: "upgrade-focus", browsers: "chromium firefox webkit", checks: \[.*"adapter-hydration-edits:check"\] \},$/m,
    manifest: "scripts/ci-checks/button.json",
    added: [".changes/button-document-adopt.md", "browser-checks/button-document-adopt.pw.ts"],
    modified: [
      "package.json", "scripts/ci-checks.ts", "scripts/ci-checks/button.json", "scripts/fixtures/sass-config-baseline.json",
      "src/elements/define.ts", "src/elements/styles.ts", "test/elements/styles-sheet-list.test.ts",
    ],
  },
  {
    name: "1445",
    check: "ripple-pointer-release:check",
    pw: "browser-checks/ripple-pointer-release.pw.ts",
    group: "components-a",
    groupLine: /^\s*\{ group: "components-a", browsers: "chromium firefox webkit", checks: \[.*"icon-button-shape-default:check"\] \},$/m,
    added: [".changes/ripple-pointer-release.md", "browser-checks/ripple-pointer-release.pw.ts", "test/core/ripple-pointer-release.test.ts"],
    modified: [
      "package.json", "scripts/ci-checks.ts", "scripts/fixtures/sass-config-baseline.json",
      "src/core/compose/features/ripple.ts",
    ],
  },
  {
    name: "1473",
    check: "side-sheet-preupgrade-rtl:check",
    pw: "browser-checks/side-sheet-preupgrade-rtl.pw.ts",
    group: "closed-surfaces",
    groupLine: /^\s*\{ group: "closed-surfaces", browsers: "chromium firefox webkit", checks: \[.*"side-sheet-pressed-state:check"\] \},$/m,
    manifest: "scripts/ci-checks/side-sheet.json",
    added: [".changes/side-sheet-preupgrade-rtl.md", "browser-checks/side-sheet-preupgrade-rtl.pw.ts"],
    modified: [
      "package.json", "scripts/ci-checks.ts", "scripts/ci-checks/side-sheet.json", "scripts/fixtures/sass-config-baseline.json",
      "src/elements/side-sheet.ts", "test/styles/side-sheet.test.ts",
    ],
  },
];

const applyRealFix = (fix: RealFix, checkout: string): void => {
  const pkgPath = join(checkout, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { scripts: Record<string, string> };
  expect(pkg.scripts[fix.check]).toBeUndefined();
  pkg.scripts[fix.check] = `bunx --bun playwright test ${fix.pw}`;
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

  const ciPath = join(checkout, "scripts/ci-checks.ts");
  const ci = readFileSync(ciPath, "utf8");
  const groupMatch = fix.groupLine.exec(ci);
  expect(groupMatch, `group line ${fix.group} missing`).not.toBeNull();
  const groupText = groupMatch![0];
  const updatedGroup = groupText.replace(/checks: \[([^\]]*)\]/, (_match, checks: string) => `checks: [${checks}, "${fix.check}"]`);
  expect(updatedGroup).not.toBe(groupText);
  writeFileSync(ciPath, ci.replace(groupText, updatedGroup));

  if (fix.manifest) {
    const manifestPath = join(checkout, fix.manifest);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { checks: string[] };
    manifest.checks = [...new Set([...manifest.checks, fix.check])].sort();
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }
  for (const file of fix.modified) {
    const full = join(checkout, file);
    if (file === "package.json" || file === "scripts/ci-checks.ts" || file === fix.manifest) continue;
    const text = readFileSync(full, "utf8");
    writeFileSync(full, file.endsWith(".ts") ? `${text}\n// new-check-narrow fixture\n` : `${text}\n`);
  }
  for (const file of fix.added) {
    const full = join(checkout, file);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, file.endsWith(".md") ? "Fixture change note.\n" : "// new-check-narrow fixture\n");
  }
};

const runGuard = (base: string, head: string) => {
  const child = Bun.spawnSync(["bun", join(root, "scripts/guard-checks.ts"), base, head, "--json"], {
    cwd: root,
    env: { ...process.env, CI_LABELS: "" },
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(child.exitCode, child.stderr.toString()).toBe(0);
  return {
    picks: JSON.parse(child.stdout.toString().trim().split("\n")[0]!) as {
      picks: { command: string; kind: string; reason: string }[];
      jobs: { check: string; command: string; engine: string | null }[];
    },
    stderr: child.stderr.toString(),
  };
};

describe("new-check narrow rule", () => {
  test("treats the added script line, CI entries and new browser-checks file as the new check itself", () => {
    const input = narrowInput();
    const rule = newCheckNarrow({
      files: input.files,
      addedFiles: input.addedFiles,
      scripts: input.scripts,
      packageJsonDiff: input.packageJsonDiff,
      ciChecksDiff: input.ciChecksDiff,
    });
    expect(rule).toEqual({ active: true, checks: [NEW_CHECK], browserFiles: [NEW_PW] });
    const selected = selectGuardChecks(input);
    const names = new Set(selected.map((entry) => entry.check));
    expect(names.has(NEW_CHECK)).toBe(true);
    expect(coreSetChecks().some((check) => !names.has(check))).toBe(true);
  });

  test("a changed script line is a planted fault and falls back to the full set", () => {
    expectFullSet(narrowInput({
      packageJsonDiff: {
        scriptsOnly: true,
        added: [NEW_CHECK],
        changed: ["card-state-layers:check"],
        removed: [],
      },
    }));
  });

  test("a removed script line is a planted fault and falls back to the full set", () => {
    expectFullSet(narrowInput({
      packageJsonDiff: {
        scriptsOnly: true,
        added: [NEW_CHECK],
        changed: [],
        removed: ["card-state-layers:check"],
      },
    }));
  });

  test("a changed CI entry (entriesOnly false) is a planted fault and falls back to the full set", () => {
    expectFullSet(narrowInput({
      ciChecksDiff: { entriesOnly: false, checks: [NEW_CHECK] },
    }));
  });

  test("a new check file no added line names is a planted fault and falls back to the full set", () => {
    const extra = "browser-checks/zz-unnamed-new-check.pw.ts";
    expectFullSet(narrowInput({
      files: ["package.json", "scripts/ci-checks.ts", NEW_PW, extra, "src/components/card/api.ts"],
      addedFiles: [NEW_PW, extra],
    }));
  });

  test("a new check file another check also imports is a planted fault and falls back to the full set", () => {
    const other = "zz-other:check";
    expectFullSet(narrowInput({
      scripts: {
        ...newScripts,
        [other]: `bunx --bun playwright test ${NEW_PW}`,
      },
    }));
    expectFullSet(narrowInput({
      importedByOtherCheck: (file) => file === NEW_PW,
    }));
  });

  test("an unreadable added-file difference is a planted fault and falls back to the full set", () => {
    expectFullSet(narrowInput({ addedFiles: null }));
  });

  test("accepts a new scripts/check-*.ts file named by the added script line", () => {
    const scriptFile = "scripts/check-zz-new-narrow.ts";
    const input = narrowInput({
      files: ["package.json", "scripts/ci-checks.ts", scriptFile],
      scripts: { ...baseScripts, [NEW_CHECK]: `bun run ${scriptFile}` },
      addedFiles: [scriptFile],
    });
    const rule = newCheckNarrow({
      files: input.files,
      addedFiles: input.addedFiles,
      scripts: input.scripts,
      packageJsonDiff: input.packageJsonDiff,
      ciChecksDiff: input.ciChecksDiff,
    });
    expect(rule).toEqual({ active: true, checks: [NEW_CHECK], browserFiles: [scriptFile] });
    const selected = selectGuardChecks(input).map((entry) => entry.check);
    expect(selected).toContain(NEW_CHECK);
  });

  test("attack: adding a check and changing scripts/guard-checks.ts switches the rule off", () => {
    expectFullSet(narrowInput({
      files: ["package.json", "scripts/ci-checks.ts", NEW_PW, "scripts/guard-checks.ts", "src/components/card/api.ts"],
    }));
  });

  test("attack: an added script line naming a changed existing scripts/check-*.ts switches the rule off", () => {
    const existing = "scripts/check-matrix-provenance.ts";
    expectFullSet(narrowInput({
      files: ["package.json", "scripts/ci-checks.ts", existing, NEW_PW],
      scripts: {
        ...baseScripts,
        [NEW_CHECK]: `bun run ${existing} && bunx --bun playwright test ${NEW_PW}`,
      },
    }));
  });

  test("attack: a new scripts/check-*.ts file also used by another check switches the rule off", () => {
    const scriptFile = "scripts/check-zz-new-narrow.ts";
    expectFullSet(narrowInput({
      files: ["package.json", "scripts/ci-checks.ts", scriptFile],
      scripts: {
        ...baseScripts,
        [NEW_CHECK]: `bun run ${scriptFile}`,
        "zz-other:check": `bun run ${scriptFile}`,
      },
      addedFiles: [scriptFile],
    }));
  });

  test("attack: import search finds extensionless and .js imports by another check", () => {
    const repo = realpathSync(mkdtempSync(join(tmpdir(), "new-check-import-search-")));
    try {
      mkdirSync(join(repo, "scripts"), { recursive: true });
      mkdirSync(join(repo, "browser-checks"), { recursive: true });
      writeFileSync(join(repo, "scripts/check-a.ts"), 'import "../browser-checks/x.pw";\n');
      writeFileSync(join(repo, "scripts/check-b.ts"), 'import "../browser-checks/y.pw.js";\n');
      writeFileSync(join(repo, "browser-checks/x.pw.ts"), "// target x\n");
      writeFileSync(join(repo, "browser-checks/y.pw.ts"), "// target y\n");
      const run = (...args: string[]) => {
        const result = Bun.spawnSync(["git", "-C", repo, ...args], {
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: "Fixture",
            GIT_AUTHOR_EMAIL: "fixture@example.invalid",
            GIT_COMMITTER_NAME: "Fixture",
            GIT_COMMITTER_EMAIL: "fixture@example.invalid",
          },
          stdout: "pipe", stderr: "pipe",
        });
        expect(result.exitCode, result.stderr.toString()).toBe(0);
        return result.stdout.toString().trim();
      };
      run("init", "-q");
      run("add", "-A");
      run("commit", "-qm", "imports");
      const head = run("rev-parse", "HEAD");
      expect(otherCheckImportsFileAtGit(head, "browser-checks/x.pw.ts", repo)).toBe(true);
      expect(otherCheckImportsFileAtGit(head, "browser-checks/y.pw.ts", repo)).toBe(true);
      expect(otherCheckImportsFileAtGit(head, "browser-checks/unrelated.pw.ts", repo)).toBe(false);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

describe("new-check narrow rule on the four real fixes", () => {
  const checkout = createScenarioCheckout();
  beforeAll(() => {
    checkout.reset();
  });
  afterAll(() => {
    checkout.cleanup();
  });

  const runRealFix = (fix: RealFix) => {
    checkout.reset();
    applyRealFix(fix, checkout.checkout);
    checkout.git("add", "-A");
    checkout.git("commit", "--quiet", "--no-gpg-sign", "-m", `fixture ${fix.name}`);
    const head = checkout.git("rev-parse", "HEAD");
    return runGuard(checkout.base, head);
  };

  test("#1847 card-promoted-actions narrows the new check instead of the full set", () => {
    const { picks } = runRealFix(realFixes[0]!);
    const browser = picks.picks.filter((pick) => pick.kind === "browser");
    expect(browser.map((pick) => pick.command)).toContain("bun run card-promoted-actions:check");
    expect(browser).toHaveLength(38);
    const names = new Set(picks.jobs.map((job) => job.check));
    expect(coreSetChecks().some((check) => !names.has(check))).toBe(true);
  }, 30000);

  test("#1446 define.ts/styles.ts still reach the full set", () => {
    const { picks } = runRealFix(realFixes[1]!);
    const names = new Set(picks.jobs.map((job) => job.check));
    for (const check of coreSetChecks()) expect(names.has(check), check).toBe(true);
    expect(picks.picks.filter((pick) => pick.kind === "browser")).toHaveLength(46);
  }, 30000);

  test("#1445 ripple.ts still reaches the full set", () => {
    const { picks } = runRealFix(realFixes[2]!);
    const names = new Set(picks.jobs.map((job) => job.check));
    for (const check of coreSetChecks()) expect(names.has(check), check).toBe(true);
    expect(picks.picks.filter((pick) => pick.kind === "browser")).toHaveLength(45);
  }, 30000);

  test("#1473 side-sheet-preupgrade-rtl narrows the new check instead of the full set", () => {
    const { picks } = runRealFix(realFixes[3]!);
    const browser = picks.picks.filter((pick) => pick.kind === "browser");
    expect(browser.map((pick) => pick.command)).toContain("bun run side-sheet-preupgrade-rtl:check");
    expect(browser).toHaveLength(34);
    const names = new Set(picks.jobs.map((job) => job.check));
    expect(coreSetChecks().some((check) => !names.has(check))).toBe(true);
  }, 30000);
});
