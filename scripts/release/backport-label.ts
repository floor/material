#!/usr/bin/env bun
/**
 * Fix-triage label gate for pull requests targeting `next`.
 *
 * A pull request whose title begins with a conventional `fix` prefix
 * (`fix:` or `fix(scope):`, with optional `!`) must carry exactly one of the
 * labels `backport` or `no-backport`. All other pull requests pass at once.
 * A fix that changes no path feeding the published package succeeds at once.
 * On close, a pending backport-label status is settled and never left pending.
 */

import { isOutsidePullRequest, listOpenPulls, otherOpenPullsAtHead } from "../main-ci-proof";
import { prPolicyRequest, resolveClosedPrPolicySignal, resolvePrPolicyTargets, type PrSignalRequest, type SignalPull } from "../pr-policy-signal";
import { isLibraryFile } from "../release-scope";

const FIX_TITLE_PATTERN = /^\s*fix(?:\([^)]+\))?!?:/i;
export const BACKPORT_LABEL = "backport";
export const NO_BACKPORT_LABEL = "no-backport";
export const NO_PACKAGE_CHANGE = "No package change, no backport needed";
export const MERGED_WITHOUT_LABEL = "Merged without a label decision";
export const CLOSED_WITHOUT_MERGE = "Closed without merging";
export const UNDECIDED_BACKPORT_LABEL = "backport label is undecided";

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

export function backportLabelDecided(labels: readonly string[]): boolean {
  return labels.includes(BACKPORT_LABEL) !== labels.includes(NO_BACKPORT_LABEL);
}

export function evaluateBackportLabel(
  title: string,
  labels: readonly string[],
  options?: { outside?: boolean; files?: readonly string[] },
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
    if (options?.files && options.files.length > 0 && !filesFeedPublishedPackage(options.files)) {
      return {
        ok: true,
        state: "success",
        isFix: true,
        reason: NO_PACKAGE_CHANGE,
      };
    }
    return {
      ok: false,
      state: "pending",
      isFix: true,
      reason: `Waiting for either '${BACKPORT_LABEL}' or '${NO_BACKPORT_LABEL}'.`,
    };
  }
  if (!backportLabelDecided(labels)) {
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
  merged_at?: string | null;
};

const readPullFiles = async (request: PrSignalRequest, number: number): Promise<string[] | undefined> => {
  const files: string[] = [];
  for (let page = 1; page <= 30; page++) {
    const response = await request(`pulls/${number}/files?per_page=100&page=${page}`);
    if (!response.ok) return undefined;
    const data = await response.json();
    if (!Array.isArray(data)) return undefined;
    for (const file of data as { filename?: unknown; previous_filename?: unknown }[]) {
      if (typeof file.filename === "string") files.push(file.filename);
      if (typeof file.previous_filename === "string" && file.previous_filename) files.push(file.previous_filename);
    }
    if (data.length < 100) return files;
  }
  return undefined;
};

const readBackportLabelState = async (request: PrSignalRequest, sha: string): Promise<string | undefined> => {
  const combined = await request(`commits/${sha}/status`);
  if (combined.ok) {
    const data = await combined.json() as { statuses?: { context?: string; state?: string }[] };
    const match = (data.statuses ?? []).find((entry) => entry.context === "backport-label");
    if (match?.state) return match.state;
  }
  const listed = await request(`commits/${sha}/statuses?per_page=100`);
  if (!listed.ok) return undefined;
  const data = await listed.json();
  if (!Array.isArray(data)) return undefined;
  const match = (data as { context?: string; state?: string }[]).find((entry) => entry.context === "backport-label");
  return match?.state;
};

const settleClosedBackportLabel = async (
  request: PrSignalRequest,
  payload: unknown,
  repository: string,
  runUrl?: string,
): Promise<void> => {
  const pull = await resolveClosedPrPolicySignal<BackportPull>(request, payload, repository, { base: "next" });
  if (!pull) return;
  const sha = pull.head?.sha;
  if (!sha || !/^[0-9a-f]{40}$/.test(sha)) return;
  const state = await readBackportLabelState(request, sha);
  if (state !== "pending") return;
  const posted = await request(`statuses/${sha}`, "POST", {
    state: "success",
    context: "backport-label",
    description: pull.merged_at ? MERGED_WITHOUT_LABEL : CLOSED_WITHOUT_MERGE,
    ...(runUrl ? { target_url: runUrl } : {}),
  });
  if (!posted.ok) throw new Error(`Could not settle backport label status: HTTP ${posted.status}`);
};

export async function publishBackportLabel(
  request: PrSignalRequest,
  payload: unknown,
  repository: string,
  runUrl?: string,
): Promise<number> {
  await settleClosedBackportLabel(request, payload, repository, runUrl);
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
    const files = others.length ? undefined : await readPullFiles(request, pull.number);
    const decision = others.length
      ? { state: "failure", reason: `Commit status is shared by open PRs ${sharedHead}; use distinct PR heads.` }
      : evaluateBackportLabel(current.title, current.labels.map(({ name }) => name), {
          outside: isOutsidePullRequest(current, repository),
          files,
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
