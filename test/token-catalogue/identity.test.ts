// test/token-catalogue/identity.test.ts
//
// The identity gate compares two packed tarballs member by member. These tests
// drive scripts/check-catalogue-identity.ts itself, on synthetic npm-style
// tarballs, so the gate's own rules are what fails when they break: what a
// data-only change may add, and where the allowance stops.
import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import browserCommandSwitch from "../../browser-checks/command-switch.json";
import { filledSmallRoundCss } from "../../scripts/button-style-profile";
import { profileStyleModule } from "../../scripts/optional-style-profiles";
import {
  catalogueInputReceipt, createCatalogueGraph, recordCatalogueInputs, recordCatalogueSourceOutput,
  type CatalogueInputReceipt,
} from "../../scripts/catalogue-input-graph";
import { optInElementStyleModule, recordPreupgradeIndexOutput } from "../../scripts/build-styles";

const script = join(import.meta.dir, "..", "..", "scripts", "check-catalogue-identity.ts");

/** An npm-style tarball of the files: every member under package/, as npm pack writes. */
const pack = (root: string, name: string, files: Record<string, string | Buffer>): string => {
  const source = join(root, `${name}-src`);
  for (const [member, body] of Object.entries(files)) {
    const target = join(source, "package", member);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body);
  }
  const tgz = join(root, `${name}.tgz`);
  execFileSync("tar", ["-czf", tgz, "-C", source, "package"]);
  return tgz;
};

/** The gate's verdict on one tarball pair: exit code and combined output. */
// #1867. One gate spawn measures about 0.6 s green — the slowest test runs
// 4.893 s over roughly eight spawns, and a bare `bun run` startup alone is
// about 0.35 s — but under repetition load a healthy gate was observed past
// 2500 ms, so the bound is 4000 ms: several times the worst green spawn,
// with room for load, and still below the runner's 5000 ms per-test default
// so a stuck or killed gate is named here instead of surfacing as a bare
// null in an assertion diff.
const GATE_TIMEOUT_MS = 4000;

