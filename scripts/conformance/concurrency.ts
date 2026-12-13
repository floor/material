// How many fixture scripts a conformance run may measure at once.
//
// Every fixture launches a browser, so a run that starts one per selected
// component at full width puts a whole matrix on the machine at once. The
// default therefore stays small; a larger machine opts in explicitly with
// --jobs=N on `bun run conformance --matrix` or with the environment
// variable, and the run prints the cap it used.
export const DEFAULT_FIXTURE_CONCURRENCY = 4;

/** The environment variable that changes the cap for every entry, flags or not. */
export const FIXTURE_CONCURRENCY_ENV = "MTRL_CONFORMANCE_JOBS";

export const FIXTURE_CONCURRENCY_FLAG = "--jobs=";

const count = (value: string | undefined): number | undefined => {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return undefined;
  return Number(trimmed);
};

/**
 * The fixture-script cap for one run: `--jobs=N` when given, else the
 * environment variable, else the default. A value that is not a positive
 * integer is an error rather than a silent fallback, so a typo cannot
 * turn the cap off.
 */
export function resolveFixtureConcurrency(
  env: Record<string, string | undefined> = process.env,
  argv: readonly string[] = [],
): number {
  const flag = argv.find((arg) => arg.startsWith(FIXTURE_CONCURRENCY_FLAG));
  if (flag !== undefined) {
    const raw = flag.slice(FIXTURE_CONCURRENCY_FLAG.length);
    const value = count(raw);
    if (value === undefined) {
      throw new Error(`${FIXTURE_CONCURRENCY_FLAG}<n> expects a positive integer, got ${JSON.stringify(raw)}`);
    }
    return value;
  }
  const raw = env[FIXTURE_CONCURRENCY_ENV];
  if (raw !== undefined) {
    const value = count(raw);
    if (value === undefined) {
      throw new Error(`${FIXTURE_CONCURRENCY_ENV} expects a positive integer, got ${JSON.stringify(raw)}`);
    }
    return value;
  }
  return DEFAULT_FIXTURE_CONCURRENCY;
}

/** The line a run prints once, before it measures: the cap it will keep. */
export const concurrencyLine = (cap: number): string =>
  `conformance: at most ${cap} fixture script${cap === 1 ? "" : "s"} run in parallel`;
