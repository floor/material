// Permanent guard-checks & gate-log coverage invariants from the round-2 review
// of ci/faster-gate-20261227 (a90dd03ce).
// All three tests FAIL on a90dd03ce and PASS once findings (a), (b), and (c) are fixed.
import { describe, expect, test } from "bun:test";
import { execSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  COVERS,
  GROUPS,
  checkExercises,
  componentFolders,
  componentImports,
  elementIndex,
  type Group,
} from "../../scripts/ci-checks";
import { fullGroupsJobs } from "../../scripts/gate-log";
import {
  collectMatrixInputPaths,
  collectStyleImporters,
  selectGuardChecks,
  type GuardCheck,
} from "../../scripts/guard-checks";
import { expectedCoverageJobs } from "../../scripts/merge-evidence";

const REPO_ROOT = resolve(import.meta.dir, "../..");
const BASE_SHA = "f6badfa6a5185c946a7fd16e1fd4b1a12a47815b";

function expandBrowserPicks(
  picks: readonly GuardCheck[],
  scripts: Readonly<Record<string, string>>,
  groups: readonly Group[],
): Set<string> {
  const out = new Set<string>();
  const groupEngines = new Map<string, Set<string>>();
  for (const group of groups) {
    for (const check of group.checks) {
      let set = groupEngines.get(check);
      if (!set) groupEngines.set(check, (set = new Set()));
      for (const engine of group.browsers.split(/\s+/).filter(Boolean)) set.add(engine);
    }
  }
  for (const pick of picks) {
    const engines = groupEngines.get(pick.check);
    if (!engines || engines.size === 0) continue;
    const cmd = scripts[pick.check] ?? pick.check;
    const segments = cmd.split(/\s*&&\s*/).map((s) => s.trim()).filter(Boolean);
    for (const seg of segments) {
      const projMatches = [...seg.matchAll(/--project=(chromium|firefox|webkit)/g)];
      if (projMatches.length > 0) {
        const bare = seg.replace(/\s*--project=(chromium|firefox|webkit)/g, "").trim();
        for (const m of projMatches) out.add(`${m[1]}::${bare}`);
      } else {
        for (const engine of engines) out.add(`${engine}::${seg}`);
      }
    }
  }
  return out;
}

