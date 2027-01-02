/** Component token coverage against the committed conformance matrix. */
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import reference from "../../conformance/reference.json";
import { readComposeTokens, type ComposeToken } from "./compose-tokens";
import { bindings, matrixRowId } from "./matrix-bindings";
import { readMatrix } from "./matrix-store";

type Kind = "colour-role" | "typography-role" | "shape" | "elevation" | "dp" | "opacity" | "duration" | "easing" | "other";
type Value = { kind: Kind; value: number | string };
type TokenFile = Record<string, Value>;
type Snapshot = { compose: typeof pin; files: Record<string, TokenFile> };
type FileReview = {
  include?: string[];
  measured?: Record<string, string>;
  unmeasured?: string[];
  unmeasuredNotes?: Record<string, string>;
  notApplicable?: Record<string, string>;
};
type Review = Record<string, Record<string, FileReview>>;
type Matrix = {
  references: { compose: { version: string; commit: string } };
  components: { id: string; properties: { id: string; compose: { file: string | null; symbol: string | null } }[] }[];
};
type Decision =
  | { status: "measured"; rowId: string }
  | { status: "unmeasured"; note?: string }
  | { status: "not-applicable"; reason: string };
type Entry = Value & { component: string; file: string; token: string } & Decision;

const root = resolve(import.meta.dir, "../..");
const directory = join(root, "conformance");
const snapshotPath = join(directory, "compose-tokens-1.5.0.json");
const coveragePath = "analysis/conformance-coverage.json";
const { artifact, version, commit, sources } = reference.reference.compose;
const pin = { artifact, version, commit, sha256: sources[0]!.sha256 };
const hashes: Record<string, string> = reference.tokenHashes;
const foundationFiles = new Set([
  "ColorDarkTokens", "ColorLightTokens", "ColorSchemeKeyTokens", "ElevationTokens",
  "ExpressiveMotionTokens", "MotionSchemeKeyTokens", "MotionTokens", "PaletteTokens",
  "ShapeKeyTokens", "ShapeTokens", "StandardMotionTokens", "StateTokens",
  "TypeScaleTokens", "TypefaceTokens", "TypographyKeyTokens", "TypographyTokens",
].map(name => `${name}.kt`));
// Compose autocomplete/select token files have no M3 component page on
// m3.material.io (sitemap read 2026-12-22); select is verified by parity with
// text-field in browser-checks/select-field-parity.pw.ts (#2056); its audited
// md3.io export mapping lives in scripts/conformance/md3io/select_parity.py.
const nonMatrixFiles = new Set([
  "FilledAutocompleteTokens.kt",
  "OutlinedAutocompleteTokens.kt",
]);

const roles: Record<string, Kind> = {
  ColorSchemeKeyTokens: "colour-role",
  TypographyKeyTokens: "typography-role",
  ShapeKeyTokens: "shape",
  ShapeTokens: "shape",
  ElevationTokens: "elevation",
};