const runGate = (branch: string, base: string, scope?: { cwd?: string; revision?: string; graph?: string; baseGraph?: string; release?: boolean }): { code: number; out: string } => {
  const args: string[] = [];
  if (scope?.revision) args.push("--base-revision", scope.revision);
  if (scope?.graph) args.push("--input-graph", scope.graph);
  if (scope?.baseGraph) args.push("--base-input-graph", scope.baseGraph);
  const proc = Bun.spawnSync(["bun", "run", script, branch, base, ...args], {
    cwd: scope?.cwd,
    env: scope?.release ? { ...process.env, MTRL_CATALOGUE_RELEASE_PR: "1" } : process.env,
    timeout: GATE_TIMEOUT_MS,
  });
  const text = (bytes: Uint8Array | undefined): string => (bytes ?? new Uint8Array()).toString();
  const out = text(proc.stdout) + text(proc.stderr);
  // A gate that never finished used to reach the assertions as a bare null
  // ("Expected: 1, Received: null"), which says nothing about why. Name the
  // cause and the invocation instead; every assertion below is unchanged.
  if (proc.exitCode === null) {
    const why = proc.exitedDueToTimeout
      ? `did not finish within ${GATE_TIMEOUT_MS} ms`
      : `was killed by signal ${proc.signalCode ?? "unknown"} before exiting`;
    throw new Error(
      `the catalogue identity gate ${why}: bun run ${script} ${branch} ${base}${args.length ? ` ${args.join(" ")}` : ""}\n` +
      `gate output before it stopped:\n${out.slice(-2000) || "(none)"}`,
    );
  }
  return { code: proc.exitCode, out };
};

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const commit = (cwd: string, files: Record<string, string>): string => {
  for (const [path, bytes] of Object.entries(files)) {
    const target = join(cwd, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  git(cwd, "add", ".");
  git(cwd, "-c", "user.name=Identity Fixture", "-c", "user.email=identity@example.test", "commit", "-qm", "Fixture");
  return git(cwd, "rev-parse", "HEAD");
};

const receipt = (
  root: string, name: string, outputs: Record<string, string>,
  members: CatalogueInputReceipt["members"] = {}, addedMembers: CatalogueInputReceipt["addedMembers"] = {},
): string => {
  const graph = createCatalogueGraph();
  for (const [source, text] of Object.entries(outputs)) {
    recordCatalogueSourceOutput(graph, source.endsWith(".scss") ? "output.css" : "output.d.ts", source, text);
  }
  const path = join(root, `${name}.json`);
  writeFileSync(path, JSON.stringify({ ...catalogueInputReceipt(graph), members, addedMembers }));
  return path;
};

const readMe = ["# Fixture", "", "Docs.", ""].join("\n");
const manifest = (extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ name: "fixture", version: "1.0.0", exports: { ".": "./index.js" }, ...extra });
const defaults = { "package.json": manifest(), "README.md": readMe, "dist/module.js": "export {};\n" };
const buttonCss = '@layer mtrl.button{.mtrl-button{height:40px}.mtrl-button--m{height:56px}}';
const withButton = { ...defaults, "dist/styles/button.css": buttonCss,
  "dist/styles/progress.js": 'import "./progress.css";\n', "dist/styles/progress.css": '.mtrl-progress{display:block}' };
const optionalPair = { "dist/styles/button-filled-small-round.css": filledSmallRoundCss(buttonCss),
  "dist/styles/button-filled-small-round.js": profileStyleModule("button-filled-small-round", ["progress"]) };

describe("catalogue identity gate", () => {
  test("layout exports require their exact targets and both packed modules", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const entries = {
        "./components/dialog/adaptive": "dist/components/dialog/adaptive",
        "./components/menu/adaptive": "dist/components/menu/adaptive",
        "./core/breakpoints": "dist/core/breakpoints/index",
      };
      const exports = { ".": "./index.js", ...Object.fromEntries(Object.entries(entries).map(([key, path]) =>
        [key, { types: `./${path}.d.ts`, import: `./${path}.js` }])) };
      const files = { ...defaults, ...Object.fromEntries(Object.values(entries).flatMap(path =>
        [`${path}.js`, `${path}.d.ts`].map(member => [member, "export {};\n"]))) };
      const base = pack(root, "base", files);
      const added = { ...files, "package.json": manifest({ exports }) };
      expect(runGate(pack(root, "added", added), base).code).toBe(0);

      const wrongTarget = { ...exports, "./core/breakpoints": {
        types: "./dist/core/breakpoints/index.d.ts", import: "./dist/module.js",
      } };
      const wrong = pack(root, "wrong", { ...files, "package.json": manifest({ exports: wrongTarget }) });
      expect(runGate(wrong, base).out).toContain("new export key ./core/breakpoints");

      const incomplete: Record<string, string> = { ...added };
      delete incomplete["dist/components/dialog/adaptive.d.ts"];
      const missing = runGate(pack(root, "missing", incomplete), base);
      expect(missing.code).toBe(1);
      expect(missing.out).toContain("new export key ./components/dialog/adaptive");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("exact packaged sources do not expand compiler scope to other members", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const cwd = join(root, "checkout");
      const sass = "src/styles/elements/_button.scss";
      const scaffold = "src/svelte/Scaffold.svelte";
      const component = "dist/svelte/Scaffold.svelte";
      const css = "elements/preupgrade/button.css";
      const before = { [sass]: "$height: if(true, 40px, 30px);", [scaffold]: "<main>Old</main>" };
      const after = { [sass]: "$height: 40px;", [scaffold]: "<main>New</main>" };
      mkdirSync(cwd);
      git(cwd, "init", "-q");
      const revision = commit(cwd, before);
      commit(cwd, after);

      const current = createCatalogueGraph();
      const previous = createCatalogueGraph();
      for (const graph of [current, previous]) {
        recordCatalogueSourceOutput(graph, css, sass, "m-button{height:40px}");
        recordCatalogueInputs(graph.members, sass, [sass]);
        recordCatalogueInputs(graph.members, component, [scaffold]);
      }
      recordCatalogueInputs(current.members, "dist/module.js", [sass]);
      const graph = join(root, "current.json");
      const baseGraph = join(root, "previous.json");
      writeFileSync(graph, JSON.stringify(catalogueInputReceipt(current)));
      writeFileSync(baseGraph, JSON.stringify(catalogueInputReceipt(previous)));

      const base = pack(root, "base", { ...defaults, [sass]: before[sass], [component]: before[scaffold] });
      const updated = { ...defaults, [sass]: after[sass], [component]: after[scaffold] };
      const scope = { cwd, revision, graph, baseGraph };
      expect(runGate(pack(root, "updated", updated), base, scope).code).toBe(0);

      const drift = runGate(pack(root, "drift", {
        ...updated, [component]: "<main>Untracked</main>", "dist/module.js": "export const changed = true;",
      }), base, scope);
      expect(drift.code).toBe(1);
      expect(drift.out).toContain("changed member dist/svelte/Scaffold.svelte");
      expect(drift.out).toContain("changed member dist/module.js");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("the published compatibility entry permits only its exact additions", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const sideEffects = ["**/*.css"];
      const compatEffects = [...sideEffects, "**/compat/3.16.js", "**/compat/3.16-elements.js"];
      const exports = {
        ".": "./index.js",
        "./compat/3.16": { types: "./dist/compat/3.16.d.ts", import: "./dist/compat/3.16.js" },
        "./compat/3.16.css": { types: "./dist/compat/3.16.css.d.ts", default: "./dist/compat/3.16.css" },
        "./compat/3.16-elements": { types: "./dist/compat/3.16-elements.d.ts", import: "./dist/compat/3.16-elements.js" },
      };
      const base = pack(root, "base", { ...defaults, "package.json": manifest({ sideEffects }) });
      const script = browserCommandSwitch["material-compat:check"].after;
      const valid = {
        ...defaults,
        "package.json": manifest({ exports, sideEffects: compatEffects, scripts: { "material-compat:check": script } }),
        "dist/compat/3.16.js": "export {};",
        "dist/compat/3.16.d.ts": "export {};",
        "dist/compat/3.16.css": ":root{}",
        "dist/compat/3.16.css.d.ts": "export {};",
        "dist/compat/3.16-elements.js": 'import "./3.16.js";',
        "dist/compat/3.16-elements.d.ts": "export {};",
        "src/styles/compat/_3.16.scss": ":root{}",
      };
      const published = pack(root, "compat", valid);
      expect(runGate(published, base).code).toBe(0);
      const cases: Array<[string, Record<string, string>, string]> = [
        ["new-export", { "package.json": manifest({ exports: { ...exports, "./compat/other": "./dist/compat/other.js" }, sideEffects: compatEffects }) }, "new export key ./compat/other"],
        ["wrong-target", { "package.json": manifest({ exports: { ...exports, "./compat/3.16.css": "./different.css" }, sideEffects: compatEffects }) }, "new export key ./compat/3.16.css"],
        ["extra-side-effect", { "package.json": manifest({ exports, sideEffects: [...compatEffects, "**/other.js"] }) }, "package.json field sideEffects changed"],
        ["missing-side-effect", { "package.json": manifest({ exports, sideEffects: compatEffects.slice(0, -1) }) }, "package.json field sideEffects changed"],
        ["wrong-script", { "package.json": manifest({ exports, sideEffects: compatEffects, scripts: { "material-compat:check": "bun run unrelated.ts" } }) }, "new script material-compat:check"],
        ["extra-file", { "dist/compat/other.css": ":root{}" }, "added member dist/compat/other.css"],
        ["default-file", { "dist/module.js": "export const changed = true;" }, "changed member dist/module.js"],
      ];
      for (const [name, files, expected] of cases) {
        const gate = runGate(pack(root, name, { ...valid, ...files }), base);
        expect(gate.code).toBe(1);
        expect(gate.out).toContain(expected);
      }
      const existing = runGate(pack(root, "after-release", { ...valid, "dist/compat/3.16.css": ":root{color:red}" }), published);
      expect(existing.code).toBe(1);
      expect(existing.out).toContain("changed member dist/compat/3.16.css");
    } finally { rmSync(root, { recursive: true, force: true }); }
  }, 15_000);

  test("only the new validated profile may add its exact build parser and check script", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const devDependencies = { sass: "1.85.1" };
      const base = pack(root, "base", { ...withButton, "package.json": manifest({ devDependencies }) });
      const additions = { devDependencies: { ...devDependencies, postcss: "8.5.28" },
        scripts: { "button-profile:check": browserCommandSwitch["button-profile:check"].after } };
      expect(runGate(pack(root, "valid", { ...withButton, ...optionalPair, "package.json": manifest(additions) }), base).code).toBe(0);
      expect(runGate(pack(root, "no-profile", { ...withButton, "package.json": manifest(additions) }), base).code).toBe(1);
      const wrongParser = runGate(pack(root, "parser", { ...withButton, ...optionalPair,
        "package.json": manifest({ ...additions, devDependencies: { ...devDependencies, postcss: "9.0.0" } }) }), base);
      expect(wrongParser.code).toBe(1);
      expect(wrongParser.out).toContain("package.json field devDependencies changed");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("the profile gate refuses a changed sass compiler alone or a foreign check script", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const devDependencies = { sass: "1.85.1" };
      const base = pack(root, "base", { ...withButton, "package.json": manifest({ devDependencies }) });
      const additions = { devDependencies: { ...devDependencies, postcss: "8.5.28" },
        scripts: { "button-profile:check": browserCommandSwitch["button-profile:check"].after } };
      const compiler = runGate(pack(root, "compiler", { ...withButton, ...optionalPair,
        "package.json": manifest({ ...additions, devDependencies: { sass: "2.0.0", postcss: "8.5.28" } }) }), base);
      expect(compiler.code).toBe(1);
      expect(compiler.out).toContain("package.json field devDependencies changed");
      const script = runGate(pack(root, "script", { ...withButton, ...optionalPair,
        "package.json": manifest({ ...additions, scripts: { "button-profile:check": "bun run unrelated.ts" } }) }), base);
      expect(script.code).toBe(1);
      expect(script.out).toContain("new script button-profile:check outside the catalogue gate allowlist");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("only the validated additive optional stylesheet pair passes", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const base = pack(root, "base", withButton);
      expect(runGate(pack(root, "valid", { ...withButton, ...optionalPair }), base).code).toBe(0);
      const missing = runGate(pack(root, "missing", { ...withButton,
        "dist/styles/button-filled-small-round.css": optionalPair["dist/styles/button-filled-small-round.css"] }), base);
      expect(missing.code).toBe(1);
      expect(missing.out).toContain("both optional CSS and JS files must ship");
      const altered = runGate(pack(root, "altered", { ...withButton, ...optionalPair,
        "dist/styles/button-filled-small-round.css": ".wrong{}" }), base);
      expect(altered.code).toBe(1);
      expect(altered.out).toContain("CSS differs from the reviewed projection");
      const imports = runGate(pack(root, "imports", { ...withButton, ...optionalPair,
        "dist/styles/button-filled-small-round.js": 'import "./button-filled-small-round.css";\n' }), base);
      expect(imports.code).toBe(1);
      expect(imports.out).toContain("dependency imports changed");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("the profile allowance never admits changes to existing or undeclared styles", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const base = pack(root, "base", withButton);
      const changed = runGate(pack(root, "changed", { ...withButton, ...optionalPair,
        "dist/module.js": "export const changed=true;" }), base);
      expect(changed.code).toBe(1);
      expect(changed.out).toContain("changed member dist/module.js");
      const unknown = runGate(pack(root, "unknown", { ...withButton, ...optionalPair,
        "dist/styles/button-other.css": ".other{}" }), base);
      expect(unknown.code).toBe(1);
      expect(unknown.out).toContain("added member dist/styles/button-other.css outside the allowlist");
      const existing = pack(root, "existing", { ...withButton, ...optionalPair });
      const css = buttonCss.replace("40px", "41px");
      const changedProfile = runGate(pack(root, "changed-profile", { ...withButton, ...optionalPair,
        "dist/styles/button.css": css, "dist/styles/button-filled-small-round.css": filledSmallRoundCss(css) }), existing);
      expect(changedProfile.code).toBe(1);
      expect(changedProfile.out).toContain("changed member dist/styles/button-filled-small-round.css");
      expect(changedProfile.out).toContain("changed member dist/styles/button.css");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  // A newly declared opt-in entry may add its element's export key and, when the
  // manifest marks it `shadow`, its shadow stylesheet pair. The scaffold is the
  // manifest's entry of that kind; the listbox is opt-in without `shadow`.
  describe("a new opt-in entry with an element", () => {
    const shadowCss = ".mtrl-scaffold{display:grid}";
    const entry = (name: string): Record<string, unknown> => ({
      [`./components/${name}`]: { types: `./dist/components/${name}/index.d.ts`, import: `./dist/components/${name}/index.js` },
    });
    const element = (name: string): Record<string, unknown> => ({
      [`./components/${name}/element`]: { types: `./dist/components/${name}/element.d.ts`, import: `./dist/components/${name}/element.js` },
    });
    const files = (name: string): Record<string, string> => ({
      [`dist/components/${name}/index.js`]: "export {};\n",
      [`dist/components/${name}/index.d.ts`]: "export {};\n",
      [`dist/components/${name}/element.js`]: "export {};\n",
      [`dist/components/${name}/element.d.ts`]: "export {};\n",
      [`dist/styles/${name}.js`]: `\nimport "./${name}.css";\n`,
      [`dist/styles/${name}.css`]: `@layer mtrl.${name}{${shadowCss}}`,
      [`src/styles/components/_${name}.scss`]: "// the partial\n",
    });
    const shadowPair = (name: string, text = optInElementStyleModule(name, shadowCss)): Record<string, string> => ({
      [`dist/elements/css/${name}.css`]: shadowCss,
      [`dist/elements/css/${name}.js`]: text,
    });
    const tarballs = (exports: Record<string, unknown>, added: Record<string, string | Buffer>, script = "scaffold"): { code: number; out: string } => {
      const root = mkdtempSync(join(tmpdir(), "identity-opt-in-"));
      try {
        const base = pack(root, "base", defaults);
        const branch = pack(root, "branch", {
          ...defaults,
          "package.json": manifest({ exports: { ".": "./index.js", ...exports }, scripts: {
            [`${script}:check`]: script === "scaffold" ? browserCommandSwitch["scaffold:check"].after : `bunx --bun playwright test browser-checks/${script}.pw.ts`,
          } }),
          ...added,
        });
        return runGate(branch, base);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };

    test("the entry, its element key and its shadow pair pass", () => {
      const verdict = tarballs({ ...entry("scaffold"), ...element("scaffold") }, { ...files("scaffold"), ...shadowPair("scaffold") });
      expect(verdict.out).not.toContain("outside");
      expect(verdict.code).toBe(0);
    });

    test("a stray key beside the element's fails", () => {
      const verdict = tarballs(
        { ...entry("scaffold"), ...element("scaffold"), "./components/scaffold/extra": { import: "./dist/components/scaffold/extra.js" } },
        { ...files("scaffold"), ...shadowPair("scaffold"), "dist/components/scaffold/extra.js": "export {};\n" });
      expect(verdict.code).not.toBe(0);
      expect(verdict.out).toContain("new export key ./components/scaffold/extra outside");
    });

    test("the element key with another target fails", () => {
      const verdict = tarballs(
        { ...entry("scaffold"), "./components/scaffold/element": { types: "./dist/components/scaffold/element.d.ts", import: "./dist/index.js" } },
        { ...files("scaffold"), ...shadowPair("scaffold") });
      expect(verdict.code).not.toBe(0);
      expect(verdict.out).toContain("new export key ./components/scaffold/element outside");
    });

    test("the element key without a new opt-in entry of the manifest fails", () => {
      // "button" is in the manifest and is not opt-in.
      const named = tarballs({ ...element("button") }, { "dist/components/button/element.js": "export {};\n" }, "button");
      expect(named.code).not.toBe(0);
      expect(named.out).toContain("new export key ./components/button/element outside");
      // The scaffold's key without the entry's own key: the entry is not new, so nothing is admitted.
      const alone = tarballs({ ...element("scaffold") }, { "dist/components/scaffold/element.js": "export {};\n" });
      expect(alone.code).not.toBe(0);
      expect(alone.out).toContain("new export key ./components/scaffold/element outside");
    });

    test("a shadow module that differs from its stylesheet fails", () => {
      const verdict = tarballs({ ...entry("scaffold"), ...element("scaffold") },
        { ...files("scaffold"), ...shadowPair("scaffold", optInElementStyleModule("scaffold", `${shadowCss}.extra{}`)) });
      expect(verdict.code).not.toBe(0);
      expect(verdict.out).toContain("opt-in shadow stylesheet scaffold");
    });

    test("a shadow module that imports anything else fails", () => {
      const verdict = tarballs({ ...entry("scaffold"), ...element("scaffold") },
        { ...files("scaffold"), ...shadowPair("scaffold", `import "./ripple.js";\n${optInElementStyleModule("scaffold", shadowCss)}`) });
      expect(verdict.code).not.toBe(0);
      expect(verdict.out).toContain("opt-in shadow stylesheet scaffold");
    });

    test("the shadow pair for an opt-in entry the manifest does not mark shadow fails", () => {
      const verdict = tarballs({ ...entry("listbox") }, { ...files("listbox"), ...shadowPair("listbox") }, "listbox");
      expect(verdict.code).not.toBe(0);
      expect(verdict.out).toContain("added member dist/elements/css/listbox.css outside the allowlist");
      expect(verdict.out).toContain("added member dist/elements/css/listbox.js outside the allowlist");
    });

    test("an entry marked shadow that ships half the pair fails", () => {
      const half = shadowPair("scaffold");
      delete half["dist/elements/css/scaffold.css"];
      const verdict = tarballs({ ...entry("scaffold"), ...element("scaffold") }, { ...files("scaffold"), ...half });
      expect(verdict.code).not.toBe(0);
      expect(verdict.out).toContain("does not ship dist/elements/css/scaffold.css");
    });

    test("a key without either file it names fails: the module or the declaration", () => {
      for (const missing of ["element.js", "element.d.ts", "index.d.ts"]) {
        const without = files("scaffold");
        delete without[`dist/components/scaffold/${missing}`];
        const verdict = tarballs({ ...entry("scaffold"), ...element("scaffold") }, { ...without, ...shadowPair("scaffold") });
        expect(verdict.code).not.toBe(0);
        expect(verdict.out).toContain(`does not ship dist/components/scaffold/${missing}`);
      }
    });

    test("the shadow module is compared as bytes: one that only reads the same as text fails", () => {
      // CSS that holds U+FFFD, and a module whose bytes carry one invalid byte in its place:
      // decoded as text, the two are the same string.
      const css = `${shadowCss}.mark::after{content:"\uFFFD"}`;
      const canonical = Buffer.from(optInElementStyleModule("scaffold", css), "utf8");
      const mark = canonical.indexOf(Buffer.from("\uFFFD", "utf8"));
      expect(mark).toBeGreaterThan(0);
      const malformed = Buffer.concat([canonical.subarray(0, mark), Buffer.from([0xff]), canonical.subarray(mark + 3)]);
      expect(malformed.toString()).toBe(canonical.toString());
      const pair = { "dist/elements/css/scaffold.css": css, "dist/elements/css/scaffold.js": malformed };
      const verdict = tarballs({ ...entry("scaffold"), ...element("scaffold") }, { ...files("scaffold"), ...pair });
      expect(verdict.code).not.toBe(0);
      expect(verdict.out).toContain("opt-in shadow stylesheet scaffold");
      // The same CSS with the module the build writes passes: the character itself is not the fault.
      const sound = tarballs({ ...entry("scaffold"), ...element("scaffold") }, { ...files("scaffold"), "dist/elements/css/scaffold.css": css, "dist/elements/css/scaffold.js": canonical });
      expect(sound.code).toBe(0);
    });

    test("a shadow stylesheet that is not valid UTF-8 fails", () => {
      const css = Buffer.concat([Buffer.from(shadowCss, "utf8"), Buffer.from([0xff])]);
      const pair = { "dist/elements/css/scaffold.css": css, "dist/elements/css/scaffold.js": optInElementStyleModule("scaffold", css.toString()) };
      const verdict = tarballs({ ...entry("scaffold"), ...element("scaffold") }, { ...files("scaffold"), ...pair });
      expect(verdict.code).not.toBe(0);
      expect(verdict.out).toContain("is not valid UTF-8");
    });
  });

  // A declared opt-in entry's server subpath, `./components/<name>/server`:
  // the module a page imports on the server. The allowance is for a key new
  // over the base, requires the entry's module, its declaration and its own
  // check script, and ends once the key is on the base.
  describe("an opt-in entry's server subpath", () => {
    const css = ".mtrl-scaffold{display:grid}";
    const entryFiles = {
      "dist/components/scaffold/index.js": "export {};\n",
      "dist/components/scaffold/index.d.ts": "export {};\n",
      "dist/components/scaffold/element.js": "export {};\n",
      "dist/components/scaffold/element.d.ts": "export {};\n",
      "dist/styles/scaffold.js": '\nimport "./scaffold.css";\n',
      "dist/styles/scaffold.css": `@layer mtrl.scaffold{${css}}`,
      "src/styles/components/_scaffold.scss": "// the partial\n",
      "dist/elements/css/scaffold.css": css,
      "dist/elements/css/scaffold.js": optInElementStyleModule("scaffold", css),
    };
    const entryExports = {
      "./components/scaffold": { types: "./dist/components/scaffold/index.d.ts", import: "./dist/components/scaffold/index.js" },
      "./components/scaffold/element": { types: "./dist/components/scaffold/element.d.ts", import: "./dist/components/scaffold/element.js" },
    };
    const serverExports = {
      "./components/scaffold/server": { types: "./dist/components/scaffold/server.d.ts", import: "./dist/components/scaffold/server.js" },
    };
    const serverFiles = {
      "dist/components/scaffold/server.js": "export {};\n",
      "dist/components/scaffold/server.d.ts": "export {};\n",
    };
    const check = { "scaffold-server:check": browserCommandSwitch["scaffold-server:check"].after };
    const gate = (branch: { exports?: Record<string, unknown>; files?: Record<string, string>; scripts?: Record<string, string>; omit?: string[] } = {}): { code: number; out: string } => {
      const root = mkdtempSync(join(tmpdir(), "identity-server-"));
      try {
        const baseExports = { ".": "./index.js", ...entryExports };
        const base = pack(root, "base", { ...defaults, "package.json": manifest({ exports: baseExports }), ...entryFiles });
        const shipped = Object.fromEntries(Object.entries({ ...serverFiles, ...branch.files }).filter(([path]) => !branch.omit?.includes(path)));
        const built = pack(root, "branch", {
          ...defaults, ...entryFiles, ...shipped,
          "package.json": manifest({ exports: { ...baseExports, ...serverExports, ...branch.exports }, scripts: { ...check, ...branch.scripts } }),
        });
        return runGate(built, base);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };

    test("the key with both files and the entry's own check script passes", () => {
      const verdict = gate();
      expect(verdict.out).not.toContain("server subpath");
      expect(verdict.code).toBe(0);
    });

    test("the key without its module fails", () => {
      const verdict = gate({ omit: ["dist/components/scaffold/server.js"] });
      expect(verdict.code).not.toBe(0);
      expect(verdict.out).toContain("ships without dist/components/scaffold/server.js");
    });

    test("the key without its declaration fails", () => {
      const verdict = gate({ omit: ["dist/components/scaffold/server.d.ts"] });
      expect(verdict.code).not.toBe(0);
      expect(verdict.out).toContain("ships without dist/components/scaffold/server.d.ts");
    });

    test("the key without either file fails with both named", () => {
      const verdict = gate({ omit: ["dist/components/scaffold/server.js", "dist/components/scaffold/server.d.ts"] });
      expect(verdict.code).not.toBe(0);
      expect(verdict.out).toContain("ships without dist/components/scaffold/server.js");
      expect(verdict.out).toContain("ships without dist/components/scaffold/server.d.ts");
    });

    test("the key without its own check script fails", () => {
      const verdict = gate({ scripts: { "scaffold-server:check": "bun run scripts/check-scaffold.ts" } });
      expect(verdict.code).not.toBe(0);
      expect(verdict.out).toContain("scaffold-server:check");
    });

    test("the key on a component that is not a declared opt-in entry fails", () => {
      const verdict = gate({
        exports: { "./components/button/server": { types: "./dist/components/button/server.d.ts", import: "./dist/components/button/server.js" } },
        files: { "dist/components/button/server.js": "export {};\n", "dist/components/button/server.d.ts": "export {};\n" },
        scripts: { "button-server:check": "bun run scripts/check-button-server.ts" },
      });
      expect(verdict.code).not.toBe(0);
      expect(verdict.out).toContain("not a declared opt-in entry");
    });

    test("the allowance ends once the key is on the base", () => {
      const root = mkdtempSync(join(tmpdir(), "identity-server-"));
      try {
        const exports = { ".": "./index.js", ...entryExports, ...serverExports };
        const pkg = manifest({ exports, scripts: check });
        const base = pack(root, "base", { ...defaults, ...entryFiles, ...serverFiles, "package.json": pkg });
        const same = pack(root, "same", { ...defaults, ...entryFiles, ...serverFiles, "package.json": pkg });
        expect(runGate(same, base).code).toBe(0);
        const moved = pack(root, "moved", {
          ...defaults, ...entryFiles, "package.json": pkg,
          "dist/components/scaffold/server.js": "export const moved = true;\n",
          "dist/components/scaffold/server.d.ts": "export {};\n",
        });
        const verdict = runGate(moved, base);
        expect(verdict.code).not.toBe(0);
        expect(verdict.out).toContain("changed member dist/components/scaffold/server.js");
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });

  test("identical tarballs pass", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const a = pack(root, "a", defaults);
      const b = pack(root, "b", defaults);
      const gate = runGate(b, a);
      expect(gate.code).toBe(0);
      expect(gate.out).toContain("byte-identical");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("new dist/tokens data and its export key pass", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const base = pack(root, "base", defaults);
      const branch = pack(root, "branch", {
        ...defaults,
        "package.json": manifest({ exports: { ".": "./index.js", "./tokens/catalogue.json": "./dist/tokens/catalogue.json" } }),
        "dist/tokens/catalogue.json": '{"rows":[]}\n',
      });
      const gate = runGate(branch, base);
      expect(gate.code).toBe(0);
      expect(gate.out).toContain("dist/tokens/catalogue.json");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  describe("packed LAYOUT.md", () => {
    const files = ["dist", "NOTICE", "src/styles"];
    const listed = ["dist", "LAYOUT.md", "NOTICE", "src/styles"];
    const guide = "# Layout\n\n## Rulers\n";
    const before = { ...defaults, "package.json": manifest({ files }) };
    const published = { ...defaults, "package.json": manifest({ files: listed }), "LAYOUT.md": guide };

    const compare = (base: Record<string, string>, branch: Record<string, string>, release = false) => {
      const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
      try {
        return runGate(pack(root, "branch", branch), pack(root, "base", base), { release });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };

    test("the guide may first ship with its single files entry", () => {
      expect(compare(before, published).code).toBe(0);
    });

    test("a whole line may be inserted between existing lines", () => {
      expect(compare(published, { ...published, "LAYOUT.md": "# Layout\n\n## Panes\n## Rulers\n" }).code).toBe(0);
    });

    test("existing lines cannot be rewritten or removed", () => {
      for (const text of ["# Layout\n\n## Rules\n", "# Layout\n"]) {
        const gate = compare(published, { ...published, "LAYOUT.md": text });
        expect(gate.code).toBe(1);
        expect(gate.out).toContain("changed member LAYOUT.md beyond whole-line additions");
      }
    });

    test("the release size table exception stays exclusive to README.md", () => {
      const withSize = (size: string) => ({
        ...published,
        "LAYOUT.md": `${guide}<!-- sizes -->\n| Layout | ${size} kB |\n<!-- /sizes -->\n`,
      });
      const gate = compare(withSize("1.0"), withSize("1.1"), true);
      expect(gate.code).toBe(1);
      expect(gate.out).toContain("changed member LAYOUT.md beyond whole-line additions");
    });

    test("the published guide cannot disappear", () => {
      const gate = compare(published, before);
      expect(gate.code).toBe(1);
      expect(gate.out).toContain("removed member LAYOUT.md");
    });

    test("another new document is still refused alongside the guide", () => {
      const gate = compare(before, { ...published, "docs/LAYOUT.md": guide });
      expect(gate.code).toBe(1);
      expect(gate.out).toContain("added member docs/LAYOUT.md outside the allowlist");
    });

    test("the files exception requires the new member", () => {
      const gate = compare(before, { ...before, "package.json": published["package.json"] });
      expect(gate.code).toBe(1);
      expect(gate.out).toContain("package.json field files changed");
    });

    for (const [name, entries] of [
      ["duplicate", [...listed, "LAYOUT.md"]],
      ["extra", [...listed, "OTHER.md"]],
      ["reordered", ["NOTICE", "LAYOUT.md", "dist", "src/styles"]],
    ] as const) {
      test(`the files exception rejects ${name} entries`, () => {
        const gate = compare(before, { ...published, "package.json": manifest({ files: entries }) });
        expect(gate.code).toBe(1);
        expect(gate.out).toContain("package.json field files changed");
      });
    }
  });

  test("README.md may change by whole-line additions only", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const withSection = ["# Fixture", "", "Docs.", "", "### Token catalogue", "", "New data.", ""].join("\n");
      const rewritten = ["# Fixture", "", "Documentation.", ""].join("\n");
      const added = pack(root, "added", { ...defaults, "README.md": withSection });
      const edited = pack(root, "edited", { ...defaults, "README.md": rewritten });
      const base = pack(root, "base", defaults);
      expect(runGate(added, base).code).toBe(0);
      const gate = runGate(edited, base);
      expect(gate.code).toBe(1);
      expect(gate.out).toContain("README.md beyond whole-line additions");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // #1867: this case measures 4.893 s green (4.76 s in an isolated rerun)
  // against the runner's 5000 ms default, so ordinary load tips it over the
  // deadline — four of twenty back-to-back repetitions timed out at the
  // runner's limit while the whole suite stayed green. 15000 ms is about
  // three times the measured green case: room for load, still a bound. Every
  // assertion is unchanged.
  test("a release pull request may rewrite its marked README size table and nothing else", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const withSizes = (size: string, row = "createButton", prose = "Docs.", extra = "") => [
        "# Fixture", "", prose, "",
        "<!-- sizes -->", "| Import | gzip |", "|--------|-----:|", `| \`${row}\` | ${size} kB |`, extra, "<!-- /sizes -->", "",
      ].join("\n");
      const base = pack(root, "base", { ...defaults, "README.md": withSizes("8.7") });
      const released = pack(root, "released", { ...defaults, "README.md": withSizes("8.8") });
      const addedOutside = pack(root, "added-outside", { ...defaults, "README.md": withSizes("8.8") + "A new line outside the table.\n" });
      const nonNumber = pack(root, "non-number", { ...defaults, "README.md": withSizes("...") });
      const malformed = pack(root, "malformed", { ...defaults, "README.md": withSizes("8.9.9") });
      const extraRow = pack(root, "extra-row", { ...defaults, "README.md": withSizes("8.8", "createButton", "Docs.", "| `extra` | 1.0 kB |") });
      const secondBlock = pack(root, "second-block", { ...defaults, "README.md": withSizes("8.8") + "\n<!-- sizes -->\n<!-- /sizes -->\n" });
      const proseEdited = pack(root, "prose", { ...defaults, "README.md": withSizes("8.8", "createButton", "Documentation.") });
      const rowEdited = pack(root, "row", { ...defaults, "README.md": withSizes("8.8", "createIconButton") });
      const tableRemoved = pack(root, "table-removed", { ...defaults, "README.md": readMe });
      const defaultChanged = pack(root, "default-changed", { ...defaults, "README.md": withSizes("8.8"), "dist/module.js": "export const changed = true;\n" });
      expect(runGate(released, base, { release: true }).code).toBe(0);
      expect(runGate(addedOutside, base, { release: true }).code).toBe(0);
      expect(runGate(released, base).code).toBe(1);
      for (const bad of [nonNumber, malformed, extraRow, secondBlock, proseEdited, rowEdited, tableRemoved]) {
        expect(runGate(bad, base, { release: true }).code).toBe(1);
      }
      const changed = runGate(defaultChanged, base, { release: true });
      expect(changed.code).toBe(1);
      expect(changed.out).toContain("changed member dist/module.js");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 15000);

  test("catalogue and text-field source changes may move only text-field members", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const cwd = join(root, "checkout");
      mkdirSync(cwd);
      git(cwd, "init", "-q");
      const revision = commit(cwd, {
        "scripts/style-manifest.ts": "base manifest",
        "src/components/text-field/api.ts": "base API",
        "src/styles/components/_text-field.scss": "base field",
        "src/components/chips/index.ts": "other component",
        "src/elements/text-field.ts": "base element",
        "src/elements/define.ts": "shared element helper",
      });
      commit(cwd, {
        "scripts/style-manifest.ts": "new style entry",
        "src/components/text-field/api.ts": "new API",
        "src/styles/components/_text-field.scss": "new field",
        "src/components/text-field/features/chips.ts": "new implementation",
        "src/elements/text-field.ts": "new element",
        "src/elements/define.ts": "shared integration",
      });
      const before = {
        ...defaults,
        "dist/components/text-field/index.js": "base entry",
        "dist/components/text-field/api.js": "base API",
        "dist/components/text-field/index.d.ts": "base types",
        "dist/elements/text-field.js": "base element",
        "dist/styles/text-field.css": "base field",
        "dist/components/chips/index.js": "other component",
        "dist/elements/define.js": "shared element helper",
        "dist/styles.css": "full stylesheet",
        "dist/styles/listbox.css": "initial listbox sheet",
      };
      const base = pack(root, "base", before);
      const after = {
        ...before,
        "dist/components/text-field/api.js": "changed API",
        "dist/components/text-field/index.d.ts": "changed types",
        "dist/elements/text-field.js": "changed element",
        "dist/styles/text-field.css": "changed field",
      };
      const oldOutputs = {
        "src/components/text-field/api.ts": "export declare const version = 1;",
        "src/elements/text-field.ts": "export declare const version = 1;",
        "src/styles/components/_text-field.scss": ".field{width:10px}",
      };
      const baseGraph = receipt(root, "base-inputs", oldOutputs);
      const outputs = {
        "src/components/text-field/api.ts": "export declare const version = 2;",
        "src/elements/text-field.ts": "export declare const version = 2;",
        "src/styles/components/_text-field.scss": ".field{width:15px}",
        "src/components/text-field/features/chips.ts": "export declare const chips = 1;",
      };
      const members = {
        "dist/components/text-field/api.js": ["src/components/text-field/api.ts"],
        "dist/components/text-field/index.d.ts": ["src/components/text-field/api.ts"],
        "dist/elements/text-field.js": ["src/elements/text-field.ts"],
        "dist/styles/text-field.css": ["src/styles/components/_text-field.scss"],
      };
      const graph = receipt(root, "inputs", outputs, {
        ...members, "dist/styles.css": ["src/styles/components/_button.scss"],
      });
      const scope = { cwd, revision, graph, baseGraph };
      const scoped = runGate(pack(root, "scoped", after), base, scope);
      expect(scoped.code).toBe(0);
      expect(scoped.out).toMatch(/changed dist\/components\/text-field\/api.js .* from src\/components\/text-field\/api.ts/);
      expect(scoped.out).toMatch(/changed dist\/elements\/text-field.js .* from src\/elements\/text-field.ts/);

      const escaped = runGate(pack(root, "escaped", {
        ...after,
        "dist/components/chips/index.js": "unrelated drift",
        "dist/components/text-field/features/chips.js": "new implementation",
        "dist/elements/define.js": "shared drift",
        "dist/styles.css": "full sheet drift",
        "dist/styles/listbox.css": "unrelated listbox drift",
      }), base, scope);
      expect(escaped.code).toBe(1);
      expect(escaped.out).toContain("changed member dist/components/chips/index.js");
      expect(escaped.out).toContain("added member dist/components/text-field/features/chips.js");
      expect(escaped.out).toContain("changed member dist/elements/define.js");
      expect(escaped.out).toContain("changed member dist/styles.css");
      expect(escaped.out).toContain("changed member dist/styles/listbox.css");

      const fullGraph = receipt(root, "full-inputs", outputs, {
        ...members, "dist/styles.css": ["src/styles/components/_text-field.scss", "src/styles/components/_button.scss"],
      });
      const full = runGate(pack(root, "full", { ...after, "dist/styles.css": "changed field in the full sheet" }),
        base, { ...scope, graph: fullGraph });
      expect(full.code).toBe(0);
      expect(full.out).toMatch(/changed dist\/styles\.css .* from src\/styles\/components\/_text-field\.scss/);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("shared element and SSR outputs require their own changed build input", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const cwd = join(root, "checkout");
        mkdirSync(cwd);
      git(cwd, "init", "-q");
      const revision = commit(cwd, {
        "src/elements/styles.ts": "base styles",
        "src/elements/define.ts": "shared element helper",
        "src/ssr/render-element.ts": "initial SSR",
        "src/ssr/browser.ts": "browser SSR",
        "src/solid/jsx.ts": "old JSX",
      });
      commit(cwd, {
        "src/elements/styles.ts": "changed styles",
        "src/ssr/render-element.ts": "changed SSR",
        "src/solid/jsx.ts": "new JSX",
        "src/components/text-field/chips.ts": "new chips",
      });
      const oldOutputs = {
        "src/elements/styles.ts": "export declare const value = 1;",
        "src/elements/define.ts": "export declare const value = 1;",
        "src/ssr/render-element.ts": "export declare const value = 1;",
        "src/ssr/browser.ts": "export declare const value = 1;",
        "src/solid/jsx.ts": "export declare const value = 1;",
      };
      const baseGraph = receipt(root, "base-inputs", oldOutputs);
      const graph = receipt(root, "inputs", {
        ...oldOutputs,
        "src/elements/styles.ts": "export declare const value = 2;",
        "src/ssr/render-element.ts": "export declare const value = 2;",
        "src/solid/jsx.ts": "export declare const value = 2;",
        "src/components/text-field/chips.ts": "export declare const chips = 1;",
      }, {
        "dist/elements/styles.js": ["src/elements/styles.ts"],
        "dist/elements/define.js": ["src/elements/define.ts"],
        "dist/ssr/index.js": ["src/ssr/render-element.ts"],
        "dist/ssr/browser.js": ["src/ssr/browser.ts"],
        "dist/solid/jsx.d.ts": ["src/solid/jsx.ts"],
        "dist/components/text-field/chips.js": ["src/components/text-field/chips.ts"],
      }, {
        "dist/components/text-field/features/trailing-icon.d.ts": ["src/components/text-field/chips.ts"],
      });
      const scope = { cwd, revision, graph, baseGraph };
      const before = {
        ...defaults,
        "dist/elements/styles.js": "base styles",
        "dist/elements/define.js": "shared element helper",
        "dist/ssr/index.js": "initial SSR",
        "dist/ssr/browser.js": "browser SSR",
        "dist/solid/jsx.d.ts": "old JSX",
      };
      const base = pack(root, "base", before);
      const after = {
        ...before,
        "dist/elements/styles.js": "changed styles",
        "dist/ssr/index.js": "changed SSR",
        "dist/solid/jsx.d.ts": "new JSX",
        "dist/components/text-field/chips.js": "new chips",
        "dist/components/text-field/features/trailing-icon.d.ts": "newly referenced declaration",
      };
      const changed = pack(root, "changed", after);
      const allowed = runGate(changed, base, scope);
      expect(allowed.code).toBe(0);
      expect(allowed.out).toMatch(/changed dist\/elements\/styles\.js .* from src\/elements\/styles\.ts/);
      expect(allowed.out).toMatch(/changed dist\/ssr\/index\.js .* from src\/ssr\/render-element\.ts/);
      expect(allowed.out).toMatch(/changed dist\/solid\/jsx.d.ts .* from src\/solid\/jsx.ts/);
      expect(allowed.out).toContain("added dist/components/text-field/chips.js from src/components/text-field/chips.ts");
      expect(allowed.out).toContain("added dist/components/text-field/features/trailing-icon.d.ts from src/components/text-field/chips.ts");
      expect(runGate(changed, base, { cwd, revision }).code).toBe(1);

      const drift = runGate(pack(root, "drift", {
        ...after,
        "dist/elements/define.js": "unrelated element drift",
        "dist/ssr/browser.js": "unrelated SSR drift",
      }), base, scope);
      expect(drift.code).toBe(1);
      expect(drift.out).toContain("changed member dist/elements/define.js");
      expect(drift.out).toContain("changed member dist/ssr/browser.js");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("a legacy base receipt without the output entry proves a source only by a changed member", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const cwd = join(root, "checkout");
      const source = "src/styles/abstract/_variables.scss";
      mkdirSync(cwd);
      git(cwd, "init", "-q");
      const revision = commit(cwd, { [source]: "$x: 1;" });
      commit(cwd, { [source]: "// comment only\n$x: 1;" });
      const baseGraph = receipt(root, "base-inputs", {});
      const graph = receipt(root, "inputs", { [source]: ".field{width:10px}" }, {
        "dist/output.css": [source],
        "dist/unrelated.css": [source],
      });
      const before = { ...defaults, "dist/output.css": ".field{width:10px}", "dist/unrelated.css": "base" };
      const base = pack(root, "base", before);

      // The output the head receipt fingerprints is byte-identical in both
      // tarballs, so it is no evidence that the changed source moved anything.
      const identical = runGate(pack(root, "identical", { ...before, "dist/unrelated.css": "changed" }),
        base, { cwd, revision, graph, baseGraph });
      expect(identical.code).toBe(1);
      expect(identical.out).toContain("changed member dist/unrelated.css");

      // A genuinely changed output member is the compiler evidence for the
      // source, and the members that load it follow.
      const changed = runGate(pack(root, "changed", {
        ...before,
        "dist/output.css": ".field{width:11px}",
        "dist/unrelated.css": "changed",
      }), base, { cwd, revision, graph, baseGraph });
      expect(changed.code).toBe(0);
      expect(changed.out).toMatch(/changed dist\/unrelated\.css .* from src\/styles\/abstract\/_variables\.scss/);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("equivalent compiler output from a touched source grants no scope", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const cwd = join(root, "checkout");
      const source = "src/components/text-field/text-field.ts";
      mkdirSync(cwd);
      git(cwd, "init", "-q");
      const original = [
        'import type { A, B } from "./first.js";',
        'import type { C } from "./second.js";',
        "export declare const field: A & B & C;",
      ].join("\n");
      const reordered = [
        '// A harmless comment.',
        'import type { C } from "./second.js";   ',
        'import type { B, A } from "./first.js";',
        "export declare const field: A & B & C;",
      ].join("\n");
      const revision = commit(cwd, { [source]: original });
      commit(cwd, { [source]: reordered });
      const owned = "dist/components/text-field/text-field.d.ts";
      const unrelated = {
        "dist/components/text-field/api.js": "api",
        "dist/elements/text-field.js": "element",
        "dist/styles/text-field.css": "css",
      };
      const base = pack(root, "base", { ...defaults, ...unrelated, [owned]: original });
      const branch = pack(root, "branch", {
        ...defaults,
        ...Object.fromEntries(Object.keys(unrelated).map(member => [member, "drift"])),
        [owned]: reordered,
      });
      const baseGraph = receipt(root, "base-inputs", { [source]: original });
      const graph = receipt(root, "inputs", { [source]: reordered }, { [owned]: [source] });
      const result = runGate(branch, base, { cwd, revision, graph, baseGraph });
      expect(result.code).toBe(1);
      for (const member of [owned, ...Object.keys(unrelated)]) {
        expect(result.out).toContain(`changed member ${member}`);
      }
      expect(result.out).not.toContain("Catalogue members backed by changed sources");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("manifest-only edits still freeze every default member", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const cwd = join(root, "checkout");
      mkdirSync(cwd);
      git(cwd, "init", "-q");
      const revision = commit(cwd, {
        "scripts/style-manifest.ts": 'export const typographyDependencies = ["base"];',
        "src/components/text-field/api.ts": "same source",
      });
      commit(cwd, { "scripts/style-manifest.ts": 'export const typographyDependencies = ["base", "button"];' });
      const before = {
        ...defaults,
        "dist/styles/typography.js": 'import "./base.js";',
        "dist/components/text-field/api.js": "same source",
      };
      const base = pack(root, "base", before);
      const drift = runGate(pack(root, "drift", {
        ...before,
        "dist/styles/typography.js": 'import "./base.js";\nimport "./button.js";',
        "dist/components/text-field/api.js": "same source plus one byte.",
      }), base, { cwd, revision });
      expect(drift.code).toBe(1);
      expect(drift.out).toContain("changed member dist/styles/typography.js");
      expect(drift.out).toContain("changed member dist/components/text-field/api.js");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("a changed default member fails with the member named", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const base = pack(root, "base", defaults);
      const branch = pack(root, "branch", { ...defaults, "dist/module.js": "export { x };\n" });
      const gate = runGate(branch, base);
      expect(gate.code).toBe(1);
      expect(gate.out).toContain("changed member dist/module.js");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a removed member fails", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const base = pack(root, "base", defaults);
      const { "dist/module.js": _removed, ...without } = defaults;
      const branch = pack(root, "branch", without);
      const gate = runGate(branch, base);
      expect(gate.code).toBe(1);
      expect(gate.out).toContain("removed member dist/module.js");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("catalogue data already in main is the merged state, not a violation", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      // Since the catalogue merged, both sides of the comparison carry the
      // data files and their export keys: identical tarballs must pass, and a
      // regenerated catalogue document is the sanctioned data change — while
      // a moved byte in any default member still fails.
      const merged = {
        ...defaults,
        "package.json": manifest({ exports: { ".": "./index.js", "./tokens/catalogue.json": "./dist/tokens/catalogue.json", "./tokens/catalogue.schema.json": "./dist/tokens/catalogue.schema.json" } }),
        "dist/tokens/catalogue.json": '{"rows":[]}\n',
        "dist/tokens/catalogue.schema.json": '{"type":"object"}\n',
      };
      const base = pack(root, "base", merged);
      expect(runGate(pack(root, "identical", merged), base).code).toBe(0);
      expect(runGate(pack(root, "regenerated", { ...merged, "dist/tokens/catalogue.json": '{"rows":[1]}\n' }), base).code).toBe(0);
      const touched = pack(root, "touched", { ...merged, "dist/module.js": "export { y };\n" });
      const touchedGate = runGate(touched, base);
      expect(touchedGate.out).toContain("changed member dist/module.js");
      expect(touchedGate.code).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a removed export key fails", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const base = pack(root, "base", defaults);
      const branch = pack(root, "branch", {
        ...defaults,
        "package.json": manifest({ exports: { "./other": "./other.js" } }),
      });
      const gate = runGate(branch, base);
      expect(gate.code).toBe(1);
      expect(gate.out).toContain('export key . was removed');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a changed field outside the allowlist fails (type, sideEffects, added field)", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const base = pack(root, "base", {
        ...defaults,
        "package.json": manifest({ type: "module", sideEffects: ["**/*.css"] }),
      });
      const type = pack(root, "type", { ...defaults, "package.json": manifest({ type: "commonjs", sideEffects: ["**/*.css"] }) });
      const sideEffects = pack(root, "effects", { ...defaults, "package.json": manifest({ type: "module", sideEffects: false }) });
      const added = pack(root, "added", { ...defaults, "package.json": manifest({ type: "module", sideEffects: ["**/*.css"], browser: "./browser.js" }) });
      const typeGate = runGate(type, base);
      expect(typeGate.out).toContain("package.json field type changed");
      expect(runGate(sideEffects, base).out).toContain("package.json field sideEffects changed");
      expect(runGate(added, base).out).toContain("package.json field browser was added");
      expect(typeGate.code).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a new browser check needs its exact command, a tracked file and CI registration", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      git(root, "init", "-q");
      const check = (name: string) => `bunx --bun playwright test browser-checks/${name}.pw.ts`;
      const base = pack(root, "base", defaults);
      commit(root, { "browser-checks/unregistered.pw.ts": "", "browser-checks/carousel.pw.ts": "" });
      writeFileSync(join(root, "browser-checks/core.pw.ts"), "");
      // Three new scripts fail for three distinct missing conditions: core's
      // file is not tracked, carousel is registered but its command has an
      // extra command, and unregistered has the exact command but no group.
      const invalid = pack(root, "invalid", { ...defaults, "package.json": manifest({ scripts: {
        "core:check": check("core"),
        "carousel:check": check("carousel") + " && echo extra",
        "unregistered:check": check("unregistered"),
      } }) });
      const denied = runGate(invalid, base, { cwd: root });
      expect(denied.out).toContain("new script core:check");
      expect(denied.out).toContain("new script carousel:check");
      expect(denied.out).toContain("new script unregistered:check");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a new browser check passes once its exact script is registered and its file is tracked", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      git(root, "init", "-q");
      const check = (name: string) => `bunx --bun playwright test browser-checks/${name}.pw.ts`;
      const scripts = { "core:check": check("core") };
      const base = pack(root, "base", defaults);
      const added = pack(root, "added", { ...defaults, "package.json": manifest({ scripts }) });
      commit(root, { "browser-checks/core.pw.ts": "" });
      expect(runGate(added, base, { cwd: root }).code).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("browser check registration cannot bypass lifecycle, special entry or existing script rules", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      git(root, "init", "-q");
      const names = ["preupgrade", "postbuild", "button-profile", "material-compat", "listbox", "scaffold-server", "scaffold-adapters", "md2"];
      commit(root, Object.fromEntries([...names, "core"].map(name => [`browser-checks/${name}.pw.ts`, ""])));
      const base = pack(root, "base", { ...defaults, "package.json": manifest({ scripts: {
        "core:check": "bun run original.ts", "carousel:check": "bun run scripts/check-carousel.ts",
      } }) });
      const scripts = Object.fromEntries([...names, "core"].map(name => [`${name}:check`, `bunx --bun playwright test browser-checks/${name}.pw.ts`]));
      for (const hook of ["prepare", "prepublishOnly", "postinstall"]) scripts[hook] = scripts["core:check"]!;
      const branch = pack(root, "branch", { ...defaults, "package.json": manifest({ scripts }) });
      const denied = runGate(branch, base, { cwd: root });
      expect(denied.code).toBe(1);
      expect(denied.out).toContain("script core:check changed");
      expect(denied.out).toContain("script carousel:check was removed");
      for (const key of Object.keys(scripts)) {
        if (key !== "core:check") expect(denied.out).toContain(`new script ${key} outside the catalogue gate allowlist`);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("scripts: catalogue gates may be added, nothing else may move", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const withScript = { ...defaults, "package.json": manifest({ scripts: { build: "bun run build" } }) };
      const base = pack(root, "base", withScript);
      const addedGate = pack(root, "gate", {
        ...withScript,
        "package.json": manifest({ scripts: { build: "bun run build", "tokens:catalogue:check": "bun run scripts/check-token-catalogue.ts" } }),
      });
      expect(runGate(addedGate, base).code).toBe(0);
      const invalid = pack(root, "invalid", { ...withScript, "package.json": manifest({ scripts: { build: "bun run x", lint: "eslint" } }) });
      const invalidGate = runGate(invalid, base);
      expect(invalidGate.out).toContain("script build changed");
      expect(invalidGate.out).toContain("new script lint outside the catalogue gate allowlist");
      const removed = pack(root, "removed", { ...withScript, "package.json": manifest({ scripts: {} }) });
      expect(runGate(removed, base).out).toContain("script build was removed");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("the complete browser command switch admits no extra or partial edits", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const entries = Object.entries(browserCommandSwitch);
      const scripts = {
        build: "bun run scripts/build.ts",
        ...Object.fromEntries(entries.map(([name, { before }]) => [name, before])),
      };
      const switched = {
        ...scripts,
        ...Object.fromEntries(entries.map(([name, { after }]) => [name, after])),
      };
      const packed = (name: string, commands: Record<string, string>) =>
        pack(root, name, { ...defaults, "package.json": manifest({ scripts: commands }) });
      const base = packed("base", scripts);
      expect(runGate(packed("switched", switched), base).code).toBe(0);
      const extra = runGate(packed("extra", { ...switched, build: "bun run other.ts" }), base);
      expect(extra.code).toBe(1);
      expect(extra.out).toContain("script build changed");
      const [name, { before }] = entries[0]!;
      const partial = runGate(packed("partial", { ...switched, [name]: before }), base);
      expect(partial.code).toBe(1);
      expect(partial.out).toContain(`script ${entries[1]![0]} changed`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("the pre-upgrade index output does not explain an unrelated partial's change", () => {
    const root = mkdtempSync(join(tmpdir(), "mtrl-identity-"));
    try {
      const cwd = join(root, "checkout");
      mkdirSync(cwd);
      git(cwd, "init", "-q");
      const revision = commit(cwd, {
        "src/styles/elements/_index.scss": "base index",
        "src/styles/elements/_other.scss": "base other",
      });
      commit(cwd, {
        "src/styles/elements/_index.scss": "new index",
        "src/styles/elements/_other.scss": "base other // comment",
      });
      const before = {
        ...defaults,
        "src/styles/elements/_index.scss": "base index",
        "src/styles/elements/_other.scss": "base other",
        "dist/elements/preupgrade.css": "base combined",
        "dist/elements/preupgrade/other.css": "other css",
      };
      const after = {
        ...before,
        "src/styles/elements/_index.scss": "new index",
        "src/styles/elements/_other.scss": "base other // comment",
        "dist/elements/preupgrade.css": "new combined",
      };
      const graphFor = (name: string, combined: string) => {
        const graph = createCatalogueGraph();
        recordPreupgradeIndexOutput(graph, "src/styles/elements/_index.scss", combined);
        recordCatalogueSourceOutput(graph, "elements/preupgrade/other.css", "src/styles/elements/_other.scss", ".other{color:red}");
        recordCatalogueInputs(graph.members, "src/styles/elements/_other.scss", ["src/styles/elements/_other.scss"]);
        recordCatalogueInputs(graph.members, "dist/elements/preupgrade.css",
          ["src/styles/elements/_index.scss", "src/styles/elements/_other.scss"]);
        const receipt = catalogueInputReceipt(graph);
        expect(Object.keys(receipt.sourceOutputs["src/styles/elements/_other.scss"] ?? {})).toEqual(["elements/preupgrade/other.css"]);
        expect(Object.keys(receipt.sourceOutputs["src/styles/elements/_index.scss"] ?? {})).toEqual(["elements/preupgrade.css"]);
        const path = join(root, `${name}.json`);
        writeFileSync(path, JSON.stringify(receipt));
        return path;
      };
      const baseGraph = graphFor("base-inputs", ".combined{width:1px}");
      const graph = graphFor("inputs", ".combined{width:2px}");
      const verdict = runGate(pack(root, "changed", after), pack(root, "base", before), { cwd, revision, graph, baseGraph });
      expect(verdict.code).toBe(1);
      expect(verdict.out).toContain("changed member src/styles/elements/_other.scss");
      expect(verdict.out).toContain("no recorded input with changed compiler output");
      expect(verdict.out).toContain("from src/styles/elements/_index.scss");
      expect(verdict.out).not.toContain("changed member src/styles/elements/_index.scss");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
