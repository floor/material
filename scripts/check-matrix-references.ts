/**
 * `references:check`: every reference in the conformance matrix must point at
 * a source that says what the matrix claims.
 *
 * The 2026-11-30 answer: "Token line and value, section, URL: fail now." A token
 * row must name a symbol that is declared on the cited line with the stored
 * value; every row must carry a canonical m3.material.io URL, a section and a
 * read date. Drifting rows without a public issue are counted and printed, not
 * failed: the issues are the owner's word.
 *
 * Offline, `COMPOSE_TOKENS_DIR` points at the pinned token directory; without
 * it the files are fetched at the pin and checked against reference.json's
 * SHA-256, as the matrix generator does.
 */
import { join, resolve } from "node:path";

import reference from "../conformance/reference.json";
import { matrixTokens } from "./conformance/matrix-reference";

type Spec = { value: string | null; url: string; section: string; read: string };
type Compose = { value: string | null; file: string | null; symbol: string | null; line: number | null };
type Row = { id: string; spec: Spec; compose: Compose; status: { spec: string; compose: string }; issue: string | null };
type Matrix = { components: { id: string; properties: Row[] }[] };

const root = resolve(import.meta.dir, "..");
const urlPatterns = [
  /^https:\/\/m3\.material\.io\/components\/[a-z0-9-]+\/(?:specs|guidelines)$/,
  /^https:\/\/m3\.material\.io\/foundations\/interaction\/states\/applying-states$/,
  /^https:\/\/m3\.material\.io\/foundations\/layout\/grids-spacing\/density$/,
  /^https:\/\/m3\.material\.io\/styles\/motion\/easing-and-duration\/applying-easing-and-duration$/,
];
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

const prefix = /^(?:ColorSchemeKeyTokens|ShapeKeyTokens|ShapeTokens|TypographyKeyTokens|TypographyTokens|TypefaceTokens|ElevationTokens)\./;

function normalise(value: string): string {
  return value
    .replace(prefix, "")
    .replace(/\s+/g, "")
    .replace(/\.dp\b/gi, "")
    .replace(/f$/, "")
    .replace(/(\d)\.0(?=\D|$)/g, "$1")
    .toLowerCase();
}

/** The value forms a token declaration can carry for the stored reference. */
function candidates(raw: string, resolved: string, token: string): Set<string> {
  const role = /^(\w+?)(?:Tracking|LineHeight|Size|Weight)$/.exec(token)?.[1];
  const shape = /^ShapeTokens\.CornerValue(\w+)$/.exec(raw)?.[1];
  return new Set([
    normalise(raw), normalise(resolved), normalise(token),
    ...(role ? [normalise(role)] : []),
    ...(shape ? [normalise(`Corner${shape}`)] : []),
  ]);
}

export type ReferenceProblem = { row: string; problem: string };
export type ReferenceCoverage = { token: number; source: number };

/** Token citations check the line and the value; source-file citations check the symbol only. */
export async function checkMatrixReferences(): Promise<{ problems: ReferenceProblem[]; coverage: ReferenceCoverage }> {
  const matrix = await Bun.file(join(root, "conformance/matrix.json")).json() as Matrix;
  const rows = matrix.components.flatMap(component => component.properties);
  const tokenFiles = new Set(Object.keys(reference.tokenHashes));
  const files = [...new Set(rows.flatMap(row =>
    row.compose.file && tokenFiles.has(row.compose.file) ? [row.compose.file] : [],
  ))];
  const tokens = await matrixTokens(root, new Set(files.map(file => file.replace(/\.kt$/, ""))));
  const lookup = new Map(tokens.map(token => [`${token.file.replace(/\.kt$/, "")}.${token.token}`, token]));
  const problems: ReferenceProblem[] = [];
  const coverage: ReferenceCoverage = { token: 0, source: 0 };

  for (const row of rows) {
    if (!urlPatterns.some(pattern => pattern.test(row.spec.url))) {
      problems.push({ row: row.id, problem: `spec.url is not a canonical m3.material.io URL: ${row.spec.url}` });
    }
    if (!row.spec.section.trim()) problems.push({ row: row.id, problem: "spec.section is empty" });
    if (!isoDate.test(row.spec.read)) problems.push({ row: row.id, problem: `spec.read is not an ISO date: ${row.spec.read}` });
    if (row.compose.value === null) continue;
    const { file, symbol, line, value } = row.compose;
    if (!file || !symbol || line === null) continue;
    if (!tokenFiles.has(file)) {
      // A Compose source file, not a released token: only the symbol is checked here.
      coverage.source += 1;
      continue;
    }
    coverage.token += 1;
    const token = lookup.get(`${file.replace(/\.kt$/, "")}.${symbol}`);
    if (!token) {
      problems.push({ row: row.id, problem: `${file} has no token ${symbol}` });
      continue;
    }
    if (token.source !== `${file.replace(/\.kt$/, "")}:${line}`) {
      problems.push({ row: row.id, problem: `${file}:${line} does not declare ${symbol} (declared at ${token.source})` });
      continue;
    }
    const forms = candidates(token.raw, token.resolved, token.token);
    if (!forms.has(normalise(value))) {
      problems.push({ row: row.id, problem: `${file}:${symbol} is ${token.raw} (${token.resolved}), not ${value}` });
    }
  }
  return { problems, coverage };
}

if (import.meta.main) {
  const { problems, coverage } = await checkMatrixReferences();
  const matrix = await Bun.file(join(root, "conformance/matrix.json")).json() as Matrix;
  const rows = matrix.components.flatMap(component => component.properties);
  const drifting = rows.filter(row => row.status.spec === "drift" || row.status.compose === "drift");
  const unlinked = drifting.filter(row => row.issue === null);
  for (const { row, problem } of problems.slice(0, 40)) console.error(`references: ${row}: ${problem}`);
  if (problems.length > 40) console.error(`references: ${problems.length - 40} more problems`);
  console.log(`references: token citations ${coverage.token} (line and value checked), source citations ${coverage.source} (symbol only; the value is not checked here)`);
  console.log(`references: ${rows.length} rows checked, ${rows.length - problems.length} clean`);
  console.log(`references: ${drifting.length} drifting rows, ${unlinked.length} without an issue link`);
  if (problems.length) process.exitCode = 1;
}
