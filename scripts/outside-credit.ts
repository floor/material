// scripts/outside-credit.ts
//
// Credit check for outside contributors whose commits are in a stable release.
// Credit is keyed on the authors of the commits recorded when the work landed,
// not on a pull request's mutable author association: Carries #N and
// cherry-picked commits keep their author, and a contributor who later becomes
// a collaborator is still outside for credit. Only author emails/handles and
// the fixed changelog section text are read; commit messages stay data.
import { isTeamLogin } from "./main-ci-proof";

const loginPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
// Confirmed authors whose recorded address names an unrelated account.
const authorAccounts = new Map([
  ["pr-ai@users.noreply.github.com", "jay23606"], // #2425, #2428
]);
const noreplyPattern = /^(?:\d+\+)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))@users\.noreply\.github\.com$/i;

export interface CommitRecord {
  sha: string;
  email?: string | null;
  name?: string | null;
}

export interface CommitAuthorLogin {
  login?: string | null;
  type?: string | null;
}

export interface CreditApi {
  commitAuthor(sha: string): Promise<CommitAuthorLogin | null>;
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Use a confirmed address first, otherwise read the login from GitHub's noreply address. */
export function loginFromNoreply(email: string | null | undefined): string | null {
  if (typeof email !== "string") return null;
  const address = email.trim();
  return authorAccounts.get(address.toLowerCase()) ?? noreplyPattern.exec(address)?.[1] ?? null;
}

export function isOutsideCommitHandle(
  login: string | null | undefined,
  type?: string | null,
): boolean {
  if (typeof login !== "string" || !loginPattern.test(login)) return false;
  if (type === "Bot" || login.toLowerCase().endsWith("[bot]")) return false;
  if (isTeamLogin(login)) return false;
  return true;
}

/**
 * Resolve the outside handles from the commits in a release range. Noreply
 * emails name the account directly; other emails are resolved through the
 * commit API once per distinct email (GitHub records the commit's author).
 */
export async function handlesFromCommitAuthors(
  commits: readonly CommitRecord[],
  readCommitAuthor: (sha: string) => Promise<CommitAuthorLogin | null>,
): Promise<string[]> {
  const handles = new Map<string, string>();
  const byEmail = new Map<string, Promise<CommitAuthorLogin | null>>();
  const add = (login: string | null | undefined, type?: string | null): void => {
    if (!isOutsideCommitHandle(login, type)) return;
    const handle = login!;
    const key = handle.toLowerCase();
    if (!handles.has(key)) handles.set(key, handle);
  };
  for (const commit of commits) {
    if (!/^[0-9a-f]{40}$/i.test(commit.sha)) continue;
    const noreply = loginFromNoreply(commit.email);
    if (noreply) {
      add(noreply);
      continue;
    }
    const key = (commit.email ?? "").trim().toLowerCase() || `sha:${commit.sha}`;
    let pending = byEmail.get(key);
    if (!pending) {
      pending = readCommitAuthor(commit.sha);
      byEmail.set(key, pending);
    }
    const author = await pending;
    if (author) add(author.login, author.type);
  }
  return [...handles.values()].sort((a, b) => a.localeCompare(b));
}

export function mentionPattern(handle: string): RegExp {
  const escaped = escapeRegExp(handle.replace(/^@/, ""));
  return new RegExp(`(?:^|[^A-Za-z0-9_-])@${escaped}(?![A-Za-z0-9_-])`, "i");
}

export function missingCreditHandles(
  section: string,
  handles: readonly string[],
): string[] {
  const seen = new Set<string>();
  const missing: string[] = [];
  for (const handle of handles) {
    const clean = handle.replace(/^@/, "").trim();
    if (!clean || !loginPattern.test(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (!mentionPattern(clean).test(section)) missing.push(clean);
  }
  return missing;
}

export function outsideCreditErrors(
  section: string,
  version: string,
  handles: readonly string[],
): string[] {
  return missingCreditHandles(section, handles).map(handle =>
    `outside credit: release ${version}: changelog section must name @${handle}`);
}

export function githubCreditApi(
  env: NodeJS.ProcessEnv = process.env,
): CreditApi {
  const base = (env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
  const repository = env.GITHUB_REPOSITORY || "floor/material";
  const token = env.GITHUB_TOKEN;
  const request = async (path: string): Promise<Response> => fetch(`${base}/repos/${repository}/${path}`, {
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  return {
    async commitAuthor(sha: string): Promise<CommitAuthorLogin | null> {
      if (!/^[0-9a-f]{40}$/i.test(sha)) return null;
      const response = await request(`commits/${sha}`);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`GET commits/${sha} returned ${response.status}`);
      const data = await response.json() as { author?: { login?: unknown; type?: unknown } | null };
      const login = data.author?.login;
      if (typeof login !== "string") return null;
      return { login, type: typeof data.author?.type === "string" ? data.author.type : null };
    },
  };
}
