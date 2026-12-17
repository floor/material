// test/scripts/reference-resolver/rules.test.ts
//
// The resolver rules are split per component under
// scripts/conformance/reference-resolver/<component>.ts so each matrix page
// hashes only its own rules file and the shared core. A rule belongs to the
// one component whose catalogue tokens it matches; rules that match tokens of
// more than one component, or of a component with no matrix page, live in
// sharedResolverRules and every page hashes them.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pins from "../../../conformance/reference-pins.json";
import { bindings } from "../../../scripts/conformance/matrix-bindings";
import { tokenComponentFor } from "../../../scripts/conformance/token-generator";
import {
  resolverRuleDirectory, sharedResolverRules, type ComponentRules,
} from "../../../scripts/conformance/reference-resolver";

const checkout = join(import.meta.dir, "../../..");
const bindingIds = new Set(bindings.map(binding => binding.id));
const ruleKeys = new Set(["deprecatedTokens", "superseded", "notApplicableByPage", "specSpellingTypos", "acceptedDeviations", "missingVariants", "noValue", "notMeasurable"]);

type Token = { token: string; page: string };
const catalogue = JSON.parse(readFileSync(join(checkout, pins.pins.m3AllComponents.file), "utf8")) as {
  components: Record<string, { tokens: { token: string }[] }>;
};
const tokens: Token[] = Object.entries(catalogue.components).flatMap(([page, component]) =>
  component.tokens.map(entry => ({ token: entry.token, page })),
);

function matchedComponents(category: string, rule: Record<string, unknown>): Set<string> {
  const components = new Set<string>();
  for (const { token, page } of tokens) {
    const pattern = rule.pattern as RegExp | undefined;
    const matched = category === "deprecatedTokens" ? token === rule.token
      : category === "superseded" ? token.startsWith(rule.prefix as string)
        : category === "notApplicableByPage" ? page === rule.cataloguePage && pattern!.test(token)
          : pattern!.test(token);
    if (matched) components.add(tokenComponentFor(page, token));
  }
  return components;
}

function rulesOf(category: string, rules: ComponentRules): Record<string, unknown>[] {
  return ((rules as Record<string, unknown>)[category] as Record<string, unknown>[] | undefined) ?? [];
}

describe("reference resolver rules are owned by components", () => {
  test("every binding has one rules file and no stray file exists", async () => {
    const files = readdirSync(join(checkout, resolverRuleDirectory)).sort();
    expect(files).toEqual([...bindingIds].map(id => `${id}.ts`).sort());
    for (const file of files) {
      const module = await import(join(checkout, resolverRuleDirectory, file)) as { rules?: ComponentRules };
      expect(module.rules).toBeDefined();
      for (const key of Object.keys(module.rules ?? {})) expect(ruleKeys.has(key)).toBe(true);
    }
  });

  test("each component rule matches tokens of only its own component", async () => {
    const files = readdirSync(join(checkout, resolverRuleDirectory)).sort();
    for (const file of files) {
      const owner = file.replace(/\.ts$/, "");
      const { rules } = await import(join(checkout, resolverRuleDirectory, file)) as { rules: ComponentRules };
      for (const category of ruleKeys) {
        for (const rule of rulesOf(category, rules)) {
          const matched = [...matchedComponents(category, rule)].sort();
          expect({ file, category, rule: rule.key ?? rule.token ?? rule.prefix, matched }).toEqual({
            file, category, rule: rule.key ?? rule.token ?? rule.prefix, matched: [owner],
          });
        }
      }
    }
  });

  test("shared rules match more than one component or a component without a page", () => {
    const shared = Object.keys(sharedResolverRules).flatMap(category =>
      rulesOf(category, sharedResolverRules).map(rule => ({ category, rule, matched: [...matchedComponents(category, rule)].sort() })),
    );
    expect(shared.length).toBeGreaterThan(0);
    for (const item of shared) {
      const singleBound = item.matched.length === 1 && bindingIds.has(item.matched[0]!);
      expect({ category: item.category, rule: item.rule.key, singleBound }).toEqual({
        category: item.category, rule: item.rule.key, singleBound: false,
      });
    }
  });
});