describe("faster-gate round-2 invariants (a90dd03ce)", () => {
  test("Finding (a): fullGroupsJobs does not drop real GROUPS checks when headScripts is passed", () => {
    const headPkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    const jobs = fullGroupsJobs(
      { base: BASE_SHA, branch: "next", head: "b".repeat(40) },
      headPkg.scripts,
    );
    const checks = new Set(jobs.map((j) => j.check));
    expect(checks.has("drawer-pressed-layer:check")).toBe(true);
    expect(checks.has("scaffold-package:check")).toBe(true);
    expect(checks.has("scaffold-server-package:check")).toBe(true);
  });

  test("Finding (b): guard-checks preserves every per-engine split check across all 135 component, style, element, and shared files", async () => {
    const headPkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    const components = await componentFolders();
    const imports = await componentImports(components);
    const elements = await elementIndex(components);
    const exercises = await checkExercises(headPkg.scripts, components, elements);
    const matrixInputs = await collectMatrixInputPaths(REPO_ROOT);
    const styleImporters = collectStyleImporters(REPO_ROOT, components);

    const testFiles: string[] = [
      ...[...components].map((c) => `src/components/${c}/index.ts`),
      ...[...components].map((c) => `src/styles/components/_${c}.scss`),
      ...[...components].map((c) => `src/elements/${c}.ts`),
      "src/core/dom/events.ts",
      "src/styles/abstract/_mixins.scss",
      "src/styles/tokens/_color.scss",
      "src/styles/base/_reset.scss",
      "src/elements/base.ts",
      "src/elements/ssr.ts",
      "scripts/build.ts",
      "scripts/ci-checks.ts",
      "package.json",
    ];

    // 1. Permanent sibling-engine invariant: split per-engine checks run whenever
    //    their parent check runs, even with no browser:* labels.
    const missingSiblings: string[] = [];
    for (const file of testFiles) {
      const picks = new Set(
        selectGuardChecks({
          files: [file],
          labels: [],
          components,
          scripts: headPkg.scripts,
          imports,
          elements,
          exercises,
          matrixInputs,
          styleImporters,
        }).map((p) => p.check),
      );
      if (picks.has("forced-colors-edges:check") && !picks.has("forced-colors-edges-firefox:check")) {
        missingSiblings.push(`${file}: missing forced-colors-edges-firefox:check`);
      }
      if (picks.has("ssr-upgrade:check") && !picks.has("ssr-upgrade-webkit:check")) {
        missingSiblings.push(`${file}: missing ssr-upgrade-webkit:check`);
      }
    }
    expect(missingSiblings).toEqual([]);

    // 2. When pre-split base commit is present in git history, assert zero lost
    //    (engine, spec) coverage across all 135 files.
    const hasBase = Bun.spawnSync(["git", "-C", REPO_ROOT, "cat-file", "-e", `${BASE_SHA}^{commit}`]).exitCode === 0;
    if (hasBase) {
      const tmp = mkdtempSync(join(tmpdir(), "guard-135-cmp-"));
      try {
        execSync(`git -C "${REPO_ROOT}" archive ${BASE_SHA} scripts package.json src browser-checks conformance | tar -x -C "${tmp}"`);
        execSync(`ln -s "${REPO_ROOT}/node_modules" "${tmp}/node_modules"`);
        const baseCi = await import(join(tmp, "scripts/ci-checks.ts"));
        const baseGuard = await import(join(tmp, "scripts/guard-checks.ts"));
        const basePkg = JSON.parse(readFileSync(join(tmp, "package.json"), "utf8")) as {
          scripts: Record<string, string>;
        };
        const baseComps = await baseCi.componentFolders();
        const baseImports = await baseCi.componentImports(baseComps);
        const baseElements = await baseCi.elementIndex(baseComps);
        const baseExercises = await baseCi.checkExercises(basePkg.scripts, baseComps, baseElements);
        const baseMatrix = await baseGuard.collectMatrixInputPaths(tmp);
        const baseStyleImp = baseGuard.collectStyleImporters(tmp, baseComps);

        // Pre-split `elements:check:b` chained four component-specific a11y specs onto
        // `elements.pw.ts -g '@b$'`, running them as collateral on every component.
        // Post-split, each runs on every shared/core file AND on every component
        // (and dependent) covered by its own check; only unrelated component-only
        // diffs omit the unrelated split spec.
        const ELEMENTS_B_SPLIT_SPECS: Readonly<Record<string, string>> = {
          "chromium::bunx --bun playwright test browser-checks/a11y-name-role-a.pw.ts": "a11y-name-role-a:check",
          "chromium::bunx --bun playwright test browser-checks/a11y-wrapper-opt-in.pw.ts": "a11y-wrapper-opt-in:check",
          "chromium::bunx --bun playwright test browser-checks/a11y-name-role-e.pw.ts": "a11y-name-role-e:check",
          "chromium::bunx --bun playwright test browser-checks/a18-card-actions.pw.ts": "a18-card-actions:check",
        };
        const SHARED_TEST_FILES = new Set([
          "src/core/dom/events.ts",
          "src/styles/abstract/_mixins.scss",
          "src/styles/tokens/_color.scss",
          "src/styles/base/_reset.scss",
          "src/elements/base.ts",
          "src/elements/ssr.ts",
          "scripts/build.ts",
          "scripts/ci-checks.ts",
          "package.json",
        ]);
        const componentOfFile = (file: string): string | null =>
          /^src\/components\/([^/]+)\//.exec(file)?.[1]
          ?? /^src\/styles\/components\/_([^/]+)\.scss$/.exec(file)?.[1]
          ?? elements.byFile.get(file)
          ?? null;

        const regressions: string[] = [];
        for (const file of testFiles) {
          const bPicks = baseGuard.selectGuardChecks({
            files: [file],
            labels: [],
            components: baseComps,
            scripts: basePkg.scripts,
            imports: baseImports,
            elements: baseElements,
            exercises: baseExercises,
            matrixInputs: baseMatrix,
            styleImporters: baseStyleImp,
          });
          const hPicks = selectGuardChecks({
            files: [file],
            labels: [],
            components,
            scripts: headPkg.scripts,
            imports,
            elements,
            exercises,
            matrixInputs,
            styleImporters,
          });
          const bExp = expandBrowserPicks(bPicks, basePkg.scripts, baseCi.GROUPS);
          const hExp = expandBrowserPicks(hPicks, headPkg.scripts, GROUPS);
          const comp = componentOfFile(file);
          const isShared = SHARED_TEST_FILES.has(file) || comp === null;
          const hStaticChecks = new Set(hPicks.map((p) => p.check));
          // forced-colors-edges.pw.ts declares engines("chromium", "firefox") only, so ignore
          // the pre-split GROUPS webkit entry that always skipped inside Playwright.
          const lost = [...bExp].filter((entry) => {
            if (hExp.has(entry)) return false;
            if (entry === "webkit::bunx --bun playwright test browser-checks/forced-colors-edges.pw.ts") return false;
            const sep = entry.indexOf("::");
            const eng = entry.slice(0, sep);
            const seg = entry.slice(sep + 2);
            // Step 1 dedup: generate-adapters --check runs once as an always-on static gate.
            if (seg === "bun run scripts/generate-adapters.ts --check" && hStaticChecks.has(seg)) return false;
            // Step 1 dedup: bare material-compat.pw.ts already includes the @core$ test.
            if (seg === "bunx --bun playwright test browser-checks/material-compat.pw.ts -g '@core$'"
              && hExp.has(`${eng}::bunx --bun playwright test browser-checks/material-compat.pw.ts`)) return false;
            // Step 1 dedup: upgrade-checked-adapters.pw.ts is partitioned across its three checks
            // (`upgrade checked adapters$`, `@text-field$`, `@button-focus-known$`). On shared files
            // all three partitions must be present; on component-only diffs the component's own
            // partition runs.
            if (seg === "bunx --bun playwright test browser-checks/upgrade-checked-adapters.pw.ts") {
              const p1 = `${eng}::bunx --bun playwright test browser-checks/upgrade-checked-adapters.pw.ts -g 'upgrade checked adapters$'`;
              const p2 = `${eng}::bunx --bun playwright test browser-checks/upgrade-checked-adapters.pw.ts -g '@text-field$'`;
              const p3 = `${eng}::bunx --bun playwright test browser-checks/upgrade-checked-adapters.pw.ts -g '@button-focus-known$'`;
              if (isShared ? (hExp.has(p1) && hExp.has(p2) && hExp.has(p3)) : (hExp.has(p1) || hExp.has(p2) || hExp.has(p3))) {
                return false;
              }
            }
            // Step 1 dedup: drawer-pressed-layer.pw.ts runs solely in drawer-pressed-layer:check
            // and scaffold-server-package.ts solely in scaffold-server-package:check, so unrelated
            // component diffs no longer drag them as collateral.
            const dedupOwnCheck: Readonly<Record<string, string>> = {
              "bunx --bun playwright test browser-checks/drawer-pressed-layer.pw.ts": "drawer-pressed-layer:check",
              "bunx --bun playwright test browser-checks/scaffold-server.pw.ts": "scaffold-server:check",
              "bun run scripts/check-scaffold-server-package.ts": "scaffold-server-package:check",
              "bun run scripts/check-scaffold-package.ts": "scaffold-package:check",
            };
            const ownCheck = dedupOwnCheck[seg];
            if (ownCheck && !isShared && comp) {
              const covered = new Set([...(COVERS[ownCheck] ?? []), ...(exercises.get(ownCheck) ?? [])]);
              if (!covered.has(comp)) return false;
            }
            const splitCheck = ELEMENTS_B_SPLIT_SPECS[entry];
            if (splitCheck && !isShared && comp) {
              const covered = new Set([...(COVERS[splitCheck] ?? []), ...(exercises.get(splitCheck) ?? [])]);
              if (!covered.has(comp)) return false;
            }
            return true;
          });
          if (lost.length > 0) regressions.push(`${file}: ${lost.join(", ")}`);
        }
        expect(regressions).toEqual([]);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
  }, 30_000);

  test("Finding (c): expectedCoverageJobs does not require bottom-app-bar-toolbar:check for an unrelated fast-lane src/ change", async () => {
    const headPkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    const components = await componentFolders();
    const imports = await componentImports(components);
    const elements = await elementIndex(components);
    const exercises = await checkExercises(headPkg.scripts, components, elements);
    const matrixInputs = await collectMatrixInputPaths(REPO_ROOT);
    const styleImporters = collectStyleImporters(REPO_ROOT, components);

    const changed = ["src/components/menu/menu.ts"];
    const guardSet = new Set(
      selectGuardChecks({
        files: changed,
        labels: [],
        components,
        scripts: headPkg.scripts,
        imports,
        elements,
        exercises,
        matrixInputs,
        styleImporters,
      }).map((p) => p.check),
    );
    const expected = expectedCoverageJobs(
      changed,
      { base: BASE_SHA, branch: "next", head: "b".repeat(40) },
      { baseScripts: headPkg.scripts, headScripts: headPkg.scripts },
    );
    const unpickedBrowser = expected
      .filter((job) => job.engine !== null && !guardSet.has(job.check))
      .map((job) => job.check);
    expect([...new Set(unpickedBrowser)]).toEqual([]);
  });
});
