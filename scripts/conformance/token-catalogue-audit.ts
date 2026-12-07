// token-catalogue-audit.ts — read-only check of the token generator's lists.
//
// Imports generateComponentRows from token-generator.ts and the component's
// ComponentTables from token-tables/<componentId>.ts. The catalogue is
// conformance/m3-tokens-all-components-2026-12-07.json. Fails when
// placeable + manual + notMeasurable != total, or a token appears twice.
//
//   bun scripts/conformance/token-catalogue-audit.ts

import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import reference from "../../conformance/m3-tokens-all-components-2026-12-07.json" with { type: "json" };

export const catalogueFile = "conformance/m3-tokens-all-components-2026-12-07.json";

const categories = ["motion", "haptics", "android-only", "behaviour"] as const;
type Category = (typeof categories)[number];
type Named = { token: string; reason: string };
type Report = {
  component: string;
  total: number;
  placeable: string[];
  manual: Named[];
  notMeasurable: Named[];
};
type Generated = {
  rows: unknown[];
  manual: Named[];
  notMeasurable: Named[];
  counts: { total: number };
};
type GeneratorModule = {
  generateComponentRows?: (id: string, tables?: unknown) => Generated;
};

const root = join(import.meta.dir, "../..");
const catalogue = reference.components as Record<string, { tokens: { token: string }[] }>;

const isCategory = (reason: string): reason is Category => (categories as readonly string[]).includes(reason);

export function auditErrors(report: Report): string[] {
  const errors: string[] = [];
  const placeable = report.placeable.length;
  const manual = report.manual.length;
  const notMeasurable = report.notMeasurable.length;
  if (placeable + manual + notMeasurable !== report.total) {
    errors.push(`${report.component}: P+M+K ${placeable + manual + notMeasurable} != N ${report.total}`);
  }
  const seen = new Map<string, number>();
  for (const token of [
    ...report.placeable,
    ...report.manual.map(item => item.token),
    ...report.notMeasurable.map(item => item.token),
  ]) seen.set(token, (seen.get(token) ?? 0) + 1);
  for (const [token, count] of seen) {
    if (count > 1) errors.push(`${report.component}: duplicate token ${token}`);
  }
  for (const item of report.notMeasurable) {
    if (!isCategory(item.reason)) errors.push(`${report.component}: notMeasurable reason "${item.reason}" is not a category on ${item.token}`);
  }
  return errors;
}

const tokenOf = (row: { token?: string; m3Token?: string; spec?: { m3Token?: string } }): string =>
  row.spec?.m3Token || row.m3Token || (row.token?.startsWith("md.comp.") ? row.token : "");

const asReport = (component: string, total: number, body: { rows?: unknown[]; manual?: Named[]; notMeasurable?: Named[] }): Report => ({
  component,
  total,
  placeable: (body.rows ?? []).map(row => tokenOf(row as { token?: string; m3Token?: string; spec?: { m3Token?: string } })).filter(Boolean),
  manual: body.manual ?? [],
  notMeasurable: body.notMeasurable ?? [],
});

