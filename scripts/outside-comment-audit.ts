// scripts/outside-comment-audit.ts
//
// Read-only audit: find every comment by our accounts on outside pull
// requests that lacks a valid leading outside-comment marker, and fail the
// workflow step with annotations. It only reads comments and never edits,
// deletes, minimizes, or posts anything.
import {
  OUR_COMMENT_LOGINS,
  inspectCommentMarker,
  type OutsideCommentRecord,
} from "./outside-comment";

export type AuditTargetKind = "pull" | "issue";

export interface AuditFinding {
  pr: number;
  commentId: number | string | undefined;
  author: string;
  kind: "missing" | "forged" | "malformed" | "non-leading";
  targetKind: AuditTargetKind;
}

export interface AuditPull {
  number: number;
  author?: string | null;
  authorAssociation?: string | null;
  author_association?: string | null;
  user?: { login?: string | null } | null;
}

export interface AuditIssue {
  number: number;
  author?: string | null;
  authorAssociation?: string | null;
  author_association?: string | null;
  user?: { login?: string | null } | null;
}

export interface AuditReader {
  listPulls: () => Promise<AuditPull[]>;
  listIssues?: () => Promise<AuditIssue[]>;
  listComments: (target: number) => Promise<OutsideCommentRecord[]>;
}

export interface AuditReport {
  scannedPulls: number;
  scannedIssues: number;
  scannedComments: number;
  findings: AuditFinding[];
}

const OUR_LOGINS = new Set(OUR_COMMENT_LOGINS.map(login => login.toLowerCase()));
const TEAM_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

const commentAuthor = (comment: OutsideCommentRecord): string | null => {
  if (typeof comment.author === "string") return comment.author;
  if (typeof comment.user?.login === "string") return comment.user.login;
  return null;
};

export function auditOutsideComments(
  targetNumber: number,
  comments: readonly OutsideCommentRecord[],
  targetKind: AuditTargetKind = "pull",
): AuditFinding[] {
  const findings: AuditFinding[] = [];
  for (const comment of comments) {
    const author = commentAuthor(comment);
    if (!author || !OUR_LOGINS.has(author.toLowerCase())) continue;
    const body = typeof comment.body === "string" ? comment.body : "";
    const inspection = inspectCommentMarker(body);
    if (inspection.status === "valid") continue;
    const kind = inspection.status === "missing" || inspection.status === "forged"
      || inspection.status === "malformed" || inspection.status === "non-leading"
      ? inspection.status
      : "missing";
    findings.push({ pr: targetNumber, commentId: comment.id, author, kind, targetKind });
  }
  return findings;
}

const isOutsidePull = (pull: AuditPull): boolean => {
  if (!pull || !Number.isSafeInteger(pull.number) || pull.number <= 0) return false;
  const login = typeof pull.author === "string" ? pull.author : pull.user?.login;
  if (typeof login === "string" && OUR_LOGINS.has(login.toLowerCase())) return false;
  const association = pull.authorAssociation ?? pull.author_association;
  if (typeof association === "string" && TEAM_ASSOCIATIONS.has(association.toUpperCase())) return false;
  return true;
};

export async function auditRepository(reader: AuditReader): Promise<AuditReport> {
  const pulls = await reader.listPulls();
  if (!Array.isArray(pulls)) throw new Error("pull list could not be read");
  const outsidePulls = pulls.filter(isOutsidePull);
  const issues = typeof reader.listIssues === "function" ? await reader.listIssues() : [];
  if (!Array.isArray(issues)) throw new Error("issue list could not be read");
  const outsideIssues = issues.filter(isOutsidePull);
  const findings: AuditFinding[] = [];
  let scannedComments = 0;
  for (const pull of outsidePulls) {
    const comments = await reader.listComments(pull.number);
    if (!Array.isArray(comments)) throw new Error(`comments for PR #${pull.number} could not be read`);
    scannedComments += comments.length;
    findings.push(...auditOutsideComments(pull.number, comments, "pull"));
  }
  for (const issue of outsideIssues) {
    const comments = await reader.listComments(issue.number);
    if (!Array.isArray(comments)) throw new Error(`comments for issue #${issue.number} could not be read`);
    scannedComments += comments.length;
    findings.push(...auditOutsideComments(issue.number, comments, "issue"));
  }
  return {
    scannedPulls: outsidePulls.length,
    scannedIssues: outsideIssues.length,
    scannedComments,
    findings,
  };
}

