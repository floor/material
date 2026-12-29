#!/usr/bin/env bun
/**
 * Fix-triage label gate for pull requests targeting `next`.
 *
 * A pull request whose title begins with a conventional `fix` prefix
 * (`fix:` or `fix(scope):`, with optional `!`) must carry exactly one of the
 * labels `backport` or `no-backport`. All other pull requests pass at once.
 */

import { isOutsidePullRequest, listOpenPulls, otherOpenPullsAtHead } from "../main-ci-proof";
import { isLibraryFile } from "../release-scope";
import { prPolicyRequest, resolvePrPolicyTargets, type PrSignalRequest, type SignalPull } from "../pr-policy-signal";

const FIX_TITLE_PATTERN = /^\s*fix(?:\([^)]+\))?!?:/i;
export const BACKPORT_LABEL = "backport";
export const NO_BACKPORT_LABEL = "no-backport";

export interface BackportLabelDecision {
  readonly ok: boolean;
  readonly state: "success" | "pending" | "failure";
  readonly isFix: boolean;
  readonly reason: string;
}

export function isFixTitle(title: string): boolean {
  return FIX_TITLE_PATTERN.test(title);
}

export function filesFeedPublishedPackage(files: readonly string[]): boolean {
  return files.some((file) => isLibraryFile(file));
}

export function evaluateBackportLabel(
  title: string,
  labels: readonly string[],
  options?: { outside?: boolean },
): BackportLabelDecision {
  if (!isFixTitle(title)) {
    return {
      ok: true,
      state: "success",
      isFix: false,
      reason: "Pull request title does not start with fix; backport triage label is not required.",
    };
  }
  const hasBackport = labels.includes(BACKPORT_LABEL);
  const hasNoBackport = labels.includes(NO_BACKPORT_LABEL);
  if (hasBackport && hasNoBackport) {
    return {
      ok: false,
      state: "failure",
      isFix: true,
      reason: `Fix PR carries both '${BACKPORT_LABEL}' and '${NO_BACKPORT_LABEL}'; keep exactly one.`,
    };
  }
  if (!hasBackport && !hasNoBackport) {
    if (options?.outside) {
      return {
        ok: true,
        state: "success",
        isFix: true,
        reason: "Maintainers choose the backport label before merging.",
      };
    }
    return {
      ok: false,
      state: "pending",
      isFix: true,
      reason: `Waiting for either '${BACKPORT_LABEL}' or '${NO_BACKPORT_LABEL}'.`,
    };
  }
  const chosen = hasBackport ? BACKPORT_LABEL : NO_BACKPORT_LABEL;
  return {
    ok: true,
    state: "success",
    isFix: true,
    reason: `Fix PR carries '${chosen}'.`,
  };
}

type BackportPull = SignalPull & {
  title: string;
  labels: { name: string }[];
  user?: { login?: string; type?: string | null } | null;
  author_association?: string;
};

export async function publishBackportLabel(
  request: PrSignalRequest,
  payload: unknown,
  repository: string,
  runUrl?: string,
): Promise<number> {
  const targets = await resolvePrPolicyTargets<BackportPull>(request, payload, repository, { base: "next" });
  if (!targets.length) {
    console.log("Backport label gate: no current pull request into next.");
    return 0;
  }
  const inventory = await listOpenPulls<BackportPull>(request);
  for (const pull of targets) {
    const current = inventory.find((entry) => entry.number === pull.number);
    if (!current || current.state !== "open" || current.head.sha !== pull.head.sha || current.base.ref !== "next") {
      console.log("Backport label gate: pull request changed after signal resolution.");
      continue;
    }
    const others = otherOpenPullsAtHead(inventory, pull.head.sha, pull.number);
    const sharedHead = [pull.number, ...others].map((number) => `#${number}`).join(", ");
    const decision = others.length
      ? { state: "failure", reason: `Commit status is shared by open PRs ${sharedHead}; use distinct PR heads.` }
      : evaluateBackportLabel(current.title, current.labels.map(({ name }) => name), {
          outside: isOutsidePullRequest(current, repository),
        });
    console.log(decision.reason);
    const description = decision.reason.length > 140 ? `${decision.reason.slice(0, 137)}...` : decision.reason;
    const response = await request(`statuses/${pull.head.sha}`, "POST", {
      state: decision.state,
      context: "backport-label",
      description,
      ...(runUrl ? { target_url: runUrl } : {}),
    });
    if (!response.ok) throw new Error(`Could not publish backport label status: HTTP ${response.status}`);
  }
  return 0;
}

if (import.meta.main) {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository, GITHUB_API_URL: base = "https://api.github.com",
    GITHUB_EVENT_PATH: eventPath, GITHUB_SERVER_URL: server, GITHUB_RUN_ID: id } = process.env;
  if (!token || !repository || !eventPath) throw new Error("Missing GitHub workflow credentials or event");
  const runUrl = server && id ? `${server}/${repository}/actions/runs/${id}` : undefined;
  process.exitCode = await publishBackportLabel(prPolicyRequest(repository, token, base), await Bun.file(eventPath).json(), repository, runUrl);
}