async function readAnalysis(component: string): Promise<Report | null> {
  const path = join(root, "analysis", `token-generator-${component}.json`);
  try {
    const body = JSON.parse(await readFile(path, "utf8")) as { counts?: { total?: number }; rows?: unknown[]; manual?: Named[]; notMeasurable?: Named[] };
    const total = body.counts?.total ?? catalogue[component]?.tokens.length ?? 0;
    return asReport(component, total, body);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

let generatorModule: GeneratorModule | null | undefined;

async function loadGenerator(): Promise<GeneratorModule | null> {
  if (generatorModule !== undefined) return generatorModule;
  const dir = await readdir(import.meta.dir);
  if (!dir.includes("token-generator.ts")) {
    generatorModule = null;
    return null;
  }
  generatorModule = await import(join(import.meta.dir, "token-generator.ts")) as GeneratorModule;
  return generatorModule;
}

async function loadTables(component: string): Promise<{ tables?: unknown; missingExport: boolean }> {
  const dir = join(import.meta.dir, "token-tables");
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { missingExport: false };
    throw error;
  }
  if (!names.includes(`${component}.ts`)) return { missingExport: false };
  const tablesModule = await import(join(dir, `${component}.ts`)) as { tables?: unknown; default?: unknown };
  const tables = tablesModule.tables ?? tablesModule.default;
  return tables ? { tables, missingExport: false } : { missingExport: true };
}

async function readGenerator(component: string): Promise<{ report: Report | null; error?: string }> {
  const generator = await loadGenerator();
  if (!generator?.generateComponentRows) return { report: null };
  const loaded = await loadTables(component);
  if (loaded.missingExport) {
    return { report: null, error: `${component}: token-tables/${component}.ts has no tables export` };
  }
  const generated = generator.generateComponentRows(component, loaded.tables);
  return { report: asReport(component, generated.counts.total, generated) };
}

const sameTokens = (left: Report, right: Report): boolean => {
  const key = (report: Report) => JSON.stringify({
    placeable: [...report.placeable].sort(),
    manual: [...report.manual].map(item => item.token).sort(),
    notMeasurable: [...report.notMeasurable].map(item => `${item.token}\t${item.reason}`).sort(),
  });
  return key(left) === key(right);
};

export async function auditComponent(component: string): Promise<{ report: Report; errors: string[]; catalogue: string }> {
  const active = catalogue[component];
  if (!active) throw new Error(`No catalogue component ${component}`);
  const fromGenerator = await readGenerator(component);
  const fromAnalysis = await readAnalysis(component);
  const errors: string[] = [];
  if (fromGenerator.error) errors.push(fromGenerator.error);
  let report = fromGenerator.report ?? fromAnalysis;
  if (fromGenerator.report && fromAnalysis && !sameTokens(fromGenerator.report, fromAnalysis)) {
    errors.push(`${component}: generateComponentRows and analysis/token-generator-${component}.json disagree`);
  }
  if (!report) report = { component, total: active.tokens.length, placeable: [], manual: [], notMeasurable: [] };
  if (report.total !== active.tokens.length) errors.push(`${component}: total ${report.total} != catalogue ${active.tokens.length}`);
  errors.push(...auditErrors(report));
  const placed = new Set([...report.placeable, ...report.manual.map(item => item.token), ...report.notMeasurable.map(item => item.token)]);
  for (const token of active.tokens) {
    if (!placed.has(token.token)) errors.push(`${component}: catalogue token missing from the lists: ${token.token}`);
  }
  return { report, errors, catalogue: catalogueFile };
}

const line = (report: Report): string => {
  const tally = Object.fromEntries(categories.map(category => [category, 0])) as Record<Category, number>;
  for (const item of report.notMeasurable) if (isCategory(item.reason)) tally[item.reason] += 1;
  return `${report.component}: total ${report.total}, placeable ${report.placeable.length}, manual ${report.manual.length}, notMeasurable ${report.notMeasurable.length} (motion ${tally.motion}, haptics ${tally.haptics}, android-only ${tally["android-only"]}, behaviour ${tally.behaviour})`;
};

if (import.meta.main) {
  const preferred = ["split-button", "fab-menu"];
  const ids = [...preferred, ...Object.keys(catalogue).filter(id => !preferred.includes(id))];
  const results = [];
  for (const id of ids) results.push(await auditComponent(id));
  console.log(`catalogue: ${catalogueFile}`);
  console.log(["component", "total", "placeable", "manual", "notMeasurable"].join("\t"));
  for (const { report } of results) {
    console.log([report.component, report.total, report.placeable.length, report.manual.length, report.notMeasurable.length].join("\t"));
  }
  for (const { report, errors } of results) {
    console.log(line(report));
    for (const error of errors) console.log(`FAIL ${error}`);
  }
  if (results.some(result => result.errors.length > 0)) process.exit(1);
}
