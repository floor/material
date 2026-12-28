// test/build/ci-checks.test.ts
//
// The browser matrix and the fast tier (scripts/ci-checks.ts). A pull request
// runs the checks of the components it touches; anything shared, unknown or
// without a check of its own runs everything. These tests keep the manifest
// whole, so a new check or a new component cannot fall outside it unnoticed.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { namedEngines } from "../../browser-checks/named-engines";
import { browserSpecs } from "../../scripts/browser-check-command";
import { browserShards, checkExercises, checkTestInputs, checksOfScript, COVERS, elementIndex, FAST_TIER_VARIABLE, FULL_LABEL, GROUPS, NO_CHECK_OF_ITS_OWN, SMOKE, classify, componentFolders, componentImports, dependentsOf, hostGroups, readCorePaths, sanitizeSelectionReason, select, selectDiffChecks, selectionPicks, selectionRequiresFullGroups } from "../../scripts/ci-checks";
import { manifestPlacementFailures, mergeCheckManifests, parseCheckManifest, readCheckManifests, unknownManifestChecks } from "../../scripts/ci-check-manifests";

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };

const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
const components = await componentFolders();
const every = GROUPS.flatMap((group) => [...group.checks]);
const imports = await componentImports(components);
const elements = await elementIndex(components);
const exercises = await checkExercises(scripts, components, elements);
const testInputs = await checkTestInputs(scripts);
// The fast tier switched on, as the repository variable does, with the imports and coverage the source really has.
const pick = (files: string[], extra: { labels?: string[]; runAll?: boolean; fastTier?: boolean; base?: string } = {}) =>
  select({ files, components, scripts, imports, elements, exercises, testInputs, fastTier: true, base: "main", ...extra });

describe("the browser matrix", () => {
  test("names each group once, and each check in exactly one group", () => {
    expect(new Set(GROUPS.map((group) => group.group)).size).toBe(GROUPS.length);
    expect(new Set(every).size).toBe(every.length);
  });

  test("an explicit engine value must be one of the two, or the run is refused", () => {
    for (const args of [["--engine"], ["--engine="], ["--engine=firefox"]]) {
      const run = Bun.spawnSync([process.execPath, "run", "scripts/check-carousel-layout-padding.ts", ...args],
        { stdout: "pipe", stderr: "pipe" });
      expect(run.exitCode, args.join(" ")).not.toBe(0);
      expect(run.stderr.toString()).toContain(args[0] === "--engine" ? "Use --engine=" : "Unknown --engine value");
    }
  });

  test("layout padding refuses an invalid direction before launching a browser", () => {
    for (const arg of ["--direction", "--direction=", "--direction=vertical"]) {
      const run = Bun.spawnSync([process.execPath, "run", "scripts/check-carousel-layout-padding.ts", arg],
        { stdout: "pipe", stderr: "pipe" });
      expect(run.exitCode, arg).not.toBe(0);
      expect(run.stderr.toString()).toContain(arg === "--direction" ? "Use --direction=" : "Unknown --direction value");
    }
  });

  test("packs the full matrix into 43 shards with every group and engine", () => {
    const shards = browserShards(GROUPS);
    expect(shards).toHaveLength(43);
    expect(shards.find(shard => shard.group === "layout-count")).toEqual({
      group: "layout-count",
      browsers: "chromium",
      groups: [{ group: "layout-count", browsers: "chromium", checks: ["layout-count:check"] }],
    });
    expect(shards.find(shard => shard.group === "ssr-upgrade")).toEqual({
      group: "ssr-upgrade",
      browsers: "chromium",
      groups: [{ group: "ssr-upgrade", browsers: "chromium", checks: ["ssr-upgrade:check"] }],
    });
    expect(shards.find(shard => shard.group === "ssr-upgrade-webkit")).toEqual({
      group: "ssr-upgrade-webkit",
      browsers: "webkit",
      groups: [{ group: "ssr-upgrade-webkit", browsers: "webkit", checks: ["ssr-upgrade-webkit:check"] }],
    });
    expect(shards.find(shard => shard.group === "forced-colors-edges-firefox")).toEqual({
      group: "forced-colors-edges-firefox",
      browsers: "firefox",
      groups: [{ group: "forced-colors-edges-firefox", browsers: "firefox", checks: ["forced-colors-edges-firefox:check"] }],
    });
    expect(shards.flatMap(shard => shard.groups).sort((a, b) => a.group.localeCompare(b.group)))
      .toEqual([...GROUPS].sort((a, b) => a.group.localeCompare(b.group)));
    for (const [name, groups] of Object.entries({
      "components-a": ["components-a", "components-a-interactions"],
      "container-03": ["components-b", "components-b-interactions", "datepicker-menu-buttons"],
      "container-04": ["select-opening-keys", "select-menu-keyboard", "select-menu-density", "slider", "wrapper-values", "listbox"],
      "forced-colors-edges": ["forced-colors-edges", "forced-colors-control-states"],
    })) {
      expect(shards.find(shard => shard.group === name)?.groups.map(group => group.group)).toEqual(groups);
    }
    for (const shard of shards) {
      expect(shard.browsers.split(" ")).toEqual([...new Set(shard.groups.flatMap(group => group.browsers.split(" ")))].sort());
    }
  });

  test("keeps long groups isolated in their own shards and preserves their engine sets", () => {
    const shards = browserShards(GROUPS);
    for (const name of [
      "carousel-behaviour-a", "carousel-behaviour-b", "carousel-behaviour-keys-firefox", "carousel-behaviour-keys-webkit",
      "carousel-layout-padding-chromium", "carousel-layout-padding-webkit-ltr", "carousel-layout-padding-webkit-rtl",
      "carousel-fluid", "carousel-fluid-firefox", "carousel-fluid-webkit",
      "timepicker-scroll", "timepicker-element-motion",
      "scaffold-a", "ssr-b", "heap-budgets", "heap-budgets-retention",
    ]) {
      expect(shards.find(shard => shard.group === name)?.groups).toEqual(GROUPS.filter(group => group.group === name));
    }
    expect(shards.find(shard => shard.group === "heap-budgets-retention")).toEqual({
      group: "heap-budgets-retention",
      browsers: "chromium",
      groups: [{ group: "heap-budgets-retention", browsers: "chromium", checks: ["heap-budgets-retention:check"] }],
    });
    expect(shards.find(shard => shard.group === "carousel-behaviour-keys-firefox")?.browsers).toBe("firefox");
    expect(shards.find(shard => shard.group === "carousel-behaviour-keys-webkit")?.browsers).toBe("webkit");
    expect(shards.find(shard => shard.group === "carousel-layout-padding-chromium")?.browsers).toBe("chromium");
    expect(shards.find(shard => shard.group === "carousel-layout-padding-webkit-ltr")?.browsers).toBe("webkit");
    expect(shards.find(shard => shard.group === "carousel-layout-padding-webkit-rtl")?.browsers).toBe("webkit");
    expect(shards.find(shard => shard.group === "carousel-fluid")?.browsers).toBe("chromium");
    expect(shards.find(shard => shard.group === "carousel-fluid-firefox")?.browsers).toBe("firefox");
    expect(shards.find(shard => shard.group === "carousel-fluid-webkit")?.browsers).toBe("webkit");
    expect(shards.find(shard => shard.group === "ssr-b")?.browsers).toBe("firefox webkit");
    expect(shards.find(shard => shard.group === "host-03")?.browsers).toBe("chromium webkit");
  });

  test("splits select-menu-keyboard and fab-menu-items without losing or duplicating checks", () => {
    const keyboard = GROUPS.find(group => group.group === "select-menu-keyboard");
    const density = GROUPS.find(group => group.group === "select-menu-density");
    expect(keyboard).toEqual({
      group: "select-menu-keyboard",
      browsers: "chromium firefox webkit",
      checks: ["menu-pending-keys:check"],
    });
    expect(density).toEqual({
      group: "select-menu-density",
      browsers: "chromium firefox webkit",
      checks: ["select-check-dense:check", "menu-density-pointer:check"],
    });
    const fabShadow = GROUPS.find(group => group.group === "fab-menu-shadow");
    const fabItems = GROUPS.find(group => group.group === "fab-menu-items");
    expect(fabShadow).toEqual({
      group: "fab-menu-shadow",
      browsers: "chromium firefox webkit",
      checks: ["fab-menu-shadow:check"],
    });
    expect(fabItems).toEqual({
      group: "fab-menu-items",
      browsers: "chromium webkit",
      checks: [
        "fab-menu-items:check", "fab-list-escape:check", "fab-baseline-options:check",
        "fab-surface:check", "fab-branded-variant:check", "extended-fab-baseline-typography:check",
        "extended-fab-branded-variant:check",
      ],
    });
    for (const check of [
      "menu-pending-keys:check", "select-check-dense:check", "menu-density-pointer:check",
      "fab-menu-shadow:check", "fab-menu-items:check", "fab-list-escape:check",
      "fab-baseline-options:check", "fab-surface:check", "fab-branded-variant:check",
      "extended-fab-baseline-typography:check", "extended-fab-branded-variant:check",
    ]) {
      const owners = GROUPS.filter(group => group.checks.includes(check)).map(group => group.group);
      expect(owners).toHaveLength(1);
    }
    const container11 = browserShards(GROUPS).find(shard => shard.group === "container-11");
    expect(container11?.groups.map(group => group.group)).toContain("fab-menu-shadow");
    expect(container11?.groups.map(group => group.group)).toContain("fab-menu-items");
  });

  test("the long carousel checks keep both original engines and directions in CI", () => {
    for (const engine of ["firefox", "webkit"]) {
      expect(scripts[`carousel-behaviour-keys-${engine}:check`])
        .toBe(`ENGINES=${engine} ROWS=keys bun run test/pages/components/carousel/engine-option/behaviour.ts`);
    }
    for (const direction of ["ltr", "rtl"]) {
      expect(scripts[`carousel-layout-padding-webkit-${direction}:check`])
        .toBe(`bun run scripts/check-carousel-layout-padding.ts --engine=webkit --direction=${direction}`);
    }
  });

  test("gives each scaffold workload its own deadline with the original engines", () => {
    const scaffoldAShard = browserShards(GROUPS).find(shard => shard.group === "scaffold-a");
    expect(scaffoldAShard?.groups).toEqual([{
      group: "scaffold-a", browsers: "chromium firefox webkit",
      checks: ["scaffold:check", "scaffold-package:check", "scaffold-server:check", "scaffold-server-package:check", "scaffold-breakpoints:check", "scaffold-back-motion:check", "scaffold-region-height:check", "scaffold-app-bar-flow:check"],
    }]);
    const container02 = browserShards(GROUPS).find(shard => shard.group === "container-02");
    expect(container02?.browsers).toBe("chromium firefox webkit");
    expect(container02?.groups).toEqual([
      {
        group: "scaffold-pane-interactions", browsers: "chromium firefox webkit",
        checks: ["scaffold-adapters:check", "scaffold-pane-bars:check", "scaffold-drag-handle:check", "scaffold-third-pane:check"],
      },
      {
        group: "scaffold-b", browsers: "chromium firefox webkit",
        checks: ["scaffold-split-pane:check", "scaffold-rail-regions:check", "scaffold-rulers:check", "scaffold-reflow:check", "scaffold-nav-swap:check", "scaffold-nested:check", "scaffold-webkit-zoom:check", "scaffold-containers:check", "scaffold-custom-layout:check"],
      },
    ]);
  });

  test("packages only the selected check and retains its arguments and engines", () => {
    const selected = pick(["browser-checks/theme-documents.pw.ts"]).matrix;
    expect(selected).toHaveLength(1);
    const group = { ...selected[0], args: "--fixture-arg" };
    expect(browserShards([group]).flatMap(shard => shard.groups)).toEqual([group]);
    expect(browserShards([])).toEqual([]);
  });

  test("runs only scripts package.json defines", () => {
    expect(every.filter((check) => !(check in scripts))).toEqual([]);
  });

  test("gives every group at least one engine and one check", () => {
    for (const group of GROUPS) {
      expect(group.checks.length).toBeGreaterThan(0);
      expect(group.browsers.split(" ").every((engine) => ["chromium", "firefox", "webkit"].includes(engine))).toBe(true);
    }
  });
});

