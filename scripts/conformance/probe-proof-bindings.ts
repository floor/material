import {
  bindProbeTokens, permuteProbeRoles, removeProbePart, type BinderInput, type BindingCandidate, type BindingResult,
} from "./probe-bindings";

export type ReviewedProbeBinding = Pick<BindingCandidate, "case" | "element" | "property"> & {
  token: string;
  /** The cited matrix row records the spec value as drift. */
  drift?: boolean;
};

function bindReviewedCases(input: BinderInput, reviewed: readonly ReviewedProbeBinding[]) {
  const tokensByCase = new Map<string, Set<string>>();
  for (const row of reviewed) {
    const tokens = tokensByCase.get(row.case) ?? new Set<string>();
    tokens.add(row.token);
    tokensByCase.set(row.case, tokens);
  }
  const byCase = new Map<string, Map<string, BindingResult>>();
  for (const [fixture, tokens] of tokensByCase) {
    const targets = input.targets.filter(target => tokens.has(target.token));
    const cases = input.cases.filter(row => row.id === fixture);
    byCase.set(fixture, new Map(bindProbeTokens({ ...input, targets, cases }).map(result => [result.token, result])));
  }
  return byCase;
}

export function proveProbeBindings(
  input: BinderInput,
  reviewed: readonly ReviewedProbeBinding[],
  removed: { component: string; part: string },
) {
  const results = bindProbeTokens(input);
  const independentlyBound = bindReviewedCases(input, reviewed);
  const comparisons = reviewed.map(expected => {
    const found = independentlyBound.get(expected.case)?.get(expected.token);
    const candidate = found?.state === "bound" ? found.candidates[0] : undefined;
    const identical = candidate?.case === expected.case && candidate.element === expected.element &&
      candidate.property === expected.property;
    return { expected, actual: found ?? null, identical };
  });
  const targets = permuteProbeRoles(input);
  const permuted = bindProbeTokens({ ...input, targets });
  const falseBindings = permuted.filter(result => result.state === "bound");
  const permutedReviewed = bindReviewedCases({ ...input, targets }, reviewed);
  const falseReviewedBindings = [...permutedReviewed.values()].flatMap(rows =>
    [...rows.values()].filter(result => result.state === "bound"));
  const cases = removeProbePart(input, removed.component, removed.part);
  const removedElements = input.cases.reduce((count, fixture, index) =>
    count + fixture.elements.length - cases[index]!.elements.length, 0);
  const affected = input.targets.filter(target => target.component === removed.component && target.part === removed.part);
  const remaining = bindProbeTokens({ ...input, targets: affected, cases });
  const removalFailures = remaining.filter(result => result.state !== "fixture-gap");
  return {
    results,
    reviewed: {
      total: reviewed.length,
      identical: comparisons.filter(result => result.identical).length,
      comparisons,
    },
    permutation: {
      attempted: targets.length,
      falseBindingRate: targets.length ? falseBindings.length / targets.length : null,
      falseBindings,
    },
    reviewedPermutation: {
      attempted: [...permutedReviewed.values()].reduce((count, rows) => count + rows.size, 0),
      falseBindings: falseReviewedBindings,
    },
    removal: { ...removed, affected: affected.length, removedElements, failures: removalFailures },
    passed: reviewed.length > 0 && comparisons.every(result => result.identical) && targets.length > 0 &&
      falseBindings.length === 0 && falseReviewedBindings.length === 0 && affected.length > 0 && removedElements > 0 && removalFailures.length === 0,
  };
}
