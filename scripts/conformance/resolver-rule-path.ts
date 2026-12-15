// scripts/conformance/resolver-rule-path.ts
//
// Where each component's reference resolver rules live. Kept apart from
// reference-resolver.ts so the matrix inputs and the provenance tests can
// name the file without loading the pinned M3 snapshots.
export const resolverRuleDirectory = "scripts/conformance/reference-resolver";
export const resolverRulePath = (component: string): string => `${resolverRuleDirectory}/${component}.ts`;