describe("what each check covers", () => {
  test("tags only checks the matrix runs, with folders of src/components", () => {
    expect(Object.keys(COVERS).filter((check) => !every.includes(check))).toEqual([]);
    const unknown = Object.values(COVERS).flat().filter((name) => !components.has(name));
    expect(unknown).toEqual([]);
  });

  // The rule a new component meets: it is covered by a tagged check, or it is
  // listed as having none (and then runs the full matrix). A folder in
  // neither list fails here.
  test("places every folder of src/components: covered by a tagged check, or listed as having none", () => {
    const covered = new Set(Object.values(COVERS).flat());
    const unplaced = [...components].filter((name) => !covered.has(name) && !NO_CHECK_OF_ITS_OWN.includes(name));
    expect(unplaced).toEqual([]);
    expect(NO_CHECK_OF_ITS_OWN.filter((name) => covered.has(name) || !components.has(name))).toEqual([]);
  });

  test("a folder that is in neither list is reported", () => {
    const withNew = new Set([...components, "brand-new"]);
    const covered = new Set(Object.values(COVERS).flat());
    expect([...withNew].filter((name) => !covered.has(name) && !NO_CHECK_OF_ITS_OWN.includes(name))).toEqual(["brand-new"]);
  });

  test("every folder of src/components has a manifest that places it", () => {
    const root = resolve(import.meta.dir, "../..");
    const manifests = readCheckManifests(root);
    expect(manifestPlacementFailures(components, manifests)).toEqual([]);
    expect([...manifests.keys()].sort()).toEqual([...components].sort());
    // A folder in no manifest fails.
    const withNew = new Set([...components, "brand-new"]);
    expect(manifestPlacementFailures(withNew, manifests)).toEqual(["brand-new: no manifest scripts/ci-checks/brand-new.json"]);
  });

  test("COVERS and NO_CHECK_OF_ITS_OWN are exactly the manifests merged", () => {
    const manifests = readCheckManifests(resolve(import.meta.dir, "../.."));
    const merged = mergeCheckManifests(manifests);
    expect(COVERS).toEqual(merged.covers);
    expect(NO_CHECK_OF_ITS_OWN).toEqual(merged.noCheckOfItsOwn);
  });

  test("a check named in a manifest that is not a command in GROUPS is reported", () => {
    const typo = parseCheckManifest("scripts/ci-checks/select.json", { checks: [...(COVERS["select:check"] ?? []).map(() => "select:check"), "select-typo:check"] });
    expect(unknownManifestChecks(new Map([["select", typo]]), new Set(every))).toEqual(["select: select-typo:check"]);
    expect(unknownManifestChecks(readCheckManifests(resolve(import.meta.dir, "../..")), new Set(every))).toEqual([]);
  });

  test("the smoke set is made of checks the matrix runs, none of them a component's", () => {
    expect(SMOKE.filter((check) => !every.includes(check) || check in COVERS)).toEqual([]);
  });
});

