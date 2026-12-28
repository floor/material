import { createHash } from "node:crypto";
import rulesJson from "../.github/merge-evidence-rules.json";
import { renderGateLog, type GateKind, type RenderGateLogOptions } from "./gate-log";
import { resolveThemeCorePathsSync } from "./merge-evidence";

type Engine = "chromium" | "firefox" | "webkit";

export interface CiCheck {
  id: string;
  command: string;
  gate: GateKind;
  engine: Engine | null;
  /** A trusted planner may explicitly allow this job to cover the check. */
  fullCiJob?: string;
}

export interface CiPlan {
  repositoryId: number;
  pullRequest: number;
  targetRef: string;
  base: string;
  head: string;
  checkout: string;
  tree: string;
  workflowRevision: string;
  policyRevision: string;
  checks: readonly CiCheck[];
}

export interface CiExecution {
  runId: string;
  attempt: number;
  head: string;
  checkout: string;
  tree: string;
}

export interface CiResult extends CiExecution {
  id: string;
  source: "command" | "full-ci";
  /** A command result targets a planned check ID. Full CI targets a planned job name. */
  target: string;
  outcome: "success" | "failure" | "cancelled" | "skipped" | "timed_out";
  exitCode: number | null;
  durationMs: number;
  artifactDigest: string;
  runner: string;
}

interface Coverage {
  checkId: string;
  resultId: string;
}

/**
 * The caller supplies results from trusted runner supervision. This module
 * checks their consistency and coverage. Producer and artifact authentication
 * belongs to the protected reader before it calls this module.
 */
export interface CiEvidence {
  planDigest: string;
  execution: CiExecution;
  results: readonly CiResult[];
  coverage: readonly Coverage[];
}

interface CiReceipt extends CiEvidence {
  schema: 1;
  plan: CiPlan;
}

const receiptBrand: unique symbol = Symbol("validated CI receipt");
type ValidatedReceipt = CiReceipt & { readonly [receiptBrand]: true };
type Verification = { ok: true; receipt: ValidatedReceipt } | { ok: false; gaps: string[] };

const sha = (value: string): boolean => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const hexDigest = (value: string): boolean => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const line = (value: string): boolean => typeof value === "string" && !!value.trim() && !/[\r\n\u2028\u2029|]/.test(value) && !value.includes("\0");
const positive = (value: number): boolean => Number.isSafeInteger(value) && value > 0;
const engines = new Set(["chromium", "firefox", "webkit"]);
const gates = new Set<GateKind>(["static", "tests", "build", "package", "browser", "extra"]);
const outcomes = new Set(["success", "failure", "cancelled", "skipped", "timed_out"]);

export function digestCiPlan(plan: CiPlan): string {
  const identity = [
    1, plan.repositoryId, plan.pullRequest, plan.targetRef, plan.base, plan.head,
    plan.checkout, plan.tree, plan.workflowRevision, plan.policyRevision,
    plan.checks.map(({ id, command, gate, engine, fullCiJob }) => [id, command, gate, engine, fullCiJob ?? null]),
  ];
  return createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}

function sameExecution(result: CiExecution, execution: CiExecution): boolean {
  return result.runId === execution.runId && result.attempt === execution.attempt &&
    result.head === execution.head && result.checkout === execution.checkout && result.tree === execution.tree;
}

function validPlan(plan: CiPlan): boolean {
  return positive(plan.repositoryId) && positive(plan.pullRequest) &&
    line(plan.targetRef) && /^refs\/heads\/\S+$/.test(plan.targetRef) && line(plan.policyRevision) &&
    [plan.base, plan.head, plan.checkout, plan.tree, plan.workflowRevision].every(sha) &&
    Array.isArray(plan.checks) && plan.checks.length > 0 && plan.checks.every((check: CiCheck) =>
      check && line(check.id) && line(check.command) && !check.command.includes("`") && gates.has(check.gate) &&
      (check.engine === null || (check.gate === "browser" && engines.has(check.engine))) &&
      (check.fullCiJob === undefined || line(check.fullCiJob)),
    );
}

