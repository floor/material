import {
  bindProbeTokens, permuteProbeRoles, removeProbePart, type BinderInput, type BindingCandidate,
} from "./probe-bindings";

export type ReviewedProbeBinding = Pick<BindingCandidate, "case" | "element" | "property"> & { token: string };

export function proveProbeBindings(
  input: BinderInput,
  reviewed: readonly ReviewedProbeBinding[],
  removed: { component: string; part: string },
) {
  const results = bindProbeTokens(input);
  const byToken = new Map(results.map(result => [result.token, result]));
  const comparisons = reviewed.map(expected => {
    const found = byToken.get(expected.token);
    const candidate = found?.state === "bound" ? found.candidates[0] : undefined;
    const identical = candidate?.case === expected.case && candidate.element === expected.element &&
      candidate.property === expected.property;
    return { expected, actual: found ?? null, identical };
  });
  const targets = permuteProbeRoles(input);
  const permuted = bindProbeTokens({ ...input, targets });
  const falseBindings = permuted.filter(result => result.state === "bound");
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
      differences: comparisons.filter(result => !result.identical),
    },
    permutation: {
      attempted: targets.length,
      falseBindingRate: targets.length ? falseBindings.length / targets.length : null,
      falseBindings,
    },
    removal: { ...removed, affected: affected.length, removedElements, failures: removalFailures },
    passed: reviewed.length > 0 && comparisons.every(result => result.identical) && targets.length > 0 &&
      falseBindings.length === 0 && affected.length > 0 && removedElements > 0 && removalFailures.length === 0,
  };
}
