#!/usr/bin/env bun
/**
 * Fix-triage label gate for pull requests targeting `next`.
 *
 * A pull request whose title begins with a conventional `fix` prefix
 * (`fix:` or `fix(scope):`, with optional `!`) must carry exactly one of the
 * labels `backport` or `no-backport`. All other pull requests pass at once.
 */

const FIX_TITLE_PATTERN = /^\s*fix(?:\([^)]+\))?!?:/i;
export const BACKPORT_LABEL = "backport";
export const NO_BACKPORT_LABEL = "no-backport";

export interface BackportLabelDecision {
  readonly ok: boolean;
  readonly isFix: boolean;
  readonly reason: string;
}

export function isFixTitle(title: string): boolean {
  return FIX_TITLE_PATTERN.test(title);
}

export function evaluateBackportLabel(
  title: string,
  labels: readonly string[],
): BackportLabelDecision {
  if (!isFixTitle(title)) {
    return {
      ok: true,
      isFix: false,
      reason: "Pull request title does not start with fix; backport triage label is not required.",
    };
  }
  const hasBackport = labels.includes(BACKPORT_LABEL);
  const hasNoBackport = labels.includes(NO_BACKPORT_LABEL);
  if (hasBackport && hasNoBackport) {
    return {
      ok: false,
      isFix: true,
      reason: `Fix PR carries both '${BACKPORT_LABEL}' and '${NO_BACKPORT_LABEL}'; keep exactly one.`,
    };
  }
  if (!hasBackport && !hasNoBackport) {
    return {
      ok: false,
      isFix: true,
      reason: `Fix PR targeting next must carry either '${BACKPORT_LABEL}' or '${NO_BACKPORT_LABEL}'.`,
    };
  }
  const chosen = hasBackport ? BACKPORT_LABEL : NO_BACKPORT_LABEL;
  return {
    ok: true,
    isFix: true,
    reason: `Fix PR carries '${chosen}'.`,
  };
}

function parseLabelsJson(raw: string | undefined): string[] {
  if (!raw) return [];
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) throw new Error("PR_LABELS_JSON must be a JSON array");
  return parsed.map((item) => {
    if (typeof item === "string") return item;
    if (item && typeof item === "object" && "name" in item && typeof (item as { name: unknown }).name === "string") {
      return (item as { name: string }).name;
    }
    throw new Error("Invalid label entry in PR_LABELS_JSON");
  });
}

function main(): void {
  const title = process.env.PR_TITLE ?? "";
  const labels = parseLabelsJson(process.env.PR_LABELS_JSON);
  const decision = evaluateBackportLabel(title, labels);
  console.log(decision.reason);
  if (!decision.ok) process.exit(1);
}

if (import.meta.main) main();
