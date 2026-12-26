#!/usr/bin/env bun
// scripts/pins-update.ts
//
// Moves the per-file payload pins a change moves, from the local build, and
// prints each one, so the pin edit is in the same push as the change and a
// reviewer sees which files it touched:
//
//   bun run build && bun run pins:update
//
// Release preparation uses --combined to refresh only the four aggregate
// pins. Ordinary changes keep their per-file updates independent.
//
// The pins (`payloads` in scripts/fixtures/sass-config-baseline.json) hold one
// hash for every default JS and CSS file the package ships. A change to a
// source file moves the hash of what it builds to, and the package job
// (scripts/check-styles-package.ts) fails until the pin holds the new one. An
// author used to learn that hash from the failing job: one whole CI run spent
// on every source change to read a value. A local build gives the same bytes.
// The first time this was checked, every one of the 913 pinned hashes, and the
// legacy bottom app bar entry's byte count, matched what CI had measured.
//
// CI's check is unchanged and stays the gate: a pin written from a build that
// differs from CI's fails there exactly as a stale pin does.
//
// Nothing is written until every measurement has finished, and the fixture is
// written once: a build that is missing or incomplete, or a bundle that fails,
// leaves it as it was. A pinned file the build does not hold is refused, since
// an incomplete build looks the same; `--remove` says the change deletes it.
//
// `--check` prints what would move and writes nothing; it exits 1 when a pin
// is stale.
import { mkdtemp, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compatFiles } from "./build-compat";
import { optionalStyleFiles } from "./optional-style-profiles";
import { combinedStylesheetPayloads, RELEASE_BASELINE_NO_CHANGES, releaseBaseline, releaseBaselineDiff, stylesheetBaseline as FIXTURE, stylesheetPayloadDigest } from "./stylesheet-pins";

const LEGACY_CHECK = "scripts/check-bottom-app-bar-toolbar.ts";

export interface MovedPin {
  path: string;
  /** The pinned hash; none for a file the package now ships and the pins do not list. */
  was?: string;
  /** The built file's hash; none for a pinned file the build no longer produces. */
  now?: string;
}

/**
 * The pins a build moves: a hash that changed, a file that is new, a file that
 * is gone. The two combined stylesheet payloads have their own check and their
 * own pins (scripts/check-combined-stylesheet-pins.ts). Only --combined
 * updates those hashes.
 */
export const movedPins = (built: Record<string, string>, pinned: Record<string, string>): MovedPin[] => {
  const moved: MovedPin[] = [];
  for (const path of [...new Set([...Object.keys(pinned), ...Object.keys(built)])].sort()) {
    if (combinedStylesheetPayloads.some((combined) => combined === path)) continue;
    const was = pinned[path];
    const now = built[path];
    if (was === now) continue;
    moved.push({ path, was, now });
  }
  return moved;
};

/**
 * The pins with the moves applied. A pin that moves keeps its line, so the
 * edit is the lines that moved and nothing else; a new file takes the line
 * before the first path that sorts after it.
 */
export const applyMoves = (pinned: Record<string, string>, moved: MovedPin[]): Record<string, string> => {
  const entries = Object.entries(pinned);
  for (const { path, now } of moved) {
    const at = entries.findIndex(([key]) => key === path);
    if (now === undefined) {
      if (at >= 0) entries.splice(at, 1);
    } else if (at >= 0) {
      entries[at] = [path, now];
    } else {
      const after = entries.findIndex(([key]) => key > path);
      entries.splice(after < 0 ? entries.length : after, 0, [path, now]);
    }
  }
  return Object.fromEntries(entries);
};

const builtPayloads = async (dist: string): Promise<Record<string, string>> => {
  const optional = new Set<string>([...optionalStyleFiles, ...compatFiles]);
  const payloads: Record<string, string> = {};
  const walk = async (relative = ""): Promise<void> => {
    for (const entry of await readdir(join(dist, relative), { withFileTypes: true })) {
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(path);
      else if (/\.(?:js|css)$/.test(path) && !optional.has(path)) {
        payloads[path] = stylesheetPayloadDigest(await readFile(join(dist, path), "utf8"));
      }
    }
  };
  await walk();
  return payloads;
};