export function createCiReceipt(plan: CiPlan, evidence: CiEvidence): Verification {
  if (!plan || !validPlan(plan)) return { ok: false, gaps: ["invalid or empty CI plan"] };
  if (!evidence || evidence.planDigest !== digestCiPlan(plan)) return { ok: false, gaps: ["CI plan digest mismatch"] };
  const { execution } = evidence;
  if (!execution || typeof execution.runId !== "string" || !/^[1-9]\d*$/.test(execution.runId) ||
      !positive(execution.attempt) || execution.head !== plan.head ||
      execution.checkout !== plan.checkout || execution.tree !== plan.tree) {
    return { ok: false, gaps: ["CI execution does not match the planned head, checkout and tree"] };
  }
  if (!Array.isArray(evidence.results) || !Array.isArray(evidence.coverage)) {
    return { ok: false, gaps: ["CI results and coverage must be arrays"] };
  }

  const checks = new Map(plan.checks.map(check => [check.id, check]));
  if (checks.size !== plan.checks.length) return { ok: false, gaps: ["duplicate planned check ID"] };
  const fullCiJobs = new Set(plan.checks.flatMap(check => check.fullCiJob === undefined ? [] : [check.fullCiJob]));
  const results = new Map<string, CiResult>();
  const targets = new Set<string>();
  const gaps: string[] = [];
  for (const result of evidence.results) {
    if (!result || !line(result.id) || !line(result.target) || !line(result.runner) ||
        !hexDigest(result.artifactDigest) || !Number.isSafeInteger(result.durationMs) || result.durationMs < 0 ||
        !outcomes.has(result.outcome) || (result.exitCode !== null && !Number.isSafeInteger(result.exitCode)) ||
        (result.outcome === "success" && result.exitCode !== 0)) {
      gaps.push("invalid CI result");
      continue;
    }
    const planned = result.source === "command" ? checks.has(result.target)
      : result.source === "full-ci" && /^\d{8,}$/.test(execution.runId) && fullCiJobs.has(result.target);
    if (!planned || !sameExecution(result, execution)) {
      gaps.push(`unexpected run, attempt, checkout or target for result ${result.id}`);
      continue;
    }
    const targetKey = JSON.stringify([result.source, result.target]);
    if (results.has(result.id) || targets.has(targetKey)) {
      gaps.push(`duplicate CI result for ${result.target}`);
      continue;
    }
    targets.add(targetKey);
    results.set(result.id, result);
    if (result.outcome !== "success") gaps.push(`CI result ${result.id} (${result.target}) is ${result.outcome}`);
  }

  const covered = new Set<string>();
  for (const binding of evidence.coverage) {
    const check = binding && checks.get(binding.checkId);
    if (!check || covered.has(check.id)) {
      gaps.push("unknown or duplicate CI coverage binding");
      continue;
    }
    covered.add(check.id);
    const result = results.get(binding.resultId);
    if (!result || result.target !== (result.source === "command" ? check.id : check.fullCiJob)) {
      gaps.push(`invalid result binding for ${check.id}`);
    }
  }
  for (const check of plan.checks) {
    if (!covered.has(check.id)) gaps.push(`missing coverage for ${check.id}`);
  }
  if (gaps.length > 0) return { ok: false, gaps };

  // Snapshot inputs so a caller cannot mutate the verified data through its
  // original plan or evidence objects before rendering the shadow view.
  const receipt: ValidatedReceipt = Object.freeze({
    schema: 1,
    plan: Object.freeze({ ...plan, checks: freezeRows(plan.checks) }),
    planDigest: evidence.planDigest,
    execution: Object.freeze({ ...execution }),
    results: freezeRows(evidence.results),
    coverage: freezeRows(evidence.coverage),
    [receiptBrand]: true as const,
  });
  return { ok: true, receipt };
}

const freezeRows = <T>(rows: readonly T[]): readonly T[] =>
  Object.freeze(rows.map(row => Object.freeze({ ...row })));

