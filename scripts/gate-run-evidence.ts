import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { GuardPlan, RunRecord } from "./gate-log";

export const RUN_SCOPES = ["all", "non-browser", "static", "tests", "package", "browser"] as const;
export type RunScope = (typeof RUN_SCOPES)[number];
export type RunMode = "commands" | "planner";
export type LanePacking = "seconds";
export type RunItem = readonly [command: string, unit?: string | null];

export interface RunStart {
  type: "start";
  head: string;
  base: string;
  digest: string;
  mode: RunMode;
  scope: RunScope;
  part: number;
  parts: number;
  packing?: LanePacking;
  items: RunItem[];
}

export function planDigest(plan: GuardPlan): string {
  return createHash("sha256").update(JSON.stringify(plan)).digest("hex");
}

export function runItem(record: RunRecord): RunItem {
  return record.planner ? [record.command, record.planner.unit] : [record.command];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const SPLIT_HINT = "split with --chunk i/n from the same plan; a hand split cannot be rendered";

function readEvidence(path: string, plan: GuardPlan, digest: string, parseRecords: (text: string) => RunRecord[]) {
  const lines = readFileSync(path, "utf8").trimEnd().split(/\r?\n/);
  let first: unknown;
  try {
    first = lines[0] ? JSON.parse(lines[0]) : null;
  } catch (error) {
    throw new Error(`invalid run start. ${SPLIT_HINT}`, { cause: error });
  }
  if (!isObject(first) || first.type !== "start") throw new Error(`missing run start. ${SPLIT_HINT}`);
  if (first.head !== plan.head) throw new Error(`run head does not match the plan. ${SPLIT_HINT}`);
  if (first.base !== plan.base) throw new Error(`run base does not match the plan. ${SPLIT_HINT}`);
  if (first.digest !== digest) throw new Error(`run plan digest does not match. ${SPLIT_HINT}`);
  if (first.mode !== "planner" && first.mode !== "commands") throw new Error("invalid run mode");
  if (!RUN_SCOPES.some((scope) => scope === first.scope)) throw new Error("invalid run scope");
  if (typeof first.part !== "number" || typeof first.parts !== "number"
    || !Number.isSafeInteger(first.part) || !Number.isSafeInteger(first.parts)
    || first.part < 1 || first.part > first.parts) throw new Error(`invalid run part. ${SPLIT_HINT}`);
  if (first.packing !== undefined && first.packing !== "seconds") throw new Error(`invalid lane packing. ${SPLIT_HINT}`);
  if (!Array.isArray(first.items)) throw new Error(`missing run inventory. ${SPLIT_HINT}`);
  const end: unknown = JSON.parse(lines.at(-1)!);
  if (!isObject(end) || end.type !== "end") throw new Error("missing run end");
  const records = parseRecords(lines.slice(1, -1).join("\n"));
  if (end.count !== records.length) throw new Error("run end count does not match the records");
  return { header: first as unknown as RunStart, records };
}

/** Validate every lane, including empty lanes, against the independently rebuilt inventory. */
export function readRunEvidence(
  paths: readonly string[],
  plan: GuardPlan,
  expectedItems: (header: RunStart) => RunItem[],
  parseRecords: (text: string) => RunRecord[],
): RunRecord[] {
  const digest = planDigest(plan);
  const scopes = new Map<RunScope, { mode: RunMode; parts: number; packing?: LanePacking; seen: Set<number>; path: string }>();
  const results: RunRecord[] = [];
  const seenItems = new Set<string>();

  for (const path of paths) {
    try {
      const { header, records } = readEvidence(path, plan, digest, parseRecords);
      let scope = scopes.get(header.scope);
      if (!scope) {
        scope = { mode: header.mode, parts: header.parts, packing: header.packing, seen: new Set(), path };
        scopes.set(header.scope, scope);
      }
      if (scope.mode !== header.mode || scope.parts !== header.parts || scope.packing !== header.packing) {
        throw new Error(`mode, lane count or packing differs within the run scope. ${SPLIT_HINT}`);
      }
      if (scope.seen.has(header.part)) throw new Error(`duplicate run part ${header.part}/${header.parts}`);

      const expected = expectedItems(header);
      if (JSON.stringify(header.items) !== JSON.stringify(expected)) throw new Error(`run inventory does not match the planned lane. ${SPLIT_HINT}`);
      if (records.length !== expected.length) throw new Error("run records do not cover the planned lane");
      for (const [index, record] of records.entries()) {
        const key = JSON.stringify(runItem(record));
        if (key !== JSON.stringify(expected[index])) throw new Error(`unexpected run record for ${record.command}`);
        if (record.planner && record.planner.head !== plan.head) throw new Error(`unit head does not match for ${record.command}`);
        if (seenItems.has(key)) throw new Error(`duplicate run record for ${record.command}`);
        seenItems.add(key);
        results.push(record);
      }
      scope.seen.add(header.part);
    } catch (error) {
      throw new Error(`${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  for (const [name, scope] of scopes) {
    if (scope.seen.size === scope.parts) continue;
    let missing = 1;
    while (scope.seen.has(missing)) missing++;
    throw new Error(`${scope.path}: missing run part ${missing}/${scope.parts} for ${name}`);
  }
  return results;
}

/**
 * Verify that `receiptPath` is a complete, green static+build receipt for the
 * exact `plan` head, base, and digest whose `header.items` and `records` match
 * `expectedItems(header)` 1:1 with zero duplicates, unknowns, or failures.
 */
export function verifyStaticBuildReceipt(
  receiptPath: string,
  plan: GuardPlan,
  requiredCommands: readonly string[],
  parseRecords: (text: string) => RunRecord[],
  expectedItems?: (header: RunStart) => RunItem[],
): void {
  const digest = planDigest(plan);
  const { header, records } = readEvidence(receiptPath, plan, digest, parseRecords);
  if (header.scope !== "static" && header.scope !== "non-browser" && header.scope !== "all") {
    throw new Error(`${receiptPath}: static receipt must have scope static, non-browser, or all (got ${header.scope})`);
  }
  if (header.part !== 1 || header.parts !== 1) {
    throw new Error(`${receiptPath}: static receipt must be a complete single-part run (got ${header.part}/${header.parts})`);
  }
  const expected: RunItem[] = expectedItems
    ? expectedItems(header)
    : requiredCommands.map((command): RunItem => [command]);
  if (JSON.stringify(header.items) !== JSON.stringify(expected)) {
    throw new Error(`${receiptPath}: static receipt inventory does not match the planned ${header.scope} lane`);
  }
  if (records.length !== expected.length) {
    throw new Error(`${receiptPath}: static receipt record count (${records.length}) does not match planned items (${expected.length})`);
  }
  const seenCommands = new Set<string>();
  for (const [index, record] of records.entries()) {
    const key = JSON.stringify(runItem(record));
    if (key !== JSON.stringify(expected[index])) {
      throw new Error(`${receiptPath}: unexpected static receipt record for "${record.command}" at index ${index}`);
    }
    if (seenCommands.has(record.command)) {
      throw new Error(`${receiptPath}: duplicate static receipt record for "${record.command}"`);
    }
    if (record.exitCode !== 0) {
      throw new Error(`${receiptPath}: static receipt has failing check "${record.command}" (exit ${record.exitCode})`);
    }
    seenCommands.add(record.command);
  }
  for (const command of requiredCommands) {
    if (!seenCommands.has(command)) {
      throw new Error(`${receiptPath}: static receipt is missing required static/build check "${command}"`);
    }
  }
}
