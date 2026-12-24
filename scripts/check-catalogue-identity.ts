#!/usr/bin/env bun
/**
 * scripts/check-catalogue-identity.ts
 *
 * The identity gate preserves the package's existing default surface while
 * allowing catalogue data and explicitly validated optional style additions.
 * Two packed tarballs — the main tip this tree
 * is compared against, and this tree, built and packed by the same job with
 * the same pinned toolchain — are compared member by member:
 * compare every existing member outside the recorded inputs whose own compiler
 * output changed. A copied Svelte source, or one of the three pre-upgrade Sass
 * partials migrated from Sass `if()` to `@if` in 3.23, can also be checked
 * against its tracked source in both revisions when both receipts link it to
 * that member; a migrated partial must also compile to the same per-partial
 * CSS in both receipts. The explicit
 * allowlist (the version fields of package.json, the dist/tokens catalogue
 * data files, the initial LAYOUT.md and its files entry, and whole-line
 * additions to README.md and LAYOUT.md). A browser
 * check may add its exact script when CI runs its tracked check file. A new
 * optional profile pair must exactly project its unchanged parent stylesheet
 * and import its declared dependencies; once on main its bytes are frozen too.
 * A declared opt-in entry (`material/components/listbox` with
 * `material/styles/listbox`) ships at its own subpath and joins no barrel, root
 * export or default sheet, so it may add exactly its own files, export key and
 * check script without moving a default byte. When it has an element, it may
 * also add that element's export key (`./components/<name>/element`, both
 * targets exact), and, when the manifest marks it `shadow`, its shadow
 * stylesheet pair (`dist/elements/css/<name>`), whose module must register the
 * text of its own CSS and nothing else. Anything
 * else fails with the member named. A data-only change has an empty source
 * scope, so its existing default bytes are all checked.
 *
 * A direct release pull request into main is compared against next, the base
 * it was cut from (MTRL_CATALOGUE_RELEASE_PR=1). Its release:prepare commit
 * may rewrite the numbers in README.md's marked size table; every other
 * member, and the rest of README.md, keeps the same rules.
 *
 *   bun run catalogue:identity:check [branch.tgz] [base.tgz]
 *     [--base-revision <sha>] [--input-graph <json>] [--base-input-graph <json>]
 *
 * With no arguments the branch tarball is the one packed in this directory
 * and the base the one packed in ../material-base (the CI layout). If no Git
 * base revision is given, all existing component files are checked for identity.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import browserCommandSwitch from "../browser-checks/command-switch.json";
import { GROUPS } from "./ci-checks";
import { changedSources } from "./catalogue-scope";
import type { CatalogueInputReceipt } from "./catalogue-input-graph";
import { optionalStyleFiles, validateOptionalStyleProfiles } from "./optional-style-profiles";
import { breakpointStyles, componentStyles } from "./style-manifest";
import { optInElementStyleModule } from "./build-styles";
import { allowsServerWriterEffects, serverEntryProblems } from "./identity-server-entry";
import { optInAdapterAdditions } from "./identity-scaffold-adapters";

const sole = (directory: string): string => {
  const tarballs = readdirSync(directory).filter(name => name.endsWith(".tgz"));
  if (tarballs.length !== 1) throw new Error(`${directory}: expected exactly one packed tarball, found ${tarballs.join(", ") || "none"}`);
  return join(directory, tarballs[0]!);
};
const { positionals: [branchTgz = sole("."), mainTgz = sole("../material-base")], values } = parseArgs({
  options: {
    "base-revision": { type: "string" },
    "input-graph": { type: "string" },
    "base-input-graph": { type: "string" },
  },
  allowPositionals: true,
});
const baseRevision = values["base-revision"] ?? process.env.MTRL_CATALOGUE_BASE_REVISION;
const graphPath = values["input-graph"] ?? process.env.MTRL_CATALOGUE_INPUT_GRAPH;
const baseGraphPath = values["base-input-graph"] ?? process.env.MTRL_CATALOGUE_BASE_INPUT_GRAPH;
const releasePr = process.env.MTRL_CATALOGUE_RELEASE_PR === "1";

const readInputs = (path: string): CatalogueInputReceipt =>
  JSON.parse(readFileSync(path, "utf8")) as CatalogueInputReceipt;

const changedInputs = new Set<string>();
const graph = graphPath === undefined ? undefined : readInputs(graphPath);
const baseGraph = baseRevision && graph && baseGraphPath ? readInputs(baseGraphPath) : undefined;
const sources = baseRevision && graph && baseGraph ? changedSources(baseRevision) : new Map<string, string>();

function memberChanges(member: string): string[] {
  // Opt-in style modules (the shadow element module and styles/*.js pairs) record
  // their inputs under addedMembers even when the member already exists in base.
  const inputs = new Set([
    ...graph?.members[member] ?? [],
    ...graph?.addedMembers[member] ?? [],
  ]);
  return [...inputs].filter(source => changedInputs.has(source)).sort();
}

// The exact 3.23 Sass `if()` to `@if` migration rewrites that preserve
// compiled CSS. Another receipt-linked partial keeps the strict input rule:
// equal per-partial CSS does not explain its changed bytes.
const migratedPreupgradePartials = new Set([
  "src/styles/elements/_button.scss",
  "src/styles/elements/_button-group.scss",
  "src/styles/elements/_icon-button.scss",
]);

/** Scope a copied-source proof to its own member. */
function packagedSourceChange(member: string, before: Buffer, after: Buffer): string | undefined {
  if (!baseRevision || !graph || !baseGraph) return;
  const scaffold = /^dist\/svelte\/(Scaffold\.svelte(?:\.d\.ts)?)$/.exec(member);
  const preupgrade = /^src\/styles\/elements\/_([\w-]+)\.scss$/.exec(member);
  const source = scaffold ? `src/svelte/${scaffold[1]}` : preupgrade && migratedPreupgradePartials.has(member) ? member : undefined;
  if (!source || sources.get(source) !== "M" ||
      !graph.members[member]?.includes(source) || !baseGraph.members[member]?.includes(source)) return;
  if (preupgrade) {
    const output = `elements/preupgrade/${preupgrade[1]}.css`;
    const compiled = graph.sourceOutputs[source]?.[output];
    if (!compiled || compiled !== baseGraph.sourceOutputs[source]?.[output]) return;
  }
  const tracked = (revision: string) => execFileSync("git", ["show", `${revision}:${source}`]);
  if (before.equals(tracked(baseRevision)) && after.equals(tracked("HEAD"))) return source;
}