/** The legacy bottom app bar entry's raw bytes, bundled as scripts/check-bottom-app-bar-toolbar.ts bundles it. */
const legacyEntryBytes = async (root: string): Promise<number> => {
  const scratch = await mkdtemp(join(tmpdir(), "material-pins-"));
  try {
    await mkdir(join(scratch, "node_modules"), { recursive: true });
    await symlink(root, join(scratch, "node_modules/material"), "dir");
    await writeFile(join(scratch, "package.json"), '{"type":"module"}');
    const entry = join(scratch, "all-js.ts");
    await writeFile(entry, "export * from 'material/components/bottom-app-bar';\n");
    const result = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", minify: true });
    if (!result.success) throw new Error(String(result.logs));
    return (await result.outputs[0]!.arrayBuffer()).byteLength;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
};

export interface PinsResult {
  moved: MovedPin[];
  pinned: number;
  /** Whether the fixture was written. */
  written: boolean;
  /** The legacy bottom app bar entry's raw bytes, and its pin. */
  bytes?: number;
  pinnedBytes?: number;
  /** Why nothing was written, when something stopped the run. */
  problem?: string;
}

export interface PinsOptions {
  check?: boolean;
  /** The change deletes the pinned files the build no longer holds. */
  remove?: boolean;
  /** For tests: stands in for the bundle of the legacy entry. */
  legacyBytes?: (root: string) => Promise<number>;
}

/**
 * Measures everything, then writes: the fixture is touched once, at the end,
 * and only when the build held every pinned file (or the removals were asked
 * for) and the bundle was measured.
 */
export const updatePins = async (root: string, options: PinsOptions = {}): Promise<PinsResult> => {
  const text = await readFile(join(root, FIXTURE), "utf8");
  const fixture = JSON.parse(text) as { payloads: Record<string, string> };
  const pinned = Object.keys(fixture.payloads).length;
  const stop = (problem: string, moved: MovedPin[] = []): PinsResult => ({ moved, pinned, written: false, problem });

  let built: Record<string, string>;
  try {
    built = await builtPayloads(join(root, "dist"));
  } catch {
    return stop("there is no build to read: run `bun run build` first");
  }
  const moved = movedPins(built, fixture.payloads);
  const missing = moved.filter((pin) => pin.now === undefined);
  if (missing.length && !options.remove) {
    return stop(`the build does not hold ${missing.length} of the ${pinned} pinned files, so it is incomplete, or the change ` +
      "deletes them: rebuild, or pass --remove if they are meant to go", moved);
  }

  let bytes: number;
  try {
    bytes = await (options.legacyBytes ?? legacyEntryBytes)(root);
  } catch (error) {
    return stop(`the legacy bottom app bar entry could not be bundled from this build: ${error instanceof Error ? error.message : String(error)}`, moved);
  }
  const literal = /legacyAfter\.length === ([\d_]+)/.exec(await readFile(join(root, LEGACY_CHECK), "utf8"));
  const pinnedBytes = literal ? Number(literal[1]!.replace(/_/g, "")) : NaN;

  const write = moved.length > 0 && !options.check;
  if (write) {
    fixture.payloads = applyMoves(fixture.payloads, moved);
    await writeFile(join(root, FIXTURE), `${JSON.stringify(fixture, null, 2)}\n`);
  }
  return { moved, pinned, written: write, bytes, pinnedBytes };
};

export async function planCombinedPins(root: string) {
  const { assertDistFromTree } = await import("./dist-stamp");
  await assertDistFromTree(root);
  const { measureCombinedPins } = await import("./check-combined-stylesheet-pins");
  const { fixture, measured, pinned } = await measureCombinedPins(root);
  return { fixture, measured, pinned, diff: releaseBaselineDiff(measured, pinned) };
}

export async function writeCombinedPins(root: string, plan: Awaited<ReturnType<typeof planCombinedPins>>): Promise<boolean> {
  if (plan.diff.length === 0) return false;
  const release = plan.fixture as unknown as {
    buildInputs: Record<string, string>;
    sources: Record<string, string>;
    payloads: Record<string, string>;
    contrastSplit: { sha256: string; length: number };
    ssr: { rows: unknown[]; modes: Record<string, string> };
  };
  release.buildInputs = plan.measured.buildInputs;
  release.sources = plan.measured.sources;
  release.payloads = plan.measured.payloads;
  release.contrastSplit = plan.measured.contrastSplit;
  release.ssr = { ...release.ssr, modes: plan.measured.ssr.modes };
  await writeFile(join(root, releaseBaseline), `${JSON.stringify(release, null, 2)}\n`);
  return true;
}

export async function updateCombinedPins(root: string, check = false): Promise<boolean> {
  const plan = await planCombinedPins(root);
  if (plan.diff.length === 0) {
    console.log(RELEASE_BASELINE_NO_CHANGES);
    return false;
  }
  console.log(`Release-owned stylesheet baseline changes:\n${plan.diff.map(line => `  ${line}`).join("\n")}`);
  if (!check) await writeCombinedPins(root, plan);
  return true;
}

if (import.meta.main) {
  const check = process.argv.includes("--check");
  if (process.argv.includes("--combined")) {
    const changed = await updateCombinedPins(process.cwd(), check);
    process.exit(check && changed ? 1 : 0);
  }
  const result = await updatePins(process.cwd(), { check, remove: process.argv.includes("--remove") });
  for (const { path, was, now } of result.moved) {
    if (now === undefined) console.log(`- ${path}: not in the build (was ${was})`);
    else if (was === undefined) console.log(`+ ${path}: ${now}`);
    else console.log(`~ ${path}: ${was} -> ${now}`);
  }
  if (result.problem) {
    console.error(`pins:update: nothing written: ${result.problem}.`);
    process.exit(1);
  }
  console.log(`pins:update: ${result.moved.length} of ${result.pinned} payload pins ${check ? "would move" : "moved"}` +
    `${result.written ? `; ${FIXTURE} written` : ""}.`);
  // The byte pin is a literal in its check, beside the note of where it was
  // measured: report it, and leave the edit and its note to the author.
  const stale = result.bytes !== result.pinnedBytes;
  console.log(`pins:update: the legacy bottom app bar entry is ${result.bytes} raw bytes, pinned at ${result.pinnedBytes}` +
    (stale ? `: edit the pin and its note in ${LEGACY_CHECK}.` : "."));
  if (check && (result.moved.length || stale)) process.exit(1);
}