const apiBase = (env: NodeJS.ProcessEnv): string => (env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
const repository = (env: NodeJS.ProcessEnv): string => env.GITHUB_REPOSITORY || "floor/material";

/** GET-only reader for the audit workflow and CLI. */
export function createReadOnlyGitHubAuditReader(env: NodeJS.ProcessEnv = process.env): AuditReader {
  const repo = repository(env);
  const base = apiBase(env);
  const token = env.GITHUB_TOKEN ?? "";
  const get = async (path: string): Promise<unknown> => {
    const response = await fetch(`${base}/repos/${repo}/${path}`, {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (!response.ok) throw new Error(`GET ${path.split("?")[0]} returned ${response.status}`);
    return response.json();
  };
  return {
    async listPulls(): Promise<AuditPull[]> {
      const pulls: AuditPull[] = [];
      for (let page = 1; page <= 10; page++) {
        const batch = await get(`pulls?state=all&sort=updated&direction=desc&per_page=100&page=${page}`);
        if (!Array.isArray(batch)) throw new Error("pull list did not return an array");
        for (const entry of batch as {
          number?: number;
          user?: { login?: string | null } | null;
          author_association?: string | null;
        }[]) {
          if (typeof entry.number !== "number") continue;
          pulls.push({
            number: entry.number,
            author: typeof entry.user?.login === "string" ? entry.user.login : null,
            authorAssociation: typeof entry.author_association === "string" ? entry.author_association : null,
          });
        }
        if (batch.length < 100) break;
      }
      return pulls;
    },
    async listIssues(): Promise<AuditIssue[]> {
      const issues: AuditIssue[] = [];
      for (let page = 1; page <= 10; page++) {
        const batch = await get(`issues?state=all&sort=updated&direction=desc&per_page=100&page=${page}`);
        if (!Array.isArray(batch)) throw new Error("issue list did not return an array");
        for (const entry of batch as {
          number?: number;
          user?: { login?: string | null } | null;
          author_association?: string | null;
          pull_request?: unknown;
        }[]) {
          if (typeof entry.number !== "number") continue;
          if (entry.pull_request !== undefined && entry.pull_request !== null) continue;
          issues.push({
            number: entry.number,
            author: typeof entry.user?.login === "string" ? entry.user.login : null,
            authorAssociation: typeof entry.author_association === "string" ? entry.author_association : null,
          });
        }
        if (batch.length < 100) break;
      }
      return issues;
    },
    async listComments(pr: number): Promise<OutsideCommentRecord[]> {
      const comments: OutsideCommentRecord[] = [];
      for (let page = 1; page <= 25; page++) {
        const batch = await get(`issues/${pr}/comments?per_page=100&page=${page}`);
        if (!Array.isArray(batch)) throw new Error(`comments for PR #${pr} did not return an array`);
        for (const entry of batch as {
          id?: number;
          user?: { login?: string | null; type?: string | null } | null;
          body?: string | null;
        }[]) {
          comments.push({
            id: entry.id,
            author: typeof entry.user?.login === "string" ? entry.user.login : null,
            authorType: typeof entry.user?.type === "string" ? entry.user.type : null,
            body: entry.body ?? null,
            isMinimized: false,
          });
        }
        if (batch.length < 100) break;
      }
      return comments;
    },
  };
}

export interface AuditIo {
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
}

export async function main(
  env: NodeJS.ProcessEnv = process.env,
  reader: AuditReader = createReadOnlyGitHubAuditReader(env),
  io: AuditIo = {},
): Promise<number> {
  const stdout = io.stdout ?? ((line: string) => console.log(line));
  const stderr = io.stderr ?? ((line: string) => console.error(line));
  try {
    const report = await auditRepository(reader);
    const lines = [
      `Outside comment audit: ${report.findings.length} finding(s) across ${report.scannedPulls} outside pull request(s), ${report.scannedIssues} outside issue(s) and ${report.scannedComments} comment(s).`,
      ...report.findings.map((finding) => {
        const label = finding.targetKind === "issue" ? "Issue" : "PR";
        return `::error title=Outside comment marker::${label} #${finding.pr} comment ${finding.commentId ?? "unknown"} by ${finding.author}: ${finding.kind} outside-comment marker`;
      }),
    ];
    if (env.GITHUB_STEP_SUMMARY) await Bun.write(env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
    if (report.findings.length === 0) {
      stdout(lines[0]!);
      return 0;
    }
    for (const line of lines) stdout(line);
    return 1;
  } catch (error) {
    stderr(`outside-comment-audit: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

if (import.meta.main) {
  main(process.env).then(code => process.exit(code)).catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  });
}