type Display = Pick<RenderGateLogOptions, "size" | "lane" | "signature">;

function readDisplay(value: unknown): Display {
  if (value === null || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => key !== "lane" && key !== "size" && key !== "signature")) {
    throw new Error("Display metadata accepts only lane, size and signature");
  }
  const { lane, size, signature } = value as Partial<Display>;
  if ((lane !== "fast" && lane !== "core") ||
      typeof size !== "string" || !line(size) ||
      typeof signature !== "string" || !line(signature)) {
    throw new Error("Display metadata requires a valid lane and single-line size and signature");
  }
  return { lane, size, signature };
}

const changedFilesBetween = (base: string, head: string): string[] => {
  const res = Bun.spawnSync(["git", "diff", "--name-only", "--no-renames", `${base}...${head}`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (res.exitCode !== 0) {
    throw new Error(
      `ci-receipts: could not read changed files between ${base.slice(0, 12)} and ${head.slice(0, 12)}: ${res.stderr.toString().trim()}`,
    );
  }
  return res.stdout.toString().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
};

/** Render a compatibility view of the typed receipt. No comments or statuses are written. */
export function renderCiReceiptV1(receipt: ValidatedReceipt, display: unknown): string {
  if (receipt[receiptBrand] !== true) throw new Error("v1 needs a validated CI receipt");
  const { lane, size, signature } = readDisplay(display);
  const results = new Map(receipt.results.map(result => [result.id, result]));
  const bindings = new Map(receipt.coverage.map(binding => [binding.checkId, binding.resultId]));
  const fullCi = receipt.coverage.some(binding => results.get(binding.resultId)?.source === "full-ci")
    ? receipt.execution.runId : undefined;
  // Group timings belong to the result once. Per-command v1 rows sourced from
  // a group therefore show zero instead of counting one job duration repeatedly.
  const branch = receipt.plan.targetRef.startsWith("refs/heads/")
    ? receipt.plan.targetRef.slice("refs/heads/".length)
    : receipt.plan.targetRef;
  const readBaseFile = (file: string): string | null => {
    const res = Bun.spawnSync(["git", "show", `${receipt.plan.base}:${file}`], {
      stdout: "pipe",
      stderr: "pipe",
    });
    return res.exitCode === 0 ? res.stdout.toString() : null;
  };
  return renderGateLog({
    lane,
    rules: rulesJson as RenderGateLogOptions["rules"],
    changedFiles: changedFilesBetween(receipt.plan.base, receipt.plan.head),
    extraCorePaths: resolveThemeCorePathsSync(readBaseFile),
    branch,
    size,
    signature,
    base: receipt.plan.base,
    head: receipt.plan.head,
    fullCi,
    jobs: receipt.plan.checks.map(check => ({ check: check.id, command: check.command, engine: check.engine })),
    records: receipt.plan.checks.map(check => {
      const result = results.get(bindings.get(check.id)!)!;
      return {
        command: check.command,
        gate: check.gate,
        exitCode: 0,
        seconds: result.source === "command" ? Math.round(result.durationMs / 1000) : 0,
        declaredEngines: check.engine === null ? [] : [check.engine],
      };
    }),
  });
}

if (import.meta.main) {
  try {
    const [planFile, evidenceFile, displayFile, ...extra] = process.argv.slice(2);
    if (!planFile || !evidenceFile || extra.length) {
      throw new Error("Usage: bun scripts/ci-receipts.ts <plan.json> <evidence.json> [display.json]");
    }
    const verified = createCiReceipt(await Bun.file(planFile).json(), await Bun.file(evidenceFile).json());
    if (verified.ok === false) {
      console.error(verified.gaps.join("\n"));
      process.exitCode = 1;
    } else if (displayFile) {
      process.stdout.write(renderCiReceiptV1(verified.receipt, await Bun.file(displayFile).json()));
    } else {
      console.log(JSON.stringify(verified.receipt, null, 2));
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
