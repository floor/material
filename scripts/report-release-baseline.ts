#!/usr/bin/env bun
// Nightly report on next: show how the release-owned stylesheet baseline
// (combined payloads, sources, contrast split, build inputs, SSR modes)
// differs from what the nightly build measures, and post one comment on one
// tracking issue. The nightly edits that comment in place, and only when the
// diff changes; baseline drift never fails the nightly.
import { measureCombinedPins, releaseBaselineDiff } from "./check-combined-stylesheet-pins";

export const TRACKING_ISSUE_TITLE = "nightly release baseline";
export const REPORT_MARKER = "<!-- material-nightly-release-baseline -->";
export const TRACKING_ISSUE_BODY = "Tracks the nightly diff between next's build and the release-owned stylesheet baseline. One comment below is edited in place when the diff changes.";

export interface TrackingIssue { number: number; title: string; pull_request?: unknown }
export interface TrackingComment { id: number; body: string }
export interface TrackingApi {
  listOpenIssues(): Promise<TrackingIssue[]>;
  createIssue(title: string, body: string): Promise<{ number: number }>;
  listComments(issue: number): Promise<TrackingComment[]>;
  createComment(issue: number, body: string): Promise<unknown>;
  updateComment(id: number, body: string): Promise<unknown>;
}

export function formatTrackingComment(report: string): string {
  return `${REPORT_MARKER}\n${report}`;
}

export async function syncTrackingComment(
  api: TrackingApi,
  report: string,
): Promise<"unchanged" | "updated" | "created"> {
  const desired = formatTrackingComment(report);
  const issues = await api.listOpenIssues();
  let issue = issues.find(candidate => candidate.title === TRACKING_ISSUE_TITLE && !candidate.pull_request);
  if (!issue) {
    const created = await api.createIssue(TRACKING_ISSUE_TITLE, TRACKING_ISSUE_BODY);
    issue = { number: created.number, title: TRACKING_ISSUE_TITLE };
  }
  const comments = await api.listComments(issue.number);
  const existing = comments.find(comment => comment.body.startsWith(REPORT_MARKER));
  if (!existing) {
    await api.createComment(issue.number, desired);
    return "created";
  }
  if (existing.body === desired) return "unchanged";
  await api.updateComment(existing.id, desired);
  return "updated";
}

export function renderReport(changed: readonly string[]): string {
  return [
    "## Nightly release-owned stylesheet baseline diff",
    "",
    changed.length === 0
      ? "No combined-value drift from the committed release baseline."
      : "The committed release baseline is expected to be stale on next until the next release; differences from the nightly build:",
    ...(changed.length === 0 ? [] : ["", "```text", ...changed, "```"]),
  ].join("\n");
}

class GitHubTrackingApi implements TrackingApi {
  private readonly base: string;
  constructor(private readonly token: string, private readonly repository: string) {
    this.base = `https://api.github.com/repos/${repository}`;
  }
  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(`${this.base}${path}`, {
      ...init,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
        "User-Agent": "material-ci",
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) throw new Error(`GitHub ${init.method ?? "GET"} ${path} returned ${response.status}`);
    return await response.json() as T;
  }
  private async pages<T>(path: string): Promise<T[]> {
    const all: T[] = [];
    for (let page = 1; ; page += 1) {
      const separator = path.includes("?") ? "&" : "?";
      const batch = await this.request<T[]>(`${path}${separator}per_page=100&page=${page}`);
      all.push(...batch);
      if (batch.length < 100) return all;
    }
  }
  async listOpenIssues(): Promise<TrackingIssue[]> {
    return await this.pages<TrackingIssue>("/issues?state=open");
  }
  async createIssue(title: string, body: string): Promise<{ number: number }> {
    return await this.request<{ number: number }>("/issues", { method: "POST", body: JSON.stringify({ title, body }) });
  }
  async listComments(issue: number): Promise<TrackingComment[]> {
    return await this.pages<TrackingComment>(`/issues/${issue}/comments`);
  }
  async createComment(issue: number, body: string): Promise<unknown> {
    return await this.request<unknown>(`/issues/${issue}/comments`, { method: "POST", body: JSON.stringify({ body }) });
  }
  async updateComment(id: number, body: string): Promise<unknown> {
    return await this.request<unknown>(`/issues/comments/${id}`, { method: "PATCH", body: JSON.stringify({ body }) });
  }
}

if (import.meta.main) {
  const { measured, pinned } = await measureCombinedPins(process.cwd());
  const report = renderReport(releaseBaselineDiff(measured, pinned));
  console.log(report);
  if (process.env.RELEASE_BASELINE_POST === "1") {
    const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
    const repository = process.env.GITHUB_REPOSITORY;
    if (!token || !repository) throw new Error("RELEASE_BASELINE_POST requires GH_TOKEN/GITHUB_TOKEN and GITHUB_REPOSITORY");
    const result = await syncTrackingComment(new GitHubTrackingApi(token, repository), report);
    console.log(`release-baseline tracking comment: ${result}`);
  }
}
