// test/build/ci-checks.test.ts
//
// The browser matrix and the fast tier (scripts/ci-checks.ts). A pull request
// runs the checks of the components it touches; anything shared, unknown or
// without a check of its own runs everything. These tests keep the manifest
// whole, so a new check or a new component cannot fall outside it unnoticed.
import { describe, expect, test } from "bun:test";
import { COVERS, FULL_LABEL, GROUPS, NO_CHECK_OF_ITS_OWN, SMOKE, classify, componentFolders, select } from "../../scripts/ci-checks";

const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
const components = await componentFolders();
const every = GROUPS.flatMap((group) => [...group.checks]);
const pick = (files: string[], extra: { labels?: string[]; runAll?: boolean } = {}) => select({ files, components, scripts, ...extra });

describe("the browser matrix", () => {
  test("names each group once, and each check in exactly one group", () => {
    expect(new Set(GROUPS.map((group) => group.group)).size).toBe(GROUPS.length);
    expect(new Set(every).size).toBe(every.length);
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

  test("the smoke set is made of checks the matrix runs, none of them a component's", () => {
    expect(SMOKE.filter((check) => !every.includes(check) || check in COVERS)).toEqual([]);
  });
});

describe("the fast tier", () => {
  test("a change to one component runs its checks and the smoke set", () => {
    const result = pick(["src/components/carousel/features/scroll.ts", ".changes/carousel.md", "scripts/fixtures/sass-config-baseline.json", "test/components/carousel/carousel.test.ts"]);
    expect(result.full).toBe(false);
    expect(result.checks.sort()).toEqual(["carousel-reference:check", "carousel:check", "consumer:check", "core:check"]);
    expect(result.matrix.map((group) => group.group).sort()).toEqual(["carousel-reference", "components-a", "components-b"]);
    // A group keeps only its selected checks, in their order.
    expect(result.matrix.find((group) => group.group === "components-a")!.checks).toEqual(["core:check", "carousel:check"]);
  });

  test("a component's stylesheet counts as the component", () => {
    const result = pick(["src/styles/components/_tooltip.scss"]);
    expect(result.full).toBe(false);
    expect(result.checks).toContain("tooltip:check");
    expect(result.checks).toContain("tooltip-menu:check");
    expect(result.checks).toContain("tooltip-hide-delay:check");
    expect(result.checks).not.toContain("menu-drifts:check");
  });

  test("two components run both sets", () => {
    const result = pick(["src/components/dialog/dialog.ts", "src/components/list/list.ts"]);
    expect(result.full).toBe(false);
    for (const check of ["dialog-afteropen:check", "closed-surfaces:check", "list-conformance:check", "listbox:check"]) expect(result.checks).toContain(check);
  });

  test("a group keeps its engines and its arguments", () => {
    const result = pick(["src/components/menu/menu.ts"]);
    expect(result.matrix.find((group) => group.group === "menu-focus-ring")!.browsers).toBe("webkit");
    expect(GROUPS.find((group) => group.group === "conformance-matrix")!.args).toBe("--matrix --check");
  });

  test("documents and unit tests run no browser check", () => {
    for (const files of [["docs/guide.md"], ["CONTRIBUTING.md", ".changes/note.md"], ["test/core/utils.test.ts"], ["scripts/fixtures/type-shapes.json"]]) {
      const result = pick(files);
      expect(result.full).toBe(false);
      expect(result.matrix).toEqual([]);
    }
  });

  test("the readme runs the check that runs its examples", () => {
    expect(pick(["README.md"]).checks).toEqual(["readme-browser:check"]);
  });

  test("a changed check script runs the checks that use it", () => {
    const result = pick(["scripts/check-carousel.ts"]);
    expect(result.full).toBe(false);
    expect(result.checks).toEqual(["carousel:check"]);
  });
});

describe("what runs the full matrix", () => {
  const full: Record<string, string[]> = {
    "the core": ["src/core/dom/direction.ts"],
    "a custom element": ["src/elements/button.ts"],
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
    "a component with no check of its own": ["src/components/text-field/text-field.ts"],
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
    expect(select({ components, scripts }).full).toBe(true);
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

describe("the conformance data, and package.json", () => {
  test("the conformance data and its modules run the conformance check, with its arguments", () => {
    const result = pick(["conformance/matrix.json", "conformance/overrides.json", "scripts/conformance/button.ts"]);
    expect(result.full).toBe(false);
    expect(result.checks).toEqual(["conformance"]);
    expect(result.matrix).toEqual([{ group: "conformance-matrix", browsers: "chromium webkit", checks: ["conformance"], args: "--matrix --check" }]);
  });

  const head = { name: "material", version: "1.0.0", dependencies: { a: "1" }, scripts: { ...scripts } };
  const withPackage = (base: Record<string, unknown> | undefined, files = ["package.json"]) =>
    select({ files, components, scripts, packages: { base, head } });

  test("a package.json whose only change is a browser check's command runs that check", () => {
    const base = { ...head, scripts: { ...scripts, "tooltip:check": "bun run scripts/check-tooltip.ts" } };
    const result = withPackage(base);
    expect(result.full).toBe(false);
    expect(result.checks).toEqual(["tooltip:check"]);
  });

  test("a browser check that package.json gains runs", () => {
    const { "slider:check": _dropped, ...before } = scripts;
    expect(withPackage({ ...head, scripts: before }).checks).toEqual(["slider:check"]);
  });

  test("a conformance patch runs its component, the conformance check and the checks it rewired", () => {
    const base = { ...head, scripts: { ...scripts, "tooltip:check": "bun run scripts/check-tooltip.ts" } };
    const result = withPackage(base, [
      ".changes/tooltip.md", "conformance/matrix.json", "package.json", "scripts/check-tooltip-conformance.ts",
      "scripts/fixtures/sass-config-baseline.json", "src/components/tooltip/api.ts", "src/styles/components/_tooltip.scss",
    ]);
    expect(result.full).toBe(false);
    expect(result.checks.sort()).toEqual(["conformance", "consumer:check", "core:check", "tooltip-hide-delay:check", "tooltip-menu:check", "tooltip:check"]);
  });

  const everything: Record<string, Record<string, unknown> | undefined> = {
    "a version change": { ...head, version: "0.9.0" },
    "a dependency change": { ...head, dependencies: { a: "0" } },
    "a script the browser matrix does not run": { ...head, scripts: { ...scripts, build: "something else" } },
    "a base that could not be read": undefined,
  };
  for (const [name, base] of Object.entries(everything)) {
    test(`${name} in package.json runs the full matrix`, () => {
      expect(withPackage(base).full).toBe(true);
    });
  }
});