function tokenValue({ token, raw }: ComposeToken): Value {
  const role = /^(\w+Tokens)\.(\w+)$/.exec(raw);
  if (role && roles[role[1]!]) return { kind: roles[role[1]!]!, value: role[2]! };
  const number = /^(-?\d+(?:\.\d+)?)(f|\.dp|\.ms)?$/.exec(raw);
  if (number) {
    const [, value, unit] = number;
    if (unit === ".dp") return { kind: "dp", value: Number(value) };
    if (unit === ".ms" || token.includes("Duration")) return { kind: "duration", value: Number(value) };
    if (token.includes("Opacity")) return { kind: "opacity", value: Number(value) };
    return { kind: "other", value: Number(value) };
  }
  if (/Easing\(/.test(raw)) return { kind: "easing", value: raw };
  if (/(?:Shape|CornerSize)\(/.test(raw)) return { kind: "shape", value: raw };
  return { kind: "other", value: raw };
}

/** Refresh the snapshot from the flat token directory of the pinned JAR. */
async function snapshot(directory: string, files: string[]): Promise<Snapshot> {
  for (const file of files) {
    const bytes = await Bun.file(join(directory, file)).arrayBuffer();
    const hash = createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
    if (hash !== hashes[file]) throw new Error(`Compose source checksum mismatch for ${file}`);
  }
  const tokens = readComposeTokens(directory).rows;
  const inventory: Snapshot["files"] = {};
  for (const file of files) {
    const rows = tokens.filter(row => `${row.file}.kt` === file);
    if (!rows.length && !foundationFiles.has(file)) throw new Error(`No Compose tokens in ${file}`);
    const values = Object.fromEntries(rows.map(row => [row.token, tokenValue(row)]));
    if (Object.keys(values).length !== rows.length) throw new Error(`Duplicate token in ${file}`);
    inventory[file] = values;
  }
  return { compose: pin, files: inventory };
}

function reviewFile(review: FileReview, rowIds: Set<string>, name: string): Map<string, Decision> {
  const decisions = new Map<string, Decision>();
  const add = (token: string, decision: Decision) => {
    if (decisions.has(token)) throw new Error(`${name}.${token} has multiple reviewed decisions`);
    decisions.set(token, decision);
  };
  for (const [token, rowId] of Object.entries(review.measured ?? {})) {
    if (!rowIds.has(rowId)) throw new Error(`${name}.${token} names a row outside this component: ${rowId}`);
    add(token, { status: "measured", rowId });
  }
  const notes = new Map(Object.entries(review.unmeasuredNotes ?? {}));
  for (const token of review.unmeasured ?? []) {
    const note = notes.get(token);
    if (note !== undefined && (!note.trim() || /[\r\n]/.test(note))) {
      throw new Error(`${name}.${token} needs a one-line note`);
    }
    add(token, note === undefined ? { status: "unmeasured" } : { status: "unmeasured", note });
    notes.delete(token);
  }
  if (notes.size) throw new Error(`${name} has notes for tokens that are not unmeasured: ${[...notes.keys()].join(", ")}`);
  for (const [token, reason] of Object.entries(review.notApplicable ?? {})) {
    if (!reason.trim() || /[\r\n]/.test(reason)) throw new Error(`${name}.${token} needs a one-line reason`);
    add(token, { status: "not-applicable", reason });
  }
  return decisions;
}

function totals(entries: ReadonlyArray<{ status: Decision["status"] }>) {
  const measured = entries.filter(entry => entry.status === "measured").length;
  const unmeasured = entries.filter(entry => entry.status === "unmeasured").length;
  const applicable = measured + unmeasured;
  return {
    tokens: entries.length,
    measured,
    unmeasured,
    notApplicable: entries.length - applicable,
    coveragePercent: applicable ? Math.round(10_000 * measured / applicable) / 100 : null,
  };
}

function coverage(matrix: Matrix, inventory: Snapshot, review: Review) {
  for (const key of Object.keys(pin) as (keyof typeof pin)[]) {
    if (inventory.compose[key] !== pin[key]) throw new Error(`Compose snapshot ${key} differs from the pin`);
  }
  if (matrix.references.compose.version !== version || matrix.references.compose.commit !== commit) {
    throw new Error("The matrix and coverage snapshot use different Compose pins");
  }
  const matrixIds = new Set(matrix.components.map(component => component.id));
  if (matrixIds.size !== Object.keys(review).length || Object.keys(review).some(id => !matrixIds.has(id))) {
    throw new Error("Review files must be assigned for every matrix component");
  }
  const namedTokens = new Map(bindings.flatMap(binding => binding.rows.flatMap(row =>
    row.token ? [[matrixRowId(binding.id, row.key), row.token] as const] : [],
  )));
  const fileUse = new Map<string, number>();
  for (const files of Object.values(review)) {
    for (const file of Object.keys(files)) fileUse.set(file, (fileUse.get(file) ?? 0) + 1);
  }
  const componentTokens = Object.fromEntries(
    Object.entries(inventory.files).filter(([file]) => !foundationFiles.has(file) && !nonMatrixFiles.has(file)),
  );
  const unusedFiles = new Set(Object.keys(componentTokens));
  const distinct = new Map<string, Entry>();
  const priority = { "not-applicable": 0, unmeasured: 1, measured: 2 };
  const entries: Entry[] = [];
  const components = matrix.components.map(({ id, properties }) => {
    const componentEntries: Entry[] = [];
    const files = review[id]!;
    const automatic = new Map<string, string[]>();
    for (const { id: rowId, compose } of properties) {
      const [object, boundSymbol] = namedTokens.get(rowId)?.split(".") ?? [];
      const boundFile = `${object}.kt`;
      // A Compose runtime override changes the comparison. The fixture still
      // probes the component token named in its binding.
      const bound = Object.hasOwn(componentTokens, boundFile);
      const file = bound ? boundFile : compose.file;
      const symbol = bound ? boundSymbol : compose.symbol;
      if (!file || !symbol) continue;
      if (!Object.hasOwn(componentTokens[file] ?? {}, symbol)) {
        if (bound) throw new Error(`${rowId} names an unknown token ${file}:${symbol}`);
        continue;
      }
      if (!Object.hasOwn(files, file)) throw new Error(`${rowId} references ${file} outside its coverage scope`);
      const include = files[file]!.include;
      if (include && !include.includes(symbol)) throw new Error(`${rowId} references ${file}:${symbol} outside its coverage scope`);
      const key = `${file}:${symbol}`;
      const candidates = automatic.get(key) ?? [];
      candidates.push(rowId);
      automatic.set(key, candidates);
    }
    const rowIds = new Set(properties.map(row => row.id));
    for (const file of Object.keys(files).sort()) {
      const tokens = componentTokens[file];
      if (!hashes[file] || !tokens || !Object.keys(tokens).length) throw new Error(`No pinned tokens for ${id}/${file}`);
      const name = `${id}/${file}`;
      const fileReview = files[file]!;
      const included = fileReview.include ?? Object.keys(tokens);
      if (!included.length || new Set(included).size !== included.length || included.some(token => !Object.hasOwn(tokens, token))) {
        throw new Error(`${name} needs a non-empty list of distinct pinned tokens`);
      }
      // Borrowed entries only count for this component. The full file still
      // needs a review in its own component.
      if (!fileReview.include) unusedFiles.delete(file);
      const decisions = reviewFile(fileReview, rowIds, name);
      for (const token of [...included].sort()) {
        const key = `${file}:${token}`;
        const candidates = automatic.get(key);
        const reviewed = decisions.get(token);
        if (candidates && reviewed &&
            (reviewed.status !== "measured" || !candidates.includes(reviewed.rowId))) {
          throw new Error(`${name}.${token} already has an exact matrix reference`);
        }
        const rowId = candidates?.[0];
        const decision = reviewed ?? (rowId ? { status: "measured", rowId } as const : undefined);
        if (!decision) throw new Error(`${name}.${token} needs a reviewed decision`);
        decisions.delete(token);
        const entry: Entry = { component: id, file, token, ...tokens[token]!, ...decision };
        componentEntries.push(entry);
        const existing = distinct.get(key);
        if (!existing || priority[entry.status] > priority[existing.status]) distinct.set(key, entry);
      }
      if (decisions.size) throw new Error(`${name} has decisions for tokens outside its coverage scope: ${[...decisions.keys()].join(", ")}`);
    }
    entries.push(...componentEntries);
    const sharedFiles = Object.keys(files).filter(file => fileUse.get(file)! > 1).sort();
    return { component: id, ...totals(componentEntries), ...(sharedFiles.length ? { sharedFiles } : {}) };
  });
  if (unusedFiles.size) throw new Error(`Snapshot files without matrix components: ${[...unusedFiles].join(", ")}`);

  const foundation = [...foundationFiles].filter(file => Object.hasOwn(inventory.files, file));
  const foundationTokens = foundation.reduce((count, file) => count + Object.keys(inventory.files[file]!).length, 0);
  const summary = JSON.stringify({
    schema: 1,
    compose: pin,
    totals: totals([...distinct.values()]),
    foundation: {
      files: foundation.length, tokens: foundationTokens, measured: 0, unmeasured: foundationTokens,
      notApplicable: 0, coveragePercent: 0,
    },
    components,
  }, null, 2);
  const records = entries.map(entry => `    ${JSON.stringify(entry)}`).join(",\n");
  return `${summary.slice(0, -2)},\n  "entries": [\n${records}\n  ]\n}\n`;
}

/** Derive the report from the records and reviewed token inventory. */
export async function generateCoverage(matrix?: Matrix): Promise<string> {
  const [measured, inventory, review] = await Promise.all([
    matrix ?? readMatrix<Matrix["components"][number]["properties"][number]>(root),
    Bun.file(snapshotPath).json() as Promise<Snapshot>,
    Bun.file(join(directory, "coverage-map.json")).json() as Promise<Review>,
  ]);
  return coverage(measured, inventory, review);
}

if (import.meta.main) {
  const [command, source, ...remaining] = process.argv.slice(2);
  if (command === "--snapshot" && source && !remaining.length) {
    const review = await Bun.file(join(directory, "coverage-map.json")).json() as Review;
    const files = [...new Set([...Object.values(review).flatMap(Object.keys), ...foundationFiles])].sort();
    const data = await snapshot(source, files);
    await Bun.write(snapshotPath, JSON.stringify(data, null, 2) + "\n");
    console.log(`Wrote ${files.length} pinned Compose token files to the coverage snapshot`);
  } else if ((!command || command === "--check") && !source) {
    const generated = await generateCoverage();
    if (command === "--check") {
      console.log("Compose token coverage matches the matrix records and the pinned inventory");
    } else {
      await Bun.write(join(root, coveragePath), generated);
      console.log(`Wrote ${coveragePath}`);
    }
  } else {
    throw new Error("Usage: bun run scripts/conformance/coverage.ts [--check | --snapshot <token directory>]");
  }
}
