// Idle ceilings for the heap gate.
//
// The gate reading stays the median of three trials. The ceiling is a separate
// number, from five of those gate readings:
//   ceil(max + max(150 B, 2% of that max)).
// The script computes and writes it. A lowered row lowers its ceiling in the
// same edit. A raise needs a stated reason. A stored ceiling more than twice
// the margin above the current max is stale and has to come down.
//
// A ceiling cannot see a loss under the margin plus the run-to-run swing,
// about 150-300 B per leaf.
//
// The warm-up count stays the one this gate already uses, at most 200.
// 500 and 1,000 inflate the 200-instance checkbox reading, so it is not raised.

export const CEILING_FLOOR_B = 150;
export const CEILING_RATE = 0.02;
export const CEILING_RUNS = 5;
export const NOISY_SPREAD = 0.05;
export const CEILING_BLIND_SPOT =
  "A ceiling cannot see a loss under the margin plus the run-to-run swing, about 150-300 B per leaf.";
export const CEILING_RULE_TEXT =
  "The idle ceiling is the ceil of the max of five gate runs plus the greater of 150 B and 2% of that max. The gate reading stays the median of three trials.";
export const WARMUP_SETTLED_TEXT =
  "The gate warm-up count stays the one already in this check, at most 200. At 200 the checkbox element reads 5,904.2 B (spread 2.3) at 200 instances and 5,911.6 B at 1,000. A warm-up of 500 or 1,000 inflates the 200-instance reading to 6,344.5 B and 6,435.4 B, so the count is not raised. A 159 B gap against a report is that report harness at warm-up 20, not an instance-count effect. One 56 B step in five runs at 1,000 instances is noise in the gate; the ceiling still uses the max.";

/** Rows whose five-run spread is over 5%. Noisy until the cause is known. */
export const NOISY_IDLE_ROWS: readonly { readonly id: string; readonly kind: "factory" | "element" }[] = [
  { id: "timepicker", kind: "element" },
  { id: "divider", kind: "element" },
];

export interface IdleCeilingRuns {
  readonly id: string;
  readonly kind: "factory" | "element";
  readonly runs: readonly number[];
}

export interface IdleCeilingReview {
  readonly stored: number;
  readonly next: number;
  readonly max: number;
  readonly margin: number;
  readonly spread: number;
  readonly noisy: boolean;
  readonly stale: boolean;
  readonly action: "keep" | "lower" | "raise";
}

export const idleRowIsNamedNoisy = (id: string, kind: "factory" | "element"): boolean =>
  NOISY_IDLE_ROWS.some((row) => row.id === id && row.kind === kind);

/** Gate warm-up. At most 200 instances; smoke keeps a short run. */
export const heapWarmupCount = (instanceCount: number, smoke: boolean): number =>
  smoke ? 5 : Math.min(200, Math.max(20, Math.floor(instanceCount / 5)));

const fiveRuns = (runs: readonly number[], label: string): number[] => {
  if (runs.length !== CEILING_RUNS || runs.some((value) => !Number.isFinite(value))) {
    throw new Error(`${label} needs 5 finite gate runs`);
  }
  return [...runs];
};

/** ceil(max of the five gate runs + max(150 B, 2% of that max)). */
export const idleCeilingBytes = (runs: readonly number[]): number => {
  const values = fiveRuns(runs, "an idle ceiling");
  const max = Math.max(...values);
  return Math.ceil(max + Math.max(CEILING_FLOOR_B, max * CEILING_RATE));
};

export const reviewIdleCeiling = (
  stored: number,
  runs: readonly number[],
  namedNoisy = false,
): IdleCeilingReview => {
  const values = fiveRuns(runs, "an idle ceiling review");
  const max = Math.max(...values);
  const min = Math.min(...values);
  const margin = Math.max(CEILING_FLOOR_B, max * CEILING_RATE);
  const next = Math.ceil(max + margin);
  const spread = max === 0 ? 0 : (max - min) / max;
  const noisy = namedNoisy || spread > NOISY_SPREAD;
  const stale = stored > max + 2 * margin;
  const action: IdleCeilingReview["action"] = noisy || next === stored ? "keep" : next < stored ? "lower" : "raise";
  return { stored, next, max, margin, spread, noisy, stale, action };
};

/**
 * The ceiling a write may store. A noisy row stays put. A lower is written.
 * A raise without a stated reason is refused and the stored ceiling stays.
 */
export const commitIdleCeiling = (
  review: IdleCeilingReview,
  reason: string | undefined,
): { ceiling: number; failure?: string } => {
  if (review.noisy) {
    return review.stale
      ? { ceiling: review.stored, failure: `noisy stale ceiling ${review.stored} against max ${review.max}` }
      : { ceiling: review.stored };
  }
  if (review.action === "lower") return { ceiling: review.next };
  if (review.action === "raise") {
    if (!reason?.trim()) return { ceiling: review.stored, failure: `raise to ${review.next} needs a stated reason` };
    return { ceiling: review.next };
  }
  return { ceiling: review.stored };
};

export const readIdleCeilingRuns = (text: string): IdleCeilingRuns[] => {
  const parsed = JSON.parse(text) as { rows?: unknown };
  if (!Array.isArray(parsed.rows)) throw new Error("ceiling runs need a rows array");
  return parsed.rows.map((row) => {
    const record = row as Partial<IdleCeilingRuns>;
    if (typeof record.id !== "string" || (record.kind !== "factory" && record.kind !== "element") || !Array.isArray(record.runs)) {
      throw new Error("a ceiling run row needs an id, a factory or element kind, and runs");
    }
    fiveRuns(record.runs, `${record.id} ${record.kind}`);
    return { id: record.id, kind: record.kind, runs: record.runs };
  });
};

export interface IdleCeilingEdit {
  readonly id: string;
  readonly kind: "factory" | "element";
  readonly ceiling: number;
}

/**
 * The source to store after a clean gate. A failing run writes nothing:
 * one bad row must not leave a partial ceiling edit on disk.
 */
export const applyIdleCeilingEdits = (
  source: string,
  failures: readonly string[],
  edits: readonly IdleCeilingEdit[],
): string | undefined => {
  if (failures.length !== 0 || edits.length === 0) return undefined;
  return edits.reduce(
    (text, edit) => replaceIdleCeiling(text, edit.id, edit.kind, edit.ceiling),
    source,
  );
};

/** Rewrite one idle ceiling in the check source. The id keeps the match inside that row. */
export const replaceIdleCeiling = (
  source: string,
  id: string,
  kind: "factory" | "element",
  ceiling: number,
): string => {
  if (!Number.isInteger(ceiling) || ceiling < 0) throw new Error("a written ceiling is a non-negative integer");
  const key = kind === "factory" ? "factoryIdleMaxB" : "elementIdleMaxB";
  const start = source.indexOf(`id: "${id}"`);
  if (start < 0) throw new Error(`no budget row ${id}`);
  const nextRow = source.indexOf('\n  {\n', start);
  const end = nextRow < 0 ? source.length : nextRow;
  const slice = source.slice(start, end);
  const field = new RegExp(`${key}:\\s*\\d+`);
  if (!field.test(slice)) throw new Error(`no ${key} for ${id}`);
  return source.slice(0, start) + slice.replace(field, `${key}: ${ceiling}`) + source.slice(end);
};