describe("the fast tier", () => {
  test("a change to one component runs its checks, the smoke set, and the checks that explicitly exercise it", () => {
    const result = pick(["src/components/carousel/engine/windowed.ts", ".changes/carousel.md", "scripts/fixtures/sass-config-baseline.json", "test/components/carousel/carousel.test.ts"]);
    expect(result.full).toBe(false);
    expect(result.checks).toEqual(expect.arrayContaining(["carousel-behaviour-a:check", "carousel-behaviour-b:check", "carousel-behaviour-keys-firefox:check", "carousel-behaviour-keys-webkit:check", "carousel-compare:check", "carousel-engine:check", "carousel-fluid-sweep-firefox:check", "carousel-fluid-sweep-webkit:check", "carousel-fluid-sweep:check", "carousel-iframe-drag:check", "carousel-layout-padding-chromium:check", "carousel-layout-padding-webkit-ltr:check", "carousel-layout-padding-webkit-rtl:check",
      "carousel-loop-inset:check", "carousel-reference:check", "carousel-uncontained-widths:check", "carousel:check", "consumer:check", "core:check", "heap-budgets:check", "zoom-shadow:check"]));
    // The checks that explicitly name carousel in their scripts or fixtures run
    // too: the ones that were red after #1565 because nothing picked them.
    expect(result.checks).toEqual(expect.arrayContaining(["elements:check:a", "elements:check:b", "ssr:check:a", "ssr:check:b", "ssr-upgrade:check", "ssr-upgrade-webkit:check", "preupgrade:check", "shadow-styles:check", "layout-count:check"]));
    // Checks that only bundle the whole-library elements barrel, filter
    // check-elements.ts to another component, or hash build/registry metadata
    // stay out of a carousel PR.
    for (const excluded of ["rtl:check", "matrix:check", "card-state-layers:check", "card-actions-gap:check", "menu-opening-focus:check", "menu-dense-padding:check", "tokens:catalogue-browser:check"]) {
      expect(result.checks).not.toContain(excluded);
    }
    expect(result.matrix.map((group) => group.group)).toEqual(expect.arrayContaining(["carousel-behaviour-a", "carousel-behaviour-b", "carousel-behaviour-keys-firefox", "carousel-behaviour-keys-webkit", "carousel-compare", "carousel-engine",
      "carousel-fluid", "carousel-fluid-firefox", "carousel-fluid-webkit", "carousel-layout-padding-chromium", "carousel-layout-padding-webkit-ltr", "carousel-layout-padding-webkit-rtl", "carousel-loop-inset", "carousel-reference", "carousel-uncontained-widths", "components-a", "components-b", "elements-a", "elements-b", "heap-budgets", "layout-count", "ssr-a", "ssr-b", "ssr-upgrade", "ssr-upgrade-webkit", "zoom-shadow"]));
    // A group keeps only its selected checks, in their order.
    expect(result.matrix.find((group) => group.group === "components-a")?.checks).toEqual([
      "core:check", "direction-late-mount:check", "keyboard-focus:check", "timepicker-transitions:check",
      "timepicker-seconds-width:check", "icon-button-shape-default:check",
    ]);
    expect(result.matrix.find((group) => group.group === "components-a-interactions")?.checks).toEqual(["carousel:check"]);
    expect(result.matrix.find((group) => group.group === "carousel-behaviour-keys-firefox")).toMatchObject({
      browsers: "firefox", checks: ["carousel-behaviour-keys-firefox:check"],
    });
  });

  test("a change to a component picks every check that explicitly exercises it, derived from the code", () => {
    const misses: string[] = [];
    for (const name of components) {
      if (NO_CHECK_OF_ITS_OWN.includes(name)) continue;
      const result = pick([`src/components/${name}/index.ts`]);
      if (result.full) continue;
      for (const [check, covered] of exercises) {
        if (covered.has(name) && !result.checks.includes(check)) misses.push(`${name} does not pick ${check}`);
      }
    }
    expect(misses).toEqual([]);
  });

  test("a change to a custom element picks its component's checks", () => {
    const result = pick(["src/elements/carousel.ts"]);
    expect(result.full).toBe(false);
    expect(result.checks).toContain("carousel:check");
    expect(result.checks).toContain("elements:check:a");
  });

  test("a component's stylesheet counts as the component", () => {
    const result = pick(["src/styles/components/_tooltip.scss"]);
    expect(result.full).toBe(false);
    expect(result.checks).toContain("tooltip:check");
    expect(result.checks).toContain("tooltip-menu:check");
    expect(result.checks).toContain("tooltip-hide-delay:check");
    // A check that exercises no component at all stays out, and substring
    // matches like bottom-app-bar must not match m-app-bar (top-app-bar).
    expect(result.checks).not.toContain("a11y-svg:check");
    expect(exercises.get("tooltip:check")?.has("top-app-bar")).toBeFalsy();
  });

  test("a button-group stylesheet runs the profile check and the density checks", () => {
    const result = pick(["src/styles/components/_button-group.scss"]);
    expect(result.full).toBe(false);
    for (const check of ["button-profile:check", "preupgrade:check", "density:check", "spring-tokens:check"]) {
      expect(result.checks).toContain(check);
    }
  });

  test("heap-budgets:check runs for its five measured components and for src/core", () => {
    for (const comp of ["carousel", "text-field", "button", "switch", "checkbox"]) {
      const result = pick([`src/components/${comp}/index.ts`]);
      expect(result.checks, comp).toContain("heap-budgets:check");
    }
    const coreResult = pick(["src/core/dom/focus.ts"]);
    expect(coreResult.full).toBe(true);
    expect(coreResult.checks).toContain("heap-budgets:check");
  });

  test("select-check-dense:check runs for select changes", () => {
    const result = pick(["src/components/select/select.ts"]);
    expect(result.full).toBe(false);
    expect(result.checks).toContain("select-check-dense:check");
  });

  test("an element stylesheet runs the styles group", () => {
    const result = pick(["src/styles/elements/_button.scss"]);
    expect(result.full).toBe(false);
    const styles = GROUPS.find((group) => group.group === "styles")!.checks;
    for (const check of styles) expect(result.checks).toContain(check);
    expect(result.checks).not.toContain("button-profile:check");
  });

  test("a check that reads a component stylesheet is tagged to that component", () => {
    const pattern = /["']src\/styles\/(?:components|elements)\/_([^"'/]+)\.scss["']/g;
    const misses: string[] = [];
    for (const file of readdirSync("scripts").filter((name) => /^check-[\w.-]+\.ts$/.test(name))) {
      const checks = checksOfScript(`scripts/${file}`, scripts);
      if (!checks.length) continue;
      const text = readFileSync(join("scripts", file), "utf8");
      for (const match of text.matchAll(pattern)) {
        const name = match[1]!;
        if (!components.has(name)) continue;
        for (const check of checks) {
          if (!COVERS[check]?.includes(name)) misses.push(`${check} reads ${name} in scripts/${file}`);
        }
      }
    }
    expect(misses).toEqual([]);
  });

  test("two components run both sets", () => {
    const result = pick(["src/components/dialog/dialog.ts", "src/components/list/list.ts"]);
    expect(result.full).toBe(false);
    for (const check of ["dialog-afteropen:check", "closed-surfaces:check", "list-conformance:check", "listbox:check"]) expect(result.checks).toContain(check);
  });

  for (const name of ["slider", "wrapper-values", "select-submenu-values"]) {
    test(`a standalone ${name} selection installs and runs each declared engine once`, () => {
      const file = `browser-checks/${name}.pw.ts`;
      const check = `${name}:check`;
      const engines = namedEngines(readFileSync(file, "utf8"));
      const result = pick([file]);
      expect(result.full).toBe(false);
      const group = result.matrix.find(({ checks }) => checks.includes(check));
      expect(group?.browsers.split(" ")).toEqual(engines);
      const steps = browserSpecs(check, `bun run ${check}`, scripts[check]);
      const runs = steps?.filter(step => step.file === file)
        .flatMap(step => step.project ? [step.project] : engines);
      expect(runs).toEqual(engines);
    });
  }

  test("runs sheet closed focus in the closed-surfaces group on all three engines", () => {
    const result = pick(["browser-checks/sheet-closed-focus.pw.ts"]);
    expect(result.full).toBe(false);
    expect(result.matrix).toEqual([{
      group: "closed-surfaces",
      browsers: "chromium firefox webkit",
      checks: ["sheet-closed-focus:check"],
    }]);
  });

  test("checks canvas theme changes across documents in all three engines", () => {
    const result = pick(["browser-checks/theme-documents.pw.ts"]);
    expect(result.full).toBe(false);
    expect(result.matrix).toEqual([{
      group: "theme-documents",
      browsers: "chromium firefox webkit",
      checks: ["theme-documents:check"],
    }]);
  });

  test("a group keeps its engines and its arguments", () => {
    const result = pick(["src/components/menu/menu.ts"]);
    const menuFocusRing = result.matrix.find((group) => group.group === "menu-focus-ring")!;
    expect(menuFocusRing.browsers).toBe("chromium webkit");
    expect(browserShards([menuFocusRing])[0]!.browsers).toBe("chromium webkit");
    expect(result.matrix.find((group) => group.group === "menu-deferred")!.browsers).toBe("chromium webkit");
    expect(browserShards(result.matrix).find((shard) => shard.group === "host-03")!.browsers).toBe("chromium webkit");
    expect(GROUPS.find((group) => group.group === "conformance-matrix")!.args).toBeUndefined();
  });

  test("documents, pin updates and unit tests run no browser check", () => {
    for (const files of [["docs/guide.md"], ["CONTRIBUTING.md", ".changes/note.md"], ["test/core/utils.test.ts"],
      ["scripts/fixtures/type-shapes.json"], ["scripts/pins-update.ts"]]) {
      const result = pick(files);
      expect(result.full).toBe(false);
      expect(result.matrix).toEqual([]);
    }
  });

  test("the readme runs the check that runs its examples", () => {
    expect(pick(["README.md"]).checks).toEqual(["readme-browser:check"]);
  });

  test("a changed check spec runs the checks that use it", () => {
    const result = pick(["browser-checks/carousel-click-drag.pw.ts"]);
    expect(result.full).toBe(false);
    expect(result.checks).toEqual(["carousel:check"]);
  });

  test("changing the pre-upgrade scorer runs its caller's browser check", () => {
    const result = pick(["scripts/preupgrade-score.ts"]);
    expect(result.full).toBe(false);
    expect(result.checks).toEqual(["preupgrade:check"]);
  });
});

