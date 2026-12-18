// Dispatches ci.yml on a release branch only when that ref's workflow file
// carries the workflow_dispatch trigger. `gh workflow run --ref <branch>`
// reads the workflow file on the ref it is given, so a branch cut from `next`
// or an older release branch without the trigger would fail with 422 after
// the PR is opened and leave its head without ci-ok/check. When the trigger is
// missing the release PR receives a comment and the job fails loudly.

export const CI_WORKFLOW_PATH = ".github/workflows/ci.yml";

/** Whether a ci.yml text has `workflow_dispatch:` under its top-level `on:` block. */
export function hasWorkflowDispatchTrigger(yaml: string): boolean {
  let inOn = false;
  for (const raw of yaml.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "");
    if (!inOn) {
      if (/^['"]?on['"]?:\s*(.*)$/.test(line)) {
        const rest = /^['"]?on['"]?:\s*(.*)$/.exec(line)![1]!.trim();
        if (rest && /\bworkflow_dispatch\b/.test(rest)) return true;
        inOn = true;
      }
      continue;
    }
    if (/^\S/.test(line)) break; // next top-level key ends the on: block
    if (/^\s+workflow_dispatch\s*:\s*$/.test(line)) return true;
  }
  return false;
}

export interface DispatchCiDeps {
  readonly readWorkflow: (ref: string) => Promise<string>;
  readonly dispatch: (ref: string) => Promise<void>;
  readonly comment: (prNumber: number, body: string) => Promise<void>;
}

async function execGh(args: readonly string[]): Promise<string> {
  const proc = Bun.spawn(["gh", ...args], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`gh ${args.join(" ")} failed (${code}): ${stderr || stdout}`);
  return stdout;
}

export const defaultDispatchCiDeps: DispatchCiDeps = {
  readWorkflow: async (ref) =>
    execGh(["api", `repos/{owner}/{repo}/contents/${CI_WORKFLOW_PATH}?ref=${encodeURIComponent(ref)}`, "-H", "Accept: application/vnd.github.raw"]),
  dispatch: async (ref) => {
    await execGh(["workflow", "run", "ci.yml", "--ref", ref]);
  },
  comment: async (prNumber, body) => {
    await execGh(["pr", "comment", String(prNumber), "--body", body]);
  },
};

export function missingDispatchComment(ref: string, reason?: string): string {
  const why = reason ? ` (${reason})` : "";
  return [
    `CI was not dispatched on \`${ref}\`: that ref's \`${CI_WORKFLOW_PATH}\` has no \`workflow_dispatch\` trigger${why}, so \`gh workflow run ci.yml --ref ${ref}\` would fail.`,
    "Merge the `workflow_dispatch` trigger from `main`'s ci.yml into this branch (or the branch it was cut from) and re-run this job so its head gets the full CI check.",
  ].join("\n");
}

/** Checks the ref's ci.yml, comments on the release PR when the trigger is missing, then dispatches. */
export async function dispatchCiForReleaseBranch(
  ref: string,
  prNumber: number | null,
  deps: DispatchCiDeps = defaultDispatchCiDeps,
): Promise<void> {
  let yaml: string;
  try {
    yaml = await deps.readWorkflow(ref);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const message = missingDispatchComment(ref, `could not read it: ${reason}`);
    if (prNumber !== null) await deps.comment(prNumber, message);
    throw new Error(message);
  }
  if (!hasWorkflowDispatchTrigger(yaml)) {
    const message = missingDispatchComment(ref);
    if (prNumber !== null) await deps.comment(prNumber, message);
    throw new Error(message);
  }
  await deps.dispatch(ref);
}

/** The PR number in a `gh pr create` URL (`.../pull/123`), or null when unknown. */
export function prNumberFromUrl(url: string): number | null {
  const match = /\/pull\/(\d+)(?:\b|$)/.exec(url.trim());
  return match ? Number(match[1]) : null;
}
