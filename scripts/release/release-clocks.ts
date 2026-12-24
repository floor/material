/** Facts from the release readers. The source PR identifies the timeline across candidates. */
export interface ReleaseKey {
  readonly repositoryId: number;
  readonly sourcePr: number;
  readonly kind: "patch" | "minor";
}

interface EventContext {
  readonly id: string;
  readonly pr: number;
  readonly at: string;
  readonly evidence?: string;
  readonly head?: string;
  readonly base?: string;
  readonly tree?: string;
}

export type ReleaseEvent = EventContext & (
  | { readonly kind: "pull-opened" | "train-ready" }
  | { readonly kind: "source-merged" | "train-merged" | "release-merged" | "stable-patch-merged";
      readonly branch: "next" | "main"; readonly integrationSha: string }
  | { readonly kind: "ci-completed"; readonly head: string; readonly runId: number; readonly attempt: number;
      readonly startedAt: string; readonly result: "success" | "failure" | "cancelled" | "skipped" }
  | { readonly kind: "registry-published"; readonly version: string; readonly channel: "latest" | "next" }
  | { readonly kind: "registry-observed"; readonly version: string; readonly channel: "latest" | "next";
      /** The producer checked that the version, integrity and requested tag all agree. */
      readonly verified: boolean }
  | { readonly kind: "owner-go"; readonly version: string }
  | { readonly kind: "review-ready"; readonly head: string; readonly review: string }
  | { readonly kind: "review-started"; readonly head: string; readonly review: string; readonly lab: string; readonly eligible: boolean }
  | { readonly kind: "milestone"; readonly name: "head-changed" | "queued" | "assigned" | "acknowledged" |
      "reviewed" | "prepared" | "frozen" | "rehearsed" | "job-completed" | "retried" | "deployed" | "confirmed";
      readonly result?: string; readonly reason?: string; readonly attempt?: number; readonly durationMs?: number }
);

interface Clock {
  readonly startAt: string | null;
  readonly endAt: string | null;
  readonly elapsedMs: number | null;
  readonly budgetMs: number;
  readonly state: "unknown" | "running" | "overdue" | "met" | "missed";
}

const minutes = (value: number): number => value * 60_000;
const elapsed = (start: ReleaseEvent | undefined, finish: ReleaseEvent | undefined): number | null =>
  start && finish && Date.parse(start.at) <= Date.parse(finish.at) ? Date.parse(finish.at) - Date.parse(start.at) : null;

function clock(start: ReleaseEvent | undefined, finish: ReleaseEvent | undefined,
  asOf: string, budgetMs: number, inclusive: boolean): Clock {
  if (!start) return { startAt: null, endAt: null, elapsedMs: null, budgetMs, state: "unknown" };
  const time = Date.parse(finish?.at ?? asOf) - Date.parse(start.at);
  const onTime = inclusive ? time <= budgetMs : time < budgetMs;
  const state = finish ? (onTime ? "met" : "missed") : (onTime ? "running" : "overdue");
  return { startAt: start.at, endAt: finish?.at ?? null, elapsedMs: time, budgetMs, state };
}

export function releaseClocks(release: ReleaseKey, events: readonly ReleaseEvent[], asOf: string) {
  const relevant = events.filter(event => Date.parse(event.at) <= Date.parse(asOf));
  const isPatch = release.kind === "patch";
  const opening = relevant.find(event => event.kind === "pull-opened");
  const ready = relevant.find(event => event.pr === release.sourcePr && (isPatch
    ? event.kind === "source-merged" && event.branch === "next"
    : event.kind === "train-ready"));
  const nextMerge = relevant.find(event => event.pr === release.sourcePr &&
    event.kind === "train-merged" && event.branch === "next");
  const mainMerge = relevant.find(event => event.kind === "release-merged" && event.branch === "main");
  const publication = relevant.find(event => event.kind === "registry-published");
  const firstReleaseGreen = relevant.find(event => event.kind === "ci-completed" && event.result === "success" &&
    event.pr === (mainMerge?.pr ?? publication?.pr));
  const observed = relevant.filter(event => event.kind === "registry-observed");
  const verified = observed.filter(event => event.verified);
  const finish = ready && verified.find(event => elapsed(ready, event) !== null &&
    event.channel === (isPatch ? "latest" : "next"));

  const successors: Clock[] = [];
  let candidate = isPatch ? undefined : finish;
  let ownerGo: ReleaseEvent | undefined;
  let promoted: ReleaseEvent | undefined;
  if (candidate) {
    const versions = new Set([candidate.version]);
    const firstPublication = Date.parse(candidate.at);
    let start: ReleaseEvent | undefined;
    for (const event of relevant) {
      // The first verified next fixes the original result. Revalidation starts
      // at the earliest later stable merge and can finish on a fresh version.
      if (Date.parse(event.at) < firstPublication) continue;
      if (event.kind === "stable-patch-merged" && event.branch === "main" && Date.parse(event.at) > firstPublication) {
        start ??= event;
        candidate = undefined;
        ownerGo = undefined;
      }
      if (event.kind === "owner-go" && candidate?.version === event.version) ownerGo ??= event;
      if (event.kind !== "registry-observed" || !event.verified) continue;
      if (event.channel === "latest" && ownerGo && candidate?.version === event.version) {
        promoted = event;
        break;
      }
      if (start && event.channel === "next" && !versions.has(event.version)) {
        successors.push(clock(start, event, asOf, minutes(180), false));
        versions.add(event.version);
        candidate = event;
        start = undefined;
      }
    }
    if (start) successors.push(clock(start, undefined, asOf, minutes(180), false));
  }

  type Ready = Extract<ReleaseEvent, { kind: "review-ready" }>;
  const reviews = new Map<string, { first: Ready; target: Ready; labs: Set<string>; second?: ReleaseEvent }>();
  for (const event of relevant) {
    if (event.kind === "review-ready") {
      const current = reviews.get(event.review);
      if (!current || event.pr !== current.target.pr || event.head !== current.target.head) {
        reviews.set(event.review, { first: current?.first ?? event, target: event, labs: new Set() });
      }
    }
    if (event.kind !== "review-started" || !event.eligible) continue;
    const current = reviews.get(event.review);
    if (!current || current.second || event.pr !== current.target.pr || event.head !== current.target.head) continue;
    current.labs.add(event.lab);
    if (current.labs.size === 2) current.second = event;
  }
  const review = [...reviews].map(([id, { first, target, second }]) =>
    ({ id, pr: target.pr, head: target.head, ...clock(first, second, asOf, minutes(5), false) }));

  return {
    release: clock(ready, finish, asOf, minutes(isPatch ? 60 : 180), isPatch),
    successors,
    review,
    readyToNextMs: elapsed(ready, nextMerge),
    firstGreenToPublicationMs: elapsed(firstReleaseGreen, publication),
    patchGreenToPublication: isPatch ? clock(firstReleaseGreen,
      elapsed(firstReleaseGreen, publication) === null ? undefined : publication, asOf, minutes(60), true) : null,
    openToPublicationMs: elapsed(opening, publication),
    ownerWaitMs: candidate ? Date.parse(ownerGo?.at ?? asOf) - Date.parse(candidate.at) : null,
    goToLatestMs: elapsed(ownerGo, promoted),
  };
}
