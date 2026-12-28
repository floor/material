// Offline, versioned Material lane approval command.
// Reads ONE material-lane-request-v1 JSON object from stdin and emits ONE
// material-lane-result-v1 JSON object to stdout. A pass result satisfies only
// the approval requirement; gate logs, CI and base ancestry remain independent
// checks, and approval is never automatic merge.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  decideLaneRequest,
  type LaneApprovalRules,
  type MaterialLaneResult,
} from "./approval-rules";

export const PINNED_RULES_PATH = resolve(import.meta.dir, "../.github/merge-evidence-rules.json");
const MAX_STDIN_BYTES = 16 * 1024 * 1024;
const LOWER_SHA_RE = /^[0-9a-f]{40}$/;

export interface LoadedLaneRules extends LaneApprovalRules {
  repository: string;
  source: { readonly commit: string };
  gateLog: { readonly marker: string };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseLaneRulesJson(text: string): LoadedLaneRules {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`invalid rules JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isPlainObject(parsed)) throw new Error("rules JSON must be an object");
  if (parsed.repository !== "floor/material") throw new Error("rules repository must be floor/material");
  if (
    !isPlainObject(parsed.source) ||
    typeof parsed.source.commit !== "string" ||
    !LOWER_SHA_RE.test(parsed.source.commit)
  ) {
    throw new Error("rules must define a 40-hex lowercase source.commit");
  }
  if (!isPlainObject(parsed.lanes)) throw new Error("rules must define lanes");
  const fast = parsed.lanes.fast;
  const core = parsed.lanes.core;
  if (
    !isPlainObject(fast) || fast.reviewers !== 1 ||
    !isPlainObject(core) || core.reviewers !== 2
  ) {
    throw new Error("rules must define fast (1 reviewer) and core (2 reviewers) lanes");
  }
  if (!isPlainObject(parsed.labs) || Object.keys(parsed.labs).length === 0) {
    throw new Error("rules must define at least one lab");
  }
  const labs: Record<string, { models: string[] }> = {};
  for (const [lab, entry] of Object.entries(parsed.labs)) {
    if (
      !isPlainObject(entry) ||
      !Array.isArray(entry.models) ||
      entry.models.length === 0 ||
      !entry.models.every(model => typeof model === "string" && model.length > 0)
    ) {
      throw new Error(`rules lab ${JSON.stringify(lab)} must define a non-empty models list`);
    }
    labs[lab] = { models: [...entry.models] };
  }
  if (
    !isPlainObject(parsed.gateLog) ||
    typeof parsed.gateLog.marker !== "string" ||
    parsed.gateLog.marker.length === 0
  ) {
    throw new Error("rules must define a non-empty gateLog.marker");
  }
  return {
    repository: parsed.repository,
    source: { commit: parsed.source.commit },
    lanes: { fast: { reviewers: 1 }, core: { reviewers: 2 } },
    labs,
    gateLog: { marker: parsed.gateLog.marker },
  };
}

export function loadLaneRules(rulesPath = PINNED_RULES_PATH): LoadedLaneRules {
  return parseLaneRulesJson(readFileSync(rulesPath, "utf8"));
}

export function rejectCliArgs(argv: readonly string[]): void {
  if (argv.length > 0) {
    throw new Error(`unexpected argument: ${argv[0]} (rules path is fixed)`);
  }
}

export function evaluateLaneStdin(stdinText: string, rules: LaneApprovalRules): MaterialLaneResult {
  if (Buffer.byteLength(stdinText, "utf8") > MAX_STDIN_BYTES) {
    throw new Error(`stdin exceeds ${MAX_STDIN_BYTES} bytes`);
  }
  if (!stdinText.trim()) {
    throw new Error("stdin is empty; expected one material-lane-request-v1 JSON object");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdinText);
  } catch (error) {
    throw new Error(`invalid JSON on stdin: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isPlainObject(parsed)) {
    throw new Error("stdin must contain one JSON object");
  }
  return decideLaneRequest(parsed, rules);
}

async function readAllStdin(limitBytes = MAX_STDIN_BYTES): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of process.stdin as AsyncIterable<string | Uint8Array>) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk);
    total += buf.length;
    if (total > limitBytes) {
      throw new Error(`stdin exceeds ${limitBytes} bytes`);
    }
    chunks.push(buf);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
}

async function main(): Promise<void> {
  rejectCliArgs(process.argv.slice(2));
  const rules = loadLaneRules();
  const stdinText = await readAllStdin();
  const result = evaluateLaneStdin(stdinText, rules);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`lane-decision: ${message}\n`);
    process.exit(1);
  });
}
