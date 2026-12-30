#!/usr/bin/env bun
// scripts/pins-update.ts
//
// Release preparation uses --combined to refresh the four aggregate pins:
//
//   bun run build && bun run pins:update --combined
//
// Per-file payload hashes are compared with the base build in the package
// job (scripts/check-styles-package.ts). They are not stored in the fixture
// and this command does not write them.
//
// The ordinary run still measures the legacy bottom app bar entry and
// reports its byte pin. Nothing is written by the ordinary run.
//
// `--check` prints the same report and writes nothing.
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { hashDistPayloads, stylesheetBaseline as FIXTURE } from "./stylesheet-pins";

const LEGACY_CHECK = "scripts/check-bottom-app-bar-toolbar.ts";

export interface MovedPin {
  path: string;
  /** The pinned hash; none for a file the package now ships and the pins do not list. */
  was?: string;
  /** The built file's hash; none for a pinned file the build no longer produces. */
  now?: string;
}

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
 * Measures the build and the legacy entry. Per-file payload hashes are not
 * written: the package job compares them with the base build.
 */
export const updatePins = async (root: string, options: PinsOptions = {}): Promise<PinsResult> => {
  void options.check;
  void options.remove;
  const text = await readFile(join(root, FIXTURE), "utf8");
  const fixture = JSON.parse(text) as { payloads: Record<string, string> };
  const pinned = Object.keys(fixture.payloads).length;
  const stop = (problem: string, moved: MovedPin[] = []): PinsResult => ({ moved, pinned, written: false, problem });

  const built = await hashDistPayloads(join(root, "dist"));
  if (built === null) {
    return stop("there is no build to read: run `bun run build` first");
  }
  if (Object.keys(built).length === 0) {
    return stop("the build is incomplete");
  }

  let bytes: number;
  try {
    bytes = await (options.legacyBytes ?? legacyEntryBytes)(root);
  } catch (error) {
    return stop(`the legacy bottom app bar entry could not be bundled from this build: ${error instanceof Error ? error.message : String(error)}`);
  }
  const literal = /legacyAfter\.length === ([\d_]+)/.exec(await readFile(join(root, LEGACY_CHECK), "utf8"));
  const pinnedBytes = literal ? Number(literal[1]!.replace(/_/g, "")) : NaN;

  return { moved: [], pinned, written: false, bytes, pinnedBytes };
};

export async function updateCombinedPins(root: string, check = false): Promise<boolean> {
  const { assertDistFromTree } = await import("./dist-stamp");
  await assertDistFromTree(root);
  const { measureCombinedPins } = await import("./check-combined-stylesheet-pins");
  const { fixture, measured, pinned } = await measureCombinedPins(root);
  const changed = !isDeepStrictEqual(measured, pinned);
  if (changed) {
    console.log(`Combined stylesheet measurements\n${JSON.stringify(measured, null, 2)}`);
    if (!check) {
      Object.assign(fixture.sources, measured.sources);
      Object.assign(fixture.payloads, measured.payloads);
      fixture.contrastSplit = measured.contrastSplit;
      await writeFile(join(root, FIXTURE), `${JSON.stringify(fixture, null, 2)}\n`);
    }
  }
  return changed;
}

if (import.meta.main) {
  const check = process.argv.includes("--check");
  if (process.argv.includes("--combined")) {
    const changed = await updateCombinedPins(process.cwd(), check);
    if (!changed) console.log("All four combined stylesheet pins match.");
    process.exit(check && changed ? 1 : 0);
  }
  const result = await updatePins(process.cwd(), { check, remove: process.argv.includes("--remove") });
  if (result.problem) {
    console.error(`pins:update: nothing written: ${result.problem}.`);
    process.exit(1);
  }
  console.log("pins:update: per-file payload hashes are compared with the base build; the fixture was not written.");
  // The byte pin is a literal in its check, beside the note of where it was
  // measured: report it, and leave the edit and its note to the author.
  const stale = result.bytes !== result.pinnedBytes;
  console.log(`pins:update: the legacy bottom app bar entry is ${result.bytes} raw bytes, pinned at ${result.pinnedBytes}` +
    (stale ? `: edit the pin and its note in ${LEGACY_CHECK}.` : "."));
  if (check && stale) process.exit(1);
}