/** The normalized member map of a tarball: path -> content bytes. */
const readTarball = (tgz: string): Map<string, Buffer> => {
  const dir = mkdtempSync("./.mtrl-identity-");
  try {
    // --strip-components=1 drops npm's package/ folder so member files land
    // at the paths the normalized listing names them by.
    execFileSync("tar", ["-xzf", tgz, "-C", dir, "--strip-components=1"]);
    const listing = execFileSync("tar", ["-tzf", tgz]).toString().trim().split("\n");
    const members = new Map<string, Buffer>();
    for (const member of listing) {
      const normalized = member.replace(/^package\//, "").replace(/\/$/, "");
      if (!normalized || normalized === "package" || normalized.endsWith("/.")) continue;
      const relative = normalized.replace(/^\.?\//, "");
      try {
        members.set(relative, readFileSync(join(dir, relative === "" ? "." : relative)));
      } catch {
        // A directory entry; its children carry the content.
      }
    }
    if (!members.has("package.json")) {
      throw new Error(`${tgz}: no package.json member after extraction (found ${members.size} file members) — refusing to compare an unread tarball`);
    }
    return members;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const branch = readTarball(branchTgz);
const main = readTarball(mainTgz);

// A source change requires both receipts so a missing compiler fingerprint
// cannot widen its scope.
if (graph && baseGraph) {
  for (const [source, status] of sources) {
    const own = graph.sourceOutputs[source];
    const before = baseGraph.sourceOutputs[source];
    if (!own) continue;
    const proof = ([output, hash]: [string, string]): boolean => {
      if (status === "A") return true;
      if (before?.[output] !== undefined) return before[output] !== hash;
      // A base receipt recorded before shared Sass inputs were fingerprinted
      // has no entry for this output; the changed tarball member is the proof.
      const member = `dist/${output}`;
      const after = branch.get(member);
      const prior = main.get(member);
      return after !== undefined && (prior === undefined || !after.equals(prior));
    };
    if (Object.entries(own).some(proof)) changedInputs.add(source);
  }
}

// package.json is read here because the opt-in allowance below needs the export
// keys it ships: an entry is new only when the branch adds its
// `./components/<name>` key over the base.
const branchPkg = JSON.parse(branch.get("package.json")!.toString()) as Record<string, unknown>;
const mainPkg = JSON.parse(main.get("package.json")!.toString()) as Record<string, unknown>;
const branchExports = (branchPkg.exports ?? {}) as Record<string, unknown>;
const mainExports = (mainPkg.exports ?? {}) as Record<string, unknown>;

// Exact public additions from the 3.23 layout integration. Existing exports
// still use the unchanged-target comparison below.
const layoutExportModules = new Map([
  ["./components/dialog/adaptive", "dist/components/dialog/adaptive"],
  ["./components/menu/adaptive", "dist/components/menu/adaptive"],
  ["./core/breakpoints", "dist/core/breakpoints/index"],
]);

function isLayoutExport(key: string): boolean {
  const path = layoutExportModules.get(key);
  if (!path) return false;
  const types = `${path}.d.ts`;
  const entry = `${path}.js`;
  return branch.has(types) && branch.has(entry) &&
    JSON.stringify(branchExports[key]) === JSON.stringify({ types: `./${types}`, import: `./${entry}` });
}

// The migration package is an opt-in addition with exact targets. Any later
// change to an existing member still needs its own recorded source change.
const compatExports = new Map([
  ["./compat/3.16", { types: "./dist/compat/3.16.d.ts", import: "./dist/compat/3.16.js" }],
  ["./compat/3.16.css", { types: "./dist/compat/3.16.css.d.ts", default: "./dist/compat/3.16.css" }],
  ["./compat/3.16-elements", { types: "./dist/compat/3.16-elements.d.ts", import: "./dist/compat/3.16-elements.js" }],
]);
const compatMembers = new Set([
  ...[...compatExports.values()].flatMap(targets => Object.values(targets).map(path => path.slice(2))),
  "src/styles/compat/_3.16.scss",
]);
const compatSideEffects = ["**/compat/3.16.js", "**/compat/3.16-elements.js"];
const addsCompat = [...compatExports].every(([key, targets]) =>
  !Object.hasOwn(mainExports, key) && JSON.stringify(branchExports[key]) === JSON.stringify(targets)) &&
  [...compatMembers].every(member => branch.has(member));
const beforeEffects = mainPkg.sideEffects;
const afterEffects = branchPkg.sideEffects;
const addsOnlyCompatSideEffects = addsCompat && Array.isArray(beforeEffects) && Array.isArray(afterEffects) &&
  compatSideEffects.every(effect => !beforeEffects.includes(effect) && afterEffects.filter(value => value === effect).length === 1) &&
  JSON.stringify(beforeEffects) === JSON.stringify(afterEffects.filter(effect => !compatSideEffects.includes(effect)));
/** Both packed guides are checked for whole-line additions below. Only
 * README.md has a release size table. */
const allowed = (member: string): boolean =>
  member === "package.json" || member === "README.md" || member === "LAYOUT.md" || member.startsWith("dist/tokens/");

/** Every line of the base document must still appear in the same order. */
const additionsOnly = (before: string, after: string): boolean => {
  const remaining = after.split("\n");
  for (const line of before.split("\n")) {
    const at = remaining.indexOf(line);
    if (at === -1) return false;
    remaining.splice(0, at + 1);
  }
  return true;
};

const README_SIZES_OPEN = "<!-- sizes -->";
const README_SIZES_CLOSE = "<!-- /sizes -->";
/** The one marked release size table, split into the text before it, the
 * block itself and the text after it; duplicate or missing markers give none. */
const splitReadmeSizes = (text: string): { before: string; block: string; after: string } | null => {
  const open = text.indexOf(README_SIZES_OPEN);
  const close = text.indexOf(README_SIZES_CLOSE);
  if (open === -1 || close === -1 || close < open ||
      text.indexOf(README_SIZES_OPEN, open + README_SIZES_OPEN.length) !== -1 ||
      text.indexOf(README_SIZES_CLOSE, close + README_SIZES_CLOSE.length) !== -1) return null;
  const start = open + README_SIZES_OPEN.length;
  return { before: text.slice(0, start), block: text.slice(start, close), after: text.slice(close) };
};
/** The size table with only its generated terminal one-decimal kB cells
 * neutralised: release:prepare rewrites those values and nothing else. */
const normalizeReadmeSizeCells = (block: string): string =>
  block.replace(/\| [0-9]+\.[0-9] kB \|$/gm, "| 0.0 kB |");
/** README.md on a release pull request may also change the terminal kB values
 * of its one marked size table; the block itself must otherwise match exactly,
 * and the normal whole-line addition rule governs the text outside it. */
const readmeAllowed = (before: Buffer, after: Buffer): boolean => {
  const left = before.toString();
  const right = after.toString();
  if (!releasePr) return additionsOnly(left, right);
  const first = splitReadmeSizes(left);
  const second = splitReadmeSizes(right);
  if (!first || !second) return false;
  return additionsOnly(first.before, second.before) &&
    normalizeReadmeSizeCells(first.block) === normalizeReadmeSizeCells(second.block) &&
    additionsOnly(first.after, second.after);
};

const problems: string[] = [];
const adapterAdditions = optInAdapterAdditions({
  baseExports: mainExports,
  exports: branchExports,
  scripts: (branchPkg.scripts ?? {}) as Record<string, unknown>,
  members: new Set(branch.keys()),
  optIn: new Set(Object.entries(componentStyles).filter(([, entry]) => entry.optIn).map(([name]) => name)),
});
problems.push(...adapterAdditions.problems);
const scopedChanges: string[] = [];
let identicalMembers = 0;
// A new optional stylesheet adds catalogue references. Permit only its exact
// declared pair, validated against the unchanged parent sheet and dependency
// imports. Once present on main, even these files are byte-frozen below.
const optionalAdditions = new Set(optionalStyleFiles.map(path => `dist/${path}`));
const addsProfile = [...optionalAdditions].some(path => branch.has(path) && !main.has(path));
// An optional standalone sheet (the breakpoint values) adds only its exact
// style pair and Sass source; it joins no default sheet or barrel.
const optionalSheetMembers = new Set(breakpointStyles.flatMap(name => [
  `dist/styles/${name}.js`, `dist/styles/${name}.css`, `src/styles/${name}.scss`,
]));
// A declared opt-in entry is a new component shipped at its own subpath: the
// manifest marks it `optIn`, the build gives it its own style pair, and it
// joins no barrel, root export or default stylesheet. The allowance admits
// exactly what that entry produces — its component modules, its stylesheet
// pair, the Sass partial the sheet compiles from, its export key and its check
// script. It is new only when the branch adds that entry's
// `./components/<name>` export key over the base, so the comparison itself
// decides — an entry already packed on main, or a pair of tarballs that ships
// no such key, gets no allowance and every member stays frozen byte for byte.
const partialPath = (source: string): string => `src/styles/${source.replace(/\/([^/]+)$/, "/_$1.scss")}`;
// A declared opt-in look is a stylesheet shipped at its own subpath, as the
// MD2 look is: the branch adds `./styles/<name>` and `./styles/<name>.css`,
// and the look joins no default sheet. The allowance admits exactly what it
// produces — its style pair and their types, the Sass source it compiles
// from, its two export keys and its check script — and only when the pair's
// export targets are the declared ones.
const styleExport = (name: string) => JSON.stringify({ types: `./dist/styles/${name}.d.ts`, import: `./dist/styles/${name}.js` });
const styleCssExport = (name: string) => JSON.stringify({ types: `./dist/styles/${name}.css.d.ts`, default: `./dist/styles/${name}.css` });
const newLooks = new Set(Object.keys(branchExports)
  .map(key => /^\.\/styles\/([\w-]+)$/.exec(key)?.[1])
  .filter((name): name is string => name !== undefined
    && !Object.hasOwn(mainExports, `./styles/${name}`)
    && JSON.stringify(branchExports[`./styles/${name}`]) === styleExport(name)
    && JSON.stringify(branchExports[`./styles/${name}.css`]) === styleCssExport(name)));
const lookMembers = new Map([...newLooks].flatMap(name =>
  [`dist/styles/${name}.js`, `dist/styles/${name}.css`, `dist/styles/${name}.d.ts`, `dist/styles/${name}.css.d.ts`]
    .map(member => [member, name] as [string, string])
    .concat([[`src/styles/${name}.scss`, name], [`src/styles/${name}.ts`, name]])));
const optInEntries = Object.entries(componentStyles).filter(([, entry]) => entry.optIn);
const newOptIn = new Set(optInEntries
  .filter(([name]) => Object.hasOwn(branchExports, `./components/${name}`) && !Object.hasOwn(mainExports, `./components/${name}`))
  .map(([name]) => name));
const optInStyleMembers = new Map(optInEntries.flatMap(([name, entry]) =>
  [[`dist/styles/${name}.js`, name], [`dist/styles/${name}.css`, name], [partialPath(entry.source), name],
    // The shadow stylesheet pair, only for an entry the manifest marks `shadow`.
    ...(entry.shadow ? [[`dist/elements/css/${name}.js`, name], [`dist/elements/css/${name}.css`, name]] : []),
  ] as [string, string][]));
/** The declared opt-in entry a new member belongs to, when it is one it produces. */
const optInMember = (member: string): string | undefined => {
  const look = lookMembers.get(member);
  if (look !== undefined) return look;
  const style = optInStyleMembers.get(member);
  if (style !== undefined) return newOptIn.has(style) ? style : undefined;
  const component = /^dist\/components\/([\w-]+)\/(?:[\w.-]+\.js|[\w.-]+\.d\.ts)$/.exec(member);
  return component && newOptIn.has(component[1]!) ? component[1] : undefined;
};
// A declared opt-in entry's server subpath, `./components/<name>/server`: the
// module a page imports on the server. It is allowed only for an entry the
// manifest declares opt-in, at its own key with both targets exact, with its
// module and declaration, and with its own `<name>-server:check` script running
// exactly `scripts/check-<name>-server.ts`. Refused, and each is a negative case
// this allowance must keep failing: the same key on a default component, a key
// whose targets are not that module, a module file at that path that the export
// map never names, and a script that runs anything else. The allowance is for a
// key new over the base: once the server subpath is packed on the base its own
// bytes and script are frozen like every other member.
const serverEntries = new Set(optInEntries
  .filter(([name]) => Object.hasOwn(branchExports, `./components/${name}/server`) && !Object.hasOwn(mainExports, `./components/${name}/server`))
  .map(([name]) => name));
const SERVER_MEMBER = /^dist\/components\/([\w-]+)\/server(?:\.js|\.d\.ts)$/;
const serverMemberOf = (member: string): string | undefined => {
  const name = SERVER_MEMBER.exec(member)?.[1];
  return name !== undefined && serverEntries.has(name) ? name : undefined;
};
try {
  validateOptionalStyleProfiles(new Map([...branch]
    .filter(([path]) => path.startsWith("dist/styles/"))
    .map(([path, bytes]) => [path.slice("dist/".length), bytes.toString()])), false);
} catch (error) {
  problems.push(String(error));
}
for (const member of [...new Set([...main.keys(), ...branch.keys()])].sort()) {
  const inMain = main.get(member);
  const inBranch = branch.get(member);
  if (inMain === undefined) {
    if (allowed(member) || optionalAdditions.has(member) || optionalSheetMembers.has(member) || optInMember(member) || serverMemberOf(member) ||
      adapterAdditions.members.has(member) ||
      (addsCompat && compatMembers.has(member))) continue;
    const inputs = memberChanges(member);
    if (inputs.length) {
      scopedChanges.push(`added ${member} from ${inputs.join(", ")}`);
    } else {
      problems.push(`added member ${member} outside the allowlist (package.json, README.md, LAYOUT.md, dist/tokens/*, validated optional profiles, declared opt-in entries)`);
    }
    continue;
  }
  if (inBranch === undefined) {
    problems.push(`removed member ${member}: the default surface cannot lose a file`);
    continue;
  }
  if (inMain.equals(inBranch)) {
    identicalMembers++;
    continue;
  }
  if (!allowed(member)) {
    const inputs = memberChanges(member);
    const packagedSource = packagedSourceChange(member, inMain, inBranch);
    if (packagedSource && !inputs.includes(packagedSource)) inputs.push(packagedSource);
    const size = `${inMain.length} -> ${inBranch.length} bytes`;
    if (inputs.length) {
      scopedChanges.push(`changed ${member} (${size}) from ${inputs.join(", ")}`);
    } else {
      problems.push(`changed member ${member} (${size}): no recorded input with changed compiler output`);
    }
  } else if (member === "LAYOUT.md" && !additionsOnly(inMain.toString(), inBranch.toString())) {
    problems.push("changed member LAYOUT.md beyond whole-line additions: existing documentation may not be rewritten");
  } else if (member === "README.md" && !readmeAllowed(inMain, inBranch)) {
    problems.push(releasePr
      ? "changed member README.md beyond the release size table and whole-line additions: existing documentation may not be rewritten"
      : "changed member README.md beyond whole-line additions: the new data may be documented, existing documentation may not be rewritten");
  }
}

// Existing manifest fields and entry points remain frozen. The named
// additions below are the catalogue data and validated opt-in entries.
// Every other field — type, sideEffects, dependencies, main, existing export
// targets, existing script entries, version — is frozen by name and value,
// and nothing anywhere in it may be removed. Version compares equal because
// the base is the main tip the merge was computed from: only this pull
// request's own delta reaches the comparison, and a data-only change never
// bumps a version.
for (const key of Object.keys(mainExports)) {
  if (!Object.hasOwn(branchExports, key)) {
    problems.push(`export key ${key} was removed: existing export targets are frozen by this change`);
  } else if (JSON.stringify(branchExports[key]) !== JSON.stringify(mainExports[key])) {
    problems.push(`export key ${key} changed: existing export targets are frozen by this change`);
  }
}
for (const key of Object.keys(branchExports)) {
  if (Object.hasOwn(mainExports, key)) continue;
  const componentKey = /^\.\/components\/([\w-]+)$/.exec(key);
  const optInExport = componentKey !== null && newOptIn.has(componentKey[1]!)
    && JSON.stringify(branchExports[key]) === JSON.stringify({
      types: `./dist/components/${componentKey[1]}/index.d.ts`,
      import: `./dist/components/${componentKey[1]}/index.js`,
    });
  const lookKey = /^\.\/styles\/([\w-]+)(?:\.css)?$/.exec(key);
  const lookExport = lookKey !== null && newLooks.has(lookKey[1]!) && JSON.stringify(branchExports[key]) === (key.endsWith(".css") ? styleCssExport(lookKey[1]!) : styleExport(lookKey[1]!));
  // The element or constants module of a new opt-in entry: its own key, with
  // both targets exact.
  const elementKey = /^\.\/components\/([\w-]+)\/(element|constants)$/.exec(key);
  const optInElement = elementKey !== null && newOptIn.has(elementKey[1]!)
    && JSON.stringify(branchExports[key]) === JSON.stringify({
      types: `./dist/components/${elementKey[1]}/${elementKey[2]}.d.ts`,
      import: `./dist/components/${elementKey[1]}/${elementKey[2]}.js`,
    });
  // A declared opt-in entry's server subpath, with both targets exact.
  const serverKey = /^\.\/components\/([\w-]+)\/server$/.exec(key);
  const optInServer = serverKey !== null && serverEntries.has(serverKey[1]!)
    && JSON.stringify(branchExports[key]) === JSON.stringify({
      types: `./dist/components/${serverKey[1]}/server.d.ts`,
      import: `./dist/components/${serverKey[1]}/server.js`,
    });
  if (!optInExport && !lookExport && !optInElement && !optInServer && !adapterAdditions.keys.has(key) && !isLayoutExport(key) && !(addsCompat && compatExports.has(key)) && !/^\.\/tokens\/catalogue\.(json|schema\.json)$/.test(key)) {
    problems.push(`new export key ${key} outside the catalogue data allowlist`);
  }
}
const branchScripts = (branchPkg.scripts ?? {}) as Record<string, unknown>;
// A declared opt-in entry's server subpath ships complete: its module, its
// declaration and its own check script, all or none (scripts/identity-server-entry.ts,
// with one case per refused shape in test/build/catalogue-server-entry.test.ts).
for (const problem of serverEntryProblems({
  exports: Object.fromEntries(Object.entries(branchExports).filter(([key]) => !Object.hasOwn(mainExports, key))),
  scripts: branchScripts,
  members: new Set(branch.keys()),
  optIn: new Set(optInEntries.map(([name]) => name)),
})) problems.push(problem);
const mainScripts = (mainPkg.scripts ?? {}) as Record<string, unknown>;
// The migration changes existing checks together. A partial switch or any
// other edit to an existing command still fails the identity check.
const commandSwitch: Readonly<Record<string, { before: string; after: string }>> = browserCommandSwitch;
const completeBrowserSwitch = Object.entries(commandSwitch).every(([key, { before, after }]) =>
  mainScripts[key] === before && branchScripts[key] === after);
for (const key of Object.keys(mainScripts)) {
  if (!Object.hasOwn(branchScripts, key)) {
    problems.push(`script ${key} was removed: existing script entries are frozen by this change`);
  } else if (JSON.stringify(branchScripts[key]) !== JSON.stringify(mainScripts[key])
    && !(completeBrowserSwitch && Object.hasOwn(commandSwitch, key))) {
    problems.push(`script ${key} changed: existing script entries are frozen by this change`);
  }
}

// A browser check can land alongside a catalogue change.
// Hooks and checks coupled to optional exports keep their own rules below.
const reservedChecks = new Set(["button-profile", "material-compat", "md2", ...optInEntries.map(([name]) => name)]);
const specCommand = (name: string): string => `bunx --bun playwright test browser-checks/${name}.pw.ts`;
function addedBrowserCheck(key: string, command: unknown): boolean {
  const name = /^([a-z0-9]+(?:-[a-z0-9]+)*):check$/.exec(key)?.[1];
  if (!name || /^(pre|post)/.test(name) || /-(server|adapters)$/.test(name) || reservedChecks.has(name)) return false;
  const path = `browser-checks/${name}.pw.ts`;
  if (command !== specCommand(name) || !GROUPS.some(group => group.checks.includes(key))) return false;
  // A local file alone is insufficient. Require a regular file in the index.
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) return false;
  const entry = spawnSync("git", ["ls-files", "--stage", "--", path], { encoding: "utf8" });
  return entry.status === 0 && /^100(?:644|755) [a-f0-9]+ 0\t/.test(entry.stdout);
}

for (const key of Object.keys(branchScripts)) {
  if (Object.hasOwn(mainScripts, key) || addedBrowserCheck(key, branchScripts[key])) continue;
  const profileCheck = addsProfile && key === "button-profile:check" && branchScripts[key] === browserCommandSwitch["button-profile:check"].after;
  const checkKey = /^([\w-]+):check$/.exec(key);
  const optInCheck = checkKey !== null && newOptIn.has(checkKey[1]!) && branchScripts[key] === (commandSwitch[key]?.after ?? specCommand(checkKey[1]!));
  const lookCheck = checkKey !== null && newLooks.has(checkKey[1]!) && branchScripts[key] === specCommand(checkKey[1]!);
  // A declared opt-in entry's server check: `<name>-server:check`, running its own file.
  const serverCheckKey = /^([\w-]+)-server:check$/.exec(key);
  const optInServerCheck = serverCheckKey !== null && serverEntries.has(serverCheckKey[1]!)
    && branchScripts[key] === (commandSwitch[key]?.after ?? specCommand(`${serverCheckKey[1]}-server`));
  const compatCheck = addsCompat && key === "material-compat:check" && branchScripts[key] === browserCommandSwitch["material-compat:check"].after;
  const adapterCheck = adapterAdditions.checks.has(key);
  if (!adapterCheck && !lookCheck && !/^(?:tokens:catalogue|catalogue:identity)/.test(key) && !profileCheck && !optInCheck && !optInServerCheck && !compatCheck) {
    problems.push(`new script ${key} outside the catalogue gate allowlist`);
  }
}
const addsOnlyServerWriterEffects = allowsServerWriterEffects(beforeEffects, afterEffects, {
  exports: branchExports,
  scripts: branchScripts,
  members: new Set(branch.keys()),
  optIn: new Set(optInEntries.map(([name]) => name)),
});
// npm includes README.md automatically. The first publication of LAYOUT.md
// needs one explicit entry while preserving every other files pattern in order.
const addsLayoutGuide = !main.has("LAYOUT.md") && branch.has("LAYOUT.md") &&
  Array.isArray(mainPkg.files) && !mainPkg.files.includes("LAYOUT.md") &&
  Array.isArray(branchPkg.files) && branchPkg.files.length === mainPkg.files.length + 1 &&
  JSON.stringify(branchPkg.files.filter(file => file !== "LAYOUT.md")) === JSON.stringify(mainPkg.files);
for (const key of new Set([...Object.keys(mainPkg), ...Object.keys(branchPkg)])) {
  if (key === "files" && addsLayoutGuide) continue;
  if (key === "exports" || key === "scripts" || (key === "sideEffects" && (addsOnlyCompatSideEffects || addsOnlyServerWriterEffects))) continue;
  if (key === "devDependencies" && addsProfile) {
    const before = (mainPkg[key] ?? {}) as Record<string, unknown>;
    const after = (branchPkg[key] ?? {}) as Record<string, unknown>;
    const { postcss, ...unchanged } = after;
    if (!Object.hasOwn(before, "postcss") && postcss === "8.5.28" && JSON.stringify(before) === JSON.stringify(unchanged)) continue;
  }
  if (!Object.hasOwn(branchPkg, key)) {
    problems.push(`package.json field ${key} was removed: a data-only change may not`);
  } else if (!Object.hasOwn(mainPkg, key)) {
    problems.push(`package.json field ${key} was added: a data-only change may not, outside the catalogue export keys and scripts`);
  } else if (JSON.stringify(mainPkg[key]) !== JSON.stringify(branchPkg[key])) {
    problems.push(`package.json field ${key} changed: type, sideEffects and every field outside the catalogue additions are frozen by this change`);
  }
}
// A declared opt-in entry ships complete and exact: its component entry, both
// style files and the Sass partial its sheet compiles from. The style module
// must import exactly the dependencies the manifest declares and its own CSS —
// the build writes that string (scripts/build-styles.ts, `emit`) — so a hidden
// stylesheet dependency cannot ride in behind the new subpath. The entry is
// reachable only through its own export key and is checked by its own script.
for (const [name, entry] of optInEntries) {
  if (!newOptIn.has(name)) continue;
  for (const member of [`dist/components/${name}/index.js`, `dist/styles/${name}.js`, `dist/styles/${name}.css`, partialPath(entry.source)]) {
    if (!branch.has(member)) problems.push(`declared opt-in entry ${name} does not ship ${member}`);
  }
  const expected = entry.dependencies.map(dependency => `import "./${dependency}.js";`).join("\n") + `\nimport "./${name}.css";\n`;
  const shipped = branch.get(`dist/styles/${name}.js`)?.toString();
  if (shipped !== undefined && shipped !== expected) {
    problems.push(`opt-in style entry ${name}: its JS module must import exactly its declared dependencies and its own CSS, found ${JSON.stringify(shipped)}`);
  }
  if (!Object.hasOwn(branchScripts, `${name}:check`)) problems.push(`declared opt-in entry ${name} has no ${name}:check script`);
  // Each key ships both files it names: the module and its declaration. The
  // entry's own, and its element's and constants' when it exports them.
  const named = [`dist/components/${name}/index.d.ts`,
    ...["element", "constants"].filter(module => Object.hasOwn(branchExports, `./components/${name}/${module}`))
      .flatMap(module => [`dist/components/${name}/${module}.js`, `dist/components/${name}/${module}.d.ts`])];
  for (const member of named) {
    if (!branch.has(member)) problems.push(`declared opt-in entry ${name} does not ship ${member}`);
  }
  // Its shadow stylesheet, when the manifest marks one: both files, and a module
  // that registers the text of its own CSS and nothing else, as the build
  // writes it (scripts/build-styles.ts, `optInElementStyleModule`). The text is
  // then in no shared module, so nothing rides in behind the new subpath.
  // Compared as bytes: decoding first would read an invalid byte as the
  // replacement character, and two different files as the same text.
  if (entry.shadow) {
    const css = branch.get(`dist/elements/css/${name}.css`);
    const module = branch.get(`dist/elements/css/${name}.js`);
    for (const [file, body] of [[`${name}.css`, css], [`${name}.js`, module]] as const) {
      if (body === undefined) problems.push(`declared opt-in entry ${name} is marked shadow and does not ship dist/elements/css/${file}`);
    }
    if (css !== undefined && module !== undefined) {
      const text = css.toString("utf8");
      if (!Buffer.from(text, "utf8").equals(css)) {
        problems.push(`opt-in shadow stylesheet ${name}: dist/elements/css/${name}.css is not valid UTF-8`);
      } else if (!Buffer.from(optInElementStyleModule(name, text), "utf8").equals(module)) {
        problems.push(`opt-in shadow stylesheet ${name}: its JS module must register exactly the text of its own CSS, found ${JSON.stringify(module.toString("utf8").slice(0, 160))}`);
      }
    }
  }
}
// Since the catalogue merged into main, dist/tokens members exist on both
// sides of the comparison: their presence is the merged state, not a
// violation — the pre-merge invariant that the catalogue data must be new
// there is retired with this block. The member loop above already governs
// these files: byte-identical members pass, and a regenerated catalogue
// document or schema is the sanctioned data change this gate exists to
// allow. The same comparison holds all shared and component output to its
// recorded source scope.

if (scopedChanges.length) {
  console.log("Catalogue members backed by changed sources");
  for (const change of scopedChanges) console.log(`  - ${change}`);
}
if (problems.length) {
  console.error(`catalogue identity check failed (${problems.length} problem(s)):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
const added = [...branch.keys()].filter(member => !main.has(member));
console.log(`catalogue identity check passed: ${identicalMembers} existing members byte-identical, ${scopedChanges.length} scoped changes; additions: ${added.sort().join(", ")}`);
