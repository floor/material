// test/scripts/reference-resolver/missing-fixtures.ts
//
// Per-component fixtures for the reference resolver's missing rows (state
// not-implemented). Each <prefix>.missing.json is named after the issueKey
// prefix it owns and lists every missing row under <prefix>/, so a component
// change edits only its own fixture; reference-resolver.test.ts sums them and
// compares the sum with the resolver.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface MissingFixtureRow {
  token: string;
  issue: number;
  issueKey: string;
}

export interface MissingFixture {
  /** The issueKey prefix the fixture owns: its file name without .missing.json. */
  component: string;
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
    if (!/^[a-z0-9-]+$/.test(component)) {
      throw new Error(`${name}: a fixture file is named after the issueKey prefix it owns`);
    }
    const data = JSON.parse(readFileSync(join(DIR, name), "utf8")) as { rows?: unknown };
    if (!Array.isArray(data.rows)) throw new Error(`${name}: rows must be an array`);
    const rows = data.rows.map((row, index): MissingFixtureRow => {
      const { token, issue, issueKey } = (row ?? {}) as Record<string, unknown>;
      if (typeof token !== "string" || typeof issue !== "number" || typeof issueKey !== "string") {
        throw new Error(`${name}: rows[${index}] needs a string token, a numeric issue and a string issueKey`);
      }
      return { token, issue, issueKey };
    });
    return { component, rows };
  });
}

/** Every way the fixtures disagree with the resolver's missing rows, empty when they agree. */
export function checkMissingFixtures(
  actual: readonly MissingFixtureRow[],
  fixtures: readonly MissingFixture[],
): string[] {
  const failures: string[] = [];
  const names = fixtures.map((fixture) => fixture.component);
  const actualPrefixes = [...new Set(actual.map((row) => issueKeyPrefix(row.issueKey)))].sort();
  for (const name of [...names].sort()) {
    if (!actualPrefixes.includes(name)) {
      failures.push(`${name}.missing.json: file named after no missing-row issueKey prefix`);
    }
  }
  for (const prefix of actualPrefixes) {
    if (!names.includes(prefix)) failures.push(`${prefix}: missing fixture ${prefix}.missing.json`);
  }
  const declaredByToken = new Map<string, { component: string; row: MissingFixtureRow }>();
  for (const fixture of fixtures) {
    for (const row of fixture.rows) {
      if (!row.issueKey.startsWith(`${fixture.component}/`)) {
        failures.push(`${fixture.component}.missing.json: ${row.token} (${row.issueKey}) must start with ${fixture.component}/`);
      }
      const previous = declaredByToken.get(row.token);
      if (previous) {
        failures.push(`${row.token}: listed in both ${previous.component}.missing.json and ${fixture.component}.missing.json`);
      } else {
        declaredByToken.set(row.token, { component: fixture.component, row });
      }
    }
  }
  const actualByToken = new Map(actual.map((row) => [row.token, row]));
  for (const row of actual) {
    const declared = declaredByToken.get(row.token);
    if (!declared) {
      failures.push(`${row.token}: missing row not listed in any fixture`);
    } else if (declared.row.issue !== row.issue || declared.row.issueKey !== row.issueKey) {
      failures.push(`${row.token}: ${declared.component}.missing.json says issue ${declared.row.issue} (${declared.row.issueKey}), resolver says ${row.issue} (${row.issueKey})`);
    }
  }
  for (const [token, { component }] of declaredByToken) {
    if (!actualByToken.has(token)) failures.push(`${token}: listed in ${component}.missing.json but no longer missing`);
  }
  return failures;
}
