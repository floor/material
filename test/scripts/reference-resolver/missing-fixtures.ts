// test/scripts/reference-resolver/missing-fixtures.ts
//
// Per-component fixtures for the reference resolver's missing rows (state
// not-implemented). Each <component>.missing.json lists every missing row the
// component owns, so a component change edits only its own fixture;
// reference-resolver.test.ts sums them and compares the sum with the resolver.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface MissingFixtureRow {
  token: string;
  issue: number;
  issueKey: string;
}

export interface MissingFixture {
  /** The component the fixture belongs to: its file name without .missing.json. */
  component: string;
  /** The issueKey prefixes (the text before "/") the component's missing rows use. */
  issueKeyPrefixes: string[];
  rows: MissingFixtureRow[];
}

const DIR = import.meta.dir;
const SUFFIX = ".missing.json";

export function issueKeyPrefix(issueKey: string): string {
  return issueKey.split("/")[0]!;
}

export function loadMissingFixtures(): MissingFixture[] {
  return readdirSync(DIR).filter((name) => name.endsWith(SUFFIX)).sort().map((name) => {
    const component = name.slice(0, -SUFFIX.length);
    const data = JSON.parse(readFileSync(join(DIR, name), "utf8")) as { issueKeyPrefixes?: unknown; rows?: unknown };
    if (!Array.isArray(data.issueKeyPrefixes) || !data.issueKeyPrefixes.every((prefix) => typeof prefix === "string")) {
      throw new Error(`${name}: issueKeyPrefixes must be an array of strings`);
    }
    if (!Array.isArray(data.rows)) throw new Error(`${name}: rows must be an array`);
    const rows = data.rows.map((row, index): MissingFixtureRow => {
      const { token, issue, issueKey } = (row ?? {}) as Record<string, unknown>;
      if (typeof token !== "string" || typeof issue !== "number" || typeof issueKey !== "string") {
        throw new Error(`${name}: rows[${index}] needs a string token, a numeric issue and a string issueKey`);
      }
      return { token, issue, issueKey };
    });
    return { component, issueKeyPrefixes: data.issueKeyPrefixes as string[], rows };
  });
}