describe("test pages and fixtures", () => {
  test("a component test page with a reader selects that component plus every check naming the page", () => {
    const slider = pick(["test/pages/components/slider/index.html"]);
    expect(slider.full).toBe(false);
    expect(slider.checks).toContain("slider:check");

    const extra = select({
      files: ["test/pages/components/button/index.html"],
      components,
      scripts,
      imports,
      elements,
      exercises,
      fastTier: true,
      base: "main",
      testInputs: new Map([["test/pages/components/button/index.html", new Set(["readme-browser:check"])]]),
    });
    expect(extra.full).toBe(false);
    expect(extra.checks).toContain("button-part-position:check");
    expect(extra.checks).toContain("readme-browser:check");
  });

  test("a test page or fixture with known readers selects only those readers", () => {
    const fixture = pick(["test/fixtures/shadow-host.ts"]);
    expect(fixture.full).toBe(false);
    expect(fixture.checks).toContain("shadow-host:check");

    const shared = pick(["test/pages/shared/forced-control-states.js"]);
    expect(shared.full).toBe(false);
    expect(shared.checks.length).toBeGreaterThan(0);
  });

  test("a test page or fixture without a known reader runs everything, even for a known component", () => {
    for (const file of [
      "test/pages/components/carousel/index.html",
      "test/pages/components/navigation-rail/index.html",
      "test/pages/shared/unreferenced.html",
      "test/fixtures/ci-select/carousel.txt",
      "test/pages/components/nonexistent/index.html",
    ]) {
      const result = pick([file]);
      expect(result.full, file).toBe(true);
      expect(result.checks.length, file).toBe(every.length);
    }
  });

  test("our own gate entrypoints apply the same test-page and fixture mapping", () => {
    expect(selectionRequiresFullGroups({ files: ["test/pages/components/slider/index.html"], scripts }).full).toBe(false);
    expect(selectionRequiresFullGroups({ files: ["test/fixtures/shadow-host.ts"], scripts }).full).toBe(false);
    expect(selectionRequiresFullGroups({ files: ["test/pages/components/carousel/index.html"], scripts }).full).toBe(true);
    expect(selectionRequiresFullGroups({ files: ["test/fixtures/ci-select/carousel.txt"], scripts }).full).toBe(true);

    const guard = selectDiffChecks({
      files: ["test/fixtures/shadow-host.ts"],
      components,
      scripts,
      imports,
      elements,
      exercises,
      includeCoreSetOnFull: true,
    });
    expect(guard.checks.map((p) => p.check)).toContain("shadow-host:check");
  });

  test("fork PRs keep the stricter rule on both next and main with CI_FAST_TIER=1", () => {
    for (const file of ["test/pages/components/slider/index.html", "test/fixtures/shadow-host.ts"]) {
      const onNext = select({
        files: [file],
        event: "pull_request",
        base: "next",
        forkPr: true,
        changedLines: "",
        components,
        scripts,
        imports,
        elements,
        exercises,
        testInputs,
      });
      expect(onNext.full, `next:${file}`).toBe(true);

      const onMainFast = select({
        files: [file],
        event: "pull_request",
        base: "main",
        fastTier: true,
        forkPr: true,
        changedLines: "",
        components,
        scripts,
        imports,
        elements,
        exercises,
        testInputs,
      });
      expect(onMainFast.full, `main-fast:${file}`).toBe(true);
    }
  });

  test("CLI select without CI_CHANGED_FILES succeeds for push, merge_group, schedule, and workflow_dispatch", () => {
    const hostChecks = hostGroups().flatMap((group) => [...group.checks]);
    const cases: Array<{ event: string; ref?: string; expectedFull: boolean; expectedCount: number }> = [
      { event: "push", ref: "refs/heads/next", expectedFull: false, expectedCount: hostChecks.length },
      { event: "push", ref: "refs/heads/main", expectedFull: true, expectedCount: every.length },
      { event: "merge_group", expectedFull: true, expectedCount: every.length },
      { event: "schedule", expectedFull: true, expectedCount: every.length },
      { event: "workflow_dispatch", expectedFull: true, expectedCount: every.length },
    ];
    for (const c of cases) {
      const env: Record<string, string> = {
        PATH: process.env.PATH ?? "",
        CI_EVENT_NAME: c.event,
        ...(c.ref ? { CI_REF: c.ref } : {}),
      };
      const run = Bun.spawnSync([process.execPath, "scripts/ci-checks.ts", "select", "--json"], {
        env,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(run.exitCode, `${c.event} ${c.ref ?? ""}: ${run.stderr.toString()}`).toBe(0);
      const parsed = JSON.parse(run.stdout.toString().trim()) as { picks: string[] };
      expect(parsed.picks.length, `${c.event} ${c.ref ?? ""}`).toBe(c.expectedCount);
      if (!c.expectedFull) expect(parsed.picks).toEqual([...new Set(hostChecks)].sort());
    }
  });
});

describe("what runs the full matrix", () => {
  const full: Record<string, string[]> = {
    "the core": ["src/core/dom/direction.ts"],
    "the element base": ["src/elements/define.ts"],
    "shared styles": ["src/styles/abstract/_theme.scss"],
    "server rendering": ["src/ssr/index.ts"],
    "the package file": ["package.json"],
    "the lockfile": ["bun.lock"],
    "the workflow": [".github/workflows/ci.yml"],
    "this manifest": ["scripts/ci-checks.ts"],
    "the build": ["scripts/build.ts"],
    "a fixture that is not a pin": ["scripts/fixtures/elements.ts"],
    "a file nothing knows": ["tools/new-thing.sh"],
    "a component with no check of its own": ["src/components/badge/badge.ts"],
    "a component together with the core": ["src/components/carousel/carousel.ts", "src/core/compose/pipe.ts"],
  };
  for (const [name, files] of Object.entries(full)) {
    test(`${name}`, () => {
      const result = pick(files);
      expect(result.full).toBe(true);
      expect(result.checks.length).toBe(every.length);
      expect(result.matrix.length).toBe(GROUPS.length);
    });
  }

  test("every component listed as having no check of its own", () => {
    for (const name of NO_CHECK_OF_ITS_OWN) expect(pick([`src/components/${name}/index.ts`]).full).toBe(true);
  });

  test("a run that is not a pull request's, and an empty diff", () => {
    expect(select({ components, scripts, imports, fastTier: true }).full).toBe(true);
    expect(pick([]).full).toBe(true);
  });

  test("the full-ci label, and a workflow that asks for everything", () => {
    expect(pick(["src/components/carousel/carousel.ts"], { labels: ["bug", FULL_LABEL] }).full).toBe(true);
    expect(pick(["src/components/carousel/carousel.ts"], { runAll: true }).full).toBe(true);
    expect(pick(["src/components/carousel/carousel.ts"], { labels: ["bug"] }).full).toBe(false);
  });

  test("a check script no check uses is unknown", () => {
    expect(classify("scripts/check-nothing-uses-this.ts", components, scripts)).toEqual({ kind: "full", why: "scripts/check-nothing-uses-this.ts" });
  });
});

describe("the conformance data", () => {
  test("the conformance data and its modules run the scoped matrix check", () => {
    const result = pick(["conformance/matrix/button.json", "conformance/overrides/button.json", "scripts/conformance/button.ts"]);
    expect(result.full).toBe(false);
    expect(result.checks).toEqual(["matrix:check", "matrix:variants:check"]);
    expect(result.matrix).toEqual([{ group: "conformance-matrix", browsers: "chromium firefox webkit", checks: ["matrix:check", "matrix:variants:check"] }]);
    expect(browserShards(result.matrix)).toEqual([
      { group: "conformance-matrix", browsers: "chromium firefox webkit", groups: result.matrix },
    ]);
  });
});

describe("the switch", () => {
  test("off, every pull request runs the full matrix, whatever it touches", () => {
    for (const files of [["src/components/carousel/carousel.ts"], ["docs/guide.md"], ["test/core/utils.test.ts"]]) {
      const result = select({ files, components, scripts, imports });
      expect(result.full).toBe(true);
      expect(result.reason).toContain(FAST_TIER_VARIABLE);
      expect(result.matrix.length).toBe(GROUPS.length);
    }
    expect(pick(["src/components/carousel/carousel.ts"], { fastTier: false }).full).toBe(true);
  });

  test("on, the same change runs the fast tier", () => {
    expect(pick(["src/components/carousel/carousel.ts"]).full).toBe(false);
  });
});

describe("fork pull requests into next", () => {
  const corePaths = readCorePaths(".");
  const forkPick = (files: string[], extra: { labels?: string[]; runAll?: boolean; base?: string; forkPr?: boolean; changedLines?: string } = {}) =>
    select({ files, components, scripts, imports, elements, exercises, fastTier: false, base: "next", forkPr: true, corePaths, changedLines: "", ...extra });
  const diffFor = (file: string, lines: string) =>
    `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n${lines}\n`;

  test("selects only the touched component checks for a fork PR into next without CI_FAST_TIER", () => {
    const result = forkPick(["src/components/carousel/carousel.ts"]);
    expect(result.full).toBe(false);
    expect(result.forced).toBe(false);
    expect(selectionPicks(result)).toEqual(selectionPicks(pick(["src/components/carousel/carousel.ts"])));
  });

  test("does not narrow a fork PR targeting main without CI_FAST_TIER", () => {
    const result = forkPick(["src/components/carousel/carousel.ts"], { base: "main" });
    expect(result.full).toBe(true);
  });

  test("runs the full matrix when a fork edits ci-checks.ts, a manifest, a workflow, or any corePaths file", () => {
    for (const file of [
      "scripts/ci-checks.ts",
      "scripts/ci-checks/button.json",
      ".github/workflows/ci.yml",
      "src/components/carousel/engine/state.ts",
      "src/styles/elements/_config.scss",
      "src/elements/define.ts",
      "unknown/file.ts",
    ]) {
      const result = forkPick(["src/components/carousel/carousel.ts", file]);
      expect(result.full, file).toBe(true);
    }
    expect(forkPick(["src/components/carousel/carousel.ts"], { labels: [FULL_LABEL] })).toMatchObject({ full: true, forced: true });
  });

  test("real diffs (#2399, #2406, #2438) keep their counts and #2403/#2427 with one import run everything", () => {
    const cases = [
      ["#2399", 127, [".changes/button-icon-focus.md", "scripts/fixtures/sass-config-baseline.json", "src/elements/button.ts", "test/elements/button-icon.test.ts"], ""],
      ["#2406", 133, [".changes/progress-shape-sync.md", "scripts/fixtures/sass-config-baseline.json", "src/components/progress/api.ts", "src/components/progress/config.ts", "test/components/progress/progress.test.ts", "test/elements/progress.test.ts"], ""],
      ["#2438", 40, [".changes/navigation-drawer-label.md", "scripts/fixtures/sass-config-baseline.json", "src/elements/navigation-drawer.ts", "test/elements/drawer.test.ts"], ""],
      ["#2403", null, ["src/elements/split-button.ts", "test/elements/split-button-labels.test.ts"], `+import { SPLIT_BUTTON_DEFAULTS } from "../components/split-button/constants";`],
      ["#2427", null, ["src/elements/search.ts", "test/elements/search-leading-icon.test.ts"], `+import { SEARCH_ICONS } from "../components/search/constants";`],
    ] as const;
    for (const [label, expectedCount, files, changedLine] of cases) {
      const srcFile = files.find((file) => file.startsWith("src/"))!;
      const changedLines = changedLine ? diffFor(srcFile, changedLine) : "";
      const forkResult = forkPick([...files], { changedLines });
      if (expectedCount === null) {
        expect(forkResult, label).toMatchObject({ full: true, reason: "an import changed" });
        continue;
      }
      const gateResult = pick([...files]);
      expect(forkResult.full, label).toBe(false);
      expect(selectionPicks(forkResult), label).toEqual(selectionPicks(gateResult));
      expect(selectionPicks(forkResult).length, label).toBe(expectedCount);
    }
  });

  test("an element import change in any form runs everything; a change without an import keeps the short run", () => {
    const file = "src/elements/slider.ts";
    for (const [form, line] of [
      ["plain", `+import { createDialog } from "../components/dialog/dialog";`],
      ["relative path", `+import { x } from "../../src/components/dialog";`],
      ["template import()", "+const d = await import(`../../src/components/dialog`);"],
      ["side effect", `+import "../components/dialog/dialog";`],
      ["removed import", `-import { createDialog } from "../components/dialog/dialog";`],
      ["scss @use", `+@use "../styles/components/dialog";`],
      ["load-css", `+@include load-css("dialog");`],
    ] as const) {
      const result = forkPick([file], { changedLines: diffFor(file, line) });
      expect(result, form).toMatchObject({ full: true, reason: "an import changed" });
    }
    const short = forkPick([file], { changedLines: diffFor(file, "+  const width = 12;") });
    expect(short.full).toBe(false);
    expect(selectionPicks(short)).toEqual(selectionPicks(pick([file])));
    const nonSrc = forkPick(["test/elements/slider.test.ts"], {
      changedLines: diffFor("test/elements/slider.test.ts", `+import { createDialog } from "../../src/components/dialog/dialog";`),
    });
    expect(nonSrc.full).toBe(false);
    const missing = forkPick([file], { changedLines: undefined });
    expect(missing.full).toBe(true);
  });

  test("a fork PR changing a test page or a fixture runs everything", () => {
    for (const file of ["test/pages/components/button/index.html", "test/fixtures/shadow-host.ts"]) {
      const result = forkPick([file], { changedLines: diffFor(file, "+  changed") });
      expect(result, file).toMatchObject({ full: true, reason: "a test page changed" });
    }
  });

  test("a quoted line in a changed src stylesheet counts as a changed import", () => {
    const file = "src/styles/components/_button.scss";
    const result = forkPick([file], { changedLines: diffFor(file, `-  "dialog";`) });
    expect(result).toMatchObject({ full: true, reason: "an import changed" });
  });

  test("sanitizeSelectionReason neutralizes workflow commands, HTML, and markdown from fork file names", () => {
    const hostile = "\n::error::pwned\n##[set-output]<script>`bad`</script> is shared";
    const safe = sanitizeSelectionReason(hostile);
    expect(safe).not.toContain("\n");
    expect(safe).not.toContain("::");
    expect(safe).not.toContain("##[");
    expect(safe).not.toContain("<");
    expect(safe).not.toContain(">");
    expect(safe).not.toContain("`");

    const dir = mkdtempSync(join(tmpdir(), "ci-checks-stdout-"));
    try {
      const changedPath = join(dir, "changed-files.txt");
      const linesPath = join(dir, "changed-lines.txt");
      const outputPath = join(dir, "github-output.txt");
      writeFileSync(changedPath, "::error::x\n");
      writeFileSync(linesPath, diffFor("src/elements/slider.ts", "+  const x = 1;"));
      const run = Bun.spawnSync([process.execPath, "scripts/ci-checks.ts", "select"], {
        stdout: "pipe",
        stderr: "pipe",
        env: {
          PATH: process.env.PATH ?? "",
          CI_CHANGED_FILES: changedPath,
          CI_CHANGED_LINES: linesPath,
          CI_EVENT_NAME: "pull_request",
          CI_REF: "refs/pull/1/merge",
          CI_BASE_REF: "next",
          CI_FORK_PR: "1",
          CI_FAST_TIER: "",
          CI_LABELS: "",
          CI_RUN_ALL: "false",
          GITHUB_OUTPUT: outputPath,
        },
      });
      expect(run.exitCode, run.stderr.toString()).toBe(0);
      expect(run.stdout.toString()).not.toContain("::error::");
      expect(readFileSync(outputPath, "utf8")).not.toContain("::error::");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("runs from an archived base checkout with no node_modules and emits selected and omitted checks", () => {
    const dir = mkdtempSync(join(tmpdir(), "ci-checks-archive-"));
    try {
      const archive = Bun.spawnSync(["bash", "-lc", `git archive HEAD | tar -x -C "${dir}"`], { stdout: "pipe", stderr: "pipe" });
      expect(archive.exitCode, archive.stderr.toString()).toBe(0);
      writeFileSync(join(dir, "scripts", "ci-checks.ts"), readFileSync("scripts/ci-checks.ts"));
      expect(readdirSync(dir)).not.toContain("node_modules");
      const changedPath = join(dir, "changed-files.txt");
      const linesPath = join(dir, "changed-lines.txt");
      const outputPath = join(dir, "github-output.txt");
      writeFileSync(changedPath, "src/elements/navigation-drawer.ts\ntest/elements/drawer.test.ts\n");
      writeFileSync(linesPath, diffFor("src/elements/navigation-drawer.ts", "+  const label = 'x';"));
      const run = Bun.spawnSync([process.execPath, "scripts/ci-checks.ts", "select"], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
        env: {
          PATH: process.env.PATH ?? "",
          CI_CHANGED_FILES: changedPath,
          CI_CHANGED_LINES: linesPath,
          CI_EVENT_NAME: "pull_request",
          CI_REF: "refs/pull/2438/merge",
          CI_BASE_REF: "next",
          CI_FORK_PR: "1",
          CI_FAST_TIER: "",
          CI_LABELS: "",
          CI_RUN_ALL: "false",
          GITHUB_OUTPUT: outputPath,
        },
      });
      expect(run.exitCode, run.stderr.toString()).toBe(0);
      const out = Object.fromEntries(
        readFileSync(outputPath, "utf8").trim().split("\n").map((line) => {
          const i = line.indexOf("=");
          return [line.slice(0, i), line.slice(i + 1)];
        }),
      );
      expect(out.full).toBe("false");
      expect(out.browser).toBe("true");
      const selected = out.selected_checks!.split(" ").filter(Boolean);
      const omitted = out.omitted_checks!.split(" ").filter(Boolean);
      expect(selected).toEqual(selectionPicks(pick(["src/elements/navigation-drawer.ts", "test/elements/drawer.test.ts"])));
      expect(selected.length + omitted.length).toBe(new Set(every).size);
      expect(omitted.some((check) => selected.includes(check))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("imports between components", () => {
  // The case a reviewer proved: breaking menu/on-demand.ts fails select:check
  // (the select loads its menu through it), and a selection by folder name
  // ran the menu's checks only.
  test("a change to menu/on-demand.ts also runs the checks of the select and the split button", () => {
    expect(imports.get("select")?.has("menu")).toBe(true);
    expect(imports.get("split-button")?.has("menu")).toBe(true);
    const result = pick(["src/components/menu/on-demand.ts"]);
    if (result.full) {
      // Something built on the menu has no check of its own: everything runs, which covers both.
      expect(result.checks).toContain("select:check");
      expect(result.checks).toContain("split-button:check");
      return;
    }
    expect(result.checks).toContain("select:check");
    expect(result.checks).toContain("split-button:check");
    expect(result.checks).toContain("menu-deferred:check");
    expect(result.reason).toContain("built on it");
  });

  test("reads an import from a file anywhere in a component's folder", () => {
    for (const [component, imported] of imports) {
      expect(components.has(component)).toBe(true);
      for (const name of imported) expect(name === "*" || components.has(name)).toBe(true);
      expect(imported.has(component)).toBe(false);
    }
    expect(imports.size).toBeGreaterThan(5);
  });

  const graph = new Map<string, Set<string>>([
    ["select", new Set(["menu"])],
    ["split-button", new Set(["menu", "button"])],
    ["datepicker", new Set(["select"])],
    ["badge", new Set(["slider"])],
    ["tabs", new Set(["*"])],
  ]);
  const withGraph = (files: string[]) => select({ files, components, scripts, imports: graph, fastTier: true, base: "main" });

  test("follows imports through other components", () => {
    expect([...dependentsOf(new Set(["menu"]), graph)].sort()).toEqual(["datepicker", "select", "split-button", "tabs"]);
    const result = withGraph(["src/components/menu/menu.ts"]);
    expect(result.full).toBe(false);
    for (const check of ["menu-deferred:check", "select:check", "split-button:check", "datepicker-deferred:check", "tabs:check"]) expect(result.checks).toContain(check);
    expect(result.checks).not.toContain("slider:check");
  });

  test("a component that imports the components' barrel is built on every component", () => {
    expect(withGraph(["src/components/carousel/carousel.ts"]).checks).toContain("tabs:check");
  });

  test("a dependent with no check of its own runs the full matrix", () => {
    const result = withGraph(["src/components/slider/slider.ts"]);
    expect(result.full).toBe(true);
    expect(result.reason).toContain("badge");
  });

  test("the form reconnect check follows each form-model component", () => {
    for (const name of COVERS["form-reconnect:check"]!) {
      expect(withGraph([`src/components/${name}/index.ts`]).checks).toContain("form-reconnect:check");
    }
  });

  test("a stylesheet change follows the same imports", () => {
    expect(withGraph(["src/styles/components/_menu.scss"]).checks).toContain("select:check");
  });
});

describe("the branch a pull request targets", () => {
  test("only a pull request into main takes the fast tier", () => {
    const files = ["src/components/carousel/carousel.ts"];
    expect(pick(files, { base: "main" }).full).toBe(false);
    for (const base of ["next", "release/3.17", "", undefined]) {
      const result = select({ files, components, scripts, imports, fastTier: true, base });
      expect(result.full).toBe(true);
      expect(result.forced).toBe(false);
      expect(result.matrix.length).toBe(GROUPS.length);
    }
    expect(pick(files, { base: "next" }).reason).toContain("next");
  });
});

describe("the full-ci label", () => {
  // A labelled pull request runs every job whatever it touches: the selection
  // says so with `forced`, which the workflow puts ahead of its path filter
  // and which ci-ok then requires.
  test("forces every job, for a documents-only change too, with the fast tier on or off", () => {
    for (const files of [["docs/guide.md"], ["src/components/carousel/carousel.ts"], ["test/core/utils.test.ts"]]) {
      for (const fastTier of [true, false]) {
        const result = pick(files, { labels: [FULL_LABEL], fastTier });
        expect(result.full).toBe(true);
        expect(result.forced).toBe(true);
        expect(result.matrix.length).toBe(GROUPS.length);
      }
    }
    expect(pick(["docs/guide.md"], { labels: [FULL_LABEL], base: "next" }).forced).toBe(true);
  });

  test("nothing else forces: the switch off, a shared path, a run that is not a pull request's", () => {
    expect(pick(["docs/guide.md"], { fastTier: false }).forced).toBe(false);
    expect(pick(["src/core/dom/direction.ts"]).forced).toBe(false);
    expect(pick(["docs/guide.md"]).forced).toBe(false);
    expect(select({ components, scripts, imports, fastTier: true, base: "main", labels: [FULL_LABEL] }).forced).toBe(false);
  });
});

describe("push to next", () => {
  test("runs only the host-* browser groups on push to refs/heads/next", () => {
    for (const fastTier of [true, false]) {
      const result = select({ event: "push", ref: "refs/heads/next", components, scripts, imports, fastTier });
      expect(result.full).toBe(false);
      expect(result.forced).toBe(false);
      expect(result.matrix).toEqual(hostGroups());
      expect(result.checks).toEqual(hostGroups().flatMap((group) => [...group.checks]));
      expect(browserShards(result.matrix).map((shard) => shard.group)).toEqual(["host-01", "host-02", "host-03"]);
    }
  });

  test("keeps push to main, merge_group, and schedule on the full matrix", () => {
    for (const [event, ref] of [
      ["push", "refs/heads/main"],
      ["merge_group", "refs/heads/gh-readonly-queue/main/pr-1-deadbeef"],
      ["schedule", "refs/heads/main"],
    ] as const) {
      const result = select({ event, ref, components, scripts, imports, fastTier: true });
      expect(result.full).toBe(true);
      expect(result.forced).toBe(false);
      expect(result.matrix.length).toBe(GROUPS.length);
    }
  });

  test("wires push to next and event/ref env vars in .github/workflows/ci.yml", async () => {
    const workflow = YAML.parse(await Bun.file(".github/workflows/ci.yml").text()) as {
      on: { push: { branches: string[] } };
      jobs: {
        changes: { steps: { id?: string; env?: Record<string, string> }[] };
        package: { steps: { name?: string; run?: string }[] };
      };
    };
    expect(workflow.on.push.branches).toEqual(["main", "next"]);
    const selectStep = workflow.jobs.changes.steps.find((step) => step.id === "select");
    expect(selectStep?.env?.CI_EVENT_NAME).toBe("${{ github.event_name }}");
    expect(selectStep?.env?.CI_REF).toBe("${{ github.ref }}");

    const sizeStep = workflow.jobs.package.steps.find((step) => step.name === "Find the merged PR size explanation");
    expect(sizeStep?.run).toBeDefined();

    const runLookup = (eventName: string, ref: string, sha: string, nightlyRevision = ""): string => {
      const dir = mkdtempSync(join(tmpdir(), "ci-size-lookup-"));
      try {
        mkdirSync(join(dir, "analysis"), { recursive: true });
        mkdirSync(join(dir, "bin"), { recursive: true });
        const payload = JSON.stringify([
          { merged_at: "2026-12-07T14:00:00Z", merge_commit_sha: nightlyRevision || sha, base: { ref: "main" }, body: "Size: main explanation" },
          { merged_at: "2026-12-07T14:00:00Z", merge_commit_sha: nightlyRevision || sha, base: { ref: "next" }, body: "Size: next explanation" },
        ]);
        writeFileSync(join(dir, "pulls.json"), payload);
        writeFileSync(join(dir, "bin", "gh"), `#!/usr/bin/env bash\ncat "${join(dir, "pulls.json")}"\n`, { mode: 0o755 });
        const proc = Bun.spawnSync(["bash", "-euo", "pipefail", "-c", sizeStep!.run!], {
          cwd: dir,
          stdout: "pipe",
          stderr: "pipe",
          env: {
            ...process.env,
            PATH: `${join(dir, "bin")}:${process.env.PATH ?? ""}`,
            GITHUB_EVENT_NAME: eventName,
            GITHUB_REF: ref,
            GITHUB_SHA: sha,
            NIGHTLY_NEXT_REVISION: nightlyRevision,
            GITHUB_REPOSITORY: "floor/material",
          },
        });
        expect(proc.exitCode, proc.stderr ? proc.stderr.toString() : "").toBe(0);
        return readFileSync(join(dir, "analysis", "size-push-pr-body.txt"), "utf8").trim();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    const sha = "0123456789abcdef0123456789abcdef01234567";
    expect(runLookup("push", "refs/heads/next", sha)).toBe("Size: next explanation");
    expect(runLookup("push", "refs/heads/main", sha)).toBe("Size: main explanation");
    const pinned = "a".repeat(40);
    expect(runLookup("schedule", "refs/heads/main", sha, pinned)).toBe("Size: next explanation");
    expect(runLookup("workflow_dispatch", "refs/heads/next", sha)).toBe("Size: main explanation");
    expect(runLookup("workflow_dispatch", "refs/heads/next", sha, pinned)).toBe("Size: next explanation");
  });

  test("falls back to an open forward-merge PR body on workflow_dispatch only when every guard matches", async () => {
    const workflow = YAML.parse(await Bun.file(".github/workflows/ci.yml").text()) as {
      jobs: { package: { steps: { name?: string; run?: string }[] } };
    };
    const sizeStep = workflow.jobs.package.steps.find((step) => step.name === "Find the merged PR size explanation");
    expect(sizeStep?.run).toBeDefined();

    const sha = "5710f95aba23203c452e630958d201e4b72f8294";
    const ref = "refs/heads/forward-merge/v3.23.9";
    const validPr = {
      state: "open",
      merged_at: null,
      head: { sha, ref: "forward-merge/v3.23.9", repo: { full_name: "floor/material" } },
      base: { ref: "next" },
      user: { login: "github-actions[bot]" },
      body: "Forward-merge\n\nSize: +3,848 B packed from trains in next.",
    };

    const runLookup = (
      pullsPayload: unknown[],
      opts: { event?: string; ref?: string; sha?: string; nightly?: string; mergeGroupRef?: string; pullBody?: string } = {},
    ): string => {
      const dir = mkdtempSync(join(tmpdir(), "ci-size-fm-lookup-"));
      try {
        mkdirSync(join(dir, "analysis"), { recursive: true });
        mkdirSync(join(dir, "bin"), { recursive: true });
        writeFileSync(join(dir, "pulls.json"), JSON.stringify(pullsPayload));
        writeFileSync(join(dir, "pull-body.txt"), opts.pullBody ?? "Size: queued PR body\n");
        writeFileSync(
          join(dir, "bin", "gh"),
          [
            "#!/usr/bin/env bash",
            "if [[ \"$*\" == *\"/pulls/\"* ]]; then",
            `  cat "${join(dir, "pull-body.txt")}"`,
            "else",
            `  cat "${join(dir, "pulls.json")}"`,
            "fi",
          ].join("\n") + "\n",
          { mode: 0o755 },
        );
        const proc = Bun.spawnSync(["bash", "-euo", "pipefail", "-c", sizeStep!.run!], {
          cwd: dir,
          stdout: "pipe",
          stderr: "pipe",
          env: {
            ...process.env,
            PATH: `${join(dir, "bin")}:${process.env.PATH ?? ""}`,
            GITHUB_EVENT_NAME: opts.event ?? "workflow_dispatch",
            GITHUB_REF: opts.ref ?? ref,
            GITHUB_SHA: opts.sha ?? sha,
            NIGHTLY_NEXT_REVISION: opts.nightly ?? "",
            MERGE_GROUP_REF: opts.mergeGroupRef ?? "",
            GITHUB_REPOSITORY: "floor/material",
          },
        });
        expect(proc.exitCode, proc.stderr ? proc.stderr.toString() : "").toBe(0);
        return readFileSync(join(dir, "analysis", "size-push-pr-body.txt"), "utf8").trim();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    // Exact match on workflow_dispatch is accepted.
    expect(runLookup([validPr])).toBe(validPr.body);

    // Other head SHA, other head branch, non-forward-merge ref, other base, other author, fork, and closed PR are all refused.
    expect(runLookup([{ ...validPr, head: { ...validPr.head, sha: "0".repeat(40) } }])).toBe("");
    expect(runLookup([{ ...validPr, head: { ...validPr.head, ref: "forward-merge/v3.23.10" } }])).toBe("");
    expect(runLookup([validPr], { ref: "refs/heads/feat/not-forward-merge" })).toBe("");
    expect(runLookup([{ ...validPr, base: { ref: "main" } }])).toBe("");
    expect(runLookup([{ ...validPr, user: { login: "someone-else" } }])).toBe("");
    expect(runLookup([{ ...validPr, head: { ...validPr.head, repo: { full_name: "fork/material" } } }])).toBe("");
    expect(runLookup([{ ...validPr, state: "closed" }])).toBe("");

    // push, nightly (schedule or NIGHTLY_NEXT_REVISION), and merge_group are unchanged.
    expect(runLookup([validPr], { event: "push", ref })).toBe("");
    expect(runLookup([validPr], { event: "schedule", ref: "refs/heads/main", nightly: sha })).toBe("");
    expect(runLookup([validPr], { event: "workflow_dispatch", ref, nightly: sha })).toBe("");
    expect(runLookup([validPr], { event: "merge_group", mergeGroupRef: `refs/heads/gh-readonly-queue/main/pr-2284-${sha}` })).toBe("Size: queued PR body");

    // An open forward-merge PR with no Size: line still fails size:report.
    const noSizeBody = runLookup([{ ...validPr, body: "Forward-merge without a size explanation." }]);
    expect(noSizeBody).toBe("Forward-merge without a size explanation.");
    const dir = mkdtempSync(join(tmpdir(), "ci-size-fm-nosize-"));
    try {
      const base = join(dir, "base");
      const head = join(dir, "head");
      for (const [tree, packageBytes, componentBytes] of [[base, 1000, 100], [head, 4000, 1500]] as const) {
        mkdirSync(join(tree, "analysis"), { recursive: true });
        writeFileSync(join(tree, "analysis", "package-size.json"), JSON.stringify({
          rows: [{ name: "Packed", gate: "packed", bytes: packageBytes }],
          package: { size: packageBytes },
        }));
        writeFileSync(join(tree, "analysis", "component-size.json"), JSON.stringify({
          rows: [{ name: "Button gzip", gate: "component-gzip", bytes: componentBytes }],
        }));
      }
      writeFileSync(join(head, "analysis", "size-push-pr-body.txt"), `${noSizeBody}\n`);
      const report = Bun.spawnSync([process.execPath, resolve("scripts/size-report.ts")], {
        cwd: head,
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...process.env,
          GITHUB_EVENT_NAME: "workflow_dispatch",
          GITHUB_REF: ref,
          GITHUB_EVENT_PATH: "",
          GITHUB_STEP_SUMMARY: "",
          MTRL_SIZE_BASE: base,
          MTRL_SIZE_TAG: "v3.23.9",
          MTRL_SIZE_RELEASE: "false",
        },
      });
      expect(report.exitCode).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // It spawns processes.
  test("reports growth as warnings only on pushes to next and nightly schedule", () => {
    const dir = mkdtempSync(join(tmpdir(), "ci-size-policy-"));
    const base = join(dir, "base");
    const head = join(dir, "head");
    const script = resolve("scripts/size-report.ts");
    try {
      for (const [tree, packageBytes, componentBytes] of [[base, 1000, 100], [head, 4000, 1500]] as const) {
        const analysis = join(tree, "analysis");
        mkdirSync(analysis, { recursive: true });
        writeFileSync(join(analysis, "package-size.json"), JSON.stringify({
          rows: [{ name: "Packed", gate: "packed", bytes: packageBytes }],
          package: { size: packageBytes },
        }));
        writeFileSync(join(analysis, "component-size.json"), JSON.stringify({
          rows: [{ name: "Button gzip", gate: "component-gzip", bytes: componentBytes }],
        }));
      }

      const run = (event: string, ref: string, body = "") => {
        writeFileSync(join(head, "analysis", "size-push-pr-body.txt"), body);
        return Bun.spawnSync([process.execPath, script], {
          cwd: head,
          stdout: "pipe",
          stderr: "pipe",
          env: {
            ...process.env,
            GITHUB_EVENT_NAME: event, GITHUB_REF: ref, GITHUB_EVENT_PATH: "", GITHUB_STEP_SUMMARY: "",
            MTRL_SIZE_BASE: base, MTRL_SIZE_TAG: "v3.17.4", MTRL_SIZE_RELEASE: "false",
          },
        });
      };

      for (const [event, ref] of [
        ["push", "refs/heads/next"],
        ["schedule", "refs/heads/main"],
        ["schedule", "refs/heads/next"],
      ] as const) {
        for (const body of ["", "Size: explained growth"]) {
          const result = run(event, ref, body);
          expect(result.exitCode, result.stderr.toString()).toBe(0);
          const warnings = result.stdout.toString().split("\n").filter(line => line.startsWith("::warning"));
          expect(warnings).toHaveLength(2);
          expect(warnings[0]).toContain("Packed grew by 3000 B");
          expect(warnings[1]).toContain("Button gzip grew by 1400 B");
          const report = readFileSync(join(head, "analysis", "size-report.md"), "utf8");
          expect(report).toContain("| Packed | 1,000 B | 4,000 B | +3,000 B |");
          expect(report).toContain("| Button gzip | 100 B | 1,500 B | +1,400 B |");
        }
      }

      for (const [event, ref] of [
        ["pull_request", "refs/pull/1/merge"],
        ["push", "refs/heads/main"],
        ["merge_group", "refs/heads/gh-readonly-queue/main/pr-1-deadbeef"],
      ] as const) {
        const result = run(event, ref);
        expect(result.exitCode).toBe(1);
        expect(result.stderr.toString()).toContain("Add a Size: line to the PR body");
        expect(result.stdout.toString()).not.toContain("::warning");
        expect(run(event, ref, "Size: explained growth").exitCode).toBe(0);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
